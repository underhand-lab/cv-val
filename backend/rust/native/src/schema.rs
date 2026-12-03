use crate::contract::PipelineManifest;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::collections::BTreeMap;
use crate::assets::read_verified_asset;
use std::path::Path;

const LIMIT: usize = 32 * 1024;

fn check_tree(value: &Value, depth: usize) -> Result<(), String> {
    if depth > 24 { return Err("Target schema is too deeply nested".into()); }
    match value {
        Value::Array(values) => for value in values { check_tree(value, depth + 1)?; },
        Value::Object(values) => for (key, value) in values {
            if ["$ref", "$id", "$schema", "id", "pattern", "patternProperties", "format"].contains(&key.as_str()) {
                return Err(format!("Unsupported target schema keyword: {key}"));
            }
            check_tree(value, depth + 1)?;
        },
        _ => {}
    }
    Ok(())
}

fn canonicalize(value: &Value) -> Value {
    match value {
        Value::Array(items) => Value::Array(items.iter().map(canonicalize).collect()),
        Value::Object(items) => {
            let mut keys: Vec<_> = items.keys().collect();
            keys.sort();
            Value::Object(keys.into_iter().map(|key| (key.clone(), canonicalize(&items[key]))).collect())
        }
        _ => value.clone(),
    }
}

fn builtin(target: &str) -> Option<(&'static str, Value)> {
    let number = json!({"type": "number"});
    let confidence = json!({"type":"number","minimum":0,"maximum":1});
    let point = json!({"type":"object","required":["x","y"],"properties":{"x":number,"y":number},"additionalProperties":false});
    match target {
        "pose" => Some(("pose.joints.v1", json!({
            "type":"object","required":["joints"],"additionalProperties":false,
            "properties":{"joints":{"type":"object","minProperties":1,"additionalProperties":point}}
        }))),
        "ball" => Some(("ball.position.v1", json!({
            "type":"object","required":["x","y"],"additionalProperties":false,
            "properties":{"x":number,"y":number,"confidence":confidence}
        }))),
        "bat" => Some(("bat.bbox.v1", json!({
            "type":"object","required":["x","y","width","height"],"additionalProperties":false,
            "properties":{"x":number,"y":number,"width":{"type":"number","exclusiveMinimum":0},
                "height":{"type":"number","exclusiveMinimum":0},"confidence":confidence}
        }))),
        _ => None,
    }
}

pub fn target_schemas(
    root: &Path,
    manifest: &PipelineManifest,
    existing: &BTreeMap<String, String>,
) -> Result<BTreeMap<String, (String, Value)>, String> {
    let mut result = BTreeMap::new();
    for (id, target) in &manifest.targets {
        let metadata = manifest.files.iter().find(|file| file.path == target.schema)
            .ok_or_else(|| format!("Missing target schema: {id}"))?;
        if metadata.size > LIMIT as u64 { return Err("Oversized target schema".into()); }
        let bytes = read_verified_asset(root, metadata).map_err(|error| error.to_string())?;
        if bytes.len() > LIMIT { return Err("Oversized target schema".into()); }
        let definition: Value = serde_json::from_slice(&bytes).map_err(|error| error.to_string())?;
        if definition.get("type").and_then(Value::as_str) != Some("object") {
            return Err("Expected an object target schema".into());
        }
        check_tree(&definition, 0)?;
        if let Some((schema_id, expected)) = builtin(id) {
            if schema_id != target.schema_id || definition != expected {
                return Err(format!("Unsupported built-in target schema: {id}"));
            }
        }
        jsonschema::JSONSchema::options().with_draft(jsonschema::Draft::Draft7)
            .compile(&definition).map_err(|error| format!("Invalid target schema: {error}"))?;
        let canonical = serde_json::to_vec(&canonicalize(&definition)).map_err(|error| error.to_string())?;
        let hash = format!("{:x}", Sha256::digest(&canonical));
        if existing.get(&target.schema_id).is_some_and(|previous| previous != &hash) {
            return Err(format!("Target schema conflict: {}", target.schema_id));
        }
        result.insert(id.clone(), (hash, definition));
    }
    Ok(result)
}
