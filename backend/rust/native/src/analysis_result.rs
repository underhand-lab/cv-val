use crate::{
    contract::{Observation, PipelineResult, ResultFrame},
    frame_cache::FrameSource,
    onnx_pipeline::OnnxPipeline,
};
use std::{collections::BTreeMap, path::Path, sync::atomic::AtomicBool};

impl OnnxPipeline {
    pub fn analyze_cache(
        &mut self,
        cache: &mut dyn FrameSource,
        end: &Path,
        cancelled: &AtomicBool,
        width: u32,
        height: u32,
        mut on_progress: impl FnMut(u64),
    ) -> Result<PipelineResult, String> {
        let mut result = PipelineResult {
            schema_version: 1,
            package_id: self.package_id.clone(),
            package_version: self.package_version.clone(),
            targets: BTreeMap::from([(self.target.clone(), self.target_schema.clone())]),
            frames: Vec::new(),
        };
        let mut origin = None;
        let mut result_bytes = 0_usize;
        on_progress(0);
        self.run_cache(
            cache,
            end,
            cancelled,
            width,
            height,
            |index, timestamp, target, value| {
                let first = *origin.get_or_insert(timestamp);
                let micros = ((timestamp - first) * 1000.0).round();
                if !micros.is_finite()
                    || !(0.0..=9_007_199_254_740_991.0).contains(&micros)
                    || index != result.frames.len() as u64
                    || result
                        .frames
                        .last()
                        .is_some_and(|frame| micros < frame.timestamp_us as f64)
                {
                    return Err("Invalid presentation frame timing".into());
                }
                let observation: Observation =
                    serde_json::from_value(value).map_err(|error| error.to_string())?;
                let frame = ResultFrame {
                    frame_index: index,
                    timestamp_us: micros as u64,
                    targets: BTreeMap::from([(target.to_owned(), observation)]),
                    extra: BTreeMap::new(),
                };
                result_bytes = result_bytes
                    .checked_add(
                        serde_json::to_vec(&frame)
                            .map_err(|error| error.to_string())?
                            .len(),
                    )
                    .filter(|size| *size <= 128 * 1024 * 1024)
                    .ok_or("Pipeline result exceeds size limit")?;
                result.frames.push(frame);
                on_progress(index + 1);
                Ok(())
            },
        )?;
        if result.frames.is_empty() {
            return Err("Video contains no frames".into());
        }
        Ok(result)
    }
}
