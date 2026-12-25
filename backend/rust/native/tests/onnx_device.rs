use cvval_native::{onnx::OnnxSession, onnx_device};
use std::{fs, path::PathBuf};

#[test]
fn measures_once_and_reuses_the_saved_choice() {
    let Ok(library) = std::env::var("CV_VAL_TEST_ORT_DYLIB") else {
        return;
    };
    OnnxSession::initialize_runtime(&PathBuf::from(library)).unwrap();
    let model = fs::read(
        PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("../../../public/external/models/v3/yolo11n-ball/assets/model.onnx"),
    )
    .unwrap();
    let store = std::env::temp_dir().join(format!("cvval-tuned-{}", std::process::id()));
    let saved = store.join("onnx-devices.json");
    let input = || {
        vec![(
            "x:0".to_owned(),
            vec![1, 640, 640, 3],
            vec![0.25; 640 * 640 * 3],
        )]
    };

    // A short clip stays on the CPU without measuring, until a long one arrives.
    onnx_device::configure(&store, Some(1));
    let mut session = OnnxSession::open_tuned("ball", model.clone()).unwrap();
    session.run_many(input()).unwrap();
    assert!(session.suits() && !saved.exists());
    onnx_device::configure(&store, Some(1_000_000));
    assert!(!session.suits());

    let mut session = OnnxSession::open_tuned("ball", model.clone()).unwrap();
    let measured = session.run_many(input()).unwrap();
    assert!(session.suits());
    let record = fs::read(&saved).unwrap();
    assert!(String::from_utf8_lossy(&record).contains("\"cpu\""));

    let mut session = OnnxSession::open_tuned("ball", model).unwrap();
    let reused = session.run_many(input()).unwrap();
    assert_eq!(fs::read(&saved).unwrap(), record);
    assert_eq!(measured["Identity:0"].shape, reused["Identity:0"].shape);
    assert_eq!(measured["Identity:0"].values, reused["Identity:0"].values);
    fs::remove_dir_all(store).unwrap();
}
