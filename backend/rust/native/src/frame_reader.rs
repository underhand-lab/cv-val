use crate::video_source::{invalid, VideoSource};
use ffmpeg_next as ffmpeg;
use std::{collections::HashMap, io, path::Path};

pub(crate) type Frame = ffmpeg::frame::Video;

struct Keyframe {
    pts: i64,
    dts: i64,
}

/// Presentation order of every frame, read from packet headers without decoding.
pub(crate) struct FrameIndex {
    times: Vec<i64>,
    positions: HashMap<i64, usize>,
    keyframes: Vec<Keyframe>,
}

fn unsupported(reason: &str) -> io::Error {
    invalid(format!("FRAME_INDEX_UNSUPPORTED|{reason}"))
}

/// VP8 stores reference-only frames as packets of their own, which never produce an image.
fn is_hidden(codec: ffmpeg::codec::Id, packet: &ffmpeg::Packet) -> bool {
    codec == ffmpeg::codec::Id::VP8
        && packet
            .data()
            .and_then(|data| data.first())
            .is_some_and(|byte| byte & 0x10 == 0)
}

impl FrameIndex {
    pub(crate) fn read(source: &mut VideoSource) -> io::Result<Self> {
        let codec = source
            .input
            .stream(source.index)
            .map_or(ffmpeg::codec::Id::None, |stream| stream.parameters().id());
        let (mut times, mut keyframes) = (Vec::new(), Vec::new());
        loop {
            let mut packet = ffmpeg::Packet::empty();
            match packet.read(&mut source.input) {
                Ok(()) => {}
                Err(ffmpeg::Error::Eof) => break,
                Err(error) => return Err(invalid(error)),
            }
            if packet.stream() != source.index {
                continue;
            }
            let pts = packet
                .pts()
                .ok_or_else(|| unsupported("Video packet has no presentation timestamp"))?;
            if packet.is_key() {
                let dts = packet.dts().unwrap_or(pts);
                keyframes.push(Keyframe { pts, dts });
            }
            // Edit lists mark trimmed packets, which are decoded but never shown.
            let trimmed = {
                use ffmpeg::packet::Ref;
                unsafe { (*packet.as_ptr()).flags & ffmpeg::ffi::AV_PKT_FLAG_DISCARD != 0 }
            };
            if !trimmed && !is_hidden(codec, &packet) {
                times.push(pts);
            }
        }
        if times.is_empty() {
            return Err(invalid("Video contains no frames"));
        }
        if keyframes.is_empty() {
            return Err(unsupported("Video has no keyframes"));
        }
        times.sort_unstable();
        keyframes.sort_unstable_by_key(|key| key.pts);
        let positions: HashMap<_, _> = times.iter().enumerate().map(|(i, t)| (*t, i)).collect();
        if positions.len() != times.len() {
            return Err(unsupported("Video frames share a timestamp"));
        }
        Ok(Self {
            times,
            positions,
            keyframes,
        })
    }

    pub fn frame_count(&self) -> usize {
        self.times.len()
    }

    pub fn time(&self, frame: usize) -> i64 {
        self.times[frame]
    }

    /// Position in `keyframes` of the last keyframe shown at or before `frame`.
    fn keyframe(&self, frame: usize) -> usize {
        let time = self.times[frame];
        self.keyframes
            .partition_point(|key| key.pts <= time)
            .saturating_sub(1)
    }

    /// Last time that still belongs to a keyframe, just before the next one is shown.
    fn keyframe_end(&self, keyframe: usize) -> i64 {
        self.keyframes
            .get(keyframe + 1)
            .map_or(i64::MAX, |next| next.pts - 1)
    }
}

/// A decoder that can be moved to any frame of the index.
pub(crate) struct FrameReader {
    source: VideoSource,
    decoder: ffmpeg::decoder::Video,
    position: Option<usize>,
    flushed: bool,
}

impl FrameReader {
    pub fn open(video: &Path, threads: i32) -> io::Result<Self> {
        let source = VideoSource::open(video)?;
        let decoder = source.decoder(threads)?;
        Ok(Self {
            source,
            decoder,
            position: None,
            flushed: false,
        })
    }

    /// Moves to a keyframe shown at or before `target`, preferably `keyframe`, and starts
    /// decoding it. Returns false when the container cannot reach one.
    fn seek(&mut self, keyframe: &Keyframe, target: i64) -> io::Result<bool> {
        self.position = None;
        // Containers index by decode or presentation time, and MP4 can fall back to an earlier
        // keyframe, so check where each candidate lands instead of trusting it.
        for time in [target, keyframe.pts, keyframe.dts] {
            let status = unsafe {
                ffmpeg::ffi::av_seek_frame(
                    self.source.input.as_mut_ptr(),
                    self.source.index as i32,
                    time,
                    ffmpeg::ffi::AVSEEK_FLAG_BACKWARD,
                )
            };
            if status < 0 {
                continue;
            }
            let Some(packet) = self.next_packet()? else {
                continue;
            };
            if packet.is_key() && packet.pts().is_some_and(|pts| pts <= target) {
                self.decoder.flush();
                self.flushed = false;
                self.decoder.send_packet(&packet).map_err(invalid)?;
                return Ok(true);
            }
        }
        Ok(false)
    }

    fn next_packet(&mut self) -> io::Result<Option<ffmpeg::Packet>> {
        loop {
            let mut packet = ffmpeg::Packet::empty();
            match packet.read(&mut self.source.input) {
                Ok(()) if packet.stream() == self.source.index => return Ok(Some(packet)),
                Ok(()) => {}
                Err(ffmpeg::Error::Eof) => return Ok(None),
                Err(error) => return Err(invalid(error)),
            }
        }
    }

    fn feed_decoder(&mut self) -> io::Result<()> {
        match self.next_packet()? {
            Some(packet) => self.decoder.send_packet(&packet).map_err(invalid),
            None => self.finish_decoder(),
        }
    }

    fn finish_decoder(&mut self) -> io::Result<()> {
        self.flushed = true;
        self.decoder.send_eof().map_err(invalid)
    }

    fn next(&mut self, index: &FrameIndex) -> io::Result<Option<(usize, Frame)>> {
        loop {
            let mut frame = Frame::empty();
            match self.decoder.receive_frame(&mut frame) {
                Ok(()) => {
                    let time = frame.timestamp().or_else(|| frame.pts());
                    if let Some(position) = time.and_then(|time| index.positions.get(&time)) {
                        self.position = Some(*position);
                        return Ok(Some((*position, frame)));
                    }
                }
                Err(ffmpeg::Error::Eof) => return Ok(None),
                Err(ffmpeg::Error::Other {
                    errno: ffmpeg::error::EAGAIN,
                }) if !self.flushed => self.feed_decoder()?,
                Err(error) => return Err(invalid(error)),
            }
        }
    }

    /// Decodes up to `target`, passing every frame on the way to `visit`. Returns false when
    /// `visit` stopped the search. Decoding continues in place when `target` is close ahead.
    pub fn read_to(
        &mut self,
        index: &FrameIndex,
        target: usize,
        nearby: usize,
        mut visit: impl FnMut(usize, Frame) -> bool,
    ) -> io::Result<bool> {
        let key = index.keyframe(target);
        let continues = self.position.is_some_and(|position| {
            position < target && (target - position <= nearby || index.keyframe(position) == key)
        });
        let time = index.time(target);
        let retries = [Some(key), key.checked_sub(1), Some(0)];
        let starts = continues.then_some(None).into_iter();
        for start in starts.chain(retries.into_iter().flatten().map(Some)) {
            if let Some(start) = start {
                if !self.seek(&index.keyframes[start], time.min(index.keyframe_end(start)))? {
                    continue;
                }
            }
            while let Some((position, frame)) = self.next(index)? {
                if position > target {
                    break;
                }
                if !visit(position, frame) {
                    return Ok(false);
                }
                if position == target {
                    return Ok(true);
                }
            }
        }
        self.position = None;
        Err(invalid(format!(
            "Video frame {target} could not be decoded"
        )))
    }

    /// Decodes only the keyframe at or before `target`, or `None` when it is never shown.
    pub fn read_keyframe(
        &mut self,
        index: &FrameIndex,
        target: usize,
    ) -> io::Result<Option<(usize, Frame)>> {
        let keyframe = &index.keyframes[index.keyframe(target)];
        if !self.seek(keyframe, index.time(target))? {
            return Ok(None);
        }
        self.finish_decoder()?;
        let frame = self.next(index)?;
        self.position = None;
        Ok(frame.filter(|(position, _)| *position <= target))
    }
}
