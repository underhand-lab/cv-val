use cvval_native::{onnx::OnnxSession, session_cache::SessionCache};
use std::{fs, path::PathBuf};

#[test]
fn reused_session_is_invalidated_after_package_replacement() {
    let library =
        std::env::var_os("CV_VAL_TEST_ORT_DYLIB").expect("CV_VAL_TEST_ORT_DYLIB is required");
    OnnxSession::initialize_runtime(&PathBuf::from(library)).unwrap();
    let source = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../../../public/external/models/v3/yolo11n-ball");
    let root = std::env::temp_dir().join(format!("cvval-session-reuse-{}", std::process::id()));
    fs::create_dir_all(root.join("assets")).unwrap();
    let manifest = fs::read(source.join("manifest.json")).unwrap();
    let mut value: serde_json::Value = serde_json::from_slice(&manifest).unwrap();
    for file in value["files"].as_array().unwrap() {
        let path = file["path"].as_str().unwrap();
        let destination = root.join(path);
        fs::create_dir_all(destination.parent().unwrap()).unwrap();
        fs::copy(source.join(path), destination).unwrap();
    }
    fs::write(root.join("manifest.json"), &manifest).unwrap();
    let mut sessions = SessionCache::new(512 * 1024 * 1024);
    assert!(!sessions.acquire(&root).unwrap().1);
    assert!(sessions.acquire(&root).unwrap().1);
    value["label"] = "Updated package".into();
    fs::write(
        root.join("manifest.json"),
        serde_json::to_vec(&value).unwrap(),
    )
    .unwrap();
    assert!(!sessions.acquire(&root).unwrap().1);
    drop(sessions);
    fs::remove_dir_all(root).unwrap();
}
