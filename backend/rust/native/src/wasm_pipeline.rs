use crate::{
    contract::{Observation, PipelineResult, ResultFrame, TargetSchema},
    frame_cache::{CacheEvent, FrameSource},
    package::VerifiedPackage,
    wasm_backend::WasmBackend,
    wasm_package::open_backend,
};
use jsonschema::{Draft, JSONSchema};
use std::{
    collections::BTreeMap,
    path::Path,
    sync::atomic::{AtomicBool, Ordering},
};

pub struct WasmPipeline {
    backend: WasmBackend,
    package_id: String,
    package_version: String,
    target: String,
    target_schema: TargetSchema,
    validator: JSONSchema,
}

impl WasmPipeline {
    pub fn open(root: &Path, package: VerifiedPackage) -> Result<Self, String> {
        if package.manifest.stages.len() != 1 || package.manifest.targets.len() != 1 {
            return Err("Unsupported Wasm pipeline topology".into());
        }
        let stage = &package.manifest.stages[0];
        if stage.get("type").and_then(|v| v.as_str()) != Some("wasm-backend") {
            return Err("Unsupported Wasm stage".into());
        }
        let path = stage
            .get("package")
            .and_then(|v| v.as_str())
            .ok_or("Missing Wasm package")?;
        let (target, declaration) = package.manifest.targets.iter().next().unwrap();
        let (hash, definition) = &package.schemas[target];
        let validator = JSONSchema::options()
            .with_draft(Draft::Draft7)
            .compile(definition)
            .map_err(|e| e.to_string())?;
        let target_schema = TargetSchema {
            id: declaration.schema_id.clone(),
            label: Some(declaration.label.clone()),
            sha256: hash.clone(),
            definition: definition.clone(),
        };
        let target = target.clone();
        let backend = open_backend(root, &package, path)?;
        Ok(Self {
            backend,
            package_id: package.manifest.id,
            package_version: package.manifest.version,
            target,
            target_schema,
            validator,
        })
    }

    pub fn suits(&self) -> bool {
        self.backend.suits()
    }

    pub fn reset(&mut self) -> Result<(), String> {
        self.backend.reset()
    }

    pub fn analyze_cache(
        &mut self,
        cache: &mut dyn FrameSource,
        end: &Path,
        cancelled: &AtomicBool,
        width: u32,
        height: u32,
        mut progress: impl FnMut(u64),
    ) -> Result<PipelineResult, String> {
        let mut result = PipelineResult {
            schema_version: 1,
            package_id: self.package_id.clone(),
            package_version: self.package_version.clone(),
            targets: BTreeMap::from([(self.target.clone(), self.target_schema.clone())]),
            frames: Vec::new(),
        };
        let mut origin = None;
        let mut previous_ms = -1_f64;
        let mut result_bytes = 0_usize;
        progress(0);
        loop {
            let frame = match cache.wait_next(end, cancelled).map_err(|e| e.to_string())? {
                CacheEvent::End => break,
                CacheEvent::Frame(frame) => frame,
            };
            let first = *origin.get_or_insert(frame.timestamp_ms);
            let micros = ((frame.timestamp_ms - first) * 1000.0).round();
            if !micros.is_finite()
                || !(0.0..=9_007_199_254_740_991.0).contains(&micros)
                || frame.index != result.frames.len() as u64
                || result
                    .frames
                    .last()
                    .is_some_and(|previous| micros < previous.timestamp_us as f64)
            {
                return Err("Invalid presentation frame timing".into());
            }
            let time_ms = (micros / 1000.0).round().max(previous_ms + 1.0);
            let output = self.backend.process(&frame, width, height, time_ms)?;
            if cancelled.load(Ordering::Acquire) {
                return Err("Processing cancelled".into());
            }
            let observation: Observation =
                serde_json::from_value(output).map_err(|e| e.to_string())?;
            match observation.status.as_str() {
                "detected"
                    if !observation.items.is_empty()
                        && observation
                            .items
                            .iter()
                            .all(|item| self.validator.is_valid(item)) => {}
                "not_detected" | "unprocessed" if observation.items.is_empty() => {}
                _ => return Err("Wasm result does not match target schema".into()),
            }
            let record = ResultFrame {
                frame_index: frame.index,
                timestamp_us: micros as u64,
                targets: BTreeMap::from([(self.target.clone(), observation)]),
                extra: BTreeMap::new(),
            };
            result_bytes = result_bytes
                .checked_add(
                    serde_json::to_vec(&record)
                        .map_err(|e| e.to_string())?
                        .len(),
                )
                .filter(|size| *size <= 128 * 1024 * 1024)
                .ok_or("Pipeline result exceeds size limit")?;
            result.frames.push(record);
            previous_ms = time_ms;
            progress(frame.index + 1);
        }
        if result.frames.is_empty() {
            return Err("Video contains no frames".into());
        }
        Ok(result)
    }
}
