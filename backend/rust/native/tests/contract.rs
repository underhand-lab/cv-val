use cvval_native::contract::{PipelineManifest, PipelineResult};

#[test]
fn reads_shared_pipeline_fixtures() {
    let manifest: PipelineManifest =
        serde_json::from_str(include_str!("../../contracts/fixtures/ball-manifest.json")).unwrap();
    let result: PipelineResult =
        serde_json::from_str(include_str!("../../contracts/fixtures/ball-result.json")).unwrap();
    assert_eq!(manifest.schema_version, 3);
    assert_eq!(manifest.id, result.package_id);
    assert_eq!(manifest.version, result.package_version);
    assert_eq!(result.schema_version, 1);
    assert!(result
        .frames
        .iter()
        .enumerate()
        .all(|(index, frame)| frame.frame_index == index as u64));
    assert!(result
        .frames
        .windows(2)
        .all(|frames| frames[0].timestamp_us <= frames[1].timestamp_us));
}
