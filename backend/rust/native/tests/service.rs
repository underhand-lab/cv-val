use std::{
    fs,
    io::{BufRead, BufReader, Write},
    path::PathBuf,
    process::{Command, Stdio},
};

#[test]
fn processes_two_cached_analyses_over_stdio() {
    let Ok(library) = std::env::var("CV_VAL_TEST_ORT_DYLIB") else {
        return;
    };
    let path = std::env::temp_dir().join(format!("cvval-service-{}", std::process::id()));
    fs::create_dir_all(&path).unwrap();
    let frames = path.join("frames");
    fs::write(&frames, vec![64; 4 * 2 * 3]).unwrap();
    fs::write(path.join("frames.pts"), 12.5_f64.to_le_bytes()).unwrap();
    fs::write(path.join("frames.end"), "{}").unwrap();
    let package = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../../../public/external/models/v3/yolo11n-ball");
    let mut child = Command::new(env!("CARGO_BIN_EXE_cvval-cli"))
        .arg("service")
        .env("CV_VAL_ORT_LIBRARY", library)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .spawn()
        .unwrap();
    let mut input = child.stdin.take().unwrap();
    let mut output = BufReader::new(child.stdout.take().unwrap());
    let request = serde_json::json!({"op":"analyze-cache", "package":package, "cache":{"file":frames,"video":{"width":4,"height":2}}});
    writeln!(input, "{}", "x".repeat(1024 * 1024 + 1)).unwrap();
    input.flush().unwrap();
    let mut line = String::new();
    output.read_line(&mut line).unwrap();
    assert_eq!(
        serde_json::from_str::<serde_json::Value>(&line).unwrap()["message"],
        "Request too large"
    );
    for _ in 0..2 {
        writeln!(input, "{request}").unwrap();
        input.flush().unwrap();
        let mut progress = Vec::new();
        loop {
            let mut line = String::new();
            assert_ne!(output.read_line(&mut line).unwrap(), 0);
            let message: serde_json::Value = serde_json::from_str(&line).unwrap();
            match message["kind"].as_str().unwrap() {
                "progress" => progress.push(message["current"].as_u64().unwrap()),
                "result" => {
                    assert_eq!(message["value"]["pipeline"]["packageId"], "yolo11n-ball");
                    break;
                }
                _ => panic!("Unexpected response: {message}"),
            }
        }
        assert_eq!(progress, [0, 1]);
    }
    fs::remove_file(path.join("frames.end")).unwrap();
    fs::write(path.join("frames.pts"), []).unwrap();
    writeln!(input, "{request}").unwrap();
    input.flush().unwrap();
    let mut line = String::new();
    output.read_line(&mut line).unwrap();
    assert_eq!(
        serde_json::from_str::<serde_json::Value>(&line).unwrap()["current"],
        0
    );
    writeln!(input, r#"{{"op":"cancel"}}"#).unwrap();
    input.flush().unwrap();
    line.clear();
    output.read_line(&mut line).unwrap();
    let response: serde_json::Value = serde_json::from_str(&line).unwrap();
    assert_eq!(response["kind"], "error");
    assert!(response["message"].as_str().unwrap().contains("cancelled"));
    fs::write(path.join("frames.pts"), 12.5_f64.to_le_bytes()).unwrap();
    fs::write(path.join("frames.end"), "{}").unwrap();
    let pose = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../../../public/external/models/v3/mediapipe-pose-lite");
    let request = serde_json::json!({"op":"analyze-cache", "package":pose, "cache":{"file":frames,"video":{"width":4,"height":2}}});
    writeln!(input, "{request}").unwrap();
    input.flush().unwrap();
    loop {
        line.clear();
        assert_ne!(output.read_line(&mut line).unwrap(), 0);
        let response: serde_json::Value = serde_json::from_str(&line).unwrap();
        match response["kind"].as_str().unwrap() {
            "progress" => {}
            "result" => {
                assert_eq!(
                    response["value"]["pipeline"]["packageId"],
                    "mediapipe-pose-lite"
                );
                break;
            }
            _ => panic!("Unexpected response: {response}"),
        }
    }
    drop(input);
    assert!(child.wait().unwrap().success());
    fs::remove_dir_all(path).unwrap();
}
