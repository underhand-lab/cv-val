use cvval_native::{frame_cache::Frame, onnx::OnnxSession, package, wasm_package};
use std::{collections::BTreeMap, path::PathBuf};

#[test]
fn runs_bundled_pose_engines_on_onnx_runtime() {
    let Ok(library) = std::env::var("CV_VAL_TEST_ORT_DYLIB") else {
        return;
    };
    OnnxSession::initialize_runtime(&PathBuf::from(library)).unwrap();
    let models =
        PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../../public/external/models/v3");
    for variant in ["lite", "full", "heavy"] {
        let root = models.join(format!("mediapipe-pose-{variant}"));
        let package = package::open_package(&root, &BTreeMap::new()).unwrap();
        let manifest = "assets/pose/manifest.json";
        let mut backend = wasm_package::open_backend(&root, &package, manifest).unwrap();
        let (width, height) = (1080, 1920);
        let frame = Frame {
            index: 0,
            timestamp_ms: 0.0,
            pixels: vec![0; width as usize * height as usize * 3],
        };
        for time in [0.0, 33.0] {
            let output = backend.process(&frame, width, height, time).unwrap();
            assert_eq!(output["status"], "not_detected", "{variant}");
        }
        // Time may only restart after a reset.
        assert!(backend.process(&frame, width, height, 0.0).is_err());
        backend.reset().unwrap();
        backend.process(&frame, width, height, 0.0).unwrap();
    }
}
