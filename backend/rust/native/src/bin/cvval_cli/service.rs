use cvval_native::{frame_cache::FrameCache, onnx::OnnxSession, session_cache::SessionCache};
use serde::Deserialize;
use serde_json::{json, Value};
use std::{fs::File, io::{self, BufRead, Write}, path::PathBuf, sync::{atomic::{AtomicBool, Ordering}, mpsc, Arc, Mutex}, thread};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Request {
    op: String,
    package: Option<PathBuf>,
    cache: Option<Cache>,
    manifest: Option<Value>,
    model: Option<String>,
    model_root: Option<PathBuf>,
    store_root: Option<PathBuf>,
    input: Option<PathBuf>,
    cache_path: Option<PathBuf>,
    source: Option<PathBuf>,
    id: Option<String>,
    expected_id: Option<String>,
    expected_version: Option<String>,
}

#[derive(Deserialize)]
struct Cache { file: PathBuf, video: Video }
#[derive(Deserialize)]
struct Video { width: u32, height: u32 }

fn send(output: &Mutex<io::Stdout>, message: Value) {
    if let Ok(mut output) = output.lock() {
        let _ = writeln!(output, "{message}");
        let _ = output.flush();
    }
}

fn read_request(reader: &mut impl BufRead) -> io::Result<Option<Result<Vec<u8>, ()>>> {
    const LIMIT: usize = 1024 * 1024;
    let mut line = Vec::new();
    let mut oversized = false;
    loop {
        let available = reader.fill_buf()?;
        if available.is_empty() {
            return Ok(if line.is_empty() && !oversized { None } else { Some(if oversized { Err(()) } else { Ok(line) }) });
        }
        let newline = available.iter().position(|byte| *byte == b'\n');
        let count = newline.map_or(available.len(), |index| index + 1);
        let content = if newline.is_some() { count - 1 } else { count };
        if !oversized && line.len() + content <= LIMIT { line.extend_from_slice(&available[..content]); }
        else { oversized = true; }
        reader.consume(count);
        if newline.is_some() { return Ok(Some(if oversized { Err(()) } else { Ok(line) })); }
    }
}

fn analyze(request: Request, cache: &mut SessionCache, cancelled: &AtomicBool, output: &Mutex<io::Stdout>) -> Result<Value, String> {
    let lease = if let Some(model) = &request.model {
        if model.is_empty() || !model.bytes().all(|value| value.is_ascii_lowercase() || value.is_ascii_digit() || value == b'-') { return Err("Invalid model ID".into()); }
        let root = request.store_root.as_deref().ok_or("Missing model store")?;
        cvval_native::store_lease::acquire(root, model).map_err(|error| error.to_string())?
    } else { None };
    let package = match (&request.model, &lease) {
        (_, Some(lease)) => lease.directory.clone(),
        (Some(model), None) => request.model_root.as_ref().ok_or("Missing model root")?.join("v3").join(model),
        (None, _) => request.package.ok_or("Missing package path")?,
    };
    let input = request.cache.ok_or("Missing frame cache")?;
    let manifest = match &lease {
        Some(lease) => Some(lease.manifest.clone()),
        None => request.manifest.as_ref().map(serde_json::to_vec).transpose().map_err(|error| error.to_string())?,
    };
    let (pipeline, _) = cache.acquire_with_manifest(&package, manifest.as_deref())?;
    let suffix = |name: &str| { let mut path = input.file.as_os_str().to_os_string(); path.push(name); PathBuf::from(path) };
    let pixels = File::open(&input.file).map_err(|error| error.to_string())?;
    let timestamps = File::open(suffix(".pts")).map_err(|error| error.to_string())?;
    let mut frames = FrameCache::new(pixels, timestamps, input.video.width, input.video.height).map_err(|error| error.to_string())?;
    let result = pipeline.analyze_cache(&mut frames, &suffix(".end"), cancelled, input.video.width, input.video.height,
        |current| send(output, json!({"kind":"progress", "current":current})))?;
    Ok(json!({"results":result.frames, "pipeline":result}))
}

fn execute(request: Request, cache: &mut SessionCache, cancelled: &AtomicBool, output: &Mutex<io::Stdout>) -> Result<Value, String> {
    match request.op.as_str() {
        "analyze-cache" => analyze(request, cache, cancelled, output),
        "open-video" => {
            let input = request.input.ok_or("Missing video input")?;
            let file = request.cache_path.ok_or("Missing cache path")?;
            let mut last = std::time::Instant::now();
            let video = cvval_native::video_ffmpeg::decode_to_cache_stream(&input, &file, None, cancelled, |video| {
                if video.frame_count == 1 {
                    send(output, json!({"kind":"video-ready", "cache":{"file":file,"video":video}}));
                }
                if video.frame_count == 1 || last.elapsed().as_millis() >= 100 {
                    send(output, json!({"kind":"progress", "current":video.frame_count}));
                    last = std::time::Instant::now();
                }
            }).map_err(|error| error.to_string())?;
            Ok(json!({"file":file,"video":video}))
        }
        "list-models" => Ok(json!(cvval_native::store_models::list(request.store_root.as_deref().ok_or("Missing model store")?).map_err(|e| e.to_string())?)),
        "install-model" => {
            let root = request.store_root.as_deref().ok_or("Missing model store")?;
            let source = request.source.as_deref().ok_or("Missing package source")?;
            let expected = match (&request.expected_id, &request.expected_version) {
                (Some(id), Some(version)) => Some((id.as_str(), version.as_str())),
                (None, None) => None,
                _ => return Err("Invalid expected model".into()),
            };
            cvval_native::store_models::install_controlled(root, source, expected, Some(cancelled)).map_err(|e| e.to_string())
        }
        "remove-model" => {
            cvval_native::store_models::remove(request.store_root.as_deref().ok_or("Missing model store")?, request.id.as_deref().ok_or("Missing model ID")?).map_err(|e| e.to_string())?;
            Ok(Value::Null)
        }
        _ => Err("Unsupported operation".into()),
    }
}

pub fn run() -> Result<(), Box<dyn std::error::Error>> {
    let library = std::env::var_os("CV_VAL_ORT_LIBRARY").ok_or("CV_VAL_ORT_LIBRARY is required")?;
    OnnxSession::initialize_runtime(&PathBuf::from(library))?;
    let output = Arc::new(Mutex::new(io::stdout()));
    let active = Arc::new(AtomicBool::new(false));
    let cancelled = Arc::new(AtomicBool::new(false));
    let (sender, receiver) = mpsc::channel::<Request>();
    let (worker_output, worker_active, worker_cancelled) = (output.clone(), active.clone(), cancelled.clone());
    let worker = thread::spawn(move || {
        let mut cache = SessionCache::new(512 * 1024 * 1024);
        while let Ok(request) = receiver.recv() {
            let result = execute(request, &mut cache, &worker_cancelled, &worker_output);
            worker_active.store(false, Ordering::Release);
            match result {
                Ok(value) => send(&worker_output, json!({"kind":"result", "value":value})),
                Err(message) => send(&worker_output, json!({"kind":"error", "message":message})),
            }
        }
    });
    let stdin = io::stdin();
    let mut input = stdin.lock();
    while let Some(line) = read_request(&mut input)? {
        let line = match line { Ok(line) => line, Err(()) => { send(&output, json!({"kind":"error", "message":"Request too large"})); continue; } };
        let request: Request = match serde_json::from_slice(&line) {
            Ok(request) => request,
            Err(error) => { send(&output, json!({"kind":"error", "message":error.to_string()})); continue; }
        };
        match request.op.as_str() {
            "cancel" => cancelled.store(true, Ordering::Release),
            "analyze-cache" | "open-video" | "list-models" | "install-model" | "remove-model" if active.compare_exchange(false, true, Ordering::AcqRel, Ordering::Acquire).is_ok() => {
                cancelled.store(false, Ordering::Release);
                if sender.send(request).is_err() { break; }
            }
            "analyze-cache" | "open-video" | "list-models" | "install-model" | "remove-model" => send(&output, json!({"kind":"error", "message":"Operation is already running"})),
            _ => send(&output, json!({"kind":"error", "message":"Unsupported operation"})),
        }
    }
    cancelled.store(true, Ordering::Release);
    drop(sender);
    worker.join().map_err(|_| "Analysis worker failed")?;
    Ok(())
}
