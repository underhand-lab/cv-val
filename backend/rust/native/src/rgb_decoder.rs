//! Decodes a whole video to upright RGB24 frames in presentation order.
use crate::video_source::{invalid, Converter, VideoSource};
use ffmpeg_next as ffmpeg;
use std::{
    io,
    sync::{
        atomic::{AtomicBool, Ordering},
        mpsc::{channel, sync_channel, Receiver, Sender, SyncSender},
    },
    thread,
};

pub(crate) const CACHE_LIMIT_ERROR: &str = "Decoded video exceeds frame cache limit";

const MAX_WORKERS: usize = 4;

struct Job {
    frame: ffmpeg::frame::Video,
    timestamp: f64,
    width: usize,
    height: usize,
}

pub(crate) struct Converted {
    pub rgb: Vec<u8>,
    pub timestamp: f64,
    pub width: u32,
    pub height: u32,
}

/// Validates frames in decode order, before they are handed to the conversion workers.
struct FrameCheck {
    time_base: f64,
    rotation: i32,
    max_bytes: Option<u64>,
    count: u64,
    previous: Option<f64>,
    layout: Option<(usize, usize, ffmpeg::format::Pixel)>,
}

impl FrameCheck {
    fn accept(&mut self, frame: ffmpeg::frame::Video) -> io::Result<Job> {
        let count = self.count + 1;
        let bytes = u64::from(frame.width())
            .saturating_mul(u64::from(frame.height()))
            .saturating_mul(3);
        if self
            .max_bytes
            .is_some_and(|max| count.saturating_mul(bytes.saturating_add(8)) > max)
        {
            return Err(invalid(CACHE_LIMIT_ERROR));
        }
        let timestamp = frame
            .timestamp()
            .or_else(|| frame.pts())
            .ok_or_else(|| invalid("Video frame is missing a presentation timestamp"))?
            as f64
            * self.time_base
            * 1000.0;
        if !timestamp.is_finite() || self.previous.is_some_and(|previous| timestamp < previous) {
            return Err(invalid("Invalid presentation timestamp"));
        }
        let (source_width, source_height) = (frame.width() as usize, frame.height() as usize);
        let (width, height) = if self.rotation.abs() == 90 {
            (source_height, source_width)
        } else {
            (source_width, source_height)
        };
        if width == 0 || height == 0 || bytes > 64 * 1024 * 1024 {
            return Err(invalid("Invalid video dimensions"));
        }
        let (first_width, first_height, format) =
            *self.layout.get_or_insert((width, height, frame.format()));
        if (width, height) != (first_width, first_height) {
            return Err(invalid("Video dimensions changed"));
        }
        if frame.format() != format {
            return Err(invalid(ffmpeg::Error::InputChanged));
        }
        self.previous = Some(timestamp);
        self.count = count;
        Ok(Job {
            frame,
            timestamp,
            width,
            height,
        })
    }
}

/// Converts frames until the decoder is done or the writer stops listening.
fn convert_frames(
    jobs: Receiver<io::Result<Job>>,
    output: SyncSender<io::Result<Converted>>,
    recycled: Receiver<Vec<u8>>,
    rotation: i32,
) {
    let mut converter = Converter::new(rotation);
    for job in jobs {
        let result = job.and_then(|job| {
            let mut rgb = recycled.try_recv().unwrap_or_default();
            converter.convert(&job.frame, &mut rgb)?;
            Ok(Converted {
                rgb,
                timestamp: job.timestamp,
                width: job.width as u32,
                height: job.height as u32,
            })
        });
        if output.send(result).is_err() {
            return;
        }
    }
}

fn check_cancelled(cancelled: &AtomicBool) -> io::Result<()> {
    if cancelled.load(Ordering::Acquire) {
        return Err(io::Error::new(
            io::ErrorKind::Interrupted,
            "Processing cancelled",
        ));
    }
    Ok(())
}

/// Decodes packets in order. `emit` returns false once no more frames are wanted.
fn decode_frames(
    input: &mut ffmpeg::format::context::Input,
    decoder: &mut ffmpeg::decoder::Video,
    index: usize,
    cancelled: &AtomicBool,
    mut emit: impl FnMut(ffmpeg::frame::Video) -> io::Result<bool>,
) -> io::Result<()> {
    let mut receive = |decoder: &mut ffmpeg::decoder::Video| -> io::Result<bool> {
        loop {
            let mut frame = ffmpeg::frame::Video::empty();
            match decoder.receive_frame(&mut frame) {
                Ok(()) => {
                    check_cancelled(cancelled)?;
                    if !emit(frame)? {
                        return Ok(false);
                    }
                }
                Err(ffmpeg::Error::Eof)
                | Err(ffmpeg::Error::Other {
                    errno: ffmpeg::error::EAGAIN,
                }) => return Ok(true),
                Err(error) => return Err(invalid(error)),
            }
        }
    };
    loop {
        check_cancelled(cancelled)?;
        let mut packet = ffmpeg::Packet::empty();
        match packet.read(input) {
            Ok(()) => {}
            Err(ffmpeg::Error::Eof) => break,
            Err(error) => return Err(invalid(error)),
        }
        if packet.stream() != index {
            continue;
        }
        decoder.send_packet(&packet).map_err(invalid)?;
        if !receive(decoder)? {
            return Ok(());
        }
    }
    decoder.send_eof().map_err(invalid)?;
    receive(decoder)?;
    Ok(())
}

/// Calls `on_frame` for each frame in order until it returns false. A buffer it returns to the
/// sender is reused. `max_bytes` bounds the pixels and timestamps of all frames together.
pub(crate) fn decode_rgb(
    source: VideoSource,
    limit: Option<u64>,
    max_bytes: Option<u64>,
    cancelled: &AtomicBool,
    mut on_frame: impl FnMut(Converted, &Sender<Vec<u8>>) -> io::Result<bool>,
) -> io::Result<()> {
    let mut decoder = source.decoder(0)?;
    let VideoSource {
        mut input,
        index,
        time_base,
        rotation,
        ..
    } = source;
    let mut check = FrameCheck {
        time_base,
        rotation,
        max_bytes,
        count: 0,
        previous: None,
        layout: None,
    };
    let workers = thread::available_parallelism().map_or(1, |count| count.get().min(MAX_WORKERS));
    // Frame N always goes through worker N % workers, so reading the workers in turn restores the
    // decode order. Every queue holds one frame, which bounds memory when the receiver is slow.
    thread::scope(|scope| -> io::Result<()> {
        let mut jobs = Vec::with_capacity(workers);
        let mut results = Vec::with_capacity(workers);
        for _ in 0..workers {
            let (job_sender, job_receiver) = sync_channel(1);
            let (result_sender, result_receiver) = sync_channel(1);
            let (recycle, recycled) = channel();
            scope.spawn(move || convert_frames(job_receiver, result_sender, recycled, rotation));
            jobs.push(job_sender);
            results.push((result_receiver, recycle));
        }
        scope.spawn(move || {
            let mut next = 0;
            let result = decode_frames(&mut input, &mut decoder, index, cancelled, |frame| {
                let job = check.accept(frame)?;
                let sent = jobs[next % workers].send(Ok(job)).is_ok();
                next += 1;
                Ok(sent && limit.is_none_or(|limit| check.count < limit))
            });
            if let Err(error) = result {
                // The receiver stops at this error after receiving the frames before it.
                let _ = jobs[next % workers].send(Err(error));
            }
        });
        for (result, recycle) in results.iter().cycle() {
            let Ok(frame) = result.recv() else { break };
            check_cancelled(cancelled)?;
            let frame = frame?;
            if !on_frame(frame, recycle)? {
                break;
            }
        }
        Ok(())
    })
}
