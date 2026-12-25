use crate::contract::TargetSchema;
use crate::{
    assets::{read_model, read_verified_asset},
    binary_stage::{decode_tensor, encode_frame, BinaryStage},
    frame_cache::{CacheEvent, FrameSource},
    mapper::Mapper,
    onnx::OnnxSession,
    package::{open_package, VerifiedPackage},
};
use jsonschema::{Draft, JSONSchema};
use serde_json::Value;
use std::{
    collections::BTreeMap,
    path::Path,
    sync::atomic::{AtomicBool, Ordering},
};

pub struct OnnxPipeline {
    session: OnnxSession,
    mapper: Mapper,
    mapper_bytes: Vec<u8>,
    input_name: String,
    output_name: String,
    prepare: Preparation,
    schema: JSONSchema,
    pub(crate) package_id: String,
    pub(crate) package_version: String,
    pub(crate) target_schema: TargetSchema,
    pub(crate) target: String,
}

enum Preparation {
    Wasm {
        stage: BinaryStage,
        bytes: Vec<u8>,
        tensor_index: usize,
        transform_index: usize,
    },
}

fn text<'a>(value: &'a Value, field: &str) -> Result<&'a str, String> {
    value
        .get(field)
        .and_then(Value::as_str)
        .ok_or_else(|| format!("Missing {field}"))
}

fn port<'a>(stage: &'a Value, group: &str, name: &str, field: &str) -> Result<&'a str, String> {
    text(
        stage
            .get(group)
            .and_then(|v| v.get(name))
            .ok_or("Missing port")?,
        field,
    )
}

impl OnnxPipeline {
    pub fn open(root: &Path) -> Result<Self, String> {
        let package = open_package(root, &BTreeMap::new()).map_err(|e| e.to_string())?;
        Self::open_verified(root, package)
    }

    pub(crate) fn open_verified(root: &Path, package: VerifiedPackage) -> Result<Self, String> {
        let stages = &package.manifest.stages;
        if stages.len() != 3 || package.manifest.targets.len() != 1 {
            return Err("Unsupported pipeline topology".into());
        }
        let (prepare, onnx, mapper) = (&stages[0], &stages[1], &stages[2]);
        if text(prepare, "type")? != "wasm"
            || text(onnx, "type")? != "onnx"
            || text(mapper, "type")? != "wasm"
        {
            return Err("Unsupported pipeline stages".into());
        }
        let prepare_id = text(prepare, "id")?;
        let onnx_id = text(onnx, "id")?;
        let mapper_id = text(mapper, "id")?;
        let inputs = onnx
            .get("inputs")
            .and_then(Value::as_object)
            .filter(|v| v.len() == 1)
            .ok_or("Unsupported ONNX inputs")?;
        let outputs = onnx
            .get("outputs")
            .and_then(Value::as_object)
            .filter(|v| !v.is_empty())
            .ok_or("Unsupported ONNX outputs")?;
        let input_name = inputs.keys().next().unwrap().clone();
        let output_name = port(mapper, "inputs", "detections", "from")?
            .strip_prefix(&format!("${onnx_id}."))
            .filter(|name| outputs.contains_key(*name))
            .ok_or("Unsupported mapper input")?
            .to_owned();
        let (target, output) = package.manifest.outputs.iter().next().unwrap();
        if port(prepare, "inputs", "frame", "from")? != "$input.frame"
            || port(onnx, "inputs", &input_name, "from")? != format!("${prepare_id}.tensor")
            || port(mapper, "inputs", "detections", "from")? != format!("${onnx_id}.{output_name}")
            || port(mapper, "inputs", "transform", "from")? != format!("${prepare_id}.transform")
            || output != &format!("${mapper_id}.result")
            || mapper
                .get("inputs")
                .and_then(Value::as_object)
                .map(|v| v.len())
                != Some(2)
        {
            return Err("Unsupported pipeline connections".into());
        }
        let asset = |name: &str| {
            package
                .manifest
                .files
                .iter()
                .find(|file| file.path == name)
                .ok_or_else(|| format!("Missing asset: {name}"))
        };
        let preparation_outputs = prepare
            .get("outputs")
            .and_then(Value::as_object)
            .filter(|outputs| outputs.len() == 2)
            .ok_or("Invalid preprocessing outputs")?;
        if preparation_outputs.get("tensor").and_then(Value::as_str) != Some("tensor")
            || preparation_outputs.get("transform").and_then(Value::as_str) != Some("transform")
        {
            return Err("Invalid preprocessing output types".into());
        }
        let tensor_index = preparation_outputs
            .keys()
            .position(|key| key == "tensor")
            .unwrap();
        let transform_index = preparation_outputs
            .keys()
            .position(|key| key == "transform")
            .unwrap();
        let bytes = read_verified_asset(root, asset(text(prepare, "module")?)?)
            .map_err(|e| e.to_string())?;
        let preparation = Preparation::Wasm {
            stage: BinaryStage::new(&bytes)?,
            bytes,
            tensor_index,
            transform_index,
        };
        let mut model_paths = vec![text(onnx, "model")?];
        if let Some(parts) = onnx.get("modelParts") {
            for part in parts.as_array().ok_or("Invalid model parts")? {
                model_paths.push(part.as_str().ok_or("Invalid model part")?);
            }
        }
        let session = OnnxSession::open(
            &read_model(root, &package.manifest, &model_paths).map_err(|e| e.to_string())?,
        )?;
        let actual_outputs = session.outputs();
        if session.inputs() != [input_name.clone()]
            || actual_outputs.len() != outputs.len()
            || !actual_outputs.iter().all(|name| outputs.contains_key(name))
        {
            return Err("ONNX ports do not match manifest".into());
        }
        let mapper_bytes = read_verified_asset(root, asset(text(mapper, "module")?)?)
            .map_err(|e| e.to_string())?;
        let mapper = Mapper::new(&mapper_bytes)?;
        let schema = JSONSchema::options()
            .with_draft(Draft::Draft7)
            .compile(&package.schemas[target].1)
            .map_err(|e| e.to_string())?;
        let target_schema = TargetSchema {
            id: package.manifest.targets[target].schema_id.clone(),
            label: Some(package.manifest.targets[target].label.clone()),
            sha256: package.schemas[target].0.clone(),
            definition: package.schemas[target].1.clone(),
        };
        Ok(Self {
            session,
            mapper,
            mapper_bytes,
            input_name,
            output_name,
            target: target.clone(),
            prepare: preparation,
            schema,
            package_id: package.manifest.id.clone(),
            package_version: package.manifest.version.clone(),
            target_schema,
        })
    }

    pub(crate) fn reset_mapper(&mut self) -> Result<(), String> {
        self.mapper = Mapper::new(&self.mapper_bytes)?;
        let Preparation::Wasm { stage, bytes, .. } = &mut self.prepare;
        *stage = BinaryStage::new(bytes)?;
        Ok(())
    }

    pub fn run_cache(
        &mut self,
        cache: &mut dyn FrameSource,
        end: &Path,
        cancelled: &AtomicBool,
        frame_width: u32,
        frame_height: u32,
        mut on_frame: impl FnMut(u64, f64, &str, Value) -> Result<(), String>,
    ) -> Result<(), String> {
        loop {
            let frame = match cache
                .wait_next(end, cancelled)
                .map_err(|error| error.to_string())?
            {
                CacheEvent::End => return Ok(()),
                CacheEvent::Frame(frame) => frame,
            };
            let (shape, data, transform) = match &mut self.prepare {
                Preparation::Wasm {
                    stage,
                    tensor_index,
                    transform_index,
                    ..
                } => {
                    let outputs =
                        stage.run(vec![encode_frame(&frame, frame_width, frame_height)?], 2)?;
                    let tensor = decode_tensor(&outputs[*tensor_index])?;
                    let transform = outputs[*transform_index].clone();
                    if transform.len() % 4 != 0 {
                        return Err("Invalid transform output".into());
                    }
                    (tensor.shape, tensor.data, transform)
                }
            };
            if cancelled.load(Ordering::Acquire) {
                return Err("Processing cancelled".into());
            }
            let tensors = self.session.run(&self.input_name, &shape, &data)?;
            if cancelled.load(Ordering::Acquire) {
                return Err("Processing cancelled".into());
            }
            let output = tensors
                .get(&self.output_name)
                .ok_or("Missing ONNX output")?;
            let tensor = output
                .values
                .iter()
                .flat_map(|value| value.to_le_bytes())
                .collect();
            let result = self.mapper.run(vec![tensor, transform])?;
            let items = result
                .get("items")
                .and_then(Value::as_array)
                .ok_or("Invalid mapper items")?;
            match result.get("status").and_then(Value::as_str) {
                Some("detected")
                    if !items.is_empty() && items.iter().all(|item| self.schema.is_valid(item)) => {
                }
                Some("not_detected" | "unprocessed") if items.is_empty() => {}
                _ => return Err("Mapper result does not match target schema".into()),
            }
            on_frame(frame.index, frame.timestamp_ms, &self.target, result)?;
        }
    }
}
