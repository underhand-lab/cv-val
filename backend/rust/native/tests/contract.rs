use cvval_native::{
    contract::{PipelineManifest, PipelineResult},
    manifest::validate_manifest,
    result::validate_result,
    schema::target_schemas,
};
use serde::Deserialize;
use serde_json::Value;
use std::{collections::BTreeMap, path::Path};

#[derive(Deserialize)]
struct Case {
    document: String,
    pointer: String,
    #[serde(default)]
    value: Value,
    valid: bool,
}

#[test]
fn validates_shared_pipeline_fixtures() {
    let manifest: Value =
        serde_json::from_str(include_str!("../../../contracts/fixtures/ball-manifest.json")).unwrap();
    let result: Value =
        serde_json::from_str(include_str!("../../../contracts/fixtures/ball-result.json")).unwrap();
    let cases: Vec<Case> =
        serde_json::from_str(include_str!("../../../contracts/fixtures/ball-cases.json")).unwrap();
    let model: PipelineManifest = serde_json::from_value(manifest.clone()).unwrap();
    let root =
        Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../public/external/models/v3/yolo11n-ball");
    let schemas = target_schemas(&root, &model, &BTreeMap::new()).unwrap();

    for case in cases {
        let base = match case.document.as_str() {
            "manifest" => &manifest,
            "result" => &result,
            other => panic!("Unknown fixture document: {other}"),
        };
        let mut input = base.clone();
        if !case.pointer.is_empty() {
            *input
                .pointer_mut(&case.pointer)
                .expect("Unknown fixture field") = case.value;
        }
        let verdict = if case.document == "manifest" {
            let manifest: PipelineManifest = serde_json::from_value(input).unwrap();
            validate_manifest(&manifest)
        } else {
            let result: PipelineResult = serde_json::from_value(input).unwrap();
            validate_result(&result, &model, &schemas)
        };
        assert_eq!(
            verdict.is_ok(),
            case.valid,
            "{}{}: {verdict:?}",
            case.document,
            case.pointer
        );
    }
}
