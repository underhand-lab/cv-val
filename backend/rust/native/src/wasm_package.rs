use crate::{
    assets::read_verified_asset, onnx::OnnxSession, package::VerifiedPackage,
    wasm_backend::WasmBackend, wasm_onnx::OnnxModel,
};
use serde_json::{json, Value};
use std::{
    collections::{BTreeMap, BTreeSet},
    path::Path,
};

pub fn open_backend(
    root: &Path,
    package: &VerifiedPackage,
    manifest_path: &str,
) -> Result<WasmBackend, String> {
    let read = |path: &str| {
        let asset = package
            .manifest
            .files
            .iter()
            .find(|asset| asset.path == path)
            .ok_or_else(|| format!("Missing package asset: {path}"))?;
        read_verified_asset(root, asset).map_err(|error| error.to_string())
    };
    let bytes = read(manifest_path)?;
    if bytes.len() > 256 * 1024 {
        return Err("Oversized Wasm manifest".into());
    }
    let manifest: Value = serde_json::from_slice(&bytes).map_err(|error| error.to_string())?;
    if manifest.get("schemaVersion").and_then(Value::as_u64) != Some(2) {
        return Err("Invalid Wasm package version".into());
    }
    let prefix = manifest_path
        .rsplit_once('/')
        .ok_or("Invalid Wasm manifest path")?
        .0;
    let backend = manifest.get("backend").ok_or("Missing Wasm backend")?;
    let engine = manifest.get("engine").ok_or("Missing Wasm engine")?;
    if backend.get("abiVersion").and_then(Value::as_u64) != Some(1)
        || engine.get("abiVersion").and_then(Value::as_u64) != Some(1)
    {
        return Err("Unsupported Wasm ABI version".into());
    }
    let backend_path = backend
        .get("path")
        .and_then(Value::as_str)
        .ok_or("Missing Wasm backend path")?;
    let onnx = engine.get("onnx");
    let engine_path = match onnx {
        Some(onnx) => onnx.get("path"),
        None => engine.get("cpu"),
    }
    .and_then(Value::as_str)
    .ok_or("Missing Wasm engine")?;
    let onnx_models = onnx.map_or(Ok(Vec::new()), onnx_models)?;
    let model_path = manifest
        .get("model")
        .and_then(Value::as_str)
        .ok_or("Missing model path")?;
    let result_type = manifest
        .get("resultType")
        .and_then(Value::as_str)
        .ok_or("Missing result type")?;
    let functions: Vec<String> = engine
        .get("functions")
        .and_then(Value::as_array)
        .filter(|v| !v.is_empty() && v.len() <= 64)
        .ok_or("Invalid Wasm engine functions")?
        .iter()
        .map(|value| {
            value
                .as_str()
                .filter(|s| !s.is_empty() && s.len() <= 128)
                .map(str::to_owned)
                .ok_or("Invalid Wasm engine function".to_owned())
        })
        .collect::<Result<_, _>>()?;
    if functions.iter().collect::<BTreeSet<_>>().len() != functions.len() {
        return Err("Duplicate Wasm engine function".into());
    }
    let files = manifest
        .get("files")
        .and_then(Value::as_array)
        .filter(|files| !files.is_empty() && files.len() < 1024)
        .ok_or("Invalid Wasm assets")?;
    let mut assets = BTreeMap::new();
    for file in files {
        let name = file
            .get("path")
            .and_then(Value::as_str)
            .ok_or("Invalid Wasm asset path")?;
        let outer_path = format!("{prefix}/{name}");
        let outer = package
            .manifest
            .files
            .iter()
            .find(|asset| asset.path == outer_path)
            .ok_or("Missing nested Wasm asset")?;
        if file.get("size").and_then(Value::as_u64) != Some(outer.size)
            || file.get("sha256").and_then(Value::as_str) != Some(&outer.sha256)
        {
            return Err("Nested Wasm asset does not match package".into());
        }
        // The ONNX engine replaces the much larger engines meant for other hosts.
        let needed = onnx.is_none()
            || [backend_path, engine_path, model_path].contains(&name)
            || onnx_models.iter().any(|(path, _)| *path == name);
        let bytes = if needed {
            read(&outer_path)?
        } else {
            Vec::new()
        };
        if assets.insert(name.to_owned(), bytes).is_some() {
            return Err("Duplicate Wasm asset".into());
        }
    }
    if !assets.contains_key(model_path) {
        return Err("Missing model asset".into());
    }
    let bridge = assets.remove(backend_path).ok_or("Missing backend asset")?;
    let engine = assets.remove(engine_path).ok_or("Missing engine asset")?;
    let mut models = Vec::new();
    for (path, every_frame) in onnx_models {
        let model = assets.remove(path).ok_or("Missing engine model asset")?;
        let session = if every_frame {
            let outer = format!("{prefix}/{path}");
            let digest = package.manifest.files.iter().find(|f| f.path == outer);
            OnnxSession::open_tuned(&digest.ok_or("Missing engine model asset")?.sha256, model)?
        } else {
            OnnxSession::open_cpu(&model)?
        };
        models.push(OnnxModel::new(session)?);
    }
    let mut options = json!({"model":model_path, "resultType":result_type});
    if let Some(config) = manifest.get("config") {
        options["config"] = config.clone();
    }
    WasmBackend::with_onnx(
        &engine,
        &bridge,
        &functions,
        assets,
        &serde_json::to_vec(&options).map_err(|e| e.to_string())?,
        models,
    )
}

/// Reads each engine model's path and whether it runs on every frame.
fn onnx_models(engine: &Value) -> Result<Vec<(&str, bool)>, String> {
    engine
        .get("models")
        .and_then(Value::as_array)
        .filter(|models| !models.is_empty() && models.len() <= 8)
        .ok_or("Invalid engine models")?
        .iter()
        .map(|model| {
            let path = model.get("path").and_then(Value::as_str);
            let every_frame = model.get("everyFrame").and_then(Value::as_bool);
            path.zip(every_frame)
                .ok_or_else(|| "Invalid engine model".to_owned())
        })
        .collect()
}
