use cvval_native::{contract::PipelineManifest, manifest::validate_manifest};
use std::{fs, path::PathBuf};

#[test]
fn validates_builtin_models_and_rejects_bad_targets() {
    let base = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../../public/external/models/v3");
    for name in ["mediapipe-pose-lite", "yolo11n-ball", "yolo11n-bat"] {
        let bytes = fs::read(base.join(name).join("manifest.json")).unwrap();
        let manifest: PipelineManifest = serde_json::from_slice(&bytes).unwrap();
        validate_manifest(&manifest).unwrap();
    }
    let source = include_str!("../../../contracts/fixtures/ball-manifest.json");
    let mut value: serde_json::Value = serde_json::from_str(source).unwrap();
    value["targets"]["ball"]["schemaId"] = "ball.position.v0".into();
    let manifest: PipelineManifest = serde_json::from_value(value).unwrap();
    assert!(validate_manifest(&manifest)
        .unwrap_err()
        .contains("Invalid pipeline target"));
}
