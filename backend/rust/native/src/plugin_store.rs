use crate::{
    plugin_contract::{PluginManifest, PACKAGE_LIMIT},
    store_lease::Lock,
};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    collections::BTreeSet,
    fs::{self, OpenOptions},
    io::{self, Write},
    path::{Path, PathBuf},
};

fn invalid(message: impl Into<String>) -> io::Error {
    io::Error::new(io::ErrorKind::InvalidData, message.into())
}
fn nonce() -> io::Result<String> {
    let mut bytes = [0_u8; 16];
    getrandom::getrandom(&mut bytes).map_err(|error| io::Error::other(error.to_string()))?;
    Ok(bytes.iter().map(|byte| format!("{byte:02x}")).collect())
}
fn root(store: &Path) -> PathBuf {
    store.join("plugins")
}
fn key(value: &str) -> bool {
    value
        .strip_prefix("version-")
        .is_some_and(|tail| !tail.is_empty() && tail.bytes().all(|byte| byte.is_ascii_hexdigit()))
}

fn entries(root: &Path) -> io::Result<Vec<Value>> {
    match fs::read(root.join("index.json")) {
        Ok(bytes) => serde_json::from_slice(&bytes).map_err(io::Error::other),
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(Vec::new()),
        Err(error) => Err(error),
    }
}

fn publish(root: &Path, entries: &[Value]) -> io::Result<()> {
    let temporary = root.join(format!("index-{}.tmp", nonce()?));
    let result = (|| {
        let mut file = OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&temporary)?;
        serde_json::to_writer(&mut file, entries).map_err(io::Error::other)?;
        file.flush()?;
        fs::rename(&temporary, root.join("index.json"))
    })();
    let _ = fs::remove_file(temporary);
    result
}

fn verify(root: &Path, validate_module: bool) -> io::Result<(PluginManifest, Vec<u8>)> {
    let manifest_path = root.join("plugin.json");
    let metadata = fs::symlink_metadata(&manifest_path)?;
    if !metadata.is_file()
        || metadata.file_type().is_symlink()
        || metadata.len() > crate::plugin_contract::MANIFEST_LIMIT as u64
    {
        return Err(invalid("Invalid plugin manifest file"));
    }
    let bytes = fs::read(manifest_path)?;
    let manifest = PluginManifest::parse(&bytes).map_err(invalid)?;
    let mut expected = BTreeSet::from(["plugin.json".to_owned()]);
    for file in &manifest.files {
        expected.insert(file.path.clone());
        let path = root.join(&file.path);
        let metadata = fs::symlink_metadata(&path)?;
        if !metadata.is_file() || metadata.file_type().is_symlink() || metadata.len() != file.size {
            return Err(invalid("Plugin asset size mismatch"));
        }
        let bytes = fs::read(path)?;
        if format!("{:x}", Sha256::digest(&bytes)) != file.sha256 {
            return Err(invalid("Plugin asset hash mismatch"));
        }
        if file.path == manifest.module && validate_module {
            crate::plugin_runtime::validate_plugin_module(&bytes, &manifest).map_err(invalid)?;
        }
    }
    let mut actual = BTreeSet::new();
    crate::plugin_package::collect_files(root, root, &mut actual)?;
    if actual != expected {
        return Err(invalid("Plugin package contains undeclared files"));
    }
    Ok((manifest, bytes))
}

pub fn install(store: &Path, source: &Path) -> io::Result<Value> {
    let root = root(store);
    let _lock = Lock::open(&root)?;
    fs::create_dir_all(&root)?;
    let temporary = root.join(format!("incoming-{}", nonce()?));
    fs::create_dir(&temporary)?;
    let extraction = if source.is_dir() {
        let mut total = 0_u64;
        let mut count = 0_usize;
        let result = crate::plugin_package::copy_folder(
            source,
            &temporary,
            &mut total,
            &mut count,
            PACKAGE_LIMIT,
        );
        result
    } else {
        crate::plugin_package::unpack_zip(source, &temporary, PACKAGE_LIMIT)
    };
    if let Err(error) = extraction {
        let _ = fs::remove_dir_all(&temporary);
        return Err(error);
    }
    let (manifest, _) = match verify(&temporary, true) {
        Ok(verified) => verified,
        Err(error) => {
            let _ = fs::remove_dir_all(&temporary);
            return Err(error);
        }
    };
    let mut current = entries(&root)?;
    let previous: Vec<_> = current
        .iter()
        .filter(|entry| entry["manifest"]["id"] == manifest.id)
        .cloned()
        .collect();
    current.retain(|entry| entry["manifest"]["id"] != manifest.id);
    let version = format!("version-{}", nonce()?);
    let destination = root.join(&version);
    fs::rename(&temporary, &destination)?;
    current.push(json!({"key":version,"manifest":manifest}));
    if let Err(error) = publish(&root, &current) {
        let _ = fs::remove_dir_all(destination);
        return Err(error);
    }
    for entry in previous {
        collect(&root, &entry);
    }
    Ok(
        json!({"id":manifest.id,"version":manifest.version,"label":manifest.label,"path":destination}),
    )
}

fn collect(root: &Path, entry: &Value) {
    if let Some(key) = entry["key"].as_str().filter(|value| key(value)) {
        let directory = root.join(key);
        if fs::read_dir(&directory).ok().is_some_and(|entries| {
            entries
                .filter_map(Result::ok)
                .any(|item| item.file_name().to_string_lossy().starts_with(".lease-"))
        }) {
            return;
        }
        let _ = fs::remove_dir_all(directory);
    }
}

pub fn list(store: &Path) -> io::Result<Vec<Value>> {
    let root = root(store);
    let _lock = Lock::open(&root)?;
    let mut result = Vec::new();
    for entry in entries(&root)? {
        let key = entry["key"]
            .as_str()
            .filter(|value| key(value))
            .ok_or_else(|| invalid("Invalid plugin store index"))?;
        let directory = root.join(key);
        let (manifest, _) = verify(&directory, false)?;
        result.push(json!({"id":manifest.id,"name":manifest.name,"version":manifest.version,"label":manifest.label,"path":directory}));
    }
    result.sort_by(|left, right| left["id"].as_str().cmp(&right["id"].as_str()));
    Ok(result)
}

pub fn load_all(store: &Path) -> io::Result<Vec<(PluginManifest, PathBuf)>> {
    let root = root(store);
    let _lock = Lock::open(&root)?;
    entries(&root)?
        .iter()
        .map(|entry| {
            let key = entry["key"]
                .as_str()
                .filter(|value| key(value))
                .ok_or_else(|| invalid("Invalid plugin store index"))?;
            let directory = root.join(key);
            let (manifest, _) = verify(&directory, false)?;
            Ok((manifest, directory))
        })
        .collect()
}

pub struct PluginLease {
    pub manifest: PluginManifest,
    pub directory: PathBuf,
    marker: PathBuf,
    root: PathBuf,
    key: String,
}

impl Drop for PluginLease {
    fn drop(&mut self) {
        if let Ok(_lock) = Lock::open(&self.root) {
            let _ = fs::remove_file(&self.marker);
            if entries(&self.root)
                .is_ok_and(|entries| !entries.iter().any(|entry| entry["key"] == self.key))
            {
                collect(&self.root, &json!({"key":self.key}));
            }
        }
    }
}

pub fn acquire(store: &Path, id: &str) -> io::Result<Option<PluginLease>> {
    let root = root(store);
    let _lock = Lock::open(&root)?;
    let current = entries(&root)?;
    let Some(entry) = current.iter().find(|entry| entry["manifest"]["id"] == id) else {
        return Ok(None);
    };
    let key = entry["key"]
        .as_str()
        .filter(|value| key(value))
        .ok_or_else(|| invalid("Invalid plugin store index"))?
        .to_owned();
    let directory = root.join(&key);
    let (manifest, _) = verify(&directory, false)?;
    let marker = directory.join(format!(".lease-{}-{}", std::process::id(), nonce()?));
    OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&marker)?;
    Ok(Some(PluginLease {
        manifest,
        directory,
        marker,
        root,
        key,
    }))
}

pub fn remove(store: &Path, id: &str) -> io::Result<()> {
    let root = root(store);
    let _lock = Lock::open(&root)?;
    let mut current = entries(&root)?;
    let removed: Vec<_> = current
        .iter()
        .filter(|entry| entry["manifest"]["id"] == id)
        .cloned()
        .collect();
    current.retain(|entry| entry["manifest"]["id"] != id);
    publish(&root, &current)?;
    for entry in removed {
        collect(&root, &entry);
    }
    Ok(())
}
