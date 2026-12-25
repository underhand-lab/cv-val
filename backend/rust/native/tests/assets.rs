use cvval_native::assets::{read_model, read_verified_asset, verify_assets};
use cvval_native::contract::PipelineManifest;
use std::fs;
use std::path::PathBuf;

#[test]
fn verifies_packaged_assets_and_rejects_corruption() {
    let root = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../../../public/external/models/v3/yolo11n-ball");
    let manifest: PipelineManifest =
        serde_json::from_slice(&fs::read(root.join("manifest.json")).unwrap()).unwrap();
    verify_assets(&root, &manifest).unwrap();

    let temp = std::env::temp_dir().join(format!("cvval-assets-{}", std::process::id()));
    fs::create_dir_all(temp.join("assets")).unwrap();
    let mut damaged: serde_json::Value =
        serde_json::from_slice(&fs::read(root.join("manifest.json")).unwrap()).unwrap();
    damaged["files"] = serde_json::json!([{
        "path":"assets/model.onnx", "size": 3,
        "sha256":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
    }]);
    fs::write(temp.join("assets/model.onnx"), b"bad").unwrap();
    let manifest: PipelineManifest = serde_json::from_value(damaged).unwrap();
    assert!(verify_assets(&temp, &manifest)
        .unwrap_err()
        .to_string()
        .contains("SHA-256"));
    let mut asset = serde_json::from_value::<cvval_native::contract::Asset>(serde_json::json!({
        "path": "assets/model.onnx", "size": 3,
        "sha256": "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
    }))
    .unwrap();
    fs::write(temp.join("assets/model.onnx"), b"abc").unwrap();
    assert_eq!(read_verified_asset(&temp, &asset).unwrap(), b"abc");
    fs::write(temp.join("assets/model.onnx"), b"bad").unwrap();
    assert!(read_verified_asset(&temp, &asset).is_err());
    assert!(read_model(&temp, &manifest, &["assets/model.onnx"]).is_err());
    asset.size = 2;
    assert!(read_verified_asset(&temp, &asset).is_err());
    fs::remove_dir_all(temp).unwrap();
}
