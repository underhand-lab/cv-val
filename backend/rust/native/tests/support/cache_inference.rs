use crate::frame_inference::infer_square;
use cvval_native::frame_cache::{CacheEvent, FrameCache};
use cvval_native::onnx::{OnnxSession, TensorOutput};
use std::collections::BTreeMap;
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};

pub struct SquareInput<'a> {
    pub width: u32,
    pub height: u32,
    pub target_width: u32,
    pub target_height: u32,
    pub input_name: &'a str,
    pub centered: bool,
}

pub struct FrameOutput {
    pub index: u64,
    pub timestamp_ms: f64,
    pub tensors: BTreeMap<String, TensorOutput>,
}

/// Processes published frames in order. The callback can stop processing with an error.
pub fn infer_cache(
    cache: &mut FrameCache,
    end_marker: &Path,
    cancelled: &AtomicBool,
    session: &mut OnnxSession,
    input: &SquareInput<'_>,
    mut on_frame: impl FnMut(FrameOutput) -> Result<(), String>,
) -> Result<(), String> {
    loop {
        match cache
            .wait_next(end_marker, cancelled)
            .map_err(|error| error.to_string())?
        {
            CacheEvent::End => return Ok(()),
            CacheEvent::Frame(frame) => {
                let tensors = infer_square(
                    session,
                    &frame,
                    input.width,
                    input.height,
                    input.target_width,
                    input.target_height,
                    input.input_name,
                    input.centered,
                )?;
                if cancelled.load(Ordering::Acquire) {
                    return Err("Processing cancelled".into());
                }
                on_frame(FrameOutput {
                    index: frame.index,
                    timestamp_ms: frame.timestamp_ms,
                    tensors,
                })?;
            }
        }
    }
}
