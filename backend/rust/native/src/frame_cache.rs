use crate::frame_stream::FrameStream;
use std::fs::File;
use std::io::{self, Read, Seek, SeekFrom};
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::thread;
use std::time::Duration;

#[derive(serde::Deserialize)]
struct CacheEnd {
    error: Option<String>,
}

pub enum CacheEvent {
    Frame(Frame),
    End,
}

pub struct Frame {
    pub index: u64,
    pub timestamp_ms: f64,
    pub pixels: Vec<u8>,
}

/// Frames read once in order, from the disk cache or straight from a decoder.
pub trait FrameSource {
    /// `end_marker` only applies to a cache that is still being written.
    fn wait_next(&mut self, end_marker: &Path, cancelled: &AtomicBool) -> io::Result<CacheEvent>;
}

impl FrameSource for FrameCache {
    fn wait_next(&mut self, end_marker: &Path, cancelled: &AtomicBool) -> io::Result<CacheEvent> {
        FrameCache::wait_next(self, end_marker, cancelled)
    }
}

impl FrameSource for FrameStream {
    fn wait_next(&mut self, _: &Path, cancelled: &AtomicBool) -> io::Result<CacheEvent> {
        Ok(match self.next(cancelled)? {
            Some(frame) => CacheEvent::Frame(frame),
            None => CacheEvent::End,
        })
    }
}

pub struct FrameCache {
    pixels: File,
    timestamps: File,
    frame_bytes: usize,
    next_index: u64,
    end_index: Option<u64>,
    previous_timestamp: Option<f64>,
}

impl FrameCache {
    pub fn new(pixels: File, timestamps: File, width: u32, height: u32) -> io::Result<Self> {
        let frame_bytes = (width as usize)
            .checked_mul(height as usize)
            .and_then(|size| size.checked_mul(3))
            .filter(|size| *size > 0 && *size <= 64 * 1024 * 1024)
            .ok_or_else(|| {
                io::Error::new(io::ErrorKind::InvalidInput, "Invalid frame dimensions")
            })?;
        Ok(Self {
            pixels,
            timestamps,
            frame_bytes,
            next_index: 0,
            end_index: None,
            previous_timestamp: None,
        })
    }

    pub fn with_end_index(mut self, end_index: u64) -> Self {
        self.end_index = Some(end_index);
        self
    }

    /// Waits for the next frame, cancellation, or the writer's atomic end marker.
    pub fn wait_next(
        &mut self,
        end_marker: &Path,
        cancelled: &AtomicBool,
    ) -> io::Result<CacheEvent> {
        loop {
            if cancelled.load(Ordering::Acquire) {
                return Err(io::Error::new(
                    io::ErrorKind::Interrupted,
                    "Processing cancelled",
                ));
            }
            if self.end_index == Some(self.next_index) {
                return Ok(CacheEvent::End);
            }
            if let Some(frame) = self.next_ready()? {
                return Ok(CacheEvent::Frame(frame));
            }
            if self.end_index.is_some() {
                return Err(io::Error::new(
                    io::ErrorKind::UnexpectedEof,
                    "Incomplete frame cache",
                ));
            }
            match std::fs::read_to_string(end_marker) {
                Ok(marker) => {
                    // The final timestamp can become visible between the first check and the marker.
                    if let Some(frame) = self.next_ready()? {
                        return Ok(CacheEvent::Frame(frame));
                    }
                    let end: CacheEnd = serde_json::from_str(&marker)
                        .map_err(|error| io::Error::new(io::ErrorKind::InvalidData, error))?;
                    if let Some(error) = end.error {
                        return Err(io::Error::other(error));
                    }
                    return Ok(CacheEvent::End);
                }
                Err(error) if error.kind() == io::ErrorKind::NotFound => {}
                Err(error) => return Err(error),
            }
            thread::sleep(Duration::from_millis(20));
        }
    }

    /// Returns None while the next timestamp has not yet been published.
    pub fn next_ready(&mut self) -> io::Result<Option<Frame>> {
        let index = self.next_index;
        let timestamp_offset = index.checked_mul(8).ok_or_else(|| {
            io::Error::new(io::ErrorKind::InvalidData, "Timestamp offset overflow")
        })?;
        if self.timestamps.metadata()?.len() < timestamp_offset + 8 {
            return Ok(None);
        }

        let pixel_offset = index
            .checked_mul(self.frame_bytes as u64)
            .ok_or_else(|| io::Error::new(io::ErrorKind::InvalidData, "Frame offset overflow"))?;
        let mut timestamp_bytes = [0; 8];
        self.timestamps.seek(SeekFrom::Start(timestamp_offset))?;
        self.timestamps.read_exact(&mut timestamp_bytes)?;
        let timestamp_ms = f64::from_le_bytes(timestamp_bytes);
        if !timestamp_ms.is_finite()
            || self
                .previous_timestamp
                .is_some_and(|previous| timestamp_ms < previous)
        {
            return Err(io::Error::new(
                io::ErrorKind::InvalidData,
                "Invalid presentation timestamp",
            ));
        }

        let mut pixels = vec![0; self.frame_bytes];
        self.pixels.seek(SeekFrom::Start(pixel_offset))?;
        self.pixels.read_exact(&mut pixels)?;
        self.next_index += 1;
        self.previous_timestamp = Some(timestamp_ms);
        Ok(Some(Frame {
            index,
            timestamp_ms,
            pixels,
        }))
    }
}
