use serde_json::Value;
use std::{ffi::{c_char, c_int, c_void, CString}, fs, io, path::{Path, PathBuf}, ptr};

type Database = c_void;
#[link(name = "sqlite3")]
unsafe extern "C" {
    fn sqlite3_open(filename: *const c_char, db: *mut *mut Database) -> c_int;
    fn sqlite3_close(db: *mut Database) -> c_int;
    fn sqlite3_busy_timeout(db: *mut Database, ms: c_int) -> c_int;
    fn sqlite3_exec(db: *mut Database, sql: *const c_char, callback: *mut c_void, arg: *mut c_void, error: *mut *mut c_char) -> c_int;
}

pub(crate) struct Lock(*mut Database);
impl Lock {
    pub(crate) fn open(root: &Path) -> io::Result<Self> {
        fs::create_dir_all(root)?;
        let filename = CString::new(root.join("store-lock.sqlite").to_string_lossy().as_bytes()).map_err(|_| io::Error::other("Invalid model store path"))?;
        let mut db = ptr::null_mut();
        if unsafe { sqlite3_open(filename.as_ptr(), &mut db) } != 0 {
            if !db.is_null() { unsafe { sqlite3_close(db); } }
            return Err(io::Error::other("Could not open model store lock"));
        }
        let lock = Self(db);
        unsafe { sqlite3_busy_timeout(db, 120_000); }
        let sql = c"BEGIN IMMEDIATE";
        if unsafe { sqlite3_exec(db, sql.as_ptr(), ptr::null_mut(), ptr::null_mut(), ptr::null_mut()) } != 0 {
            return Err(io::Error::other("Could not lock model store"));
        }
        Ok(lock)
    }
}
impl Drop for Lock { fn drop(&mut self) { unsafe { sqlite3_close(self.0); } } }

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
                if crate::store_models::entries(&self.root).is_ok_and(|entries| !entries.iter().any(|entry| entry["key"] == key)) {
                    let _ = crate::store_models::collect(&self.root, &serde_json::json!({"key": key}));
                }
            }
        }
    }
}

pub fn acquire(root: &Path, id: &str) -> io::Result<Option<ModelLease>> {
    if !root.join("index.json").exists() { return Ok(None); }
    let _lock = Lock::open(root)?;
    let source = fs::read(root.join("index.json"))?;
    let entries: Vec<Value> = serde_json::from_slice(&source).map_err(io::Error::other)?;
    let Some(entry) = entries.iter().find(|entry| entry["manifest"]["id"] == id && entry["manifest"]["schemaVersion"] == 3) else { return Ok(None) };
    let key = entry["key"].as_str().ok_or_else(|| io::Error::other("Invalid model store index"))?;
    if !key.strip_prefix("version-").is_some_and(|suffix| !suffix.is_empty() && suffix.bytes().all(|byte| byte.is_ascii_alphanumeric())) {
        return Err(io::Error::other("Invalid model store key"));
    }
    let manifest = serde_json::to_vec(&entry["manifest"]).map_err(io::Error::other)?;
    let directory = root.join(key);
    cvval_native_validate(&directory, &manifest)?;
    let mut nonce = [0_u8; 16];
    getrandom::getrandom(&mut nonce).map_err(|error| io::Error::other(error.to_string()))?;
    let token: String = nonce.iter().map(|byte| format!("{byte:02x}")).collect();
    let marker = directory.join(format!(".lease-{}-{token}", std::process::id()));
    fs::OpenOptions::new().write(true).create_new(true).open(&marker)?;
    Ok(Some(ModelLease { directory, manifest, marker, root: root.to_owned() }))
}

fn cvval_native_validate(directory: &Path, manifest: &[u8]) -> io::Result<()> {
    crate::package::open_package_bytes(directory, manifest, &Default::default()).map(|_| ())
}
