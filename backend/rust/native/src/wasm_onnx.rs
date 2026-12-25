//! Lets a package's Wasm engine run its ONNX models on the host's ONNX Runtime.
use crate::{onnx::OnnxSession, wasm_host::HostState};
use anyhow::{anyhow, Error};
use wasmtime::{Caller, Extern, Linker, Memory};

pub struct OnnxModel {
    session: OnnxSession,
    input: String,
    shape: Vec<i64>,
    output_names: Vec<String>,
    outputs: Vec<Vec<f32>>,
}

impl OnnxModel {
    pub fn new(session: OnnxSession) -> Result<Self, String> {
        let [input] = <[String; 1]>::try_from(session.inputs())
            .map_err(|_| "Engine model must have exactly one input")?;
        let shape = session
            .input_shape(&input)
            .filter(|shape| shape.iter().all(|size| *size > 0))
            .ok_or("Engine model must have a fixed input shape")?;
        Ok(Self {
            output_names: session.outputs(),
            session,
            input,
            shape,
            outputs: Vec::new(),
        })
    }

    pub fn suits(&self) -> bool {
        self.session.suits()
    }

    fn run(&mut self, values: Vec<f32>) -> Result<(), String> {
        self.outputs.clear();
        let mut result =
            self.session
                .run_many(vec![(self.input.clone(), self.shape.clone(), values)])?;
        for name in &self.output_names {
            let output = result.remove(name).ok_or("Missing ONNX output")?;
            self.outputs.push(output.values);
        }
        Ok(())
    }
}

fn memory(caller: &mut Caller<'_, HostState>) -> Result<Memory, Error> {
    match caller.get_export("memory") {
        Some(Extern::Memory(memory)) => Ok(memory),
        _ => Err(anyhow!("Missing Wasm memory")),
    }
}

fn index(value: i32) -> Result<usize, Error> {
    usize::try_from(value).map_err(|_| anyhow!("Invalid ONNX host call"))
}

fn run(
    mut caller: Caller<'_, HostState>,
    model: i32,
    input: i32,
    count: i32,
) -> Result<i32, Error> {
    let (model, input, count) = (index(model)?, index(input)?, index(count)?);
    let expected = caller
        .data()
        .onnx
        .get(model)
        .map(|model| model.shape.iter().product::<i64>())
        .ok_or_else(|| anyhow!("Unknown ONNX model"))?;
    if i64::try_from(count).ok() != Some(expected) {
        return Err(anyhow!("Invalid ONNX input size"));
    }
    let bytes = memory(&mut caller)?
        .data(&caller)
        .get(input..)
        .and_then(|bytes| bytes.get(..count.checked_mul(4)?))
        .ok_or_else(|| anyhow!("Invalid memory range"))?;
    let values = bytes
        .chunks_exact(4)
        .map(|bytes| f32::from_le_bytes(bytes.try_into().unwrap()))
        .collect();
    caller.data_mut().onnx[model]
        .run(values)
        .map_err(|error| anyhow!("ONNX inference failed: {error}"))?;
    Ok(0)
}

fn read(
    mut caller: Caller<'_, HostState>,
    model: i32,
    output: i32,
    target: i32,
    capacity: i32,
) -> Result<i32, Error> {
    let (model, output) = (index(model)?, index(output)?);
    let (target, capacity) = (index(target)?, index(capacity)?);
    let values = caller
        .data()
        .onnx
        .get(model)
        .and_then(|model| model.outputs.get(output))
        .filter(|values| values.len() <= capacity)
        .ok_or_else(|| anyhow!("Unavailable ONNX output"))?;
    let count = values.len() as i32;
    let bytes: Vec<u8> = values
        .iter()
        .flat_map(|value| value.to_le_bytes())
        .collect();
    memory(&mut caller)?
        .write(&mut caller, target, &bytes)
        .map_err(|_| anyhow!("Invalid memory range"))?;
    Ok(count)
}

pub fn define(linker: &mut Linker<HostState>) -> Result<(), String> {
    linker
        .func_wrap("cvval_onnx", "run", run)
        .map_err(|error| error.to_string())?;
    linker
        .func_wrap("cvval_onnx", "read", read)
        .map_err(|error| error.to_string())?;
    Ok(())
}
