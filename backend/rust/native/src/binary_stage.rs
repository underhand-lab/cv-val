use crate::frame_cache::Frame;
use wasmparser::{Parser, Payload};
use wasmtime::{
    Caller, Config, Engine, Extern, Linker, Memory, Module, Store, StoreLimits, StoreLimitsBuilder,
    TypedFunc,
};

const LIMIT: usize = 64 * 1024 * 1024;
const FUEL: u64 = 1_000_000_000;
struct State {
    inputs: Vec<Vec<u8>>,
    limits: StoreLimits,
}

pub struct BinaryStage {
    store: Store<State>,
    memory: Memory,
    process: TypedFunc<(), i32>,
    ptr: TypedFunc<i32, i32>,
    len: TypedFunc<i32, i32>,
}

pub struct Tensor {
    pub shape: Vec<i64>,
    pub data: Vec<f32>,
}

pub fn encode_frame(frame: &Frame, width: u32, height: u32) -> Result<Vec<u8>, String> {
    let size = (width as usize)
        .checked_mul(height as usize)
        .and_then(|n| n.checked_mul(3))
        .ok_or("Invalid stage frame")?;
    if size == 0 || size > LIMIT || frame.pixels.len() != size {
        return Err("Invalid stage frame".into());
    }
    let mut bytes = Vec::with_capacity(size + 8);
    bytes.extend_from_slice(&width.to_le_bytes());
    bytes.extend_from_slice(&height.to_le_bytes());
    bytes.extend_from_slice(&frame.pixels);
    Ok(bytes)
}

pub fn decode_tensor(bytes: &[u8]) -> Result<Tensor, String> {
    let word = |offset: usize| -> Option<u32> {
        Some(u32::from_le_bytes(
            bytes.get(offset..offset + 4)?.try_into().ok()?,
        ))
    };
    let rank = word(0)
        .filter(|rank| (1..=8).contains(rank))
        .ok_or("Invalid tensor rank")? as usize;
    let mut shape = Vec::with_capacity(rank);
    let mut count = 1_usize;
    for i in 0..rank {
        let dim = word(4 + i * 4)
            .filter(|dim| *dim > 0)
            .ok_or("Invalid tensor shape")?;
        count = count
            .checked_mul(dim as usize)
            .filter(|n| *n <= 16 * 1024 * 1024)
            .ok_or("Invalid tensor shape")?;
        shape.push(dim.into());
    }
    let offset = 4 + rank * 4;
    if bytes.len() != offset + count * 4 {
        return Err("Invalid tensor size".into());
    }
    let data = bytes[offset..]
        .chunks_exact(4)
        .map(|chunk| f32::from_le_bytes(chunk.try_into().unwrap()))
        .collect();
    Ok(Tensor { shape, data })
}

impl BinaryStage {
    pub fn new(bytes: &[u8]) -> Result<Self, String> {
        let mut memories = 0;
        for payload in Parser::new(0).parse_all(bytes) {
            match payload.map_err(|e| e.to_string())? {
                Payload::StartSection { .. } => {
                    return Err("Wasm start functions are not allowed".into())
                }
                Payload::MemorySection(section) => {
                    for item in section {
                        let memory = item.map_err(|e| e.to_string())?;
                        if memory.memory64
                            || memory.shared
                            || memory
                                .maximum
                                .is_none_or(|max| max > 8192 || memory.initial > max)
                        {
                            return Err("Invalid Wasm memory limits".into());
                        }
                        memories += 1;
                    }
                }
                _ => {}
            }
        }
        if memories != 1 {
            return Err("Wasm must define exactly one memory".into());
        }
        let mut config = Config::default();
        config.consume_fuel(true);
        let engine = Engine::new(&config).map_err(|e| e.to_string())?;
        let module = Module::new(&engine, bytes).map_err(|e| e.to_string())?;
        let mut linker = Linker::<State>::new(&engine);
        linker
            .func_wrap(
                "cvval_stage",
                "input_size",
                |caller: Caller<'_, State>, i: i32| -> i32 {
                    usize::try_from(i)
                        .ok()
                        .and_then(|i| caller.data().inputs.get(i))
                        .and_then(|v| i32::try_from(v.len()).ok())
                        .unwrap_or(-1)
                },
            )
            .map_err(|e| e.to_string())?;
        linker
            .func_wrap(
                "cvval_stage",
                "input_read",
                |mut caller: Caller<'_, State>, i: i32, ptr: i32, len: i32| -> i32 {
                    let Some(data) = usize::try_from(i)
                        .ok()
                        .and_then(|i| caller.data().inputs.get(i))
                        .cloned()
                    else {
                        return -1;
                    };
                    let (Ok(ptr), Ok(size)) = (usize::try_from(ptr), usize::try_from(len)) else {
                        return -1;
                    };
                    if size != data.len() {
                        return -1;
                    }
                    let Some(Extern::Memory(memory)) = caller.get_export("memory") else {
                        return -1;
                    };
                    if memory.write(&mut caller, ptr, &data).is_err() {
                        -1
                    } else {
                        len
                    }
                },
            )
            .map_err(|e| e.to_string())?;
        let limits = StoreLimitsBuilder::new()
            .memory_size(512 * 1024 * 1024)
            .memories(1)
            .instances(1)
            .table_elements(10_000)
            .build();
        let mut store = Store::new(
            &engine,
            State {
                inputs: Vec::new(),
                limits,
            },
        );
        store.limiter(|state| &mut state.limits);
        store.set_fuel(FUEL).map_err(|e| e.to_string())?;
        let instance = linker
            .instantiate(&mut store, &module)
            .map_err(|e| e.to_string())?;
        let process = instance
            .get_typed_func::<(), i32>(&mut store, "cv_stage_process")
            .map_err(|e| e.to_string())?;
        let ptr = instance
            .get_typed_func::<i32, i32>(&mut store, "cv_stage_output_ptr")
            .map_err(|e| e.to_string())?;
        let len = instance
            .get_typed_func::<i32, i32>(&mut store, "cv_stage_output_len")
            .map_err(|e| e.to_string())?;
        let memory = instance
            .get_memory(&mut store, "memory")
            .ok_or("Missing binary stage memory")?;
        Ok(Self {
            store,
            memory,
            process,
            ptr,
            len,
        })
    }

    pub fn run(&mut self, inputs: Vec<Vec<u8>>, outputs: usize) -> Result<Vec<Vec<u8>>, String> {
        if outputs == 0 || outputs > 64 {
            return Err("Invalid binary stage output count".into());
        }
        self.store.set_fuel(FUEL).map_err(|e| e.to_string())?;
        self.store.data_mut().inputs = inputs;
        let result = self.execute(outputs);
        self.store.data_mut().inputs.clear();
        result
    }

    fn execute(&mut self, outputs: usize) -> Result<Vec<Vec<u8>>, String> {
        if self
            .process
            .call(&mut self.store, ())
            .map_err(|e| e.to_string())?
            != 0
        {
            return Err("Binary stage process failed".into());
        }
        (0..outputs)
            .map(|index| {
                let ptr = usize::try_from(
                    self.ptr
                        .call(&mut self.store, index as i32)
                        .map_err(|e| e.to_string())?,
                )
                .map_err(|_| "Invalid output pointer")?;
                let size = usize::try_from(
                    self.len
                        .call(&mut self.store, index as i32)
                        .map_err(|e| e.to_string())?,
                )
                .map_err(|_| "Invalid output size")?;
                if !(4..=LIMIT).contains(&size) {
                    return Err("Invalid binary stage output".into());
                }
                let mut output = vec![0; size];
                self.memory
                    .read(&self.store, ptr, &mut output)
                    .map_err(|e| e.to_string())?;
                Ok(output)
            })
            .collect()
    }
}
