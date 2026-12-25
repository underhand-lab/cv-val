use crate::{
    frame_cache::Frame,
    wasm_bridge,
    wasm_host::{self, HostState},
    wasm_onnx::OnnxModel,
};
use std::collections::BTreeMap;
use wasmtime::{Instance, Memory, Store, TypedFunc};

const FUEL: u64 = 50_000_000_000;
const OUTPUT_LIMIT: usize = 16 * 1024 * 1024;

pub struct WasmBackend {
    store: Store<HostState>,
    memory: Memory,
    alloc: TypedFunc<i32, i32>,
    free: TypedFunc<(i32, i32), ()>,
    init: TypedFunc<(i32, i32), i32>,
    process: TypedFunc<(i32, i32, i32, i32, f64), i32>,
    ptr: TypedFunc<(), i32>,
    len: TypedFunc<(), i32>,
    dispose: TypedFunc<(), ()>,
    reset: Option<TypedFunc<(), i32>>,
}

impl WasmBackend {
    pub fn new(
        engine: &[u8],
        bridge: &[u8],
        functions: &[String],
        assets: BTreeMap<String, Vec<u8>>,
        options: &[u8],
    ) -> Result<Self, String> {
        Self::with_onnx(engine, bridge, functions, assets, options, Vec::new())
    }

    /// Opens an engine that runs `models` on the host.
    pub fn with_onnx(
        engine: &[u8],
        bridge: &[u8],
        functions: &[String],
        assets: BTreeMap<String, Vec<u8>>,
        options: &[u8],
        models: Vec<OnnxModel>,
    ) -> Result<Self, String> {
        let total = crate::wasm_limits::memory_limit(engine)?
            .checked_add(crate::wasm_limits::memory_limit(bridge)?)
            .ok_or("Wasm memory limit overflow")?;
        if total > 8192 {
            return Err("Combined Wasm memory exceeds limit".into());
        }
        let (mut store, linked_engine) = wasm_host::instantiate(engine)?;
        store.data_mut().onnx = models;
        let instance = wasm_bridge::link(&mut store, linked_engine, bridge, functions, assets)?;
        let mut backend = Self::from_instance(store, instance)?;
        backend.invoke(options, None)?;
        Ok(backend)
    }

    fn from_instance(mut store: Store<HostState>, instance: Instance) -> Result<Self, String> {
        let memory = instance
            .get_memory(&mut store, "memory")
            .ok_or("Missing backend memory")?;
        let alloc = instance
            .get_typed_func(&mut store, "cv_alloc")
            .map_err(|e| e.to_string())?;
        let free = instance
            .get_typed_func(&mut store, "cv_free")
            .map_err(|e| e.to_string())?;
        let init = instance
            .get_typed_func(&mut store, "cv_init")
            .map_err(|e| e.to_string())?;
        let process = instance
            .get_typed_func(&mut store, "cv_process")
            .map_err(|e| e.to_string())?;
        let ptr = instance
            .get_typed_func(&mut store, "cv_output_ptr")
            .map_err(|e| e.to_string())?;
        let len = instance
            .get_typed_func(&mut store, "cv_output_len")
            .map_err(|e| e.to_string())?;
        let dispose = instance
            .get_typed_func(&mut store, "cv_dispose")
            .map_err(|e| e.to_string())?;
        let reset = instance.get_typed_func(&mut store, "cv_reset").ok();
        store.data_mut().allow_assets = false;
        Ok(Self {
            store,
            memory,
            alloc,
            free,
            init,
            process,
            ptr,
            len,
            dispose,
            reset,
        })
    }

    /// Whether the loaded devices still fit the number of frames about to be analyzed.
    pub fn suits(&self) -> bool {
        self.store.data().onnx.iter().all(OnnxModel::suits)
    }

    pub fn reset(&mut self) -> Result<(), String> {
        self.store.set_fuel(FUEL).map_err(|e| e.to_string())?;
        let reset = self
            .reset
            .as_ref()
            .ok_or("Wasm backend does not support reset")?;
        if reset.call(&mut self.store, ()).map_err(|e| e.to_string())? != 0
            || self
                .len
                .call(&mut self.store, ())
                .map_err(|e| e.to_string())?
                != 0
        {
            return Err("Wasm backend reset failed".into());
        }
        Ok(())
    }

    pub fn process(
        &mut self,
        frame: &Frame,
        width: u32,
        height: u32,
        timestamp_ms: f64,
    ) -> Result<serde_json::Value, String> {
        let expected = (width as usize)
            .checked_mul(height as usize)
            .and_then(|n| n.checked_mul(3))
            .ok_or("Invalid frame")?;
        if expected == 0
            || expected > 64 * 1024 * 1024
            || frame.pixels.len() != expected
            || !timestamp_ms.is_finite()
            || timestamp_ms < 0.0
        {
            return Err("Invalid frame".into());
        }
        self.invoke(&frame.pixels, Some((width, height, timestamp_ms)))?
            .ok_or("Missing backend output".into())
    }

    fn invoke(
        &mut self,
        input: &[u8],
        frame: Option<(u32, u32, f64)>,
    ) -> Result<Option<serde_json::Value>, String> {
        self.store.set_fuel(FUEL).map_err(|e| e.to_string())?;
        let len = i32::try_from(input.len()).map_err(|_| "Input too large")?;
        let pointer = self
            .alloc
            .call(&mut self.store, len)
            .map_err(|e| e.to_string())?;
        if pointer <= 0 {
            return Err("Wasm allocation failed".into());
        }
        let result = (|| {
            self.memory
                .write(&mut self.store, pointer as usize, input)
                .map_err(|e| e.to_string())?;
            self.store.data_mut().allow_assets = true;
            let status = match frame {
                None => self.init.call(&mut self.store, (pointer, len)),
                Some((width, height, time)) => self.process.call(
                    &mut self.store,
                    (pointer, len, width as i32, height as i32, time.into()),
                ),
            };
            self.store.data_mut().allow_assets = false;
            let status = status.map_err(|error| {
                let phase = if frame.is_some() {
                    "frame processing"
                } else {
                    "initialization"
                };
                let trap = error
                    .downcast_ref::<wasmtime::Trap>()
                    .map(ToString::to_string)
                    .unwrap_or_else(|| "unknown Wasm trap".into());
                format!("Wasm backend {phase} failed ({trap}): {error}")
            })?;
            if status != 0 && status != 1 {
                return Err("Invalid Wasm status".into());
            }
            let size = usize::try_from(
                self.len
                    .call(&mut self.store, ())
                    .map_err(|e| e.to_string())?,
            )
            .map_err(|_| "Invalid output size")?;
            if size > OUTPUT_LIMIT {
                return Err("Invalid output size".into());
            }
            if status == 0 && frame.is_none() && size == 0 {
                return Ok(None);
            }
            let ptr = usize::try_from(
                self.ptr
                    .call(&mut self.store, ())
                    .map_err(|e| e.to_string())?,
            )
            .map_err(|_| "Invalid output pointer")?;
            let mut output = vec![0; size];
            self.memory
                .read(&self.store, ptr, &mut output)
                .map_err(|e| e.to_string())?;
            let value: serde_json::Value =
                serde_json::from_slice(&output).map_err(|e| e.to_string())?;
            if status == 1 {
                return Err(format!("Wasm backend error: {value}"));
            }
            Ok(Some(value))
        })();
        self.store.data_mut().allow_assets = false;
        let release = self
            .free
            .call(&mut self.store, (pointer, len))
            .map_err(|e| e.to_string());
        match result {
            Err(error) => Err(error),
            Ok(value) => {
                release?;
                Ok(value)
            }
        }
    }
}

impl Drop for WasmBackend {
    fn drop(&mut self) {
        let _ = self.dispose.call(&mut self.store, ());
    }
}
