use crate::{
    contract::{Observation, PipelineResult, ResultFrame, TargetSchema},
    frame_cache::{CacheEvent, FrameSource},
    generic_stage::{Data, Stage},
    package::VerifiedPackage,
};
use jsonschema::{Draft, JSONSchema};
use std::{
    collections::{BTreeMap, HashMap},
    path::Path,
    sync::atomic::{AtomicBool, Ordering},
};

pub struct GenericPipeline {
    stages: Vec<Stage>,
    id: String,
    version: String,
    outputs: BTreeMap<String, String>,
    targets: BTreeMap<String, TargetSchema>,
    validators: BTreeMap<String, JSONSchema>,
}
impl GenericPipeline {
    pub fn open(root: &Path, package: VerifiedPackage) -> Result<Self, String> {
        let mut stages = Vec::new();
        for stage in &package.manifest.stages {
            stages.push(Stage::open(root, &package, stage)?);
        }
        let mut targets = BTreeMap::new();
        let mut validators = BTreeMap::new();
        for (id, declaration) in &package.manifest.targets {
            let (hash, definition) = &package.schemas[id];
            validators.insert(
                id.clone(),
                JSONSchema::options()
                    .with_draft(Draft::Draft7)
                    .compile(definition)
                    .map_err(|e| e.to_string())?,
            );
            targets.insert(
                id.clone(),
                TargetSchema {
                    id: declaration.schema_id.clone(),
                    label: Some(declaration.label.clone()),
                    sha256: hash.clone(),
                    definition: definition.clone(),
                },
            );
        }
        Ok(Self {
            stages,
            id: package.manifest.id,
            version: package.manifest.version,
            outputs: package.manifest.outputs,
            targets,
            validators,
        })
    }
    pub fn suits(&self) -> bool {
        self.stages.iter().all(Stage::suits)
    }
    pub fn reset(&mut self) -> Result<(), String> {
        for stage in &mut self.stages {
            stage.reset()?;
        }
        Ok(())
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
            package_id: self.id.clone(),
            package_version: self.version.clone(),
            targets: self.targets.clone(),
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
            let time = ((frame.timestamp_ms - first) * 1000.0).round();
            if !time.is_finite()
                || !(0.0..=9_007_199_254_740_991.0).contains(&time)
                || frame.index != result.frames.len() as u64
                || result
                    .frames
                    .last()
                    .is_some_and(|previous| time < previous.timestamp_us as f64)
            {
                return Err("Invalid presentation frame timing".into());
            }
            let inference_ms = (time / 1000.0).round().max(previous_ms + 1.0);
            let mut values = HashMap::from([
                ("$input.frame".into(), Data::Frame),
                ("$input.timestamp_us".into(), Data::Time(time as u64)),
            ]);
            for stage in &mut self.stages {
                stage.run(&mut values, &frame, width, height, inference_ms)?;
            }
            if cancelled.load(Ordering::Acquire) {
                return Err("Processing cancelled".into());
            }
            let mut targets = BTreeMap::new();
            for (id, source) in &self.outputs {
                let value = match values.get(source) {
                    Some(Data::Result(value)) => value.clone(),
                    _ => return Err("Missing target result".into()),
                };
                let observation: Observation =
                    serde_json::from_value(value).map_err(|e| e.to_string())?;
                match observation.status.as_str() {
                    "detected"
                        if !observation.items.is_empty()
                            && observation
                                .items
                                .iter()
                                .all(|item| self.validators[id].is_valid(item)) => {}
                    "not_detected" | "unprocessed" if observation.items.is_empty() => {}
                    _ => return Err("Result does not match target schema".into()),
                }
                targets.insert(id.clone(), observation);
            }
            let record = ResultFrame {
                frame_index: frame.index,
                timestamp_us: time as u64,
                targets,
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
            previous_ms = inference_ms;
            progress(frame.index + 1);
        }
        if result.frames.is_empty() {
            return Err("Video contains no frames".into());
        }
        Ok(result)
    }
}
