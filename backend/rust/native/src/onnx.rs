use ort::session::{builder::AutoDevicePolicy, Session};
use ort::value::TensorRef;
use std::collections::BTreeMap;
use std::path::Path;

pub struct OnnxSession {
    session: Session,
}

pub struct TensorOutput {
    pub shape: Vec<i64>,
    pub values: Vec<f32>,
}

impl OnnxSession {
    pub fn initialize_runtime(library: &Path) -> Result<(), String> {
        ort::init_from(library)
            .map_err(|error| error.to_string())?
            .commit();
        Ok(())
    }

    pub fn open(model: &[u8]) -> Result<Self, String> {
        let environment =
            ort::environment::Environment::current().map_err(|error| error.to_string())?;
        let gpu_session = Session::builder()
            .map_err(|error| error.to_string())?
            .with_auto_device(AutoDevicePolicy::PreferGPU)
            .map_err(|error| error.to_string())?
            .commit_from_memory(model);
        let session = match gpu_session {
            Ok(session) => session,
            Err(gpu_error) => {
                let devices: Vec<_> = environment
                    .devices()
                    .filter(|device| device.ep().ok() == Some("CPUExecutionProvider"))
                    .collect();
                if devices.is_empty() {
                    return Err(format!(
                        "GPU session failed ({gpu_error}); ONNX Runtime CPU device unavailable"
                    ));
                }
                Session::builder()
                    .map_err(|error| error.to_string())?
                    .with_devices(devices, None)
                    .map_err(|error| error.to_string())?
                    .commit_from_memory(model)
                    .map_err(|error| error.to_string())?
            }
        };
        Ok(Self { session })
    }

    pub fn inputs(&self) -> Vec<String> {
        self.session
            .inputs()
            .iter()
            .map(|input| input.name().to_owned())
            .collect()
    }

    pub fn outputs(&self) -> Vec<String> {
        self.session
            .outputs()
            .iter()
            .map(|output| output.name().to_owned())
            .collect()
    }

    pub fn run_many(
        &mut self,
        inputs: Vec<(String, Vec<i64>, Vec<f32>)>,
    ) -> Result<BTreeMap<String, TensorOutput>, String> {
        let tensors = inputs
            .into_iter()
            .map(|(name, shape, values)| {
                let tensor = ort::value::Tensor::from_array((shape, values))
                    .map_err(|error| error.to_string())?;
                Ok((name, tensor))
            })
            .collect::<Result<Vec<_>, String>>()?;
        let outputs = self
            .session
            .run(tensors)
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
