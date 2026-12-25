use cvval_native::contract::PipelineManifest;
use cvval_native::stages::validate_stages;

#[test]
fn accepts_real_pipeline_and_rejects_invalid_connections() {
    let source = include_str!("../../../contracts/fixtures/ball-manifest.json");
    let manifest: PipelineManifest = serde_json::from_str(source).unwrap();
    validate_stages(&manifest).unwrap();

    let mut invalid: serde_json::Value = serde_json::from_str(source).unwrap();
    invalid["stages"][1]["inputs"]["x:0"]["from"] = "$later.tensor".into();
    let manifest: PipelineManifest = serde_json::from_value(invalid).unwrap();
    assert!(validate_stages(&manifest)
        .unwrap_err()
        .contains("Invalid input port"));

    let mut invalid: serde_json::Value = serde_json::from_str(source).unwrap();
    invalid["outputs"]["ball"] = "$detect.Identity:0".into();
    let manifest: PipelineManifest = serde_json::from_value(invalid).unwrap();
    assert!(validate_stages(&manifest)
        .unwrap_err()
        .contains("Missing result port"));
}
