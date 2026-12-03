use crate::{assets::read_verified_asset, contract::PipelineManifest};
use serde_json::Value;
use std::{io, path::Path};

pub fn validate_pose_packages(root: &Path, manifest: &PipelineManifest) -> io::Result<()> {
    let invalid = |message: &str| io::Error::new(io::ErrorKind::InvalidData, message.to_owned());
    for stage in &manifest.stages {
        let stage_type = stage.get("type").and_then(Value::as_str);
        if stage_type != Some("wasm-backend") {
            continue;
        }
        let path = stage
            .get("package")
            .and_then(Value::as_str)
            .ok_or_else(|| invalid("Missing pose manifest"))?;
        let asset = manifest
            .files
            .iter()
            .find(|asset| asset.path == path)
            .ok_or_else(|| invalid("Missing pose manifest asset"))?;
        if asset.size > 256 * 1024 {
            return Err(invalid("Oversized pose manifest"));
        }
        let bytes = read_verified_asset(root, asset)?;
        let inner: Value =
            serde_json::from_slice(&bytes).map_err(|error| invalid(&error.to_string()))?;
        if inner.get("schemaVersion").and_then(Value::as_u64) != Some(2) {
            return Err(invalid("Invalid pose package"));
        }
        let prefix = path
            .rsplit_once('/')
            .ok_or_else(|| invalid("Invalid pose manifest path"))?
            .0;
        let files = inner
            .get("files")
            .and_then(Value::as_array)
            .ok_or_else(|| invalid("Missing pose package files"))?;
        for file in files {
            let name = file
                .get("path")
                .and_then(Value::as_str)
                .ok_or_else(|| invalid("Invalid pose asset path"))?;
            let outer = manifest
                .files
                .iter()
                .find(|asset| asset.path == format!("{prefix}/{name}"))
                .ok_or_else(|| invalid("Missing nested pose asset"))?;
            if file.get("size").and_then(Value::as_u64) != Some(outer.size)
                || file.get("sha256").and_then(Value::as_str) != Some(&outer.sha256)
            {
                return Err(invalid("Nested pose asset does not match outer manifest"));
            }
        }
    }
    Ok(())
}
