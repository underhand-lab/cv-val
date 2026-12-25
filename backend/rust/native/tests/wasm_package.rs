use std::{fs, path::PathBuf};

#[test]
fn reports_builtin_pose_engine_runtime_compatibility() {
    let root = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    let path = root.join("../../../public/external/models/v3/mediapipe-pose-lite/assets/pose/assets/pose-engine.wasm");
    let bytes = fs::read(path).unwrap();
    let package = root.join("../../../public/external/models/v3/mediapipe-pose-lite");
    let verified =
        cvval_native::package::open_package(&package, &std::collections::BTreeMap::new()).unwrap();
    assert!(cvval_native::wasm_package::open_backend(&package, &verified, "missing.json").is_err());
    let (mut store, instance) = cvval_native::wasm_host::instantiate(&bytes).unwrap();
    assert!(instance.get_memory(&mut store, "memory").is_some());
    let assets = package.join("assets/pose/assets");
    let bridge = fs::read(assets.join("backend.wasm")).unwrap();
    let inner: serde_json::Value =
        serde_json::from_slice(&fs::read(package.join("assets/pose/manifest.json")).unwrap())
            .unwrap();
    let functions: Vec<String> = inner["engine"]["functions"]
        .as_array()
        .unwrap()
        .iter()
        .map(|v| v.as_str().unwrap().to_owned())
        .collect();
    assert!(cvval_native::wasm_bridge::link(
        &mut store,
        instance,
        &bridge,
        &["missing".into()],
        Default::default()
    )
    .is_err());
    let linked = cvval_native::wasm_bridge::link(
        &mut store,
        instance,
        &bridge,
        &functions,
        Default::default(),
    )
    .unwrap();
    assert!(linked.get_func(&mut store, "cv_init").is_some());
    if std::env::var_os("CV_VAL_TEST_WASM_BACKEND").is_some() {
        drop(store);
        let library = std::env::var("CV_VAL_TEST_ORT_DYLIB").unwrap();
        cvval_native::onnx::OnnxSession::initialize_runtime(&PathBuf::from(library)).unwrap();
        let mut backend = cvval_native::wasm_package::open_backend(
            &package,
            &verified,
            "assets/pose/manifest.json",
        )
        .unwrap();
        let (pixels, width, height) = match std::env::var("CV_VAL_TEST_FRAME_RGB") {
            Ok(path) => (fs::read(path).unwrap(), 1080, 1920),
            Err(_) => (vec![0; 64 * 64 * 3], 64, 64),
        };
        let frame = cvval_native::frame_cache::Frame {
            index: 0,
            timestamp_ms: 0.0,
            pixels,
        };
        let output = backend.process(&frame, width, height, 0.0).unwrap();
        assert!(output.is_null() || output.is_object());
        if let Ok(path) = std::env::var("CV_VAL_TEST_POSE_OUTPUT") {
            fs::write(path, serde_json::to_vec(&output).unwrap()).unwrap();
        }
    }
}
