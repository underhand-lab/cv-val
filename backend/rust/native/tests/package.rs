use cvval_native::package::open_package;
use std::{collections::BTreeMap, fs, path::PathBuf};

#[test]
fn opens_builtin_package_and_rejects_changed_schema() {
    let root = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../../../public/external/models/v3/yolo11n-ball");
    let package = open_package(&root, &BTreeMap::new()).unwrap();
    assert_eq!(package.manifest.id, "yolo11n-ball");
    assert_eq!(
        package.schemas["ball"].0,
        "fa8229903355a08cba52cb766758e560257c311d16ed84accadd0358b6905f93"
    );

    let mut hashes = BTreeMap::new();
    hashes.insert("ball.bbox.v2".to_owned(), "f".repeat(64));
    let error = match open_package(&root, &hashes) {
        Err(error) => error,
        Ok(_) => panic!("Conflicting schema was accepted"),
    };
    assert!(error.to_string().contains("schema conflict"));

    let temp = std::env::temp_dir().join(format!("cvval-package-{}", std::process::id()));
    fs::create_dir_all(&temp).unwrap();
    fs::write(temp.join("manifest.json"), b"{}").unwrap();
    assert!(open_package(&temp, &BTreeMap::new()).is_err());
    fs::remove_dir_all(temp).unwrap();
}
