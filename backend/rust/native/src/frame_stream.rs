//! Decodes a video on a background thread for a reader that needs every frame once, in order.
use crate::{
    frame_cache::Frame,
    frame_reader::FrameIndex,
    rgb_decoder::decode_rgb,
    video_ffmpeg::{cache_limit, DecodedVideo},
    video_source::{invalid, VideoSource},
};
use std::{
    io,
    path::Path,
    sync::{
        atomic::{AtomicBool, Ordering},
        mpsc::{sync_channel, Receiver, RecvTimeoutError},
        Arc,
    },
    thread::{self, JoinHandle},
    time::Duration,
};

/// Frames decoded ahead of the reader, besides the ones inside the decoder.
const AHEAD: usize = 2;

pub struct FrameStream {
    /// `frame_count` is zero, since the number of frames is not known in advance.
    pub video: DecodedVideo,
    frames: Option<Receiver<io::Result<Frame>>>,
    stop: Arc<AtomicBool>,
    worker: Option<JoinHandle<()>>,
}

fn size(source: &VideoSource) -> io::Result<(u32, u32)> {
    let decoder = source.decoder(1)?;
    let (width, height) = (decoder.width(), decoder.height());
    Ok(if source.rotation.abs() == 90 {
        (height, width)
    } else {
        (width, height)
    })
}

/// Number of frames when saving all of them would exceed the cache limit. `None` also covers
/// videos whose frames cannot be counted without decoding.
pub fn uncacheable_frames(path: &Path) -> io::Result<Option<u64>> {
    let mut source = VideoSource::open(path)?;
    let (width, height) = size(&source)?;
    let Ok(index) = FrameIndex::read(&mut source) else {
        return Ok(None);
    };
    let count = index.frame_count() as u64;
    let bytes = count.saturating_mul(u64::from(width) * u64::from(height) * 3 + 8);
    Ok((bytes > cache_limit()).then_some(count))
}

impl FrameStream {
    /// Stops after `limit` frames.
    pub fn open(path: &Path, limit: Option<u64>) -> io::Result<Self> {
        let source = VideoSource::open(path)?;
        let (width, height) = size(&source)?;
        let video = DecodedVideo {
            width,
            height,
            frame_count: 0,
            fps: source.fps,
            duration: source.duration,
        };
        let (sender, frames) = sync_channel(AHEAD);
        let stop = Arc::new(AtomicBool::new(false));
        let stopped = stop.clone();
        let worker = thread::spawn(move || {
            let mut index = 0;
            let result = decode_rgb(source, limit, None, &stopped, |frame, _| {
                if (frame.width, frame.height) != (width, height) {
                    return Err(invalid("Video dimensions changed"));
                }
                let sent = sender.send(Ok(Frame {
                    index,
                    timestamp_ms: frame.timestamp,
                    pixels: frame.rgb,
                }));
                index += 1;
                Ok(sent.is_ok())
            });
            if let Err(error) = result {
                let _ = sender.send(Err(error));
            }
        });
        Ok(Self {
            video,
            frames: Some(frames),
            stop,
            worker: Some(worker),
        })
    }

    /// Waits for the next frame. Returns `None` after the last one.
    pub fn next(&mut self, cancelled: &AtomicBool) -> io::Result<Option<Frame>> {
        let Some(frames) = &self.frames else {
            return Ok(None);
        };
        loop {
            if cancelled.load(Ordering::Acquire) {
                return Err(io::Error::new(
                    io::ErrorKind::Interrupted,
                    "Processing cancelled",
                ));
            }
            match frames.recv_timeout(Duration::from_millis(50)) {
                Ok(frame) => return frame.map(Some),
                Err(RecvTimeoutError::Timeout) => {}
                Err(RecvTimeoutError::Disconnected) => {
                    // A decoder that panicked also hangs up, which must not look like the end.
                    let worker = self.worker.take().map_or(Ok(()), JoinHandle::join);
                    self.frames = None;
                    return worker
                        .map(|()| None)
                        .map_err(|_| invalid("Video decoder stopped"));
                }
            }
        }
    }
}

impl Drop for FrameStream {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::Release);
        self.frames = None;
        if let Some(worker) = self.worker.take() {
            let _ = worker.join();
        }
    }
}
