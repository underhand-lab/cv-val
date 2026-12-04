use crate::contract::PipelineManifest;
use serde_json::{Map, Value};
use std::collections::{HashMap, HashSet};

fn object<'a>(value: &'a Value, field: &str) -> Result<&'a Map<String, Value>, String> {
    value
        .get(field)
        .and_then(Value::as_object)
        .filter(|value| !value.is_empty())
        .ok_or_else(|| format!("Invalid stage {field}"))
}

fn field<'a>(value: &'a Value, name: &str) -> Result<&'a str, String> {
    value
        .get(name)
        .and_then(Value::as_str)
        .filter(|value| !value.is_empty())
        .ok_or_else(|| format!("Invalid stage {name}"))
}

fn slug(value: &str) -> bool {
    !value.is_empty()
        && value.len() <= 64
        && value.split('-').all(|part| {
            !part.is_empty()
                && part
                    .bytes()
                    .all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit())
        })
        && value.as_bytes()[0].is_ascii_lowercase()
}

fn port_name(value: &str) -> bool {
    !value.is_empty()
        && value.len() <= 128
        && (value.as_bytes()[0].is_ascii_alphabetic() || value.starts_with('_'))
        && value
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || b"_:/-".contains(&byte))
}

fn require_asset<'a>(
    stage: &'a Value,
    field_name: &str,
    suffix: &str,
    files: &HashSet<&str>,
) -> Result<&'a str, String> {
    let path = field(stage, field_name)?;
    if !path.ends_with(suffix) || !files.contains(path) {
        return Err(format!("Missing or invalid pipeline asset: {path}"));
    }
    Ok(path)
}

pub fn validate_stages(manifest: &PipelineManifest) -> Result<(), String> {
    if manifest.stages.is_empty() || manifest.stages.len() > 64 {
        return Err("Invalid stage list".into());
    }
    let files: HashSet<&str> = manifest
        .files
        .iter()
        .map(|file| file.path.as_str())
        .collect();
    let mut seen = HashSet::from(["input".to_owned()]);
    let mut ports = HashMap::from([
        ("$input.frame".to_owned(), "frame".to_owned()),
        ("$input.timestamp_us".to_owned(), "timestamp_us".to_owned()),
    ]);
    let mut has_model = false;

    for stage in &manifest.stages {
        let id = field(stage, "id")?;
        if !slug(id) || !seen.insert(id.to_owned()) {
            return Err("Invalid pipeline stage".into());
        }
        let inputs = object(stage, "inputs")?;
        let outputs = object(stage, "outputs")?;
        match field(stage, "type")? {
            "onnx" => {
                let model = require_asset(stage, "model", ".onnx", &files)?;
                if let Some(parts) = stage.get("modelParts") {
                    let parts = parts
                        .as_array()
                        .filter(|parts| !parts.is_empty())
                        .ok_or("Invalid ONNX model parts")?;
                    let mut used = HashSet::new();
                    let directory = model
                        .rsplit_once('/')
                        .map(|(prefix, _)| prefix)
                        .unwrap_or("");
                    for part in parts {
                        let path = part.as_str().ok_or("Invalid ONNX model part")?;
                        if !used.insert(path)
                            || !files.contains(path)
                            || !path.ends_with(".bin")
                            || path.rsplit_once('/').map(|(prefix, _)| prefix) != Some(directory)
                        {
                            return Err("Invalid ONNX model part".into());
                        }
                    }
                }
                has_model = true;
            }
            "wasm-backend" => {
                require_asset(stage, "package", "/manifest.json", &files)?;
                if inputs.len() != 1
                    || outputs.len() != 1
                    || inputs
                        .values()
                        .next()
                        .and_then(|value| value.get("type"))
                        .and_then(Value::as_str)
                        != Some("frame")
                    || outputs.values().next().and_then(Value::as_str) != Some("result")
                {
                    return Err("Invalid Wasm pose stage ports".into());
                }
                has_model = true;
            }
            "wasm" => {
                require_asset(stage, "module", ".wasm", &files)?;
            }
            _ => return Err("Unsupported pipeline stage type".into()),
        }
        for (name, input) in inputs {
            let input_type = field(input, "type")?;
            let source = field(input, "from")?;
            if !port_name(name) || ports.get(source).map(String::as_str) != Some(input_type) {
                return Err(format!("Invalid input port: {id}.{name}"));
            }
        }
        for (name, value) in outputs {
            let output_type = value.as_str().ok_or("Invalid output port type")?;
            if !port_name(name)
                || !["frame", "timestamp_us", "tensor", "transform", "result"]
                    .contains(&output_type)
            {
                return Err(format!("Invalid output port: {id}.{name}"));
            }
            ports.insert(format!("${id}.{name}"), output_type.to_owned());
        }
    }
    if !has_model {
        return Err("ONNX or Wasm pose stage is required".into());
    }
    if manifest.targets.is_empty() || manifest.targets.len() != manifest.outputs.len() {
        return Err("Target outputs do not match".into());
    }
    for id in manifest.targets.keys() {
        let output = manifest.outputs.get(id).ok_or("Missing target output")?;
        if ports.get(output).map(String::as_str) != Some("result") {
            return Err(format!("Missing result port for target: {id}"));
        }
    }
    Ok(())
}
