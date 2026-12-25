//! Picks the ONNX Runtime device for each model from measured load and run times.
use crate::onnx::TensorOutput;
use ort::memory::DeviceType;
use ort::session::{builder::AutoDevicePolicy, Session};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

/// Assumed length when frames are still being decoded and the total is unknown.
const UNKNOWN_FRAMES: u64 = 1000;
/// Below this much CPU work, measuring other devices costs more than it can save.
const MIN_CPU_WORK_MS: f64 = 10_000.0;
/// An accelerator must beat the CPU by this factor, so timing noise does not decide.
const ACCELERATOR_MARGIN: f64 = 0.9;
/// Half-precision accelerators differ from the CPU by up to about 0.007 on the bundled models.
const MAX_DIFFERENCE: f64 = 0.03;

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Device {
    Cpu,
    /// ONNX Runtime's PreferGPU policy, which may mix devices.
    Gpu,
    Npu,
}

#[derive(Clone, Copy, Debug, Serialize, Deserialize)]
pub struct Times {
    pub load_ms: f64,
    pub run_ms: f64,
}

pub type Measured = BTreeMap<Device, Times>;

struct Settings {
    store: PathBuf,
    frames: Option<u64>,
}

static SETTINGS: Mutex<Option<Settings>> = Mutex::new(None);

/// Enables device selection for sessions opened after this call. `frames` is the number of
/// frames about to be analyzed, or `None` while it is unknown.
pub fn configure(store: &Path, frames: Option<u64>) {
    *SETTINGS.lock().unwrap() = Some(Settings {
        store: store.to_owned(),
        frames,
    });
}

/// Folder that keeps the measurements, when selection is enabled.
pub(crate) fn store() -> Option<PathBuf> {
    let settings = SETTINGS.lock().unwrap();
    settings.as_ref().map(|settings| settings.store.clone())
}

pub(crate) fn enabled() -> bool {
    std::env::var_os("CVVAL_INTERNAL_ORT_CPU").is_none() && SETTINGS.lock().unwrap().is_some()
}

pub(crate) fn frames() -> u64 {
    let settings = SETTINGS.lock().unwrap();
    settings
        .as_ref()
        .and_then(|settings| settings.frames)
        .unwrap_or(UNKNOWN_FRAMES)
}

pub(crate) fn worth_measuring(cpu_run_ms: f64, frames: u64) -> bool {
    cpu_run_ms * frames as f64 >= MIN_CPU_WORK_MS
}

/// Returns the device that finishes first. A device that is already `loaded` has no load cost.
pub(crate) fn choose(devices: &Measured, frames: u64, loaded: Option<Device>) -> Device {
    let total = |device: &Device, times: &Times| {
        let load = if loaded == Some(*device) {
            0.0
        } else {
            times.load_ms
        };
        let margin = if *device == Device::Cpu {
            ACCELERATOR_MARGIN
        } else {
            1.0
        };
        (load + times.run_ms * frames as f64) * margin
    };
    devices
        .iter()
        .min_by(|a, b| total(a.0, a.1).total_cmp(&total(b.0, b.1)))
        .map_or(Device::Cpu, |(device, _)| *device)
}

/// Rejects a device whose raw output differs from the CPU beyond normal precision loss.
pub(crate) fn agrees(
    cpu: &BTreeMap<String, TensorOutput>,
    other: &BTreeMap<String, TensorOutput>,
) -> bool {
    cpu.len() == other.len()
        && cpu.iter().all(|(name, a)| {
            other.get(name).is_some_and(|b| {
                a.shape == b.shape
                    && a.values.len() == b.values.len()
                    && difference(&a.values, &b.values) <= MAX_DIFFERENCE
            })
        })
}

/// Total absolute difference relative to the total magnitude of the reference.
fn difference(reference: &[f32], values: &[f32]) -> f64 {
    let (mut error, mut size) = (0.0, f64::MIN_POSITIVE);
    for (a, b) in reference.iter().zip(values) {
        if !b.is_finite() {
            return f64::INFINITY;
        }
        error += f64::from((a - b).abs());
        size += f64::from(a.abs());
    }
    error / size
}

/// Lists accelerators to compare with the CPU.
pub(crate) fn accelerators() -> Vec<Device> {
    let Ok(environment) = ort::environment::Environment::current() else {
        return Vec::new();
    };
    let has = |kind| {
        environment
            .devices()
            .any(|device| device.hardware_device().ty() == kind)
    };
    let mut found = Vec::new();
    if has(DeviceType::GPU) {
        found.push(Device::Gpu);
    }
    if has(DeviceType::NPU) {
        found.push(Device::Npu);
    }
    found
}

pub(crate) fn create(device: Device, model: &[u8]) -> Result<Session, String> {
    let builder = Session::builder().map_err(|error| error.to_string())?;
    let mut builder = if device == Device::Gpu {
        builder
            .with_auto_device(AutoDevicePolicy::PreferGPU)
            .map_err(|error| error.to_string())?
    } else {
        let environment =
            ort::environment::Environment::current().map_err(|error| error.to_string())?;
        let selected: Vec<_> = environment
            .devices()
            .filter(|candidate| match device {
                Device::Npu => candidate.hardware_device().ty() == DeviceType::NPU,
                _ => candidate.ep().ok() == Some("CPUExecutionProvider"),
            })
            .take(1)
            .collect();
        if selected.is_empty() {
            return Err(format!("ONNX Runtime {device:?} device unavailable"));
        }
        builder
            .with_devices(selected, None)
            .map_err(|error| error.to_string())?
    };
    builder
        .commit_from_memory(model)
        .map_err(|error| error.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn measured() -> Measured {
        let times = |load_ms, run_ms| Times { load_ms, run_ms };
        BTreeMap::from([
            (Device::Cpu, times(100.0, 28.0)),
            (Device::Gpu, times(300.0, 50.0)),
            (Device::Npu, times(2300.0, 17.0)),
        ])
    }

    #[test]
    fn weighs_load_time_against_frame_count() {
        assert_eq!(choose(&measured(), 40, None), Device::Cpu);
        assert_eq!(choose(&measured(), 1000, None), Device::Npu);
        assert_eq!(choose(&measured(), 40, Some(Device::Npu)), Device::Npu);
        assert_eq!(choose(&measured(), 1000, Some(Device::Cpu)), Device::Npu);
    }

    #[test]
    fn rejects_wrong_output() {
        let output = |values: Vec<f32>| {
            BTreeMap::from([(
                "out".to_owned(),
                TensorOutput {
                    shape: vec![2],
                    values,
                },
            )])
        };
        let cpu = output(vec![100.0, 0.5]);
        assert!(agrees(&cpu, &output(vec![100.1, 0.5])));
        assert!(!agrees(&cpu, &output(vec![110.0, 0.5])));
        assert!(!agrees(&cpu, &output(vec![100.0, f32::NAN])));
    }
}
