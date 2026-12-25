use crate::{
    rgb_decoder::{decode_rgb, CACHE_LIMIT_ERROR},
    video_source::{invalid, VideoSource},
};
use std::{
    fs::{self, File},
    io::{self, Write},
    path::Path,
    sync::atomic::AtomicBool,
};

#[derive(Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DecodedVideo {
    pub width: u32,
    pub height: u32,
    pub frame_count: u64,
    pub fps: f64,
    pub duration: f64,
}

/// Largest frame cache of one video. Tests lower it to avoid writing gigabytes.
pub fn cache_limit() -> u64 {
    std::env::var("CVVAL_FRAME_CACHE_LIMIT")
        .ok()
        .and_then(|value| value.parse().ok())
        .unwrap_or(8 * 1024 * 1024 * 1024)
}

pub fn is_cache_limit_error(message: &str) -> bool {
    message.ends_with(CACHE_LIMIT_ERROR)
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
    let source = VideoSource::open(video)?;
    let mut pixels = File::create(output)?;
    let mut timestamps = File::create(format!("{}.pts", output.display()))?;
    let mut video = DecodedVideo {
        width: 0,
        height: 0,
        frame_count: 0,
        fps: source.fps,
        duration: source.duration,
    };
    let (mut first, mut last) = (0.0, 0.0);
    let max_bytes = max_bytes.map_or(cache_limit(), |max| max.min(cache_limit()));
    decode_rgb(
        source,
        limit,
        Some(max_bytes),
        cancelled,
        |frame, recycle| {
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
            Ok(true)
        },
    )?;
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
