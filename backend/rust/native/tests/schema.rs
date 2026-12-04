use cvval_native::{
    contract::{PipelineManifest, PipelineResult},
    schema::target_schemas,
};
use std::{collections::BTreeMap, fs, path::PathBuf};

#[test]
fn canonical_hash_matches_shared_result_and_detects_conflict() {
    let root = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../../../public/external/models/v3/yolo11n-ball");
    let manifest: PipelineManifest =
        serde_json::from_slice(&fs::read(root.join("manifest.json")).unwrap()).unwrap();
    let expected: PipelineResult =
        serde_json::from_str(include_str!("../../../contracts/fixtures/ball-result.json")).unwrap();
    let schemas = target_schemas(&root, &manifest, &BTreeMap::new()).unwrap();
    assert_eq!(schemas["ball"].0, expected.targets["ball"].sha256);
    let conflicts = BTreeMap::from([("ball.bbox.v2".to_owned(), "f".repeat(64))]);
    assert!(target_schemas(&root, &manifest, &conflicts)
        .unwrap_err()
        .contains("conflict"));
}

#[test]
fn validates_frames_and_rejects_wrong_status_and_values() {
    use cvval_native::result::validate_result;
    let root = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../../../public/external/models/v3/yolo11n-ball");
    let manifest: PipelineManifest =
        serde_json::from_slice(&fs::read(root.join("manifest.json")).unwrap()).unwrap();
    let schemas = target_schemas(&root, &manifest, &BTreeMap::new()).unwrap();
    let source = include_str!("../../../contracts/fixtures/ball-result.json");
    let result: PipelineResult = serde_json::from_str(source).unwrap();
    validate_result(&result, &manifest, &schemas).unwrap();

    let mut value: serde_json::Value = serde_json::from_str(source).unwrap();
    value["frames"][0]["targets"]["ball"] =
        serde_json::json!({"status":"detected","items":[{"x":"invalid","y":2}]});
    let result: PipelineResult = serde_json::from_value(value).unwrap();
    assert!(validate_result(&result, &manifest, &schemas)
        .unwrap_err()
        .contains("Invalid target result"));
}
