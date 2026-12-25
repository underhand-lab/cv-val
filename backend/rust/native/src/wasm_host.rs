use anyhow::{anyhow, Error};
use std::{
    collections::BTreeMap,
    time::{Instant, SystemTime, UNIX_EPOCH},
};
use wasmtime::{
    Caller, Config, Engine, Extern, Linker, Module, Store, StoreLimits, StoreLimitsBuilder,
};

pub struct HostState {
    limits: StoreLimits,
    start: Instant,
    pub(crate) assets: BTreeMap<String, Vec<u8>>,
    pub(crate) engine_memory: Option<wasmtime::Memory>,
    pub(crate) allow_assets: bool,
    pub(crate) onnx: Vec<crate::wasm_onnx::OnnxModel>,
}

fn memory(caller: &mut Caller<'_, HostState>) -> Result<wasmtime::Memory, Error> {
    match caller.get_export("memory") {
        Some(Extern::Memory(memory)) => Ok(memory),
        _ => Err(anyhow!("Missing Wasm memory")),
    }
}

fn write(caller: &mut Caller<'_, HostState>, ptr: i32, bytes: &[u8]) -> Result<(), Error> {
    let ptr = usize::try_from(ptr).map_err(|_| anyhow!("Invalid memory range"))?;
    memory(caller)?
        .write(caller, ptr, bytes)
        .map_err(|_| anyhow!("Invalid memory range"))
}

pub fn instantiate(bytes: &[u8]) -> Result<(Store<HostState>, wasmtime::Instance), String> {
    let mut config = Config::default();
    config.consume_fuel(true);
    crate::wasm_limits::memory_limit(bytes)?;
    let engine = Engine::new(&config).map_err(|e| e.to_string())?;
    let module = Module::new(&engine, bytes).map_err(|error| error.to_string())?;
    let mut linker = Linker::<HostState>::new(&engine);
    linker
        .func_wrap("env", "HaveOffsetConverter", || -> i32 { 0 })
        .map_err(|e| e.to_string())?;
    linker
        .func_wrap("env", "emscripten_notify_memory_growth", |_: i32| {})
        .map_err(|e| e.to_string())?;
    linker
        .func_wrap(
            "env",
            "emscripten_asm_const_int",
            |mut caller: Caller<'_, HostState>, ptr: i32, _: i32, _: i32| -> Result<i32, Error> {
                let expected = b"{ return (typeof wasmOffsetConverter !== 'undefined'); }\0";
                let mut bytes = vec![0; expected.len()];
                memory(&mut caller)?
                    .read(
                        &caller,
                        usize::try_from(ptr).map_err(|_| anyhow!("Invalid constant"))?,
                        &mut bytes,
                    )
                    .map_err(|_| anyhow!("Invalid constant"))?;
                if bytes != expected {
                    return Err(anyhow!("Unsupported Emscripten constant"));
                }
                Ok(0)
            },
        )
        .map_err(|e| e.to_string())?;
    linker
        .func_wrap(
            "env",
            "__syscall_faccessat",
            |_: i32, _: i32, _: i32, _: i32| -> i32 { -52 },
        )
        .map_err(|e| e.to_string())?;
    linker
        .func_wrap(
            "env",
            "__syscall_getdents64",
            |_: i32, _: i32, _: i32| -> i32 { -52 },
        )
        .map_err(|e| e.to_string())?;
    linker
        .func_wrap(
            "env",
            "__syscall_unlinkat",
            |_: i32, _: i32, _: i32| -> i32 { -52 },
        )
        .map_err(|e| e.to_string())?;
    linker
        .func_wrap("wasi_snapshot_preview1", "fd_close", |_: i32| -> i32 { 8 })
        .map_err(|e| e.to_string())?;
    linker
        .func_wrap(
            "wasi_snapshot_preview1",
            "fd_read",
            |_: i32, _: i32, _: i32, _: i32| -> i32 { 8 },
        )
        .map_err(|e| e.to_string())?;
    linker
        .func_wrap(
            "wasi_snapshot_preview1",
            "fd_seek",
            |_: i32, _: i64, _: i32, _: i32| -> i32 { 8 },
        )
        .map_err(|e| e.to_string())?;
    linker
        .func_wrap(
            "wasi_snapshot_preview1",
            "proc_exit",
            |status: i32| -> Result<(), Error> { Err(anyhow!(format!("Wasm exited ({status})"))) },
        )
        .map_err(|e| e.to_string())?;
    linker
        .func_wrap(
            "wasi_snapshot_preview1",
            "environ_get",
            |_: i32, _: i32| -> i32 { 0 },
        )
        .map_err(|e| e.to_string())?;
    linker
        .func_wrap(
            "wasi_snapshot_preview1",
            "environ_sizes_get",
            |mut caller: Caller<'_, HostState>, count: i32, bytes: i32| -> i32 {
                if write(&mut caller, count, &[0; 4]).is_err()
                    || write(&mut caller, bytes, &[0; 4]).is_err()
                {
                    21
                } else {
                    0
                }
            },
        )
        .map_err(|e| e.to_string())?;
    linker
        .func_wrap(
            "wasi_snapshot_preview1",
            "clock_time_get",
            |mut caller: Caller<'_, HostState>, clock: i32, _: i64, dest: i32| -> i32 {
                let nanos = match clock {
                    0 => SystemTime::now()
                        .duration_since(UNIX_EPOCH)
                        .unwrap_or_default()
                        .as_nanos(),
                    1 => caller.data().start.elapsed().as_nanos(),
                    _ => return 28,
                };
                if write(&mut caller, dest, &(nanos as u64).to_le_bytes()).is_err() {
                    21
                } else {
                    0
                }
            },
        )
        .map_err(|e| e.to_string())?;
    linker
        .func_wrap(
            "wasi_snapshot_preview1",
            "random_get",
            |mut caller: Caller<'_, HostState>, ptr: i32, len: i32| -> i32 {
                if !(0..=65_536).contains(&len) {
                    return 28;
                }
                let mut bytes = vec![0; len as usize];
                if getrandom::getrandom(&mut bytes).is_err() {
                    return 29;
                }
                if write(&mut caller, ptr, &bytes).is_err() {
                    21
                } else {
                    0
                }
            },
        )
        .map_err(|e| e.to_string())?;
    linker
        .func_wrap(
            "wasi_snapshot_preview1",
            "fd_write",
            |mut caller: Caller<'_, HostState>,
             fd: i32,
             vectors: i32,
             count: i32,
             written: i32|
             -> i32 {
                if fd != 1 && fd != 2 {
                    return 8;
                }
                if !(0..=1024).contains(&count) || vectors < 0 {
                    return 28;
                }
                let memory = match memory(&mut caller) {
                    Ok(memory) => memory,
                    Err(_) => return 21,
                };
                let mut list = vec![0; count as usize * 8];
                if memory.read(&caller, vectors as usize, &mut list).is_err() {
                    return 21;
                }
                let mut total = 0_u32;
                for entry in list.chunks_exact(8) {
                    let ptr = u32::from_le_bytes(entry[..4].try_into().unwrap()) as usize;
                    let len = u32::from_le_bytes(entry[4..].try_into().unwrap()) as usize;
                    if ptr
                        .checked_add(len)
                        .is_none_or(|end| end > memory.data(&caller).len())
                    {
                        return 21;
                    }
                    let Some(sum) = total.checked_add(len as u32) else {
                        return 28;
                    };
                    total = sum;
                }
                if write(&mut caller, written, &total.to_le_bytes()).is_err() {
                    21
                } else {
                    0
                }
            },
        )
        .map_err(|e| e.to_string())?;
    crate::wasm_onnx::define(&mut linker)?;
    let limits = StoreLimitsBuilder::new()
        .memory_size(512 * 1024 * 1024)
        .memories(2)
        .instances(2)
        .build();
    let mut store = Store::new(
        &engine,
        HostState {
            limits,
            start: Instant::now(),
            assets: BTreeMap::new(),
            engine_memory: None,
            allow_assets: false,
            onnx: Vec::new(),
        },
    );
    store.limiter(|state| &mut state.limits);
    store.set_fuel(50_000_000_000).map_err(|e| e.to_string())?;
    let instance = linker
        .instantiate(&mut store, &module)
        .map_err(|e| e.to_string())?;
    let init = instance
        .get_typed_func::<(), ()>(&mut store, "_initialize")
        .map_err(|e| e.to_string())?;
    init.call(&mut store, ()).map_err(|e| e.to_string())?;
    Ok((store, instance))
}
