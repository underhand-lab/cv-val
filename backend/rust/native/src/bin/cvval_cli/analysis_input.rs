use cvval_native::{
    frame_cache::{FrameCache, FrameSource},
    frame_directory,
    frame_stream::FrameStream,
};
use std::{
    fs::File,
    path::{Path, PathBuf},
};

/// The frames to analyze and what is known about their video.
pub(super) struct AnalysisInput {
    pub frames: Box<dyn FrameSource>,
    pub end_marker: PathBuf,
    pub width: u32,
    pub height: u32,
    pub fps: Option<f64>,
    pub frame_count: Option<u64>,
}

impl AnalysisInput {
    /// Without a frame count, the end marker tells when the cache is complete.
    pub fn cache(
        file: &Path,
        (width, height): (u32, u32),
        fps: Option<f64>,
        frame_count: Option<u64>,
    ) -> Result<Self, String> {
        let open = |path: &Path| File::open(path).map_err(|error| error.to_string());
        let timestamps = open(&frame_directory::suffix(file, ".pts"))?;
        let mut frames = FrameCache::new(open(file)?, timestamps, width, height)
            .map_err(|error| error.to_string())?;
        if let Some(count) = frame_count {
            frames = frames.with_end_index(count);
        }
        Ok(Self {
            frames: Box::new(frames),
            end_marker: frame_directory::suffix(file, ".end"),
            width,
            height,
            fps,
            frame_count,
        })
    }

    /// Decodes during the analysis, for videos that are too long for the frame cache.
    pub fn video(
        path: &Path,
        limit: Option<u64>,
        frame_count: Option<u64>,
    ) -> Result<Self, String> {
        let frames = FrameStream::open(path, limit)
            .map_err(|error| format!("VIDEO_DECODE_ERROR|{error}"))?;
        Ok(Self {
            end_marker: PathBuf::new(),
            width: frames.video.width,
            height: frames.video.height,
            fps: Some(frames.video.fps),
            frame_count,
            frames: Box::new(frames),
        })
    }
}
