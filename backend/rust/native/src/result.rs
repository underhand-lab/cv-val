use crate::contract::{PipelineManifest, PipelineResult, ResultFrame};
use jsonschema::{Draft, JSONSchema};
use serde_json::Value;
use std::collections::BTreeMap;

pub fn validate_result(
    result: &PipelineResult,
    manifest: &PipelineManifest,
    schemas: &BTreeMap<String, (String, Value)>,
) -> Result<(), String> {
    if result.schema_version != 1
        || result.package_id != manifest.id
        || result.package_version != manifest.version
        || result.targets.len() != schemas.len()
    {
        return Err("Invalid pipeline result envelope".into());
    }
    let mut validators = BTreeMap::new();
    for (id, (hash, definition)) in schemas {
        let schema = result.targets.get(id).ok_or("Missing target schema")?;
        let declaration = manifest
            .targets
            .get(id)
            .ok_or("Missing target declaration")?;
        if schema.id != declaration.schema_id
            || &schema.sha256 != hash
            || &schema.definition != definition
        {
            return Err(format!("Result schema mismatch: {id}"));
        }
        let validator = JSONSchema::options()
            .with_draft(Draft::Draft7)
            .compile(definition)
            .map_err(|error| format!("Invalid target schema: {error}"))?;
        validators.insert(id, validator);
    }
    validate_frames(&result.frames, &validators)
}

pub(crate) fn validate_frames(
    frames: &[ResultFrame],
    validators: &BTreeMap<&String, JSONSchema>,
) -> Result<(), String> {
    let mut previous = None;
    for (index, frame) in frames.iter().enumerate() {
        if frame.frame_index != index as u64
            || frame.extra.contains_key("inferenceTimestampMs")
            || previous.is_some_and(|timestamp| frame.timestamp_us < timestamp)
            || frame.targets.len() != validators.len()
        {
            return Err("Invalid pipeline result frame".into());
        }
        for (id, validator) in validators {
            let observation = frame.targets.get(*id).ok_or("Missing target result")?;
            let valid = match observation.status.as_str() {
                "detected" => {
                    !observation.items.is_empty()
                        && observation
                            .items
                            .iter()
                            .all(|item| validator.is_valid(item))
                }
                "not_detected" | "unprocessed" => observation.items.is_empty(),
                _ => false,
            };
            if !valid {
                return Err(format!("Invalid target result: {id}"));
            }
        }
        previous = Some(frame.timestamp_us);
    }
    Ok(())
}
