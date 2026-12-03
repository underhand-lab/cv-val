use fs4::FileExt;
use serde_json::Value;
use std::{
    fs::{self, File, OpenOptions},
    io,
    path::{Path, PathBuf},
    thread,
    time::{Duration, Instant},
};

pub(crate) struct Lock {
    _file: File,
}
impl Lock {
    pub(crate) fn open(root: &Path) -> io::Result<Self> {
        fs::create_dir_all(root)?;
        let file = OpenOptions::new()
            .read(true)
            .write(true)
            .create(true)
            .truncate(false)
            .open(root.join("store.lock"))?;
        let deadline = Instant::now() + Duration::from_secs(120);
        loop {
            match FileExt::try_lock(&file) {
                Ok(()) => break,
                Err(fs4::TryLockError::WouldBlock) if Instant::now() < deadline => {
                    thread::sleep(Duration::from_millis(25));
                }
                Err(fs4::TryLockError::WouldBlock) => {
                    return Err(io::Error::new(
                        io::ErrorKind::TimedOut,
                        "Could not lock model store",
                    ));
                }
                Err(fs4::TryLockError::Error(error)) => return Err(error),
            }
        }
        Ok(Self { _file: file })
    }
}

pub struct ModelLease {
    pub directory: PathBuf,
    pub manifest: Vec<u8>,
    marker: PathBuf,
    root: PathBuf,
}
impl Drop for ModelLease {
    fn drop(&mut self) {
        if let Ok(_lock) = Lock::open(&self.root) {
            let _ = fs::remove_file(&self.marker);
            if let Some(key) = self.directory.file_name().and_then(|name| name.to_str()) {
                if crate::store_models::entries(&self.root)
                    .is_ok_and(|entries| !entries.iter().any(|entry| entry["key"] == key))
                {
                    let _ =
                        crate::store_models::collect(&self.root, &serde_json::json!({"key": key}));
                }
            }
        }
    }
}

pub fn acquire(root: &Path, id: &str) -> io::Result<Option<ModelLease>> {
    if !root.join("index.json").exists() {
        return Ok(None);
    }
    let _lock = Lock::open(root)?;
    let source = fs::read(root.join("index.json"))?;
    let entries: Vec<Value> = serde_json::from_slice(&source).map_err(io::Error::other)?;
    let Some(entry) = entries
        .iter()
        .find(|entry| entry["manifest"]["id"] == id && entry["manifest"]["schemaVersion"] == 3)
    else {
        return Ok(None);
    };
    let key = entry["key"]
        .as_str()
        .ok_or_else(|| io::Error::other("Invalid model store index"))?;
    if !key.strip_prefix("version-").is_some_and(|suffix| {
        !suffix.is_empty() && suffix.bytes().all(|byte| byte.is_ascii_alphanumeric())
    }) {
        return Err(io::Error::other("Invalid model store key"));
    }
    let manifest = serde_json::to_vec(&entry["manifest"]).map_err(io::Error::other)?;
    let directory = root.join(key);
    cvval_native_validate(&directory, &manifest)?;
    let mut nonce = [0_u8; 16];
    getrandom::getrandom(&mut nonce).map_err(|error| io::Error::other(error.to_string()))?;
    let token: String = nonce.iter().map(|byte| format!("{byte:02x}")).collect();
    let marker = directory.join(format!(".lease-{}-{token}", std::process::id()));
    fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&marker)?;
    Ok(Some(ModelLease {
        directory,
        manifest,
        marker,
        root: root.to_owned(),
    }))
}

fn cvval_native_validate(directory: &Path, manifest: &[u8]) -> io::Result<()> {
    crate::package::open_package_bytes(directory, manifest, &Default::default()).map(|_| ())
}
