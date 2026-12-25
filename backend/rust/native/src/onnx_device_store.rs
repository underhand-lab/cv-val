//! Keeps device measurements between runs, in the model store.
use crate::onnx_device::{self, Device, Measured};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

const FILE: &str = "onnx-devices.json";
const MAX_AGE_SECONDS: u64 = 30 * 24 * 60 * 60;

#[derive(Serialize, Deserialize)]
struct Record {
    measured_at: u64,
    devices: Measured,
}

/// Identifies a model on this machine and runtime. `model` is the digest of its files.
pub(crate) fn key(model: &str) -> String {
    let mut hash = Sha256::new();
    let cores = std::thread::available_parallelism().map_or(0, usize::from);
    hash.update(format!(
        "{model}\n{}\n{} {} {cores}\n",
        ort::info(),
        std::env::consts::OS,
        std::env::consts::ARCH
    ));
    if let Ok(environment) = ort::environment::Environment::current() {
        for device in environment.devices() {
            let hardware = device.hardware_device();
            hash.update(format!(
                "{} {:?} {} {}\n",
                device.ep().unwrap_or_default(),
                hardware.ty(),
                hardware.vendor().unwrap_or_default(),
                hardware.id()
            ));
        }
    }
    format!("{:x}", hash.finalize())
}

fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |elapsed| elapsed.as_secs())
}

fn path() -> Option<PathBuf> {
    onnx_device::store().map(|store| store.join(FILE))
}

fn read(path: &Path) -> BTreeMap<String, Record> {
    let now = now();
    let mut records: BTreeMap<String, Record> = std::fs::read(path)
        .ok()
        .and_then(|bytes| serde_json::from_slice(&bytes).ok())
        .unwrap_or_default();
    records.retain(|_, record| {
        record.measured_at <= now
            && now - record.measured_at < MAX_AGE_SECONDS
            && record.devices.contains_key(&Device::Cpu)
    });
    records
}

pub(crate) fn load(key: &str) -> Option<Measured> {
    read(&path()?).remove(key).map(|record| record.devices)
}

/// Saves a measurement. Failure only means measuring again next time.
pub(crate) fn save(key: &str, devices: &Measured) {
    let Some(path) = path() else { return };
    let mut records = read(&path);
    records.insert(
        key.to_owned(),
        Record {
            measured_at: now(),
            devices: devices.clone(),
        },
    );
    let temporary = path.with_extension(format!("{}.tmp", std::process::id()));
    let saved = path
        .parent()
        .map_or(Ok(()), std::fs::create_dir_all)
        .and_then(|()| std::fs::write(&temporary, serde_json::to_vec(&records)?))
        .and_then(|()| std::fs::rename(&temporary, &path));
    if saved.is_err() {
        let _ = std::fs::remove_file(&temporary);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_saved_measurements_and_ignores_damage() {
        let store = std::env::temp_dir().join(format!("cvval-devices-{}", std::process::id()));
        onnx_device::configure(&store, None);
        assert!(load("a").is_none());
        let measured = Measured::from([(
            Device::Cpu,
            onnx_device::Times {
                load_ms: 100.0,
                run_ms: 17.0,
            },
        )]);
        save("a", &measured);
        save("b", &measured);
        assert_eq!(load("a").unwrap()[&Device::Cpu].run_ms, 17.0);
        let mut records = read(&store.join(FILE));
        records.get_mut("b").unwrap().measured_at -= MAX_AGE_SECONDS;
        std::fs::write(store.join(FILE), serde_json::to_vec(&records).unwrap()).unwrap();
        assert!(load("a").is_some() && load("b").is_none());
        std::fs::write(store.join(FILE), "{").unwrap();
        assert!(load("a").is_none());
        std::fs::remove_dir_all(store).unwrap();
    }
}
