use cvval_native::{plugin_contract::PluginManifest, plugin_runtime::run_plugin};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    fs,
    sync::atomic::AtomicBool,
    time::{SystemTime, UNIX_EPOCH},
};

const MODULE: &[u8] = &[
    0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00, 0x01, 0x0c, 0x02, 0x60, 0x01, 0x7f, 0x01, 0x7f,
    0x60, 0x02, 0x7f, 0x7f, 0x01, 0x7e, 0x03, 0x03, 0x02, 0x00, 0x01, 0x05, 0x04, 0x01, 0x01, 0x01,
    0x01, 0x07, 0x32, 0x03, 0x06, 0x6d, 0x65, 0x6d, 0x6f, 0x72, 0x79, 0x02, 0x00, 0x12, 0x63, 0x76,
    0x76, 0x61, 0x6c, 0x5f, 0x70, 0x6c, 0x75, 0x67, 0x69, 0x6e, 0x5f, 0x61, 0x6c, 0x6c, 0x6f, 0x63,
    0x00, 0x00, 0x10, 0x63, 0x76, 0x76, 0x61, 0x6c, 0x5f, 0x70, 0x6c, 0x75, 0x67, 0x69, 0x6e, 0x5f,
    0x72, 0x75, 0x6e, 0x00, 0x01, 0x0a, 0x12, 0x02, 0x05, 0x00, 0x41, 0x80, 0x08, 0x0b, 0x0a, 0x00,
    0x42, 0x82, 0x80, 0x80, 0x80, 0x80, 0x80, 0x02, 0x0b, 0x0b, 0x09, 0x01, 0x00, 0x41, 0x80, 0x10,
    0x0b, 0x02, 0x7b, 0x7d,
];

fn manifest() -> PluginManifest {
    let hash = format!("{:x}", Sha256::digest(MODULE));
    let value: Value = json!({
        "schemaVersion":1,"id":"sample-plugin","name":"sample-plugin","version":"1.0.0","label":"Sample",
        "abiVersion":1,"module":"plugin.wasm","requiresLabels":["ball"],
        "input":{"schema":"cvval.primary-result.v1","targets":{"ball":["ball.bbox.v2"]}},
        "output":{"schema":"sample.result.v1"},"limits":{"memoryBytes":65536,"fuel":1000000},
        "files":[{"path":"plugin.wasm","size":MODULE.len(),"sha256":hash}]
    });
    serde_json::from_value(value).unwrap()
}

#[test]
fn executes_object_abi_and_keeps_removed_plugin_until_lease_is_released() {
    let manifest = manifest();
    let primary = json!({"schemaVersion":1,"packageId":"model","packageVersion":"1.0.0","targets":{},"frames":[]});
    assert_eq!(
        run_plugin(MODULE, &manifest, &primary, &AtomicBool::new(false)).unwrap(),
        json!({})
    );

    let unique = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap()
        .as_nanos();
    let root = std::env::temp_dir().join(format!("cvval-plugin-{unique}"));
    let source = root.join("source");
    let store = root.join("store");
    fs::create_dir_all(&source).unwrap();
    fs::write(
        source.join("plugin.json"),
        serde_json::to_vec(&manifest).unwrap(),
    )
    .unwrap();
    fs::write(source.join("plugin.wasm"), MODULE).unwrap();
    cvval_native::plugin_store::install(&store, &source).unwrap();
    let lease = cvval_native::plugin_store::acquire(&store, "sample-plugin")
        .unwrap()
        .unwrap();
    assert_eq!(cvval_native::plugin_store::list(&store).unwrap().len(), 1);
    let directory = lease.directory.clone();
    cvval_native::plugin_store::remove(&store, "sample-plugin").unwrap();
    assert!(directory.exists());
    drop(lease);
    assert!(!directory.exists());
    fs::remove_dir_all(root).unwrap();
}

#[test]
#[ignore = "run by scripts/build-analysis-plugins.mjs verification workflow"]
fn executes_each_built_analysis_plugin_in_wasmtime() {
    let root = std::env::var("CVVAL_ANALYSIS_PLUGIN_ROOT").unwrap();
    let joints = json!({
        "L_SHOULDER":{"x":-0.2,"y":0.5,"z":0.0,"world":{"x":-0.2,"y":0.5,"z":0.0},"visibility":0.9},
        "R_SHOULDER":{"x":0.2,"y":0.5,"z":0.0,"world":{"x":0.2,"y":0.5,"z":0.0},"visibility":0.9},
        "L_ELBOW":{"x":-0.3,"y":0.3,"z":0.0,"world":{"x":-0.3,"y":0.3,"z":0.0},"visibility":0.9},
        "R_ELBOW":{"x":0.3,"y":0.3,"z":0.0,"world":{"x":0.3,"y":0.3,"z":0.0},"visibility":0.9},
        "L_WRIST":{"x":-0.4,"y":0.2,"z":0.0,"world":{"x":-0.4,"y":0.2,"z":0.0},"visibility":0.9},
        "R_WRIST":{"x":0.4,"y":0.2,"z":0.0,"world":{"x":0.4,"y":0.2,"z":0.0},"visibility":0.9},
        "L_PINKY":{"x":-0.45,"y":0.15,"z":0.0,"world":{"x":-0.45,"y":0.15,"z":0.0},"visibility":0.9},
        "R_PINKY":{"x":0.45,"y":0.15,"z":0.0,"world":{"x":0.45,"y":0.15,"z":0.0},"visibility":0.9},
        "L_HIP":{"x":-0.15,"y":0.0,"z":0.0,"world":{"x":-0.15,"y":0.0,"z":0.0},"visibility":0.9},
        "R_HIP":{"x":0.15,"y":0.0,"z":0.0,"world":{"x":0.15,"y":0.0,"z":0.0},"visibility":0.9},
        "L_KNEE":{"x":-0.15,"y":-0.4,"z":0.0,"world":{"x":-0.15,"y":-0.4,"z":0.0},"visibility":0.9},
        "R_KNEE":{"x":0.15,"y":-0.4,"z":0.0,"world":{"x":0.15,"y":-0.4,"z":0.0},"visibility":0.9},
        "L_ANKLE":{"x":-0.15,"y":-0.8,"z":0.0,"world":{"x":-0.15,"y":-0.8,"z":0.0},"visibility":0.9},
        "R_ANKLE":{"x":0.15,"y":-0.8,"z":0.0,"world":{"x":0.15,"y":-0.8,"z":0.0},"visibility":0.9},
        "NOSE":{"x":0.0,"y":0.7,"z":0.0,"world":{"x":0.0,"y":0.7,"z":0.0},"visibility":0.9}
    });
    let mut frames = Vec::new();
    for index in 0..3 {
        frames.push(json!({"frameIndex":index,"timestampUs":index*33333,"targets":{
            "pose":{"status":"detected","items":[{"joints":joints}]},
            "ball":{"status":"detected","items":[{"x":index*10,"y":5,"width":20,"height":20,"confidence":0.9}]},
            "bat":{"status":"detected","items":[{"x":index*10,"y":5,"width":20,"height":20,"confidence":0.9}]}
        }}));
    }
    let primary = json!({"schemaVersion":1,"packageId":"fixture","packageVersion":"1","targets":{
        "pose":{"id":"pose.joints.v2","sha256":"0000000000000000000000000000000000000000000000000000000000000000","definition":{}},
        "ball":{"id":"ball.bbox.v2","sha256":"0000000000000000000000000000000000000000000000000000000000000000","definition":{}},
        "bat":{"id":"bat.bbox.v1","sha256":"0000000000000000000000000000000000000000000000000000000000000000","definition":{}}
    },"frames":frames,"fps":30,"options":{"userWeightKg":70}});
    let cancelled = AtomicBool::new(false);
    for (id, target, schema) in [
        ("pose-angle", "pose", "pose.joints.v2"),
        ("pose-angle-velocity", "pose", "pose.joints.v2"),
        ("pose-joint-velocity", "pose", "pose.joints.v2"),
        ("pose-joint-height", "pose", "pose.joints.v2"),
        ("pose-grf", "pose", "pose.joints.v2"),
        ("ball-speed-angle", "ball", "ball.bbox.v2"),
        ("bat-bbox-series", "bat", "bat.bbox.v1"),
    ] {
        let package = std::path::Path::new(&root).join(id);
        let manifest =
            PluginManifest::parse(&fs::read(package.join("plugin.json")).unwrap()).unwrap();
        assert_eq!(manifest.id, id);
        assert!(manifest.input.targets[target].contains(&schema.to_string()));
        let module = fs::read(package.join("plugin.wasm")).unwrap();
        assert_eq!(manifest.files[0].size, module.len() as u64);
        assert_eq!(
            manifest.files[0].sha256,
            format!("{:x}", Sha256::digest(&module))
        );
        let options = match id {
            "pose-grf" => json!({"userWeightKg":80,"fps":30}),
            "ball-speed-angle" => json!({"fps":60}),
            _ => json!({}),
        };
        let output = cvval_native::plugin_runtime::run_plugin_with_options(
            &module, &manifest, &primary, &options, &cancelled,
        )
        .unwrap_or_else(|error| panic!("{id}: {error}"));
        assert_eq!(output["frames"].as_array().unwrap().len(), 3, "{id}");
        assert_eq!(output["schemaId"], "cvval.analysis-series.v1", "{id}");
        assert_eq!(output["frames"][2]["frameIndex"], 2, "{id}");
        assert_eq!(output["frames"][2]["timestampUs"], 66666, "{id}");
        assert!(output["values"].is_object(), "{id}");
        match id {
            "pose-angle" => {
                assert!(
                    (output["values"]["R_ELBOW"][0].as_f64().unwrap() - 18.434948822922035).abs()
                        < 1e-9,
                )
            }
            "pose-angle-velocity" => {
                assert_eq!(output["values"]["R_ELBOW"][0], Value::Null);
                assert_eq!(output["values"]["R_ELBOW"][1], 0.0);
            }
            "pose-joint-velocity" => {
                assert_eq!(output["values"]["R_WRIST"][0], 0.0);
                assert_eq!(output["values"]["R_WRIST"][1], 0.0);
            }
            "pose-joint-height" => assert_eq!(output["values"]["L_WRIST"][0], 20.0),
            "pose-grf" => {
                assert!((output["values"]["Total_GRF_N"][0].as_f64().unwrap() - 784.8).abs() < 1e-6)
            }
            "ball-speed-angle" => {
                assert_eq!(output["units"]["speed"], "km/h");
                assert_eq!(output["units"]["angle"], "degree");
                assert_eq!(output["values"]["speed"][0], Value::Null);
                assert!((output["values"]["speed"][1].as_f64().unwrap() - 7.992).abs() < 1e-6);
            }
            "bat-bbox-series" => {
                assert_eq!(output["units"]["confidence"], "1");
                assert_eq!(output["values"]["x"][0], 0.0);
                assert_eq!(output["values"]["confidence"][1], 0.9);
            }
            _ => unreachable!(),
        }
    }
}
