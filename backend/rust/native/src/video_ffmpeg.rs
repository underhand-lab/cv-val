#[derive(Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DecodedVideo {
    pub width: u32,
    pub height: u32,
    pub frame_count: u64,
    pub fps: f64,
    pub duration: f64,
}
use ffmpeg_next as ffmpeg;
use std::{
    fs::{self, File},
    io::{self, Write},
    path::Path,
    sync::{
        atomic::{AtomicBool, Ordering},
        mpsc::{channel, sync_channel, Receiver, SyncSender},
    },
    thread,
};

fn invalid(error: impl std::fmt::Display) -> io::Error {
    io::Error::other(error.to_string())
}

const MAX_WORKERS: usize = 4;

struct Job {
    frame: ffmpeg::frame::Video,
    timestamp: f64,
    width: usize,
    height: usize,
}

struct Converted {
    rgb: Vec<u8>,
    timestamp: f64,
    width: u32,
    height: u32,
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
            return Err(invalid("Decoded video exceeds frame cache limit"));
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
        if count.saturating_mul(bytes) > 8 * 1024 * 1024 * 1024 {
            return Err(invalid(
                "Decoded video exceeds the 8 GiB desktop frame cache limit",
            ));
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

/// Copies packed RGB24 rows into `target`, applying the display rotation.
fn orient(
    source: &[u8],
    stride: usize,
    width: usize,
    height: usize,
    rotation: i32,
    target: &mut [u8],
) {
    let row = width * 3;
    match rotation {
        90 | -90 => {
            // Small bands of source rows keep both the reads and the writes in cache.
            const BAND: usize = 16;
            for start in (0..height).step_by(BAND) {
                let end = (start + BAND).min(height);
                for x in 0..width {
                    for y in start..end {
                        let (dx, dy) = if rotation == 90 {
                            (height - 1 - y, x)
                        } else {
                            (y, width - 1 - x)
                        };
                        let from = y * stride + x * 3;
                        let to = (dy * height + dx) * 3;
                        target[to..to + 3].copy_from_slice(&source[from..from + 3]);
                    }
                }
            }
        }
        180 | -180 => {
            for (y, output) in target.chunks_exact_mut(row).rev().enumerate() {
                let input = &source[y * stride..y * stride + row];
                for (to, from) in output.chunks_exact_mut(3).rev().zip(input.chunks_exact(3)) {
                    to.copy_from_slice(from);
                }
            }
        }
        _ => {
            for (y, output) in target.chunks_exact_mut(row).enumerate() {
                output.copy_from_slice(&source[y * stride..y * stride + row]);
            }
        }
    }
}

/// Converts frames until the decoder is done or the writer stops listening.
fn convert_frames(
    jobs: Receiver<io::Result<Job>>,
    output: SyncSender<io::Result<Converted>>,
    recycled: Receiver<Vec<u8>>,
    rotation: i32,
) {
    let mut scaler = None;
    let mut scaled = ffmpeg::frame::Video::empty();
    for job in jobs {
        let result = job.and_then(|job| {
            let frame = &job.frame;
            if scaler.is_none() {
                scaler = Some(
                    ffmpeg::software::scaling::Context::get(
                        frame.format(),
                        frame.width(),
                        frame.height(),
                        ffmpeg::format::Pixel::RGB24,
                        frame.width(),
                        frame.height(),
                        ffmpeg::software::scaling::flag::Flags::BILINEAR,
                    )
                    .map_err(invalid)?,
                );
            }
            scaler
                .as_mut()
                .unwrap()
                .run(frame, &mut scaled)
                .map_err(invalid)?;
            let mut rgb = recycled.try_recv().unwrap_or_default();
            rgb.resize(job.width * job.height * 3, 0);
            orient(
                scaled.data(0),
                scaled.stride(0),
                frame.width() as usize,
                frame.height() as usize,
                rotation,
                &mut rgb,
            );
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

pub fn decode_to_cache(
    video: &Path,
    output: &Path,
    limit: Option<u64>,
    cancelled: &AtomicBool,
) -> io::Result<DecodedVideo> {
    decode_to_cache_stream(video, output, limit, cancelled, |_| {})
}

pub fn decode_to_cache_stream(
    video: &Path,
    output: &Path,
    limit: Option<u64>,
    cancelled: &AtomicBool,
    on_frame: impl FnMut(&DecodedVideo),
) -> io::Result<DecodedVideo> {
    decode_to_cache_bounded(video, output, limit, None, cancelled, on_frame)
}

pub fn decode_to_cache_bounded(
    video: &Path,
    output: &Path,
    limit: Option<u64>,
    max_bytes: Option<u64>,
    cancelled: &AtomicBool,
    mut on_frame: impl FnMut(&DecodedVideo),
) -> io::Result<DecodedVideo> {
    ffmpeg::init().map_err(invalid)?;
    let mut input = ffmpeg::format::input(video).map_err(invalid)?;
    let stream = input
        .streams()
        .best(ffmpeg::media::Type::Video)
        .ok_or_else(|| invalid("Video track not found"))?;
    let index = stream.index();
    let time_base = stream.time_base();
    if time_base.denominator() <= 0 {
        return Err(invalid("Invalid video time base"));
    }
    let rate = stream.avg_frame_rate();
    let fps = if rate.denominator() > 0 && rate.numerator() > 0 {
        f64::from(rate.numerator()) / f64::from(rate.denominator())
    } else {
        30.0
    };
    let duration = if stream.duration() > 0 {
        stream.duration() as f64 * f64::from(time_base.numerator())
            / f64::from(time_base.denominator())
    } else {
        0.0
    };
    let rotation = stream
        .side_data()
        .find(|side| side.kind() == ffmpeg::codec::packet::side_data::Type::DisplayMatrix)
        .and_then(|side| {
            let bytes = side.data();
            if bytes.len() < 36 {
                return None;
            }
            let mut matrix = [0_i32; 9];
            for (index, item) in matrix.iter_mut().enumerate() {
                *item = i32::from_ne_bytes(bytes[index * 4..index * 4 + 4].try_into().unwrap());
            }
            let angle = unsafe { ffmpeg::ffi::av_display_rotation_get(matrix.as_ptr()) };
            if angle.is_finite() {
                Some(-(angle.round() as i32))
            } else {
                None
            }
        })
        .unwrap_or(0);
    let rotation = ((rotation + 180).rem_euclid(360)) - 180;
    if ![0, 90, -90, -180].contains(&rotation) {
        return Err(invalid("Unsupported video orientation"));
    }
    let mut context =
        ffmpeg::codec::context::Context::from_parameters(stream.parameters()).map_err(invalid)?;
    // libavcodec defaults to one thread. Zero picks a count from the available cores and, unlike
    // `set_threading`, keeps both frame and slice threading enabled.
    unsafe { (*context.as_mut_ptr()).thread_count = 0 };
    let mut decoder = context.decoder().video().map_err(invalid)?;
    let mut check = FrameCheck {
        time_base: f64::from(time_base.numerator()) / f64::from(time_base.denominator()),
        rotation,
        max_bytes,
        count: 0,
        previous: None,
        layout: None,
    };
    let mut pixels = File::create(output)?;
    let mut timestamps = File::create(format!("{}.pts", output.display()))?;
    let mut video = DecodedVideo {
        width: 0,
        height: 0,
        frame_count: 0,
        fps,
        duration,
    };
    let (mut first, mut last) = (0.0, 0.0);
    let workers = thread::available_parallelism().map_or(1, |count| count.get().min(MAX_WORKERS));
    // Frame N always goes through worker N % workers, so reading the workers in turn restores the
    // decode order. Every queue holds one frame, which bounds memory when the disk is slow.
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
                // The writer stops at this error after publishing the frames before it.
                let _ = jobs[next % workers].send(Err(error));
            }
        });
        for (result, recycle) in results.iter().cycle() {
            let Ok(frame) = result.recv() else { break };
            check_cancelled(cancelled)?;
            let frame = frame?;
            pixels.write_all(&frame.rgb)?;
            timestamps.write_all(&frame.timestamp.to_le_bytes())?;
            let _ = recycle.send(frame.rgb);
            if video.frame_count == 0 {
                first = frame.timestamp;
            }
            last = frame.timestamp;
            video.width = frame.width;
            video.height = frame.height;
            video.frame_count += 1;
            on_frame(&video);
        }
        Ok(())
    })?;
    if video.frame_count == 0 {
        return Err(invalid("Video contains no frames"));
    }
    let ending = format!("{}.ending", output.display());
    fs::write(&ending, b"{}")?;
    fs::rename(ending, format!("{}.end", output.display()))?;
    if video.duration <= 0.0 {
        video.duration = (last - first) / 1000.0 + 1.0 / video.fps;
    }
    Ok(video)
}

#[cfg(test)]
mod tests {
    use super::orient;

    #[test]
    fn orients_padded_rows() {
        // Larger than one band in both directions, with padding after each row.
        let (width, height, stride) = (37, 21, 37 * 3 + 5);
        let source: Vec<u8> = (0..stride * height).map(|i| (i * 31 % 251) as u8).collect();
        for rotation in [0, 90, -90, 180, -180] {
            let output_width = if rotation == 90 || rotation == -90 {
                height
            } else {
                width
            };
            let mut target = vec![0; width * height * 3];
            orient(&source, stride, width, height, rotation, &mut target);
            for y in 0..height {
                for x in 0..width {
                    let (dx, dy) = match rotation {
                        90 => (height - 1 - y, x),
                        -90 => (y, width - 1 - x),
                        180 | -180 => (width - 1 - x, height - 1 - y),
                        _ => (x, y),
                    };
                    let to = (dy * output_width + dx) * 3;
                    let from = y * stride + x * 3;
                    assert_eq!(
                        target[to..to + 3],
                        source[from..from + 3],
                        "{rotation} {x},{y}"
                    );
                }
            }
        }
    }
}
