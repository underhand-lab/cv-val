#[path = "support/frame_inference.rs"]
mod frame_inference;
use cvval_native::{
    binary_stage::{decode_tensor, encode_frame, BinaryStage},
    frame_cache::Frame,
};

#[test]
fn runs_shared_binary_stage_fixture() {
    let root = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    let bytes = std::fs::read(root.join("../../contracts/fixtures/binary-stage.wasm")).unwrap();
    let mut stage = BinaryStage::new(&bytes).unwrap();
    let frame = Frame {
        index: 0,
        timestamp_ms: 0.0,
        pixels: vec![2, 3, 4],
    };
    assert_eq!(
        encode_frame(&frame, 1, 1).unwrap(),
        [1, 0, 0, 0, 1, 0, 0, 0, 2, 3, 4]
    );
    assert!(encode_frame(&frame, 2, 1).is_err());
    let output = stage
        .run(vec![encode_frame(&frame, 1, 1).unwrap()], 1)
        .unwrap();
    let tensor = decode_tensor(&output[0]).unwrap();
    assert_eq!(tensor.shape, [2]);
    assert_eq!(tensor.data, [0.25, 0.5]);
    assert!(decode_tensor(&output[0][..12]).is_err());
    assert!(BinaryStage::new(b"not wasm").is_err());
    let mut with_start = bytes.clone();
    let code = with_start.iter().position(|byte| *byte == 10).unwrap();
    with_start.splice(code..code, [8, 1, 0]);
    assert!(BinaryStage::new(&with_start).is_err());
}

#[test]
fn compare_package_preprocess_with_previous_implementation() {
    if std::env::var_os("CV_VAL_BENCH_PREPROCESS").is_none() {
        return;
    }
    use frame_inference::prepare_square;
    use std::time::Instant;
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
    let mut stage = BinaryStage::new(&bytes).unwrap();
    let started = Instant::now();
    let baseline = prepare_square(&frame, 640, 360, 640, 640, false).unwrap();
    let baseline_ms = started.elapsed().as_secs_f64() * 1000.0;
    let mut times = Vec::new();
    for _ in 0..2 {
        let started = Instant::now();
        let outputs = stage
            .run(vec![encode_frame(&frame, 640, 360).unwrap()], 2)
            .unwrap();
        let tensor = decode_tensor(&outputs[0]).unwrap();
        times.push(started.elapsed().as_secs_f64() * 1000.0);
        assert_eq!(tensor.shape, [1, 640, 640, 3]);
        let maximum = tensor
            .data
            .iter()
            .zip(&baseline)
            .map(|(a, b)| (a - b).abs())
            .fold(0_f32, f32::max);
        assert!(maximum < 1e-6, "maximum difference {maximum}");
    }
    let profile = if cfg!(debug_assertions) {
        "debug"
    } else {
        "release"
    };
    println!(
        "{profile} baseline_ms={baseline_ms:.2} wasm_first_ms={:.2} wasm_next_ms={:.2}",
        times[0], times[1]
    );
}
