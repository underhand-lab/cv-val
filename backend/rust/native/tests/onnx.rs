use cvval_native::onnx::OnnxSession;
#[path = "support/cache_inference.rs"]
mod cache_inference;
#[path = "support/frame_inference.rs"]
mod frame_inference;
use cache_inference::{infer_cache, SquareInput};
use cvval_native::frame_cache::FrameCache;
use std::{fs, path::PathBuf, sync::atomic::AtomicBool};

#[test]
fn runs_builtin_ball_model_on_cpu() {
    let Ok(library) = std::env::var("CV_VAL_TEST_ORT_DYLIB") else {
        return;
    };
    OnnxSession::initialize_runtime(&PathBuf::from(library)).unwrap();
    let root = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    let model =
        fs::read(root.join("../../../public/external/models/v3/yolo11n-ball/assets/model.onnx"))
            .unwrap();
    let mut session = OnnxSession::open(&model).unwrap();
    assert_eq!(session.inputs(), ["x:0"]);
    assert_eq!(session.outputs(), ["Identity:0"]);
    let path = std::env::temp_dir().join(format!("cvval-onnx-cache-{}", std::process::id()));
    fs::create_dir_all(&path).unwrap();
    fs::write(path.join("frames"), vec![64; 640 * 640 * 3]).unwrap();
    fs::write(path.join("timestamps"), 12.5_f64.to_le_bytes()).unwrap();
    fs::write(path.join("end"), "{}").unwrap();
    let mut cache = FrameCache::new(
        fs::File::open(path.join("frames")).unwrap(),
        fs::File::open(path.join("timestamps")).unwrap(),
        640,
        640,
    )
    .unwrap();
    let mut frames = Vec::new();
    let input = SquareInput {
        width: 640,
        height: 640,
        target_width: 640,
        target_height: 640,
        input_name: "x:0",
        centered: false,
    };
    infer_cache(
        &mut cache,
        &path.join("end"),
        &AtomicBool::new(false),
        &mut session,
        &input,
        |frame| {
            frames.push(frame);
            Ok(())
        },
    )
    .unwrap();
    assert_eq!(frames.len(), 1);
    assert_eq!((frames[0].index, frames[0].timestamp_ms), (0, 12.5));
    let outputs = &frames[0].tensors;
    let output = &outputs["Identity:0"];
    assert!(!output.values.is_empty());
    assert!(output.values.iter().all(|value| value.is_finite()));
    if let Ok(path) = std::env::var("CV_VAL_TEST_WASM_OUTPUT") {
        let expected = fs::read(path).unwrap();
        assert_eq!(expected.len(), output.values.len() * 4);
        let mut max_error = 0_f32;
        for (actual, bytes) in output.values.iter().zip(expected.chunks_exact(4)) {
            let reference = f32::from_le_bytes(bytes.try_into().unwrap());
            let error = (actual - reference).abs();
            max_error = max_error.max(error);
            assert!(
                error <= 0.001 + 0.0001 * reference.abs(),
                "actual={actual}, reference={reference}"
            );
        }
        println!("maximum WASM difference: {max_error}");
    }
    println!(
        "output shape: {:?}, first values: {:?}",
        output.shape,
        &output.values[..4]
    );
    let mut mapper = cvval_native::mapper::Mapper::new(
        &fs::read(root.join("../../../public/external/models/v3/yolo11n-ball/assets/map.wasm"))
            .unwrap(),
    )
    .unwrap();
    let tensor_bytes: Vec<u8> = output
        .values
        .iter()
        .flat_map(|value| value.to_le_bytes())
        .collect();
    let transform: Vec<u8> = [640_f32; 6]
        .iter()
        .flat_map(|value| value.to_le_bytes())
        .collect();
    let result = mapper.run(vec![tensor_bytes, transform]).unwrap();
    assert!(matches!(
        result["status"].as_str(),
        Some("detected" | "not_detected")
    ));
    drop(cache);
    let mut pipeline = cvval_native::onnx_pipeline::OnnxPipeline::open(
        &root.join("../../../public/external/models/v3/yolo11n-ball"),
    )
    .unwrap();
    let mut cache = FrameCache::new(
        fs::File::open(path.join("frames")).unwrap(),
        fs::File::open(path.join("timestamps")).unwrap(),
        640,
        640,
    )
    .unwrap();
    let mut actual = Vec::new();
    pipeline
        .run_cache(
            &mut cache,
            &path.join("end"),
            &AtomicBool::new(false),
            640,
            640,
            |index, time, target, value| {
                actual.push((index, time, target.to_owned(), value));
                Ok(())
            },
        )
        .unwrap();
    assert_eq!(actual, vec![(0, 12.5, "ball".to_owned(), result)]);
    drop(cache);
    let mut cache = FrameCache::new(
        fs::File::open(path.join("frames")).unwrap(),
        fs::File::open(path.join("timestamps")).unwrap(),
        640,
        640,
    )
    .unwrap();
    let mut progress = Vec::new();
    let analysis = pipeline
        .analyze_cache(
            &mut cache,
            &path.join("end"),
            &AtomicBool::new(false),
            640,
            640,
            |value| progress.push(value),
        )
        .unwrap();
    let verified = cvval_native::package::open_package(
        &root.join("../../../public/external/models/v3/yolo11n-ball"),
        &std::collections::BTreeMap::new(),
    )
    .unwrap();
    cvval_native::result::validate_result(&analysis, &verified.manifest, &verified.schemas)
        .unwrap();
    assert_eq!(analysis.frames[0].timestamp_us, 0);
    assert_eq!(progress, [0, 1]);
    assert_eq!(
        serde_json::to_value(&analysis).unwrap()["packageId"],
        "yolo11n-ball"
    );
    if let Ok(output) = std::env::var("CV_VAL_TEST_RESULT_OUTPUT") {
        fs::write(output, serde_json::to_vec(&analysis).unwrap()).unwrap();
    }
    let cancelled = AtomicBool::new(true);
    assert!(pipeline
        .analyze_cache(&mut cache, &path.join("end"), &cancelled, 640, 640, |_| {})
        .is_err());
    drop(cache);
    let mut cache = FrameCache::new(
        fs::File::open(path.join("frames")).unwrap(),
        fs::File::open(path.join("timestamps")).unwrap(),
        640,
        640,
    )
    .unwrap();
    let cancel_after_first = AtomicBool::new(false);
    let mut callbacks = 0;
    let outcome = pipeline.analyze_cache(
        &mut cache,
        &path.join("end"),
        &cancel_after_first,
        640,
        640,
        |current| {
            if current == 1 {
                callbacks += 1;
                cancel_after_first.store(true, std::sync::atomic::Ordering::Release);
            }
        },
    );
    assert!(outcome.is_err());
    assert_eq!(callbacks, 1);
    drop(cache);
    fs::write(path.join("timestamps"), []).unwrap();
    let mut cache = FrameCache::new(
        fs::File::open(path.join("frames")).unwrap(),
        fs::File::open(path.join("timestamps")).unwrap(),
        640,
        640,
    )
    .unwrap();
    assert_eq!(
        pipeline
            .analyze_cache(
                &mut cache,
                &path.join("end"),
                &AtomicBool::new(false),
                640,
                640,
                |_| {}
            )
            .unwrap_err(),
        "Video contains no frames"
    );
    drop(cache);
    fs::write(path.join("timestamps"), 12.5_f64.to_le_bytes()).unwrap();
    fs::write(path.join("frames"), vec![64; 4 * 2 * 3]).unwrap();
    let bat_root = root.join("../../../public/external/models/v3/yolo11n-bat");
    let package = cvval_native::package::open_package(&bat_root, &Default::default()).unwrap();
    let mut bat =
        cvval_native::generic_pipeline::GenericPipeline::open(&bat_root, package).unwrap();
    let mut cache = FrameCache::new(
        fs::File::open(path.join("frames")).unwrap(),
        fs::File::open(path.join("timestamps")).unwrap(),
        4,
        2,
    )
    .unwrap();
    let bat_result = bat
        .analyze_cache(
            &mut cache,
            &path.join("end"),
            &AtomicBool::new(false),
            4,
            2,
            |_| {},
        )
        .unwrap();
    assert_eq!(bat_result.frames.len(), 1);
    assert_eq!(bat_result.targets["bat"].id, "bat.mask.v1");
    assert!(bat_result.frames[0].targets.contains_key("bat"));
    drop(cache);
    let mut medium = cvval_native::onnx_pipeline::OnnxPipeline::open(
        &root.join("../../../public/external/models/v3/yolo11m-ball"),
    )
    .unwrap();
    let mut cache = FrameCache::new(
        fs::File::open(path.join("frames")).unwrap(),
        fs::File::open(path.join("timestamps")).unwrap(),
        4,
        2,
    )
    .unwrap();
    let mut count = 0;
    medium
        .run_cache(
            &mut cache,
            &path.join("end"),
            &AtomicBool::new(false),
            4,
            2,
            |_, _, target, _| {
                assert_eq!(target, "ball");
                count += 1;
                Ok(())
            },
        )
        .unwrap();
    assert_eq!(count, 1);
    drop(cache);
    let package_root = path.join("package");
    fs::create_dir_all(package_root.join("assets")).unwrap();
    let source = root.join("../../../public/external/models/v3/yolo11n-ball");
    fs::copy(
        source.join("manifest.json"),
        package_root.join("manifest.json"),
    )
    .unwrap();
    let original_manifest: serde_json::Value =
        serde_json::from_slice(&fs::read(source.join("manifest.json")).unwrap()).unwrap();
    for file in original_manifest["files"].as_array().unwrap() {
        let name = file["path"].as_str().unwrap();
        let destination = package_root.join(name);
        fs::create_dir_all(destination.parent().unwrap()).unwrap();
        fs::copy(source.join(name), destination).unwrap();
    }
    if let Ok(preprocess_path) = std::env::var("CV_VAL_TEST_PREP_WASM") {
        use sha2::{Digest, Sha256};
        let wasm = fs::read(preprocess_path).unwrap();
        fs::write(package_root.join("assets/test-prepare.wasm"), &wasm).unwrap();
        let manifest_path = package_root.join("manifest.json");
        let original = fs::read(&manifest_path).unwrap();
        let mut manifest: serde_json::Value = serde_json::from_slice(&original).unwrap();
        manifest["stages"][0] = serde_json::json!({"id":"prepare", "type":"wasm", "module":"assets/test-prepare.wasm",
            "inputs":{"frame":{"type":"frame","from":"$input.frame"}}, "outputs":{"tensor":"tensor","transform":"transform"}});
        manifest["files"].as_array_mut().unwrap().push(serde_json::json!({"path":"assets/test-prepare.wasm", "size":wasm.len(), "sha256":format!("{:x}", Sha256::digest(&wasm))}));
        fs::write(&manifest_path, serde_json::to_vec(&manifest).unwrap()).unwrap();
        let mut pipeline = cvval_native::onnx_pipeline::OnnxPipeline::open(&package_root).unwrap();
        let mut cache = FrameCache::new(
            fs::File::open(path.join("frames")).unwrap(),
            fs::File::open(path.join("timestamps")).unwrap(),
            4,
            2,
        )
        .unwrap();
        let mut outputs = 0;
        pipeline
            .run_cache(
                &mut cache,
                &path.join("end"),
                &AtomicBool::new(false),
                4,
                2,
                |_, _, target, _| {
                    assert_eq!(target, "ball");
                    outputs += 1;
                    Ok(())
                },
            )
            .unwrap();
        assert_eq!(outputs, 1);
        drop(cache);
        fs::write(&manifest_path, original).unwrap();
    }
    let mut sessions = cvval_native::session_cache::SessionCache::new(32 * 1024 * 1024);
    assert!(!sessions.acquire(&package_root).unwrap().1);
    assert!(sessions.acquire(&package_root).unwrap().1);
    let manifest_path = package_root.join("manifest.json");
    let mut manifest: serde_json::Value =
        serde_json::from_slice(&fs::read(&manifest_path).unwrap()).unwrap();
    manifest["label"] = "Replacement".into();
    fs::write(&manifest_path, serde_json::to_vec(&manifest).unwrap()).unwrap();
    assert!(!sessions.acquire(&package_root).unwrap().1);
    fs::write(package_root.join("assets/map.wasm"), b"damaged").unwrap();
    assert!(sessions.acquire(&package_root).is_err());
    fs::copy(
        source.join("assets/map.wasm"),
        package_root.join("assets/map.wasm"),
    )
    .unwrap();
    assert!(!sessions.acquire(&package_root).unwrap().1);
    sessions.clear();
    fs::remove_dir_all(path).unwrap();
}
