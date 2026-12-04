use cvval_native::mapper::Mapper;
use std::{fs, path::PathBuf};

fn floats(values: &[f32]) -> Vec<u8> {
    values
        .iter()
        .flat_map(|value| value.to_le_bytes())
        .collect()
}

#[test]
fn runs_builtin_mapper_and_rejects_invalid_input() {
    let root = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    let bytes =
        fs::read(root.join("../../../public/external/models/v3/yolo11n-ball/assets/map.wasm"))
            .unwrap();
    let mut mapper = Mapper::new(&bytes).unwrap();
    let mut detections = vec![0.0_f32; 84 * 8400];
    detections[0] = 40.0;
    detections[8400] = 50.0;
    detections[2 * 8400] = 20.0;
    detections[3 * 8400] = 10.0;
    detections[36 * 8400] = 0.9;
    let transform = floats(&[640.0, 640.0, 640.0, 640.0, 640.0, 640.0]);
    let result = mapper
        .run(vec![floats(&detections), transform.clone()])
        .unwrap();
    assert_eq!(result["status"], "detected");
    assert_eq!(result["items"][0]["x"], 30.0);
    assert_eq!(result["items"][0]["y"], 45.0);
    assert_eq!(result["items"][0]["width"], 20.0);
    assert_eq!(result["items"][0]["height"], 10.0);
    assert!(mapper.run(vec![vec![0; 4], transform]).is_err());
    let result_again = mapper
        .run(vec![floats(&detections), floats(&[640.0; 6])])
        .unwrap();
    assert_eq!(result_again, result);
    assert!(Mapper::new(b"not wasm").is_err());
}
