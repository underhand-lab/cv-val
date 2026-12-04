use crate::{assets::read_verified_asset, package::open_package, store_lease::Lock};
use serde_json::{json, Value};
use std::{
    collections::BTreeMap,
    fs::{self, OpenOptions},
    io::{self, Write},
    path::{Path, PathBuf},
    sync::atomic::{AtomicBool, Ordering},
};

fn nonce() -> io::Result<String> {
    let mut bytes = [0_u8; 16];
    getrandom::getrandom(&mut bytes).map_err(|error| io::Error::other(error.to_string()))?;
    Ok(bytes.iter().map(|byte| format!("{byte:02x}")).collect())
}

pub(crate) fn entries(root: &Path) -> io::Result<Vec<Value>> {
    match fs::read(root.join("index.json")) {
        Ok(data) => serde_json::from_slice(&data).map_err(io::Error::other),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(Vec::new()),
        Err(error) => Err(error),
    }
}

fn publish(root: &Path, entries: &[Value]) -> io::Result<()> {
    let temporary = root.join(format!("index-{}.tmp", nonce()?));
    let result = (|| {
        let mut output = OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&temporary)?;
        serde_json::to_writer(&mut output, entries).map_err(io::Error::other)?;
        output.flush()?;
        fs::rename(&temporary, root.join("index.json"))
    })();
    let _ = fs::remove_file(temporary);
    result
}

fn valid_key(key: &str) -> bool {
    key.strip_prefix("version-").is_some_and(|suffix| {
        !suffix.is_empty() && suffix.bytes().all(|byte| byte.is_ascii_alphanumeric())
    })
}

pub(crate) fn collect(root: &Path, entry: &Value) -> io::Result<()> {
    let key = entry["key"]
        .as_str()
        .filter(|key| valid_key(key))
        .ok_or_else(|| io::Error::other("Invalid model store key"))?;
    let dir = root.join(key);
    let files = match fs::read_dir(&dir) {
        Ok(files) => files,
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(()),
        Err(error) => return Err(error),
    };
    for file in files {
        if file?.file_name().to_string_lossy().starts_with(".lease-") {
            return Ok(());
        }
    }
    fs::remove_dir_all(dir)
}

pub fn list(root: &Path) -> io::Result<Vec<Value>> {
    let _lock = Lock::open(root)?;
    Ok(entries(root)?
        .into_iter()
        .filter(|entry| entry["manifest"]["schemaVersion"] == 3)
        .map(|entry| describe(&entry["manifest"]))
        .collect())
}

pub fn describe(manifest: &Value) -> Value {
    let files = manifest["files"].as_array();
    let size = files
        .map(|files| {
            files
                .iter()
                .filter_map(|file| file["size"].as_u64())
                .sum::<u64>()
        })
        .unwrap_or(0);
    json!({"id":manifest["id"],"version":manifest["version"],"label":manifest["label"],"size":size,
        "pipeline":manifest,"targets":manifest["targets"],"executionAvailable":true})
}

pub fn install_folder(root: &Path, source: &Path) -> io::Result<Value> {
    install_folder_expected(root, source, None, None)
}

fn install_folder_expected(
    root: &Path,
    source: &Path,
    expected: Option<(&str, &str)>,
    cancelled: Option<&AtomicBool>,
) -> io::Result<Value> {
    let _lock = Lock::open(root)?;
    let mut installed = entries(root)?;
    let mut hashes = BTreeMap::new();
    for entry in &installed {
        if entry["manifest"]["schemaVersion"] != 3 {
            continue;
        }
        let key = entry["key"]
            .as_str()
            .filter(|key| valid_key(key))
            .ok_or_else(|| io::Error::other("Invalid model store key"))?;
        let manifest = serde_json::to_vec(&entry["manifest"]).map_err(io::Error::other)?;
        let package = crate::package::open_package_bytes(&root.join(key), &manifest, &hashes)?;
        for (id, (hash, _)) in package.schemas {
            hashes.insert(package.manifest.targets[&id].schema_id.clone(), hash);
        }
    }
    let manifest: Value = serde_json::from_slice(&fs::read(source.join("manifest.json"))?)
        .map_err(io::Error::other)?;
    if manifest["schemaVersion"] != 3 {
        return Err(io::Error::other("Only v3 model packages are supported"));
    }
    let verified = open_package(source, &hashes)?;
    if expected.is_some_and(|(id, version)| {
        verified.manifest.id != id || verified.manifest.version != version
    }) {
        return Err(io::Error::other(
            "Downloaded package does not match its catalog entry",
        ));
    }
    let key = format!("version-{}", nonce()?);
    let directory: PathBuf = root.join(&key);
    fs::create_dir(&directory)?;
    let result = (|| {
        for asset in &verified.manifest.files {
            let bytes = read_verified_asset(source, asset)?;
            let destination = directory.join(&asset.path);
            fs::create_dir_all(
                destination
                    .parent()
                    .ok_or_else(|| io::Error::other("Invalid asset path"))?,
            )?;
            let mut output = OpenOptions::new()
                .write(true)
                .create_new(true)
                .open(destination)?;
            output.write_all(&bytes)?;
        }
        let manifest_bytes = serde_json::to_vec(&manifest).map_err(io::Error::other)?;
        crate::package::open_package_bytes(&directory, &manifest_bytes, &hashes)?;
        let previous: Vec<_> = installed
            .iter()
            .filter(|entry| entry["manifest"]["id"] == verified.manifest.id)
            .cloned()
            .collect();
        installed.retain(|entry| entry["manifest"]["id"] != verified.manifest.id);
        installed.push(json!({"key":key,"manifest":manifest}));
        if cancelled.is_some_and(|signal| signal.load(Ordering::Acquire)) {
            return Err(io::Error::new(
                io::ErrorKind::Interrupted,
                "Processing cancelled",
            ));
        }
        publish(root, &installed)?;
        for entry in previous {
            let _ = collect(root, &entry);
        }
        Ok(describe(&manifest))
    })();
    if result.is_err() {
        let _ = fs::remove_dir_all(&directory);
    }
    result
}

pub fn install(root: &Path, source: &Path) -> io::Result<Value> {
    install_expected(root, source, None)
}

pub fn install_expected(
    root: &Path,
    source: &Path,
    expected: Option<(&str, &str)>,
) -> io::Result<Value> {
    install_controlled(root, source, expected, None)
}

pub fn install_controlled(
    root: &Path,
    source: &Path,
    expected: Option<(&str, &str)>,
    cancelled: Option<&AtomicBool>,
) -> io::Result<Value> {
    if source.is_dir() {
        return install_folder_expected(root, source, expected, cancelled);
    }
    let directory = std::env::temp_dir().join(format!("cvval-zip-{}", nonce()?));
    fs::create_dir(&directory)?;
    let result = crate::store_zip::unpack(source, &directory)
        .and_then(|()| install_folder_expected(root, &directory, expected, cancelled));
    let _ = fs::remove_dir_all(directory);
    result
}

pub fn remove(root: &Path, id: &str) -> io::Result<()> {
    let _lock = Lock::open(root)?;
    let mut installed = entries(root)?;
    let removed: Vec<_> = installed
        .iter()
        .filter(|entry| entry["manifest"]["id"] == id && entry["manifest"]["schemaVersion"] == 3)
        .cloned()
        .collect();
    installed.retain(|entry| {
        !(entry["manifest"]["id"] == id && entry["manifest"]["schemaVersion"] == 3)
    });
    publish(root, &installed)?;
    for entry in removed {
        let _ = collect(root, &entry);
    }
    Ok(())
}
