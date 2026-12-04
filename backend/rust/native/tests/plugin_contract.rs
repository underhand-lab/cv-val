use cvval_native::plugin_contract::{validate_plugin_output, PluginManifest};
use serde_json::json;
use std::collections::BTreeMap;

fn manifest() -> PluginManifest {
    serde_json::from_value(json!({
        "schemaVersion":1,"id":"baseball-speed","name":"baseball-speed","version":"1.0.0","label":"Baseball speed",
        "abiVersion":1,"module":"plugin.wasm","requiresLabels":["ball"],
        "input":{"schema":"cvval.primary-result.v1","targets":{"ball":["ball.bbox.v2","ball.custom.v1"]}},
        "output":{"schema":"baseball.speed.v1"},"limits":{"memoryBytes":67108864,"fuel":1000000},
        "files":[{"path":"plugin.wasm","size":12,"sha256":"0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef"}]
    })).unwrap()
}

#[test]
fn validates_manifest_and_target_schema_compatibility() {
    let plugin = manifest();
    plugin.validate().unwrap();
    plugin
        .compatible_targets(&BTreeMap::from([("ball".into(), "ball.bbox.v2".into())]))
        .unwrap();
    plugin
        .compatible_targets(&BTreeMap::from([("ball".into(), "ball.custom.v1".into())]))
        .unwrap();
    assert!(plugin
        .compatible_targets(&BTreeMap::from([("ball".into(), "ball.other.v1".into())]))
        .unwrap_err()
        .contains("mismatch"));
    assert!(plugin
        .compatible_targets(&BTreeMap::new())
        .unwrap_err()
        .contains("unavailable"));
}

#[test]
fn rejects_unsafe_manifest_and_non_object_output() {
    let mut plugin = manifest();
    plugin.files[0].path = "../plugin.wasm".into();
    assert!(plugin.validate().is_err());
    for value in ["null", "[]", "1", "\"result\""] {
        assert!(validate_plugin_output(value.as_bytes()).is_err());
    }
    assert_eq!(
        validate_plugin_output(br#"{"schemaId":"baseball.speed.v1"}"#).unwrap()["schemaId"],
        "baseball.speed.v1"
    );
}
