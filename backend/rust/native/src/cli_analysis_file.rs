use serde_json::{json, Value};
use std::{
    fs,
    path::{Path, PathBuf},
};

fn word(bytes: &[u8], offset: usize, big: bool) -> Option<u32> {
    let value: [u8; 4] = bytes.get(offset..offset.checked_add(4)?)?.try_into().ok()?;
    Some(if big {
        u32::from_be_bytes(value)
    } else {
        u32::from_le_bytes(value)
    })
}
fn warning(warnings: &mut Vec<Value>, code: &str, message: String) {
    warnings.push(json!({"code":code,"message":message}));
}
pub(crate) fn csv_escape(value: &str) -> String {
    format!("\"{}\"", value.replace('"', "\"\""))
}

pub(crate) fn write_export(destination: PathBuf, content: String) -> Result<PathBuf, String> {
    let destination = std::path::absolute(destination).map_err(|e| e.to_string())?;
    if let Some(parent) = destination.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    fs::write(&destination, content).map_err(|e| e.to_string())?;
    Ok(destination)
}

pub fn run(
    command: &str,
    input: &str,
    output: Option<&str>,
    format: &str,
) -> Result<Value, String> {
    let path = Path::new(input);
    let ext = path
        .extension()
        .and_then(|ext| ext.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    let kind = match ext.as_str() {
        "cvp" => "pose",
        "cvbl" => "ball",
        "cvbt" => "bat",
        "cvval" => "unified",
        "json" => return crate::cli_pipeline_file::run(command, path, input, output, format),
        _ => return Err(format!("Unsupported analysis extension: .{ext}")),
    };
    let bytes = fs::read(path).map_err(|error| error.to_string())?;
    let size = word(&bytes, 0, kind == "unified").ok_or("Missing JSON size header")? as usize;
    if size == 0 || size > 128 * 1024 * 1024 {
        return Err("Invalid JSON payload size".into());
    }
    let end = 4_usize
        .checked_add(size)
        .filter(|end| *end <= bytes.len())
        .ok_or("JSON payload size is outside file bounds")?;
    let payload: Value =
        serde_json::from_slice(&bytes[4..end]).map_err(|error| error.to_string())?;
    if !payload.is_object() {
        return Err("Invalid analysis payload")?;
    }
    let mut warnings = Vec::new();
    let mut video_count = None;
    let mut version = None;
    if kind == "unified" {
        let video_size = payload["videoSize"].as_u64().unwrap_or(0) as usize;
        let mut cursor = end
            .checked_add(video_size)
            .filter(|cursor| *cursor <= bytes.len())
            .ok_or("Unified video size is outside file bounds")?;
        for item in payload["analyses"].as_array().into_iter().flatten() {
            cursor = cursor.saturating_add(item["size"].as_u64().unwrap_or(0) as usize);
        }
        cursor = cursor.saturating_add(payload["pipelineSize"].as_u64().unwrap_or(0) as usize);
        if cursor != bytes.len() {
            warning(
                &mut warnings,
                "SIZE_MISMATCH",
                "Unified analysis sizes do not match file length.".into(),
            );
        }
        version = Some(payload["version"].as_str().unwrap_or("").to_owned());
    } else if let Some(count) = word(&bytes, end, false) {
        video_count = Some(count);
        let mut cursor = end + 4;
        for index in 0..count {
            let Some(size) = word(&bytes, cursor, false) else {
                warning(
                    &mut warnings,
                    "VIDEO_SIZE_MISSING",
                    format!("Video section {index} size is missing."),
                );
                break;
            };
            cursor = cursor.saturating_add(4).saturating_add(size as usize);
            if cursor > bytes.len() {
                warning(
                    &mut warnings,
                    "VIDEO_SIZE_OUT_OF_BOUNDS",
                    format!("Video section {index} exceeds file size."),
                );
                break;
            }
        }
        if cursor < bytes.len() {
            warning(
                &mut warnings,
                "TRAILING_BYTES",
                "File has trailing bytes after declared sections.".into(),
            );
        }
    } else {
        warning(
            &mut warnings,
            "VIDEO_COUNT_MISSING",
            "Video section count is missing.".into(),
        );
    }
    let field = match kind {
        "pose" => "landmarks3d",
        "ball" => "ballList",
        "bat" => "batList",
        _ => "analyses",
    };
    if command == "validate" {
        if !payload[field].is_array() {
            return Err(format!("{kind} payload must include {field} array"));
        }
        if payload.get("metadata").is_none() && payload.get("videoMetadata").is_none() {
            warning(
                &mut warnings,
                "METADATA_MISSING",
                "Payload does not include metadata.".into(),
            );
        }
    }
    let mut summary = json!({"type":kind,"kind":kind,"size":bytes.len(),"jsonSize":size});
    let fields = summary.as_object_mut().unwrap();
    if let Some(count) = video_count {
        fields.insert("videoCount".into(), json!(count));
    }
    if let Some(version) = version {
        fields.insert("version".into(), json!(version));
    }
    if kind != "unified" {
        if let Some(frames) = payload[field].as_array() {
            fields.insert("frameCount".into(), json!(frames.len()));
        }
    }
    if let Some(metadata) = payload
        .get("metadata")
        .or_else(|| payload.get("videoMetadata"))
    {
        fields.insert("metadata".into(), metadata.clone());
    }
    if kind == "unified" {
        if let Some(analyses) = payload["analyses"].as_array() {
            fields.insert("analyses".into(), json!(analyses));
        }
    }
    if command == "validate" {
        fields.insert("valid".into(), json!(true));
    }
    let mut result = json!({"input":input,"summary":summary,"warnings":warnings});
    if command == "export" {
        if format != "json" && format != "csv" {
            return Err("Invalid export format".into());
        }
        let destination = output
            .map(PathBuf::from)
            .unwrap_or_else(|| path.with_extension(format));
        let content = if format == "json" {
            format!(
                "{}\n",
                serde_json::to_string_pretty(&payload).map_err(|e| e.to_string())?
            )
        } else if kind != "unified" && payload[field].is_array() {
            let header = if kind == "pose" {
                "frame,landmarks3d"
            } else {
                "frame,value"
            };
            let mut rows = vec![header.to_owned()];
            for (index, value) in payload[field].as_array().unwrap().iter().enumerate() {
                rows.push(format!(
                    "{},{}",
                    csv_escape(&index.to_string()),
                    csv_escape(&value.to_string())
                ));
            }
            format!("{}\n", rows.join("\n"))
        } else {
            format!("value\n{}\n", csv_escape(&payload.to_string()))
        };
        let destination = write_export(destination, content)?;
        result["outputs"] = json!([destination]);
        result["summary"]["format"] = json!(format);
    }
    Ok(result)
}
