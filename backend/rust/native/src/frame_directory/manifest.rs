use super::{check_cancel, invalid};
use serde::{Deserialize, Serialize};
use std::{
    fs::{self, File},
    io::{self, BufReader, Read},
    path::Path,
    sync::atomic::AtomicBool,
};

pub const PROFILE: &str = concat!(
    "cvval-ffmpeg-rgb24-v1:",
    env!("CARGO_PKG_VERSION"),
    ":ffmpeg-next-9.1.0"
);

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Manifest {
    pub(super) version: u32,
    pub(super) state: String,
    pub(super) pixel_format: String,
    pub(super) timestamp_unit: String,
    pub(super) orientation: String,
    pub width: u32,
    pub height: u32,
    pub frame_count: u64,
    pub fps: f64,
    pub duration_seconds: f64,
    pub source_sha256: String,
    pub decoder_profile: String,
    pub(super) video_backend: String,
    pub(super) decoding_device: String,
    pub(super) decoding_output: String,
}

fn regular(path: &Path) -> io::Result<u64> {
    let metadata = fs::symlink_metadata(path)?;
    if !metadata.is_file() {
        return Err(invalid("Expected a regular cache file"));
    }
    Ok(metadata.len())
}

pub fn read(directory: &Path, cancelled: &AtomicBool) -> io::Result<Manifest> {
    if !fs::symlink_metadata(directory)?.is_dir() {
        return Err(invalid("Expected a frame directory"));
    }
    let manifest = directory.join("manifest.json");
    if regular(&manifest)? > 64 * 1024 {
        return Err(invalid("Frame manifest is too large"));
    }
    let m: Manifest = serde_json::from_reader(File::open(manifest)?).map_err(invalid)?;
    let frame_bytes = u64::from(m.width)
        .checked_mul(u64::from(m.height))
        .and_then(|n| n.checked_mul(3));
    let pixels = directory.join("frames.rgb");
    let pts = directory.join("frames.rgb.pts");
    if m.version != 1
        || m.state != "complete"
        || m.pixel_format != "rgb24"
        || m.timestamp_unit != "ms"
        || m.orientation != "display"
        || m.frame_count == 0
        || !frame_bytes.is_some_and(|n| (1..=64 * 1024 * 1024).contains(&n))
        || !m.fps.is_finite()
        || m.fps <= 0.0
        || !m.duration_seconds.is_finite()
        || m.duration_seconds < 0.0
        || m.source_sha256.len() != 64
        || !m
            .source_sha256
            .bytes()
            .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
        || m.decoder_profile.is_empty()
        || !matches!(
            m.video_backend.as_str(),
            "ffmpeg" | "mediabunny" | "wasm" | "webcodecs"
        )
        || !matches!(m.decoding_device.as_str(), "cpu" | "unknown")
        || m.decoding_output != "rgb24-cache"
        || frame_bytes.and_then(|n| n.checked_mul(m.frame_count)) != Some(regular(&pixels)?)
        || m.frame_count.checked_mul(8) != Some(regular(&pts)?)
    {
        return Err(invalid("Invalid frame manifest or RGB/PTS file length"));
    }
    let mut times = BufReader::new(File::open(pts)?);
    let mut previous = f64::NEG_INFINITY;
    for index in 0..m.frame_count {
        if index % 8192 == 0 {
            check_cancel(cancelled)?;
        }
        let mut bytes = [0; 8];
        times.read_exact(&mut bytes)?;
        let value = f64::from_le_bytes(bytes);
        if !value.is_finite() || value < previous {
            return Err(invalid("Invalid frame timestamps"));
        }
        previous = value;
    }
    Ok(m)
}
