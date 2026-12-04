use crate::wasm_host::HostState;
use std::collections::BTreeMap;
use wasmtime::{Caller, Extern, Instance, Linker, Memory, Module, Store};

fn bridge_memory(caller: &mut Caller<'_, HostState>) -> Option<Memory> {
    match caller.get_export("memory") {
        Some(Extern::Memory(memory)) => Some(memory),
        _ => None,
    }
}

fn asset_name(caller: &mut Caller<'_, HostState>, ptr: i32, len: i32) -> Option<String> {
    if !caller.data().allow_assets || !(1..=240).contains(&len) || ptr < 0 {
        return None;
    }
    let mut bytes = vec![0; len as usize];
    bridge_memory(caller)?
        .read(caller, ptr as usize, &mut bytes)
        .ok()?;
    String::from_utf8(bytes).ok()
}

pub fn link(
    store: &mut Store<HostState>,
    engine: Instance,
    bytes: &[u8],
    functions: &[String],
    assets: BTreeMap<String, Vec<u8>>,
) -> Result<Instance, String> {
    crate::wasm_limits::memory_limit(bytes)?;
    let memory = engine
        .get_memory(&mut *store, "memory")
        .ok_or("Missing engine memory")?;
    store.data_mut().engine_memory = Some(memory);
    store.data_mut().assets = assets;
    let module = Module::new(store.engine(), bytes).map_err(|error| error.to_string())?;
    let mut linker = Linker::new(store.engine());
    for name in functions {
        let function = engine
            .get_func(&mut *store, name)
            .ok_or_else(|| format!("Missing engine function: {name}"))?;
        linker
            .define(&mut *store, "cvval_engine", name, function)
            .map_err(|error| error.to_string())?;
    }
    linker
        .func_wrap("cvval", "engine_is_gpu", || -> i32 { 0 })
        .map_err(|error| error.to_string())?;
    linker
        .func_wrap(
            "cvval",
            "asset_size",
            |mut caller: Caller<'_, HostState>, ptr: i32, len: i32| -> i32 {
                asset_name(&mut caller, ptr, len)
                    .and_then(|name| caller.data().assets.get(&name))
                    .and_then(|asset| i32::try_from(asset.len()).ok())
                    .unwrap_or(-1)
            },
        )
        .map_err(|error| error.to_string())?;
    linker
        .func_wrap(
            "cvval",
            "asset_read",
            |mut caller: Caller<'_, HostState>,
             ptr: i32,
             path_len: i32,
             offset: i32,
             dest: i32,
             len: i32|
             -> i32 {
                let Some(name) = asset_name(&mut caller, ptr, path_len) else {
                    return -1;
                };
                let (Ok(offset), Ok(dest), Ok(size)) = (
                    usize::try_from(offset),
                    usize::try_from(dest),
                    usize::try_from(len),
                ) else {
                    return -1;
                };
                let Some(asset) = caller.data().assets.get(&name) else {
                    return -1;
                };
                let Some(end) = offset.checked_add(size).filter(|end| *end <= asset.len()) else {
                    return -1;
                };
                let data = asset[offset..end].to_vec();
                let Some(memory) = bridge_memory(&mut caller) else {
                    return -1;
                };
                if memory.write(&mut caller, dest, &data).is_err() {
                    -1
                } else {
                    len
                }
            },
        )
        .map_err(|error| error.to_string())?;
    for (name, to_engine) in [("engine_write", true), ("engine_read", false)] {
        linker
            .func_wrap(
                "cvval",
                name,
                move |mut caller: Caller<'_, HostState>, source: i32, dest: i32, len: i32| -> i32 {
                    if !caller.data().allow_assets || source < 0 || dest < 0 || len < 0 {
                        return -1;
                    }
                    let Some(bridge) = bridge_memory(&mut caller) else {
                        return -1;
                    };
                    let Some(engine) = caller.data().engine_memory else {
                        return -1;
                    };
                    let (from, to) = if to_engine {
                        (bridge, engine)
                    } else {
                        (engine, bridge)
                    };
                    let size = len as usize;
                    if (source as usize)
                        .checked_add(size)
                        .is_none_or(|end| end > from.data(&caller).len())
                        || (dest as usize)
                            .checked_add(size)
                            .is_none_or(|end| end > to.data(&caller).len())
                    {
                        return -1;
                    }
                    let mut data = vec![0; size];
                    if from.read(&caller, source as usize, &mut data).is_err()
                        || to.write(&mut caller, dest as usize, &data).is_err()
                    {
                        -1
                    } else {
                        len
                    }
                },
            )
            .map_err(|error| error.to_string())?;
    }
    linker
        .instantiate(&mut *store, &module)
        .map_err(|error| error.to_string())
}
