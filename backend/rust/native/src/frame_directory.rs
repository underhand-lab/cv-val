use crate::video_ffmpeg::{decode_to_cache_bounded, DecodedVideo};
use sha2::{Digest, Sha256};
use std::{
    fs::{self, File},
    io::{self, Read},
    path::{Path, PathBuf},
    sync::atomic::{AtomicBool, Ordering},
    thread,
    time::{Duration, Instant},
};

mod lock;
mod manifest;

use lock::lock;
pub use manifest::{read, Manifest, PROFILE};

pub fn suffix(path: &Path, ending: &str) -> PathBuf {
    let mut name = path.as_os_str().to_os_string();
    name.push(ending);
    name.into()
}

pub fn nonce() -> io::Result<String> {
    let mut bytes = [0_u8; 16];
    getrandom::getrandom(&mut bytes).map_err(invalid)?;
    Ok(format!("{:032x}", u128::from_ne_bytes(bytes)))
}

fn invalid(error: impl ToString) -> io::Error {
    io::Error::other(error.to_string())
}

fn check_cancel(cancelled: &AtomicBool) -> io::Result<()> {
    if cancelled.load(Ordering::Acquire) {
        return Err(invalid("Processing cancelled"));
    }
    Ok(())
}

fn source_hash(path: &Path, cancelled: &AtomicBool) -> io::Result<String> {
    let mut file = File::open(path)?;
    let mut hash = Sha256::new();
    let mut buffer = vec![0; 256 * 1024];
    loop {
        check_cancel(cancelled)?;
        let size = file.read(&mut buffer)?;
        if size == 0 {
            return Ok(format!("{:x}", hash.finalize()));
        }
        hash.update(&buffer[..size]);
    }
}

struct Staging(PathBuf);
impl Drop for Staging {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

pub fn wait_for_directory(directory: &Path, cancelled: &AtomicBool) -> io::Result<Manifest> {
    let lock_path = suffix(directory, ".lock");
    let deadline = Instant::now() + Duration::from_secs(60);
    loop {
        check_cancel(cancelled)?;
        if fs::symlink_metadata(directory).is_ok() {
            return read(directory, cancelled);
        }
        let mut available = if lock_path.exists() {
            lock(&lock_path)?
        } else {
            None
        };
        if let Some(lock) = &mut available {
            lock.reap(directory)?;
        }
        if !lock_path.exists() || available.is_some() {
            if directory.is_dir() {
                return read(directory, cancelled);
            }
            return Err(invalid(
                "FRAME_DIRECTORY_WRITE_FAILED|Frame writer did not publish a completed directory",
            ));
        }
        if Instant::now() >= deadline {
            return Err(invalid(
                "FRAME_DIRECTORY_TIMEOUT|Timed out waiting for frame directory",
            ));
        }
        thread::sleep(Duration::from_millis(100));
    }
}

pub fn ensure(
    input: &Path,
    directory: &Path,
    reuse: bool,
    max_bytes: Option<u64>,
    expected_hash: Option<&str>,
    cancelled: &AtomicBool,
    mut progress: impl FnMut(&Path, &DecodedVideo),
) -> io::Result<Manifest> {
    let hash = source_hash(input, cancelled)?;
    if expected_hash.is_some_and(|expected| expected != hash) {
        return Err(invalid("Video changed before cache creation"));
    }
    let lock_path = suffix(directory, ".lock");
    let conflict = || {
        invalid(format!(
            "FRAME_DIRECTORY_CONFLICT|Choose another --frames-dir: {}",
            directory.display()
        ))
    };
    let existing = || match fs::symlink_metadata(directory) {
        Ok(_) if reuse => {
            let m = read(directory, cancelled).map_err(|e| {
                if cancelled.load(Ordering::Acquire) {
                    e
                } else {
                    conflict()
                }
            })?;
            if m.source_sha256 != hash || m.decoder_profile != PROFILE {
                return Err(conflict());
            }
            Ok(Some(m))
        }
        Ok(_) => Err(conflict()),
        Err(e) if e.kind() == io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(e),
    };
    if let Some(m) = existing()? {
        return Ok(m);
    }
    if let Some(parent) = directory.parent() {
        fs::create_dir_all(parent)?;
    }
    let deadline = Instant::now() + Duration::from_secs(60);
    let mut waited = false;
    let mut output_lock = loop {
        check_cancel(cancelled)?;
        if let Some(m) = existing()? {
            return Ok(m);
        }
        if let Some(mut lock) = lock(&lock_path)? {
            lock.reap(directory)?;
            if let Some(m) = existing()? {
                return Ok(m);
            }
            if waited {
                return Err(invalid("FRAME_DIRECTORY_WRITE_FAILED|Frame writer did not publish a completed directory"));
            }
            break lock;
        }
        if !reuse {
            return Err(conflict());
        }
        if Instant::now() >= deadline {
            return Err(invalid(
                "FRAME_DIRECTORY_TIMEOUT|Timed out waiting for frame directory",
            ));
        }
        waited = true;
        thread::sleep(Duration::from_millis(100));
    };
    let temporary = output_lock.staging(directory, &nonce()?)?;
    fs::create_dir(&temporary)?;
    let staging = Staging(temporary);
    let rgb = staging.0.join("frames.rgb");
    let video = decode_to_cache_bounded(input, &rgb, None, max_bytes, cancelled, |video| {
        progress(&rgb, video)
    })
    .map_err(|e| {
        if cancelled.load(Ordering::Acquire) {
            invalid("Processing cancelled")
        } else {
            invalid(format!("VIDEO_DECODE_ERROR|{e}"))
        }
    })?;
    fs::remove_file(suffix(&rgb, ".end"))?;
    if source_hash(input, cancelled)? != hash {
        return Err(invalid("Video changed during decoding"));
    }
    let m = Manifest {
        version: 1,
        state: "complete".into(),
        pixel_format: "rgb24".into(),
        timestamp_unit: "ms".into(),
        orientation: "display".into(),
        width: video.width,
        height: video.height,
        frame_count: video.frame_count,
        fps: video.fps,
        duration_seconds: video.duration,
        source_sha256: hash,
        decoder_profile: PROFILE.into(),
        video_backend: "ffmpeg".into(),
        decoding_device: "cpu".into(),
        decoding_output: "rgb24-cache".into(),
    };
    serde_json::to_writer(File::create(staging.0.join("manifest.json"))?, &m).map_err(invalid)?;
    check_cancel(cancelled)?;
    if fs::symlink_metadata(directory).is_ok() {
        return Err(conflict());
    }
    fs::rename(&staging.0, directory)?;
    Ok(m)
}
