use crate::{
    assets::{read_model, read_verified_asset},
    binary_stage::{decode_tensor, encode_frame, BinaryStage},
    frame_cache::Frame,
    mapper::Mapper,
    onnx::{OnnxSession, TensorOutput},
    package::VerifiedPackage,
    wasm_backend::WasmBackend,
};
use serde_json::Value;
use std::{collections::HashMap, path::Path};

pub enum Data {
    Frame,
    Time(u64),
    Tensor(TensorOutput),
    Transform(Vec<u8>),
    Result(Value),
}
pub enum Engine {
    Onnx(OnnxSession),
    Binary(BinaryStage, Vec<u8>),
    Mapper(Mapper, Vec<u8>),
    Wasm(WasmBackend),
}
pub struct Stage {
    id: String,
    inputs: Vec<(String, String, String)>,
    outputs: Vec<(String, String)>,
    engine: Engine,
}

fn name<'a>(stage: &'a Value, field: &str) -> Result<&'a str, String> {
    stage
        .get(field)
        .and_then(Value::as_str)
        .ok_or_else(|| format!("Missing stage {field}"))
}
fn bytes(data: &Data, frame: &Frame, width: u32, height: u32) -> Result<Vec<u8>, String> {
    match data {
        Data::Frame => encode_frame(frame, width, height),
        Data::Time(value) => Ok(value.to_le_bytes().to_vec()),
        Data::Tensor(tensor) => Ok(tensor
            .values
            .iter()
            .flat_map(|value| value.to_le_bytes())
            .collect()),
        Data::Transform(value) => Ok(value.clone()),
        Data::Result(_) => Err("Unsupported stage input".into()),
    }
}
impl Stage {
    pub fn open(root: &Path, package: &VerifiedPackage, stage: &Value) -> Result<Self, String> {
        let id = name(stage, "id")?.to_owned();
        let inputs = stage["inputs"]
            .as_object()
            .ok_or("Missing inputs")?
            .iter()
            .map(|(key, value)| {
                Ok((
                    key.clone(),
                    name(value, "from")?.to_owned(),
                    name(value, "type")?.to_owned(),
                ))
            })
            .collect::<Result<Vec<_>, String>>()?;
        let outputs = stage["outputs"]
            .as_object()
            .ok_or("Missing outputs")?
            .iter()
            .map(|(key, value)| {
                Ok((
                    key.clone(),
                    value.as_str().ok_or("Invalid output type")?.to_owned(),
                ))
            })
            .collect::<Result<Vec<_>, String>>()?;
        let asset = |path: &str| -> Result<Vec<u8>, String> {
            let info = package
                .manifest
                .files
                .iter()
                .find(|file| file.path == path)
                .ok_or("Missing stage asset")?;
            read_verified_asset(root, info).map_err(|error| error.to_string())
        };
        let engine = match name(stage, "type")? {
            "onnx" => {
                let mut paths = vec![name(stage, "model")?];
                if let Some(parts) = stage.get("modelParts").and_then(Value::as_array) {
                    for part in parts {
                        paths.push(part.as_str().ok_or("Invalid model part")?);
                    }
                }
                let digest: Vec<_> = paths
                    .iter()
                    .filter_map(|path| package.manifest.files.iter().find(|f| f.path == *path))
                    .map(|file| file.sha256.as_str())
                    .collect();
                let session = OnnxSession::open_tuned(
                    &digest.join(" "),
                    read_model(root, &package.manifest, &paths)
                        .map_err(|error| error.to_string())?,
                )?;
                let expected_inputs = session.inputs();
                let expected_outputs = session.outputs();
                if inputs.len() != expected_inputs.len()
                    || outputs.len() != expected_outputs.len()
                    || inputs
                        .iter()
                        .any(|(key, _, kind)| kind != "tensor" || !expected_inputs.contains(key))
                    || outputs
                        .iter()
                        .any(|(key, kind)| kind != "tensor" || !expected_outputs.contains(key))
                {
                    return Err("ONNX ports do not match manifest".into());
                }
                Engine::Onnx(session)
            }
            "wasm"
                if outputs
                    .iter()
                    .all(|(_, kind)| kind == "tensor" || kind == "transform") =>
            {
                let bytes = asset(name(stage, "module")?)?;
                Engine::Binary(BinaryStage::new(&bytes)?, bytes)
            }
            "wasm" if outputs.len() == 1 && outputs[0].1 == "result" => {
                let bytes = asset(name(stage, "module")?)?;
                Engine::Mapper(Mapper::new(&bytes)?, bytes)
            }
            "wasm-backend" => Engine::Wasm(crate::wasm_package::open_backend(
                root,
                package,
                name(stage, "package")?,
            )?),
            _ => return Err("Unsupported pipeline stage".into()),
        };
        Ok(Self {
            id,
            inputs,
            outputs,
            engine,
        })
    }
    pub fn suits(&self) -> bool {
        match &self.engine {
            Engine::Onnx(session) => session.suits(),
            Engine::Wasm(backend) => backend.suits(),
            Engine::Binary(..) | Engine::Mapper(..) => true,
        }
    }
    pub fn reset(&mut self) -> Result<(), String> {
        match &mut self.engine {
            Engine::Onnx(_) => Ok(()),
            Engine::Binary(stage, bytes) => {
                *stage = BinaryStage::new(bytes)?;
                Ok(())
            }
            Engine::Mapper(stage, bytes) => {
                *stage = Mapper::new(bytes)?;
                Ok(())
            }
            Engine::Wasm(stage) => stage.reset(),
        }
    }
    pub fn run(
        &mut self,
        values: &mut HashMap<String, Data>,
        frame: &Frame,
        width: u32,
        height: u32,
        inference_ms: f64,
    ) -> Result<(), String> {
        let mut produced = Vec::new();
        match &mut self.engine {
            Engine::Onnx(session) => {
                let tensors = self
                    .inputs
                    .iter()
                    .map(|(key, source, _)| match values.get(source) {
                        Some(Data::Tensor(tensor)) => {
                            Ok((key.clone(), tensor.shape.clone(), tensor.values.clone()))
                        }
                        _ => Err("Missing ONNX tensor".to_owned()),
                    })
                    .collect::<Result<Vec<_>, _>>()?;
                let mut result = session.run_many(tensors)?;
                for (key, _) in &self.outputs {
                    produced.push(Data::Tensor(
                        result.remove(key).ok_or("Missing ONNX output")?,
                    ));
                }
            }
            Engine::Binary(stage, _) => {
                let inputs = self
                    .inputs
                    .iter()
                    .map(|(_, source, _)| {
                        bytes(
                            values.get(source).ok_or("Missing stage input")?,
                            frame,
                            width,
                            height,
                        )
                    })
                    .collect::<Result<Vec<_>, _>>()?;
                for ((_, kind), output) in self
                    .outputs
                    .iter()
                    .zip(stage.run(inputs, self.outputs.len())?)
                {
                    produced.push(if kind == "tensor" {
                        let value = decode_tensor(&output)?;
                        Data::Tensor(TensorOutput {
                            shape: value.shape,
                            values: value.data,
                        })
                    } else {
                        if output.len() % 4 != 0 {
                            return Err("Invalid transform output".into());
                        }
                        Data::Transform(output)
                    });
                }
            }
            Engine::Mapper(stage, _) => {
                let inputs = self
                    .inputs
                    .iter()
                    .map(|(_, source, _)| {
                        bytes(
                            values.get(source).ok_or("Missing stage input")?,
                            frame,
                            width,
                            height,
                        )
                    })
                    .collect::<Result<Vec<_>, _>>()?;
                produced.push(Data::Result(stage.run(inputs)?));
            }
            Engine::Wasm(stage) => produced.push(Data::Result(stage.process(
                frame,
                width,
                height,
                inference_ms,
            )?)),
        }
        for ((name, _), value) in self.outputs.iter().zip(produced) {
            values.insert(format!("${}.{name}", self.id), value);
        }
        Ok(())
    }
}
