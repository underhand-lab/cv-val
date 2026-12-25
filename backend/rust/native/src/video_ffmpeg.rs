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
    sync::atomic::{AtomicBool, Ordering},
};

fn invalid(error: impl std::fmt::Display) -> io::Error {
    io::Error::other(error.to_string())
}

struct CacheWriter {
    pixels: File,
    timestamps: File,
    time_base: f64,
    rotation: i32,
    count: u64,
    width: u32,
    height: u32,
    previous: Option<f64>,
    first: Option<f64>,
    fps: f64,
    duration: f64,
}

impl CacheWriter {
    fn write(
        &mut self,
        frame: &ffmpeg::frame::Video,
        scaler: &mut Option<ffmpeg::software::scaling::Context>,
    ) -> io::Result<()> {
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
        if width == 0
            || height == 0
            || width
                .checked_mul(height)
                .and_then(|size| size.checked_mul(3))
                .is_none_or(|size| size > 64 * 1024 * 1024)
        {
            return Err(invalid("Invalid video dimensions"));
        }
        if self.count > 0 && (width != self.width as usize || height != self.height as usize) {
            return Err(invalid("Video dimensions changed"));
        }
        if scaler.is_none() {
            *scaler = Some(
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
        let mut converted = ffmpeg::frame::Video::empty();
        scaler
            .as_mut()
            .unwrap()
            .run(frame, &mut converted)
            .map_err(invalid)?;
        let stride = converted.stride(0);
        let source = converted.data(0);
        let mut rgb = vec![0_u8; width * height * 3];
        for y in 0..source_height {
            for x in 0..source_width {
                let (dx, dy) = match self.rotation {
                    90 => (source_height - 1 - y, x),
                    -90 => (y, source_width - 1 - x),
                    180 | -180 => (source_width - 1 - x, source_height - 1 - y),
                    _ => (x, y),
                };
                let src = y * stride + x * 3;
                let dst = (dy * width + dx) * 3;
                rgb[dst..dst + 3].copy_from_slice(&source[src..src + 3]);
            }
        }
        if (self.count + 1)
            .checked_mul(rgb.len() as u64)
            .is_none_or(|size| size > 8 * 1024 * 1024 * 1024)
        {
            return Err(invalid(
                "Decoded video exceeds the 8 GiB desktop frame cache limit",
            ));
        }
        self.pixels.write_all(&rgb)?;
        self.timestamps.write_all(&timestamp.to_le_bytes())?;
        self.width = width as u32;
        self.height = height as u32;
        if self.first.is_none() {
            self.first = Some(timestamp);
        }
        self.previous = Some(timestamp);
        self.count += 1;
        Ok(())
    }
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
    let mut scaler = None;
    let mut cache = CacheWriter {
        pixels: File::create(output)?,
        timestamps: File::create(format!("{}.pts", output.display()))?,
        time_base: f64::from(time_base.numerator()) / f64::from(time_base.denominator()),
        rotation,
        count: 0,
        width: 0,
        height: 0,
        previous: None,
        first: None,
        fps,
        duration,
    };
    let mut receive = |decoder: &mut ffmpeg::decoder::Video| -> io::Result<bool> {
        let mut frame = ffmpeg::frame::Video::empty();
        loop {
            match decoder.receive_frame(&mut frame) {
                Ok(()) => {
                    if cancelled.load(Ordering::Acquire) {
                        return Err(io::Error::new(
                            io::ErrorKind::Interrupted,
                            "Processing cancelled",
                        ));
                    }
                    if max_bytes.is_some_and(|max| {
                        let bytes = u64::from(frame.width())
                            .saturating_mul(u64::from(frame.height()))
                            .saturating_mul(3)
                            .saturating_add(8);
                        (cache.count + 1).saturating_mul(bytes) > max
                    }) {
                        return Err(invalid("Decoded video exceeds frame cache limit"));
                    }
                    cache.write(&frame, &mut scaler)?;
                    on_frame(&DecodedVideo {
                        width: cache.width,
                        height: cache.height,
                        frame_count: cache.count,
                        fps: cache.fps,
                        duration: cache.duration,
                    });
                    if limit.is_some_and(|limit| cache.count >= limit) {
                        return Ok(true);
                    }
                }
                Err(ffmpeg::Error::Eof)
                | Err(ffmpeg::Error::Other {
                    errno: ffmpeg::error::EAGAIN,
                }) => return Ok(false),
                Err(error) => return Err(invalid(error)),
            }
        }
    };
    let mut complete = false;
    loop {
        if cancelled.load(Ordering::Acquire) {
            return Err(io::Error::new(
                io::ErrorKind::Interrupted,
                "Processing cancelled",
            ));
        }
        let mut packet = ffmpeg::Packet::empty();
        match packet.read(&mut input) {
            Ok(()) => {}
            Err(ffmpeg::Error::Eof) => break,
            Err(error) => return Err(invalid(error)),
        }
        if packet.stream() != index {
            continue;
        }
        decoder.send_packet(&packet).map_err(invalid)?;
        if receive(&mut decoder)? {
            complete = true;
            break;
        }
    }
    if !complete {
        decoder.send_eof().map_err(invalid)?;
        receive(&mut decoder)?;
    }
    if cache.count == 0 {
        return Err(invalid("Video contains no frames"));
    }
    let ending = format!("{}.ending", output.display());
    fs::write(&ending, b"{}")?;
    fs::rename(ending, format!("{}.end", output.display()))?;
    let duration = if cache.duration > 0.0 {
        cache.duration
    } else {
        (cache.previous.unwrap() - cache.first.unwrap()) / 1000.0 + 1.0 / cache.fps
    };
    Ok(DecodedVideo {
        width: cache.width,
        height: cache.height,
        frame_count: cache.count,
        fps: cache.fps,
        duration,
    })
}
