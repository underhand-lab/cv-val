#[path = "support/frame_inference.rs"]
mod frame_inference;
use cvval_native::{
    binary_stage::{decode_tensor, encode_frame},
    frame_cache::Frame,
};
use frame_inference::prepare_square;
use std::time::Instant;
use wasmtime::{
    Caller, Config, Engine, Extern, Linker, Module, Store, StoreLimits, StoreLimitsBuilder,
};

struct State {
    input: Vec<u8>,
    limits: StoreLimits,
}

#[test]
fn compare_compiled_package_wasm() {
    if std::env::var_os("CV_VAL_BENCH_PREPROCESS").is_none() {
        return;
    }
    let root = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    let bytes = std::fs::read(
        root.join("../../../public/external/models/v3/yolo11n-ball/assets/prepare.wasm"),
    )
    .unwrap();
    let frame = Frame {
        index: 0,
        timestamp_ms: 0.0,
        pixels: (0..640 * 360 * 3).map(|i| (i * 37 % 256) as u8).collect(),
    };
    let expected = prepare_square(&frame, 640, 360, 640, 640, false).unwrap();
    let mut config = Config::new();
    config.consume_fuel(true);
    let engine = Engine::new(&config).unwrap();
    let start = Instant::now();
    let module = Module::new(&engine, &bytes).unwrap();
    let compile_ms = start.elapsed().as_secs_f64() * 1000.0;
    let mut linker = Linker::<State>::new(&engine);
    linker
        .func_wrap(
            "cvval_stage",
            "input_size",
            |caller: Caller<'_, State>, index: i32| -> i32 {
                if index == 0 {
                    caller.data().input.len() as i32
                } else {
                    -1
                }
            },
        )
        .unwrap();
    linker
        .func_wrap(
            "cvval_stage",
            "input_read",
            |mut caller: Caller<'_, State>, index: i32, ptr: i32, len: i32| -> i32 {
                if index != 0 || ptr < 0 || len < 0 || len as usize != caller.data().input.len() {
                    return -1;
                }
                let data = caller.data().input.clone();
                let Some(Extern::Memory(memory)) = caller.get_export("memory") else {
                    return -1;
                };
                if memory.write(&mut caller, ptr as usize, &data).is_ok() {
                    len
                } else {
                    -1
                }
            },
        )
        .unwrap();
    let mut store = Store::new(
        &engine,
        State {
            input: encode_frame(&frame, 640, 360).unwrap(),
            limits: StoreLimitsBuilder::new()
                .memory_size(512 * 1024 * 1024)
                .memories(1)
                .instances(1)
                .build(),
        },
    );
    store.limiter(|state| &mut state.limits);
    store.set_fuel(1_000_000_000).unwrap();
    let instance = linker.instantiate(&mut store, &module).unwrap();
    let process = instance
        .get_typed_func::<(), i32>(&mut store, "cv_stage_process")
        .unwrap();
    let ptr = instance
        .get_typed_func::<i32, i32>(&mut store, "cv_stage_output_ptr")
        .unwrap();
    let len = instance
        .get_typed_func::<i32, i32>(&mut store, "cv_stage_output_len")
        .unwrap();
    let memory = instance.get_memory(&mut store, "memory").unwrap();
    let mut times = Vec::new();
    for _ in 0..2 {
        store.set_fuel(1_000_000_000).unwrap();
        let start = Instant::now();
        assert_eq!(process.call(&mut store, ()).unwrap(), 0);
        let offset = ptr.call(&mut store, 0).unwrap() as usize;
        let size = len.call(&mut store, 0).unwrap() as usize;
        let mut output = vec![0; size];
        memory.read(&store, offset, &mut output).unwrap();
        let tensor = decode_tensor(&output).unwrap();
        times.push(start.elapsed().as_secs_f64() * 1000.0);
        assert_eq!(tensor.shape, [1, 640, 640, 3]);
        assert!(tensor
            .data
            .iter()
            .zip(&expected)
            .all(|(a, b)| (a - b).abs() < 1e-6));
    }
    println!(
        "wasmtime compile_ms={compile_ms:.2} first_ms={:.2} next_ms={:.2}",
        times[0], times[1]
    );
}
