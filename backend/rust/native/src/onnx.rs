use crate::onnx_device::{self, Device, Measured, Times};
use crate::onnx_device_store;
use ort::session::Session;
use ort::value::TensorRef;
use std::collections::BTreeMap;
use std::path::Path;
use std::time::Instant;

type Input = (String, Vec<i64>, Vec<f32>);
type Outputs = BTreeMap<String, TensorOutput>;

enum Tuning {
    /// Waiting for the first input to compare devices.
    Pending {
        key: String,
        model: Vec<u8>,
        load_ms: f64,
    },
    /// The first video was too short to justify comparing devices.
    Short {
        run_ms: f64,
    },
    Done {
        device: Device,
        measured: Measured,
    },
}

pub struct OnnxSession {
    session: Session,
    tuning: Option<Tuning>,
}

pub struct TensorOutput {
    pub shape: Vec<i64>,
    pub values: Vec<f32>,
}

impl OnnxSession {
    pub fn initialize_runtime(library: &Path) -> Result<(), String> {
        if let Some(marker) = std::env::var_os("CVVAL_INTERNAL_ORT_STAGE") {
            std::fs::write(marker, "runtime load").map_err(|error| error.to_string())?;
        }
        let loaded = ort::init_from(library).map(|runtime| runtime.commit());
        if let Some(marker) = std::env::var_os("CVVAL_INTERNAL_ORT_STAGE") {
            std::fs::remove_file(marker).map_err(|error| error.to_string())?;
        }
        loaded.map_err(|error| error.to_string())?;
        Ok(())
    }

    pub fn open(model: &[u8]) -> Result<Self, String> {
        let session = if std::env::var_os("CVVAL_INTERNAL_ORT_CPU").is_some() {
            onnx_device::create(Device::Cpu, model)?
        } else {
            let gpu = guarded("GPU session creation", || {
                onnx_device::create(Device::Gpu, model)
            })?;
            match gpu {
                Ok(session) => session,
                Err(error) => onnx_device::create(Device::Cpu, model).map_err(|cpu| {
                    format!("GPU session failed ({error}); CPU session failed ({cpu})")
                })?,
            }
        };
        Ok(Self {
            session,
            tuning: None,
        })
    }

    /// Opens a model that runs too rarely to repay choosing or loading another device.
    pub fn open_cpu(model: &[u8]) -> Result<Self, String> {
        Ok(Self {
            session: onnx_device::create(Device::Cpu, model)?,
            tuning: None,
        })
    }

    /// Opens the model on the device expected to finish first. Without a saved measurement it
    /// starts on the CPU and compares devices on the first real input. `digest` identifies the
    /// model files.
    pub fn open_tuned(digest: &str, model: Vec<u8>) -> Result<Self, String> {
        if !onnx_device::enabled() {
            return Self::open(&model);
        }
        let key = onnx_device_store::key(digest);
        let saved = onnx_device_store::load(&key);
        let device = saved.as_ref().map_or(Device::Cpu, |measured| {
            onnx_device::choose(measured, onnx_device::frames(), None)
        });
        let started = Instant::now();
        let Ok(session) = create(device, &model)? else {
            return Self::open(&model);
        };
        let load_ms = started.elapsed().as_secs_f64() * 1000.0;
        let tuning = match saved {
            Some(measured) => Tuning::Done { device, measured },
            None => Tuning::Pending {
                key,
                model,
                load_ms,
            },
        };
        Ok(Self {
            session,
            tuning: Some(tuning),
        })
    }

    /// Whether this loaded session is still a good choice for the configured frame count.
    pub fn suits(&self) -> bool {
        let frames = onnx_device::frames();
        match &self.tuning {
            Some(Tuning::Done { device, measured }) => {
                onnx_device::choose(measured, frames, Some(*device)) == *device
            }
            Some(Tuning::Short { run_ms }) => !onnx_device::worth_measuring(*run_ms, frames),
            Some(Tuning::Pending { .. }) | None => true,
        }
    }

    /// Runs the first input on each device and keeps the best one for the whole analysis.
    fn tune(
        &mut self,
        key: &str,
        model: &[u8],
        load_ms: f64,
        inputs: Vec<Input>,
    ) -> Result<Outputs, String> {
        let frames = onnx_device::frames();
        let started = Instant::now();
        let first = run(&mut self.session, inputs.clone())?;
        let run_ms = started.elapsed().as_secs_f64() * 1000.0;
        if !onnx_device::worth_measuring(run_ms, frames) {
            self.tuning = Some(Tuning::Short { run_ms });
            return Ok(first);
        }
        let (mut output, run_ms) = measure(&mut self.session, &inputs)?;
        let mut device = Device::Cpu;
        let mut measured = Measured::from([(device, Times { load_ms, run_ms })]);
        for candidate in onnx_device::accelerators() {
            let result = guarded("device measurement", || {
                let started = Instant::now();
                let mut session = onnx_device::create(candidate, model)?;
                let load_ms = started.elapsed().as_secs_f64() * 1000.0;
                run(&mut session, inputs.clone())?;
                let (output, run_ms) = measure(&mut session, &inputs)?;
                Ok::<_, String>((session, output, Times { load_ms, run_ms }))
            })?;
            let Ok((session, candidate_output, times)) = result else {
                continue;
            };
            if !onnx_device::agrees(&first, &candidate_output) {
                continue;
            }
            measured.insert(candidate, times);
            if onnx_device::choose(&measured, frames, None) == candidate {
                self.session = session;
                output = candidate_output;
                device = candidate;
            }
        }
        onnx_device_store::save(key, &measured);
        self.tuning = Some(Tuning::Done { device, measured });
        Ok(output)
    }

    pub fn inputs(&self) -> Vec<String> {
        self.session
            .inputs()
            .iter()
            .map(|input| input.name().to_owned())
            .collect()
    }

    pub fn input_shape(&self, name: &str) -> Option<Vec<i64>> {
        let inputs = self.session.inputs();
        let input = inputs.iter().find(|input| input.name() == name)?;
        input.dtype().tensor_shape().map(|shape| shape.to_vec())
    }

    pub fn outputs(&self) -> Vec<String> {
        self.session
            .outputs()
            .iter()
            .map(|output| output.name().to_owned())
            .collect()
    }

    pub fn run_many(&mut self, inputs: Vec<Input>) -> Result<Outputs, String> {
        match self.tuning.take() {
            Some(Tuning::Pending {
                key,
                model,
                load_ms,
            }) => self.tune(&key, &model, load_ms, inputs),
            tuning => {
                self.tuning = tuning;
                run(&mut self.session, inputs)
            }
        }
    }

    pub fn run(
        &mut self,
        name: &str,
        shape: &[i64],
        data: &[f32],
    ) -> Result<BTreeMap<String, TensorOutput>, String> {
        let tensor = TensorRef::from_array_view((shape.to_vec(), data))
            .map_err(|error| error.to_string())?;
        let outputs = self
            .session
            .run(ort::inputs![name => tensor])
            .map_err(|error| error.to_string())?;
        let mut result = BTreeMap::new();
        for (name, tensor) in outputs.iter() {
            let (shape, values) = tensor
                .try_extract_tensor::<f32>()
                .map_err(|error| error.to_string())?;
            if values.len() > 16 * 1024 * 1024 {
                return Err("Unsupported ONNX output tensor".into());
            }
            result.insert(
                name.to_owned(),
                TensorOutput {
                    shape: shape.to_vec(),
                    values: values.to_vec(),
                },
            );
        }
        Ok(result)
    }
}

/// Marks work that may crash inside a GPU driver, so the parent process can retry on the CPU.
fn guarded<T>(stage: &str, work: impl FnOnce() -> T) -> Result<T, String> {
    let Some(marker) = std::env::var_os("CVVAL_INTERNAL_ORT_STAGE") else {
        return Ok(work());
    };
    std::fs::write(&marker, stage).map_err(|error| error.to_string())?;
    let result = work();
    std::fs::remove_file(marker).map_err(|error| error.to_string())?;
    Ok(result)
}

fn create(device: Device, model: &[u8]) -> Result<Result<Session, String>, String> {
    match device {
        Device::Cpu => Ok(onnx_device::create(device, model)),
        _ => guarded("GPU session creation", || {
            onnx_device::create(device, model)
        }),
    }
}

/// Returns the last output and the fastest of three runs.
fn measure(session: &mut Session, inputs: &[Input]) -> Result<(Outputs, f64), String> {
    let mut best = f64::INFINITY;
    let mut output = Outputs::new();
    for _ in 0..3 {
        let inputs = inputs.to_vec();
        let started = Instant::now();
        output = run(session, inputs)?;
        best = best.min(started.elapsed().as_secs_f64() * 1000.0);
    }
    Ok((output, best))
}

fn run(session: &mut Session, inputs: Vec<Input>) -> Result<Outputs, String> {
    let tensors = inputs
        .into_iter()
        .map(|(name, shape, values)| {
            let tensor = ort::value::Tensor::from_array((shape, values))
                .map_err(|error| error.to_string())?;
            Ok((name, tensor))
        })
        .collect::<Result<Vec<_>, String>>()?;
    let outputs = session.run(tensors).map_err(|error| error.to_string())?;
    let mut result = BTreeMap::new();
    for (name, tensor) in outputs.iter() {
        let (shape, values) = tensor
            .try_extract_tensor::<f32>()
            .map_err(|error| error.to_string())?;
        if values.len() > 16 * 1024 * 1024 {
            return Err("Unsupported ONNX output tensor".into());
        }
        result.insert(
            name.to_owned(),
            TensorOutput {
                shape: shape.to_vec(),
                values: values.to_vec(),
            },
        );
    }
    Ok(result)
}
