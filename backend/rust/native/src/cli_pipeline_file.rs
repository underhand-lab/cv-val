use crate::{
    cli_analysis_file::{csv_escape, write_export},
    contract::PipelineResult,
    result::validate_frames,
};
use jsonschema::{Draft, JSONSchema};
use serde_json::{json, Map, Value};
use std::{
    collections::BTreeMap,
    fs,
    path::{Path, PathBuf},
};

pub(crate) fn run(
    command: &str,
    path: &Path,
    input: &str,
    output: Option<&str>,
    format: &str,
) -> Result<Value, String> {
    let bytes = fs::read(path).map_err(|error| error.to_string())?;
    let payload: Value = serde_json::from_slice(&bytes).map_err(|error| error.to_string())?;
    let result: PipelineResult = serde_json::from_value(payload.clone())
        .map_err(|error| format!("Invalid pipeline result: {error}"))?;
    if result.schema_version != 1 {
        return Err("Unsupported pipeline result version".into());
    }
    let plugin_errors = payload.get("pluginErrors").cloned().unwrap_or(json!([]));
    let mut warnings = Vec::new();
    if plugin_errors
        .as_array()
        .is_some_and(|errors| !errors.is_empty())
        || plugin_errors
            .as_object()
            .is_some_and(|errors| !errors.is_empty())
    {
        warnings.push(json!({"code":"PLUGIN_ERRORS","message":"Some analysis plugins failed."}));
    }
    let mut detected = Map::new();
    for id in result.targets.keys() {
        let count = result
            .frames
            .iter()
            .filter(|frame| {
                frame
                    .targets
                    .get(id)
                    .is_some_and(|observation| observation.status == "detected")
            })
            .count();
        detected.insert(id.clone(), json!(count));
    }
    let mut summary = json!({
        "type": "pipeline",
        "kind": "pipeline",
        "size": bytes.len(),
        "model": result.package_id,
        "modelVersion": result.package_version,
        "targets": result.targets.keys().collect::<Vec<_>>(),
        "frameCount": result.frames.len(),
        "detectedFrames": detected,
        "plugins": payload["analysisTools"].as_object().map_or(0, |tools| tools.len()),
        "pluginErrors": plugin_errors,
    });
    if command == "validate" {
        validate(&result)?;
        summary["valid"] = json!(true);
    }
    let mut response = json!({"input":input,"summary":summary,"warnings":warnings});
    if command == "export" {
        let (content, extension) = match format {
            "json" => (
                format!(
                    "{}\n",
                    serde_json::to_string_pretty(&payload).map_err(|error| error.to_string())?
                ),
                "export.json",
            ),
            "csv" => (csv(&result)?, "csv"),
            _ => return Err("Invalid export format".into()),
        };
        let destination = output
            .map(PathBuf::from)
            .unwrap_or_else(|| path.with_extension(extension));
        response["outputs"] = json!([write_export(destination, content)?]);
        response["summary"]["format"] = json!(format);
    }
    Ok(response)
}

fn validate(result: &PipelineResult) -> Result<(), String> {
    let mut validators = BTreeMap::new();
    for (id, target) in &result.targets {
        let validator = JSONSchema::options()
            .with_draft(Draft::Draft7)
            .compile(&target.definition)
            .map_err(|error| format!("Invalid target schema: {error}"))?;
        validators.insert(id, validator);
    }
    validate_frames(&result.frames, &validators)
}

fn csv(result: &PipelineResult) -> Result<String, String> {
    let mut rows = vec!["frame,timestampUs,target,status,items".to_owned()];
    for frame in &result.frames {
        for (id, observation) in &frame.targets {
            let items =
                serde_json::to_string(&observation.items).map_err(|error| error.to_string())?;
            rows.push(format!(
                "{},{},{},{},{}",
                frame.frame_index,
                frame.timestamp_us,
                csv_escape(id),
                csv_escape(&observation.status),
                csv_escape(&items)
            ));
        }
    }
    Ok(format!("{}\n", rows.join("\n")))
}
