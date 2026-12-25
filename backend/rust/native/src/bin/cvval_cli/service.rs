use super::analysis_input::AnalysisInput;
use cvval_native::{frame_directory, onnx::OnnxSession, session_cache::SessionCache};
use serde::Deserialize;
use serde_json::{json, Value};
use std::{
    io::{self, BufRead, Write},
    path::PathBuf,
    sync::{
        atomic::{AtomicBool, Ordering},
        mpsc, Arc, Mutex,
    },
    thread,
};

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
    max_bytes: Option<u64>,
    /// Known length of an `input` video that is analyzed without a cache.
    frame_count: Option<u64>,
    source_sha256: Option<String>,
    source: Option<PathBuf>,
    id: Option<String>,
    expected_id: Option<String>,
    expected_version: Option<String>,
    plugins: Option<Vec<String>>,
    disabled_plugins: Option<Vec<String>>,
    plugin_root: Option<PathBuf>,
    session_id: Option<String>,
    fps: Option<f64>,
}

#[derive(Deserialize)]
struct Cache {
    #[serde(default)]
    complete: bool,
    file: PathBuf,
    video: Video,
}
#[derive(Deserialize)]
struct Video {
    width: u32,
    height: u32,
    #[serde(default)]
    fps: Option<f64>,
}

struct ActiveAnalysis {
    pipeline: cvval_native::contract::PipelineResult,
    version: u64,
    tools: Value,
    session_id: Option<String>,
}

fn send(output: &Mutex<io::Stdout>, message: Value) {
    if let Ok(mut output) = output.lock() {
        let _ = writeln!(output, "{message}");
        let _ = output.flush();
    }
}

pub(super) fn read_request(reader: &mut impl BufRead) -> io::Result<Option<Result<Vec<u8>, ()>>> {
    const LIMIT: usize = 1024 * 1024;
    let mut line = Vec::new();
    let mut oversized = false;
    loop {
        let available = reader.fill_buf()?;
        if available.is_empty() {
            return Ok(if line.is_empty() && !oversized {
                None
            } else {
                Some(if oversized { Err(()) } else { Ok(line) })
            });
        }
        let newline = available.iter().position(|byte| *byte == b'\n');
        let count = newline.map_or(available.len(), |index| index + 1);
        let content = if newline.is_some() { count - 1 } else { count };
        if !oversized && line.len() + content <= LIMIT {
            line.extend_from_slice(&available[..content]);
        } else {
            oversized = true;
        }
        reader.consume(count);
        if newline.is_some() {
            return Ok(Some(if oversized { Err(()) } else { Ok(line) }));
        }
    }
}

fn cached_input(input: &Cache, cancelled: &AtomicBool) -> Result<AnalysisInput, String> {
    let mut frame_count = None;
    if input.complete {
        let directory = input.file.parent().ok_or("Missing frame directory")?;
        let manifest = frame_directory::read(directory, cancelled).map_err(|e| e.to_string())?;
        if input.file != directory.join("frames.rgb")
            || input.video.width != manifest.width
            || input.video.height != manifest.height
        {
            return Err("Frame cache metadata mismatch".into());
        }
        frame_count = Some(manifest.frame_count);
    }
    let size = (input.video.width, input.video.height);
    AnalysisInput::cache(&input.file, size, input.video.fps, frame_count)
}

fn analyze(
    request: Request,
    cache: &mut SessionCache,
    cancelled: &AtomicBool,
    output: &Mutex<io::Stdout>,
    active: &mut Option<ActiveAnalysis>,
) -> Result<Value, String> {
    let lease = if let Some(model) = &request.model {
        if model.is_empty()
            || !model
                .bytes()
                .all(|value| value.is_ascii_lowercase() || value.is_ascii_digit() || value == b'-')
        {
            return Err("Invalid model ID".into());
        }
        let root = request.store_root.as_deref().ok_or("Missing model store")?;
        cvval_native::store_lease::acquire(root, model).map_err(|error| error.to_string())?
    } else {
        None
    };
    let package = match (&request.model, &lease) {
        (_, Some(lease)) => lease.directory.clone(),
        (Some(model), None) => request
            .model_root
            .as_ref()
            .ok_or("Missing model root")?
            .join("v3")
            .join(model),
        (None, _) => request.package.ok_or("Missing package path")?,
    };
    let manifest = match &lease {
        Some(lease) => Some(lease.manifest.clone()),
        None => request
            .manifest
            .as_ref()
            .map(serde_json::to_vec)
            .transpose()
            .map_err(|error| error.to_string())?,
    };
    let manifest_bytes = match manifest {
        Some(bytes) => bytes,
        None => std::fs::read(package.join("manifest.json")).map_err(|error| error.to_string())?,
    };
    let package_manifest: cvval_native::contract::PipelineManifest =
        serde_json::from_slice(&manifest_bytes).map_err(|error| error.to_string())?;
    let target_schemas = package_manifest
        .targets
        .iter()
        .map(|(id, target)| (id.clone(), target.schema_id.clone()))
        .collect();
    let selected = match request.store_root.as_deref() {
        Some(root) => {
            let disabled = match request.disabled_plugins.as_deref() {
                Some(ids) if !ids.is_empty() => {
                    let installed = cvval_native::plugin_store::list(root)
                        .map_err(|error| error.to_string())?;
                    ids.iter()
                        .filter(|id| installed.iter().any(|entry| entry["id"].as_str() == Some(id.as_str())))
                        .cloned()
                        .collect::<std::collections::BTreeSet<_>>()
                        .into_iter()
                        .collect::<Vec<_>>()
                }
                _ => Vec::new(),
            };
            super::plugins::select(
                root, &target_schemas, request.plugins.as_deref().unwrap_or(&[]), &disabled,
            )?
        },
        None if request.plugins.as_ref().is_none_or(Vec::is_empty) => Vec::new(),
        None => return Err("Missing model store".into()),
    };
    let mut input = match (&request.cache, &request.input) {
        (Some(cache), None) => cached_input(cache, cancelled)?,
        (None, Some(video)) => AnalysisInput::video(video, None, request.frame_count)?,
        _ => return Err("Expected a frame cache or a video".into()),
    };
    if let Some(root) = request.store_root.as_deref() {
        cvval_native::onnx_device::configure(root, input.frame_count);
    }
    let (pipeline, _) = cache.acquire_with_manifest(&package, Some(&manifest_bytes))?;
    let result = pipeline.analyze_cache(
        input.frames.as_mut(),
        &input.end_marker,
        cancelled,
        input.width,
        input.height,
        |current| send(output, json!({"kind":"progress", "current":current})),
    )?;
    let options = json!({"fps": input.fps.filter(|fps| fps.is_finite() && *fps > 0.0).unwrap_or(30.0), "userWeightKg":70.0});
    let (tools, errors) = super::plugins::run_with_status_and_options(
        &selected,
        &result,
        &options,
        cancelled,
        |id, state| {
            send(
                output,
                json!({"kind":"plugin-status","id":id,"state":state}),
            );
        },
    );
    let version = active.as_ref().map_or(1, |previous| previous.version + 1);
    *active = Some(ActiveAnalysis {
        pipeline: result.clone(),
        version,
        tools: tools.clone(),
        session_id: request.session_id.clone(),
    });
    let mut pipeline = serde_json::to_value(&result).map_err(|error| error.to_string())?;
    pipeline["analysisTools"] = tools.clone();
    pipeline["pluginErrors"] = json!(errors);
    Ok(
        json!({"results":result.frames, "pipeline":pipeline,"analysisTools":tools,"pluginErrors":errors,
        "analysisVersion":version,"sessionId":request.session_id}),
    )
}

fn execute(
    request: Request,
    cache: &mut SessionCache,
    cancelled: &AtomicBool,
    output: &Mutex<io::Stdout>,
    active: &mut Option<ActiveAnalysis>,
) -> Result<Value, String> {
    match request.op.as_str() {
        "analyze-cache" => analyze(request, cache, cancelled, output, active),
        "save-video" => {
            let input = request.input.ok_or("Missing video input")?;
            let directory = request.cache_path.ok_or("Missing cache path")?;
            let mut last = std::time::Instant::now();
            let manifest = frame_directory::ensure(&input, &directory, true, request.max_bytes, request.source_sha256.as_deref(), cancelled, |file, video| {
                if video.frame_count == 1 {
                    send(output, json!({"kind":"video-ready", "cache":{"file":file,"video":{
                        "width":video.width,"height":video.height,"frameCount":video.frame_count,
                        "duration":video.duration,"fps":video.fps,"backend":"ffmpeg","decodingDevice":"cpu","decodingOutput":"rgb24-cache"
                    }}}));
                } else if last.elapsed().as_millis() >= 100 {
                    send(output, json!({"kind":"progress","current":video.frame_count}));
                    last = std::time::Instant::now();
                }
            }).map_err(|error| error.to_string())?;
            Ok(
                json!({"file":directory.join("frames.rgb"),"complete":true,"video":{
                    "width":manifest.width,"height":manifest.height,"frameCount":manifest.frame_count,
                    "duration":manifest.duration_seconds,"fps":manifest.fps,"backend":"ffmpeg","decodingDevice":"cpu","decodingOutput":"rgb24-cache"
                }}),
            )
        }
        "open-video" => {
            let input = request.input.ok_or("Missing video input")?;
            let file = request.cache_path.ok_or("Missing cache path")?;
            let mut last = std::time::Instant::now();
            let video = cvval_native::video_ffmpeg::decode_to_cache_stream(
                &input,
                &file,
                None,
                cancelled,
                |video| {
                    if video.frame_count == 1 {
                        send(
                            output,
                            json!({"kind":"video-ready", "cache":{"file":file,"video":video}}),
                        );
                    }
                    if video.frame_count == 1 || last.elapsed().as_millis() >= 100 {
                        send(
                            output,
                            json!({"kind":"progress", "current":video.frame_count}),
                        );
                        last = std::time::Instant::now();
                    }
                },
            )
            .map_err(|error| error.to_string())?;
            Ok(json!({"file":file,"video":video}))
        }
        "list-models" => Ok(json!(cvval_native::store_models::list(
            request.store_root.as_deref().ok_or("Missing model store")?
        )
        .map_err(|e| e.to_string())?)),
        "install-model" => {
            let root = request.store_root.as_deref().ok_or("Missing model store")?;
            let source = request.source.as_deref().ok_or("Missing package source")?;
            let expected = match (&request.expected_id, &request.expected_version) {
                (Some(id), Some(version)) => Some((id.as_str(), version.as_str())),
                (None, None) => None,
                _ => return Err("Invalid expected model".into()),
            };
            cvval_native::store_models::install_controlled(root, source, expected, Some(cancelled))
                .map_err(|e| e.to_string())
        }
        "remove-model" => {
            cvval_native::store_models::remove(
                request.store_root.as_deref().ok_or("Missing model store")?,
                request.id.as_deref().ok_or("Missing model ID")?,
            )
            .map_err(|e| e.to_string())?;
            Ok(Value::Null)
        }
        "run-missing-plugins" => super::plugins::run_missing(
            request.store_root.as_deref().ok_or("Missing model store")?,
            request.source.as_deref().ok_or("Missing saved pipeline result")?,
            request.plugins.as_deref().unwrap_or_default(),
            request.disabled_plugins.as_deref().unwrap_or_default(),
            request.fps,
            cancelled,
            |id, state| send(output, json!({"kind":"plugin-status","id":id,"state":state})),
        ),
        "list-plugins" => Ok(json!(cvval_native::plugin_store::list(
            request.store_root.as_deref().ok_or("Missing model store")?
        )
        .map_err(|e| e.to_string())?)),
        "sync-default-plugins" => super::plugins::sync_defaults(
            request.store_root.as_deref().ok_or("Missing model store")?,
            request
                .plugin_root
                .as_deref()
                .ok_or("Missing plugin bundle")?,
            cancelled,
        )
        .map(|plugins| json!(plugins)),
        "install-plugin" => {
            let root = request.store_root.as_deref().ok_or("Missing model store")?;
            let source = request.source.as_deref().ok_or("Missing plugin source")?;
            let installed = cvval_native::plugin_store::install(root, source)
                .map_err(|error| error.to_string())?;
            let mut tools = active
                .as_ref()
                .map(|analysis| analysis.tools.clone())
                .unwrap_or_else(|| json!({}));
            let mut errors = Vec::new();
            if let Some(analysis) = active.as_mut().filter(|analysis| {
                request.session_id.is_some() && analysis.session_id == request.session_id
            }) {
                let targets = analysis
                    .pipeline
                    .targets
                    .iter()
                    .map(|(id, schema)| (id.clone(), schema.id.clone()))
                    .collect();
                let id = installed["id"].as_str().unwrap_or_default().to_owned();
                match super::plugins::select(root, &targets, &[id.clone()], &[]) {
                    Ok(selected) => {
                        let (results, failures) = super::plugins::run_with_status(
                            &selected,
                            &analysis.pipeline,
                            cancelled,
                            |plugin_id, state| {
                                send(
                                    output,
                                    json!({"kind":"plugin-status","id":plugin_id,"state":state}),
                                );
                            },
                        );
                        errors = failures;
                        if let (Some(current), Some(next)) =
                            (tools.as_object_mut(), results.as_object())
                        {
                            current.extend(
                                next.iter().map(|(key, value)| (key.clone(), value.clone())),
                            );
                        }
                    }
                    Err(error) => errors.push(json!({"id":id,"error":error})),
                }
                analysis.tools = tools.clone();
            }
            let session_id = active
                .as_ref()
                .filter(|analysis| {
                    request.session_id.is_some() && analysis.session_id == request.session_id
                })
                .and_then(|analysis| analysis.session_id.clone());
            let analysis_version = active
                .as_ref()
                .filter(|analysis| {
                    request.session_id.is_some() && analysis.session_id == request.session_id
                })
                .map(|analysis| analysis.version);
            Ok(
                json!({"plugin":installed,"analysisTools":tools,"pluginErrors":errors,
                "analysisVersion":analysis_version,"sessionId":session_id}),
            )
        }
        "remove-plugin" => {
            let id = request.id.as_deref().ok_or("Missing plugin ID")?;
            cvval_native::plugin_store::remove(
                request.store_root.as_deref().ok_or("Missing model store")?,
                id,
            )
            .map_err(|e| e.to_string())?;
            let mut tools = active
                .as_ref()
                .map(|analysis| analysis.tools.clone())
                .unwrap_or_else(|| json!({}));
            if let Some(map) = tools.as_object_mut() {
                map.remove(id);
            }
            let matched = active
                .as_mut()
                .filter(|analysis| {
                    request.session_id.is_some() && analysis.session_id == request.session_id
                })
                .map(|analysis| {
                    analysis.tools = tools.clone();
                    (analysis.version, analysis.session_id.clone())
                });
            Ok(
                json!({"analysisTools":tools,"analysisVersion":matched.as_ref().map(|item| item.0),"sessionId":matched.and_then(|item| item.1)}),
            )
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
    let (worker_output, worker_active, worker_cancelled) =
        (output.clone(), active.clone(), cancelled.clone());
    let worker = thread::spawn(move || {
        let mut cache = SessionCache::new(512 * 1024 * 1024);
        let mut last_analysis = None;
        while let Ok(request) = receiver.recv() {
            let result = execute(
                request,
                &mut cache,
                &worker_cancelled,
                &worker_output,
                &mut last_analysis,
            );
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
        let line = match line {
            Ok(line) => line,
            Err(()) => {
                send(
                    &output,
                    json!({"kind":"error", "message":"Request too large"}),
                );
                continue;
            }
        };
        let request: Request = match serde_json::from_slice(&line) {
            Ok(request) => request,
            Err(error) => {
                send(
                    &output,
                    json!({"kind":"error", "message":error.to_string()}),
                );
                continue;
            }
        };
        match request.op.as_str() {
            "cancel" => cancelled.store(true, Ordering::Release),
            "analyze-cache"
            | "open-video"
            | "save-video"
            | "list-models"
            | "install-model"
            | "remove-model"
            | "run-missing-plugins"
            | "list-plugins"
            | "sync-default-plugins"
            | "install-plugin"
            | "remove-plugin"
                if active
                    .compare_exchange(false, true, Ordering::AcqRel, Ordering::Acquire)
                    .is_ok() =>
            {
                cancelled.store(false, Ordering::Release);
                if sender.send(request).is_err() {
                    break;
                }
            }
            "analyze-cache"
            | "open-video"
            | "save-video"
            | "list-models"
            | "install-model"
            | "remove-model"
            | "run-missing-plugins"
            | "list-plugins"
            | "sync-default-plugins"
            | "install-plugin"
            | "remove-plugin" => send(
                &output,
                json!({"kind":"error", "message":"Operation is already running"}),
            ),
            _ => send(
                &output,
                json!({"kind":"error", "message":"Unsupported operation"}),
            ),
        }
    }
    cancelled.store(true, Ordering::Release);
    drop(sender);
    worker.join().map_err(|_| "Analysis worker failed")?;
    Ok(())
}
