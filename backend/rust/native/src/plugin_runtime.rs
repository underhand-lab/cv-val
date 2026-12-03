use crate::plugin_contract::{encode_plugin_input, validate_plugin_output, PluginManifest};
use serde::Serialize;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;
use wasmtime::{Config, Engine, Linker, Module, Store, StoreLimits, StoreLimitsBuilder};

struct State {
    limits: StoreLimits,
}

pub fn validate_plugin_module(bytes: &[u8], manifest: &PluginManifest) -> Result<(), String> {
    let max_pages = crate::wasm_limits::memory_limit(bytes)?;
    if max_pages.saturating_mul(65_536) > manifest.limits.memory_bytes {
        return Err("Wasm memory declaration exceeds plugin limit".into());
    }
    let engine = Engine::default();
    let module = Module::new(&engine, bytes).map_err(|error| error.to_string())?;
    if module.imports().next().is_some() {
        return Err("Wasm plugins may not import host functions".into());
    }
    let limits = StoreLimitsBuilder::new()
        .memory_size(manifest.limits.memory_bytes as usize)
        .memories(1)
        .instances(1)
        .table_elements(1024)
        .tables(1)
        .build();
    let mut store = Store::new(&engine, State { limits });
    store.limiter(|state| &mut state.limits);
    let instance = Linker::<State>::new(&engine)
        .instantiate(&mut store, &module)
        .map_err(|error| error.to_string())?;
    instance
        .get_memory(&mut store, "memory")
        .ok_or("Plugin must export memory")?;
    instance
        .get_typed_func::<i32, i32>(&mut store, "cvval_plugin_alloc")
        .map_err(|error| error.to_string())?;
    instance
        .get_typed_func::<(i32, i32), i64>(&mut store, "cvval_plugin_run")
        .map_err(|error| error.to_string())?;
    Ok(())
}

pub fn run_plugin<T: Serialize>(
    bytes: &[u8],
    manifest: &PluginManifest,
    input: &T,
    cancelled: &AtomicBool,
) -> Result<serde_json::Value, String> {
    run_plugin_with_options(bytes, manifest, input, &serde_json::json!({}), cancelled)
}

pub fn run_plugin_with_options<T: Serialize>(
    bytes: &[u8],
    manifest: &PluginManifest,
    input: &T,
    options: &serde_json::Value,
    cancelled: &AtomicBool,
) -> Result<serde_json::Value, String> {
    manifest.validate()?;
    let input = encode_plugin_input(input)?;
    validate_plugin_module(bytes, manifest)?;
    let mut config = Config::default();
    config.consume_fuel(true).epoch_interruption(true);
    let engine = Engine::new(&config).map_err(|error| error.to_string())?;
    let module = Module::new(&engine, bytes).map_err(|error| error.to_string())?;
    let limits = StoreLimitsBuilder::new()
        .memory_size(manifest.limits.memory_bytes as usize)
        .memories(1)
        .instances(1)
        .table_elements(1024)
        .tables(1)
        .build();
    let mut store = Store::new(&engine, State { limits });
    store.limiter(|state| &mut state.limits);
    store
        .set_fuel(manifest.limits.fuel)
        .map_err(|error| error.to_string())?;
    store.set_epoch_deadline(1);
    let instance = Linker::<State>::new(&engine)
        .instantiate(&mut store, &module)
        .map_err(|error| error.to_string())?;
    if let Ok(initialize) = instance.get_typed_func::<(), ()>(&mut store, "_initialize") {
        initialize
            .call(&mut store, ())
            .map_err(|error| error.to_string())?;
    }
    let memory = instance
        .get_memory(&mut store, "memory")
        .ok_or("Plugin must export memory")?;
    let allocate = instance
        .get_typed_func::<i32, i32>(&mut store, "cvval_plugin_alloc")
        .map_err(|error| error.to_string())?;
    let run = instance
        .get_typed_func::<(i32, i32), i64>(&mut store, "cvval_plugin_run")
        .map_err(|error| error.to_string())?;
    if let Ok(initialize_plugin) =
        instance.get_typed_func::<(i32, i32), i32>(&mut store, "cvval_plugin_init")
    {
        let config = serde_json::to_vec(
            &serde_json::json!({"abiVersion":1,"pluginId":manifest.id,"options":options}),
        )
        .map_err(|error| error.to_string())?;
        let config_pointer = allocate
            .call(&mut store, config.len() as i32)
            .map_err(|error| error.to_string())?;
        let config_pointer =
            usize::try_from(config_pointer).map_err(|_| "Invalid plugin config pointer")?;
        memory
            .write(&mut store, config_pointer, &config)
            .map_err(|error| error.to_string())?;
        let status = initialize_plugin
            .call(&mut store, (config_pointer as i32, config.len() as i32))
            .map_err(|error| error.to_string())?;
        if status != 0 {
            return Err(format!("Plugin initialization failed ({status})"));
        }
    }
    let pointer = allocate
        .call(
            &mut store,
            i32::try_from(input.len()).map_err(|_| "Plugin input too large")?,
        )
        .map_err(|error| error.to_string())?;
    let pointer = usize::try_from(pointer).map_err(|_| "Invalid plugin input pointer")?;
    memory
        .write(&mut store, pointer, &input)
        .map_err(|error| error.to_string())?;

    let finished = AtomicBool::new(false);
    let call = std::thread::scope(|scope| {
        let engine_interrupt = engine.clone();
        let finished_ref = &finished;
        let cancelled_ref = cancelled;
        let watcher = scope.spawn(move || {
            while !finished_ref.load(Ordering::Acquire) {
                if cancelled_ref.load(Ordering::Acquire) {
                    engine_interrupt.increment_epoch();
                    break;
                }
                std::thread::sleep(Duration::from_millis(5));
            }
        });
        let result = run
            .call(&mut store, (pointer as i32, input.len() as i32))
            .map_err(|error| error.to_string());
        finished.store(true, Ordering::Release);
        let _ = watcher.join();
        result
    });
    if cancelled.load(Ordering::Acquire) {
        return Err("Plugin execution cancelled".into());
    }
    let packed = call? as u64;
    let output_pointer = (packed >> 32) as u32 as usize;
    let output_length = packed as u32 as usize;
    if output_length == 0 || output_length > crate::plugin_contract::OUTPUT_LIMIT {
        return Err("Invalid plugin output range".into());
    }
    let mut output = vec![0; output_length];
    memory
        .read(&store, output_pointer, &mut output)
        .map_err(|error| error.to_string())?;
    validate_plugin_output(&output)
}
