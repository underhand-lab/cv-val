use cvval_native::{contract::PipelineResult, plugin_contract::PluginManifest};
use serde_json::{Value, json};
use std::{
    collections::{BTreeMap, BTreeSet},
    fs,
    path::{Path, PathBuf},
    sync::atomic::AtomicBool,
};

pub fn sync_defaults(
    store: &Path,
    source: &Path,
    cancelled: &AtomicBool,
) -> Result<Vec<Value>, String> {
    let marker = store.join("default-plugins.json");
    let mut managed: BTreeMap<String, String> = fs::read(&marker)
        .ok()
        .and_then(|bytes| serde_json::from_slice(&bytes).ok())
        .unwrap_or_default();
    let installed = cvval_native::plugin_store::list(store).map_err(|error| error.to_string())?;
    let ids = [
        "pose-angle",
        "pose-angle-velocity",
        "pose-joint-velocity",
        "pose-joint-height",
        "pose-grf",
        "ball-speed-angle",
        "bat-bbox-series",
    ];
    for id in ids {
        if cancelled.load(std::sync::atomic::Ordering::Acquire) {
            return Err("Plugin installation cancelled".into());
        }
        let bytes =
            fs::read(source.join(id).join("plugin.json")).map_err(|error| error.to_string())?;
        let manifest = PluginManifest::parse(&bytes)?;
        if manifest.id != id {
            return Err(format!("Unexpected default plugin identity: {id}"));
        }
        let current = installed.iter().find(|entry| entry["id"] == id);
        let version = current
            .and_then(|entry| entry["version"].as_str())
            .unwrap_or_default();
        let managed_version_matches = managed.get(id).is_some_and(|value| value == version);
        if current.is_none() || (managed_version_matches && version != manifest.version) {
            cvval_native::plugin_store::install(store, &source.join(id))
                .map_err(|error| error.to_string())?;
            managed.insert(id.to_owned(), manifest.version);
        } else if version == manifest.version {
            managed.insert(id.to_owned(), manifest.version);
        }
    }
    fs::create_dir_all(store).map_err(|error| error.to_string())?;
    fs::write(
        marker,
        serde_json::to_vec(&managed).map_err(|error| error.to_string())?,
    )
    .map_err(|error| error.to_string())?;
    cvval_native::plugin_store::list(store).map_err(|error| error.to_string())
}

pub struct SelectedPlugin {
    pub manifest: PluginManifest,
    pub directory: PathBuf,
    _lease: cvval_native::plugin_store::PluginLease,
}

pub fn select(
    store: &Path,
    targets: &BTreeMap<String, String>,
    include: &[String],
    exclude: &[String],
) -> Result<Vec<SelectedPlugin>, String> {
    if !include.is_empty() && !exclude.is_empty() {
        return Err("--plugin and --exclude-plugin cannot be combined".into());
    }
    let installed =
        cvval_native::plugin_store::load_all(store).map_err(|error| error.to_string())?;
    let by_id: BTreeMap<_, _> = installed
        .into_iter()
        .map(|(manifest, directory)| (manifest.id.clone(), (manifest, directory)))
        .collect();
    let requested: BTreeSet<_> = include.iter().chain(exclude).cloned().collect();
    if requested.len() != include.len() + exclude.len() {
        return Err("Duplicate plugin ID".into());
    }
    for id in &requested {
        if !by_id.contains_key(id) {
            return Err(format!("Plugin is not installed: {id}"));
        }
    }
    let ids: Vec<_> = if include.is_empty() {
        by_id.keys().cloned().collect()
    } else {
        include.to_vec()
    };
    let mut selected = Vec::new();
    for id in ids {
        let (manifest, _) = by_id
            .get(&id)
            .ok_or_else(|| format!("Plugin is not installed: {id}"))?;
        if let Err(error) = manifest.compatible_targets(targets) {
            if !include.is_empty() {
                return Err(format!("Plugin {id} is incompatible: {error}"));
            }
            continue;
        }
        if exclude.is_empty() || !exclude.contains(&id) {
            let lease = cvval_native::plugin_store::acquire(store, &id)
                .map_err(|error| error.to_string())?
                .ok_or_else(|| format!("Plugin is not installed: {id}"))?;
            lease
                .manifest
                .compatible_targets(targets)
                .map_err(|error| format!("Plugin {id} is incompatible: {error}"))?;
            selected.push(SelectedPlugin {
                manifest: lease.manifest.clone(),
                directory: lease.directory.clone(),
                _lease: lease,
            });
        }
    }
    selected.sort_by(|left, right| left.manifest.id.cmp(&right.manifest.id));
    Ok(selected)
}

pub fn run(
    selected: &[SelectedPlugin],
    result: &PipelineResult,
    cancelled: &AtomicBool,
) -> (Value, Vec<Value>) {
    run_with_status(selected, result, cancelled, |_, _| {})
}

pub fn run_with_status(
    selected: &[SelectedPlugin],
    result: &PipelineResult,
    cancelled: &AtomicBool,
    status: impl FnMut(&str, &str),
) -> (Value, Vec<Value>) {
    run_with_status_and_options(selected, result, &json!({}), cancelled, status)
}

pub fn run_with_status_and_options(
    selected: &[SelectedPlugin],
    result: &PipelineResult,
    options: &Value,
    cancelled: &AtomicBool,
    mut status: impl FnMut(&str, &str),
) -> (Value, Vec<Value>) {
    let mut outputs = serde_json::Map::new();
    let mut errors = Vec::new();
    for plugin in selected {
        status(&plugin.manifest.id, "started");
        if cancelled.load(std::sync::atomic::Ordering::Acquire) {
            errors.push(json!({"id":plugin.manifest.id,"error":"Plugin execution cancelled"}));
            status(&plugin.manifest.id, "cancelled");
            break;
        }
        let execution = (|| {
            let bytes = fs::read(plugin.directory.join(&plugin.manifest.module))
                .map_err(|error| error.to_string())?;
            cvval_native::plugin_runtime::run_plugin_with_options(
                &bytes,
                &plugin.manifest,
                result,
                options,
                cancelled,
            )
        })();
        match execution {
            Ok(value) => {
                outputs.insert(plugin.manifest.id.clone(), value);
                status(&plugin.manifest.id, "completed");
            }
            Err(error) => {
                status(&plugin.manifest.id, "failed");
                errors.push(json!({"id":plugin.manifest.id,"error":error}));
            }
        }
    }
    if errors.is_empty() {
        (Value::Object(outputs), errors)
    } else {
        (Value::Object(Default::default()), errors)
    }
}
