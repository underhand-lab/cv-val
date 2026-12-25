use cvval_native::{
    frame_directory, frame_stream, onnx::OnnxSession, session_cache::SessionCache, video_ffmpeg,
};
use serde_json::{json, Value};
use std::{
    collections::BTreeMap,
    env, fs,
    path::{Path, PathBuf},
    sync::atomic::{AtomicBool, Ordering},
    time::Instant,
};

#[path = "cvval_cli/analysis_input.rs"]
mod analysis_input;
#[path = "cvval_cli/frame_service.rs"]
mod frame_service;
#[path = "cvval_cli/gpu_fallback.rs"]
mod gpu_fallback;
#[path = "cvval_cli/plugins.rs"]
mod plugins;
#[path = "cvval_cli/service.rs"]
mod service;
#[path = "cvval_cli/service_worker.rs"]
mod service_worker;

use analysis_input::AnalysisInput;

static CANCELLED: AtomicBool = AtomicBool::new(false);
#[cfg(unix)]
extern "C" fn cancel(_: i32) {
    CANCELLED.store(true, Ordering::Release);
}
#[cfg(unix)]
unsafe extern "C" {
    fn signal(sig: i32, handler: extern "C" fn(i32)) -> usize;
}

struct Temp(PathBuf);
impl Drop for Temp {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

fn options() -> Result<BTreeMap<String, String>, String> {
    let mut arguments = env::args().skip(1);
    let command = arguments.next().ok_or("Missing command")?;
    if ![
        "analyze", "decode", "models", "plugins", "inspect", "validate", "export",
    ]
    .contains(&command.as_str())
    {
        return Err(format!("UNKNOWN_COMMAND|Unknown command: {command}"));
    }
    let mut values = BTreeMap::from([("--command".into(), command)]);
    while let Some(option) = arguments.next() {
        if ["--json", "--quiet", "--verbose", "--mock"].contains(&option.as_str()) {
            values.insert(option, String::new());
            continue;
        }
        if ![
            "--input",
            "--output",
            "--model",
            "--type",
            "--model-root",
            "--frames",
            "--frames-dir",
            "--add-model",
            "--remove-model",
            "--add-plugin",
            "--remove-plugin",
            "--plugin",
            "--exclude-plugin",
            "--format",
            "--cwd",
            "--config",
        ]
        .contains(&option.as_str())
        {
            return Err(format!("UNKNOWN_OPTION|Unknown option: {option}"));
        }
        let value = arguments
            .next()
            .filter(|value| !value.starts_with("--"))
            .ok_or_else(|| format!("MISSING_OPTION_VALUE|{option} requires a value"))?;
        match option.as_str() {
            "--format" if value != "json" && value != "csv" => {
                return Err(format!("INVALID_FORMAT|Invalid format: {value}"))
            }
            "--type" if !["pose", "ball", "bat"].contains(&value.as_str()) => {
                return Err(format!(
                    "INVALID_ANALYSIS_TYPE|Invalid analysis type: {value}"
                ))
            }
            "--frames"
                if value
                    .parse::<u64>()
                    .ok()
                    .filter(|count| *count > 0)
                    .is_none() =>
            {
                return Err(format!("INVALID_FRAME_COUNT|Invalid frame count: {value}"))
            }
            _ => {}
        }
        if ["--plugin", "--exclude-plugin"].contains(&option.as_str()) {
            values
                .entry(option)
                .and_modify(|current| {
                    current.push('\n');
                    current.push_str(&value);
                })
                .or_insert(value);
        } else {
            values.insert(option, value);
        }
    }
    if let Some(cwd) = values.get("--cwd") {
        env::set_current_dir(cwd).map_err(|error| error.to_string())?;
    }
    let config = values.get("--config").map(PathBuf::from).or_else(|| {
        ["cv-val.config.json", ".cv-valrc.json"]
            .iter()
            .map(PathBuf::from)
            .find(|path| path.exists())
    });
    let defaults = match config {
        Some(path) => {
            serde_json::from_slice::<Value>(&fs::read(path).map_err(|error| error.to_string())?)
                .map_err(|error| error.to_string())?["defaults"]
                .clone()
        }
        None => json!({}),
    };
    for (flag, variable, field) in [
        ("--model-root", "CV_VAL_MODEL_ROOT", "modelRoot"),
        ("--format", "CV_VAL_FORMAT", "format"),
    ] {
        if !values.contains_key(flag) {
            if let Some(value) = env::var(variable)
                .ok()
                .or_else(|| defaults[field].as_str().map(str::to_owned))
            {
                values.insert(flag.into(), value);
            }
        }
    }
    for (flag, variable, field) in [
        ("--json", "CV_VAL_JSON", "json"),
        ("--quiet", "CV_VAL_QUIET", "quiet"),
        ("--verbose", "CV_VAL_VERBOSE", "verbose"),
    ] {
        if env::var(variable).ok().as_deref() == Some("1")
            || defaults[field].as_bool() == Some(true)
        {
            values.insert(flag.into(), String::new());
        }
    }
    Ok(values)
}

fn store_root() -> Result<PathBuf, String> {
    env::var_os("CV_VAL_MODEL_STORE")
        .map(PathBuf::from)
        .or_else(|| env::var_os("HOME").map(|home| PathBuf::from(home).join(".cv-val/models")))
        .ok_or_else(|| "Missing model store path".into())
}

fn model_root(options: &BTreeMap<String, String>) -> PathBuf {
    if let Some(root) = options.get("--model-root") {
        return PathBuf::from(root);
    }
    let local = PathBuf::from("public/external/models");
    if local.join("v3").exists() {
        return local;
    }
    env::current_exe()
        .ok()
        .and_then(|path| path.parent().map(|parent| parent.join("models")))
        .filter(|path| path.join("v3").exists())
        .unwrap_or(local)
}

fn models(options: &BTreeMap<String, String>) -> Result<Value, String> {
    let store = store_root()?;
    if let Some(source) = options.get("--add-model") {
        let model = cvval_native::store_models::install(&store, Path::new(source))
            .map_err(|error| error.to_string())?;
        return Ok(json!({"summary":{"installed":model}}));
    }
    if let Some(id) = options.get("--remove-model") {
        cvval_native::store_models::remove(&store, id).map_err(|error| error.to_string())?;
        return Ok(json!({"summary":{"removed":id}}));
    }
    let root = model_root(options);
    let root = fs::canonicalize(root).map_err(|error| error.to_string())?;
    let installed = if store.join("index.json").exists() {
        cvval_native::store_models::list(&store).map_err(|error| error.to_string())?
    } else {
        Vec::new()
    };
    let mut models = Vec::new();
    for entry in fs::read_dir(root.join("v3")).map_err(|error| error.to_string())? {
        let entry = entry.map_err(|error| error.to_string())?;
        if !entry
            .file_type()
            .map_err(|error| error.to_string())?
            .is_dir()
        {
            continue;
        }
        let path = entry.path();
        let manifest: Value = serde_json::from_slice(
            &fs::read(path.join("manifest.json")).map_err(|error| error.to_string())?,
        )
        .map_err(|error| error.to_string())?;
        let missing: Vec<_> = manifest["files"]
            .as_array()
            .ok_or("Invalid package file list")?
            .iter()
            .filter_map(|file| {
                file["path"]
                    .as_str()
                    .filter(|file| !path.join(file).exists())
            })
            .collect();
        models.push(json!({"id":manifest["id"],"version":manifest["version"],"path":path,"available":missing.is_empty(),"missingAssets":missing}));
    }
    models.sort_by(|a, b| a["id"].as_str().cmp(&b["id"].as_str()));
    let available = models
        .iter()
        .filter(|model| model["available"] == true)
        .count();
    Ok(
        json!({"summary":{"modelRoot":root,"count":models.len(),"available":available,"models":models,"installed":installed}}),
    )
}

fn plugins(options: &BTreeMap<String, String>) -> Result<Value, String> {
    let store = store_root()?;
    match (options.get("--add-plugin"), options.get("--remove-plugin")) {
        (Some(_), Some(_)) => Err("Cannot add and remove a plugin in one command".into()),
        (Some(source), None) => cvval_native::plugin_store::install(&store, Path::new(source))
            .map(|plugin| json!({"summary":{"installed":plugin}}))
            .map_err(|e| e.to_string()),
        (None, Some(id)) => cvval_native::plugin_store::remove(&store, id)
            .map(|()| json!({"summary":{"removed":id}}))
            .map_err(|e| e.to_string()),
        (None, None) => cvval_native::plugin_store::list(&store)
            .map(|plugins| json!({"summary":{"count":plugins.len(),"plugins":plugins}}))
            .map_err(|e| e.to_string()),
    }
}

fn frames_path(options: &BTreeMap<String, String>, input: &Path) -> Result<PathBuf, String> {
    let directory = match options.get("--frames-dir") {
        Some(path) => PathBuf::from(path),
        None => frame_directory::suffix(
            Path::new(input.file_name().ok_or("Missing video filename")?),
            ".frames",
        ),
    };
    std::path::absolute(directory)
        .map(|path| path.components().collect())
        .map_err(|e| e.to_string())
}

fn saved_frames(
    directory: &Path,
    video: &frame_directory::Manifest,
    limit: Option<u64>,
) -> Result<AnalysisInput, String> {
    let count = limit.map_or(video.frame_count, |limit| limit.min(video.frame_count));
    let size = (video.width, video.height);
    AnalysisInput::cache(
        &directory.join("frames.rgb"),
        size,
        Some(video.fps),
        Some(count),
    )
}

/// Saves the frames before the analysis. A video that is too long for that is decoded during the
/// analysis instead, unless `--frames-dir` asks for the saved frames.
fn video_frames(
    options: &BTreeMap<String, String>,
    input: &Path,
    limit: Option<u64>,
) -> Result<AnalysisInput, String> {
    let required = options.contains_key("--frames-dir");
    let directory = frames_path(options, input)?;
    // Errors are left to the decoder, which reports them with their code.
    let too_long = if required {
        None
    } else {
        frame_stream::uncacheable_frames(input).ok().flatten()
    };
    if too_long.is_none() {
        match save_frames(options, input, &directory, true) {
            Ok(video) => return saved_frames(&directory, &video, limit),
            Err(error) if !required && video_ffmpeg::is_cache_limit_error(&error) => {}
            Err(error) => return Err(error),
        }
    }
    if !options.contains_key("--quiet") {
        eprintln!("Video is too long to save its frames; decoding it during the analysis");
    }
    let count = too_long.map(|count| limit.map_or(count, |limit| limit.min(count)));
    AnalysisInput::video(input, limit, count.or(limit))
}

fn save_frames(
    options: &BTreeMap<String, String>,
    input: &Path,
    directory: &Path,
    reuse: bool,
) -> Result<frame_directory::Manifest, String> {
    if !input.is_file() {
        return Err(format!(
            "INPUT_NOT_FOUND|Input video not found: {}",
            input.display()
        ));
    }
    let mut last = Instant::now();
    frame_directory::ensure(
        input,
        directory,
        reuse,
        None,
        None,
        &CANCELLED,
        |_, video| {
            if !options.contains_key("--quiet")
                && (video.frame_count == 1 || last.elapsed().as_millis() >= 1000)
            {
                eprintln!("Saved {} frames", video.frame_count);
                last = Instant::now();
            }
        },
    )
    .map_err(|e| e.to_string())
}

fn decode(options: &BTreeMap<String, String>) -> Result<Value, String> {
    let input = options.get("--input").ok_or("Missing --input")?;
    let directory = frames_path(options, Path::new(input))?;
    let video = save_frames(options, Path::new(input), &directory, false)?;
    Ok(json!({"input": input, "outputs": [directory], "summary": video}))
}

fn analyze(options: &BTreeMap<String, String>) -> Result<Value, String> {
    let input = options.get("--input").ok_or("Missing --input")?;
    if options.contains_key("--mock") {
        return Err("Mock analysis is no longer supported".into());
    }
    let input_path: PathBuf = Path::new(input).components().collect();
    let pending_directory =
        !input_path.exists() && frame_directory::suffix(&input_path, ".lock").is_file();
    if !input_path.exists() && !pending_directory {
        return Err(format!(
            "INPUT_NOT_FOUND|Input video not found: {}",
            env::current_dir()
                .map_err(|e| e.to_string())?
                .join(input_path)
                .display()
        ));
    }
    let target = options.get("--type");
    if target.is_some_and(|value| !["pose", "ball", "bat"].contains(&value.as_str())) {
        return Err("Invalid analysis type".into());
    }
    let model = options
        .get("--model")
        .cloned()
        .or_else(|| {
            target.map(|value| {
                if value == "pose" {
                    "mediapipe-pose-lite".into()
                } else {
                    format!("yolo11n-{value}")
                }
            })
        })
        .ok_or("Missing --model or --type")?;
    if model.is_empty()
        || !model
            .bytes()
            .all(|value| value.is_ascii_lowercase() || value.is_ascii_digit() || value == b'-')
    {
        return Err("Invalid model ID".into());
    }
    let lease = cvval_native::store_lease::acquire(&store_root()?, &model)
        .map_err(|error| error.to_string())?;
    let root = model_root(options);
    let package = lease
        .as_ref()
        .map(|lease| lease.directory.clone())
        .unwrap_or_else(|| root.join("v3").join(&model));
    if !package.exists() {
        return Err(format!("MODEL_NOT_FOUND|v3 model not found: {model}"));
    }
    let verified = match &lease {
        Some(lease) => {
            cvval_native::package::open_package_bytes(&package, &lease.manifest, &BTreeMap::new())
        }
        None => cvval_native::package::open_package(&package, &BTreeMap::new()),
    }
    .map_err(|error| error.to_string())?;
    if verified.manifest.id != model {
        return Err("Model ID does not match the package".into());
    }
    if let Some(target) = target.filter(|value| !verified.manifest.targets.contains_key(*value)) {
        return Err(format!(
            "UNSUPPORTED_MODEL|Model does not declare target: {target}"
        ));
    }
    let target_schemas = verified
        .manifest
        .targets
        .iter()
        .map(|(id, target)| (id.clone(), target.schema_id.clone()))
        .collect();
    let plugins = plugins::select(
        &store_root()?,
        &target_schemas,
        &options.get("--plugin").map_or_else(Vec::new, |value| {
            value.split('\n').map(str::to_owned).collect()
        }),
        &options
            .get("--exclude-plugin")
            .map_or_else(Vec::new, |value| {
                value.split('\n').map(str::to_owned).collect()
            }),
    )?;
    let limit = options
        .get("--frames")
        .map(|value| {
            value
                .parse::<u64>()
                .ok()
                .filter(|count| *count > 0)
                .ok_or("Invalid frame count")
        })
        .transpose()?;
    let exe = env::current_exe().map_err(|error| error.to_string())?;
    let directory = exe.parent().ok_or("Missing executable directory")?;
    let runtime = env::var_os("CV_VAL_ORT_LIBRARY")
        .map(PathBuf::from)
        .unwrap_or_else(|| {
            directory.join(if cfg!(target_os = "macos") {
                "libonnxruntime.dylib"
            } else if cfg!(windows) {
                "onnxruntime.dll"
            } else {
                "libonnxruntime.so"
            })
        });
    OnnxSession::initialize_runtime(&runtime).map_err(|error| error.to_string())?;
    let unique = frame_directory::nonce().map_err(|error| error.to_string())?;
    let is_directory = input_path.is_dir() || pending_directory;
    let (directory, mut frames) = if is_directory {
        if options.contains_key("--frames-dir") {
            return Err("INVALID_FRAMES_DIR|--frames-dir requires video input".into());
        }
        let directory = std::path::absolute(&input_path).map_err(|error| error.to_string())?;
        let video =
            frame_directory::wait_for_directory(&directory, &CANCELLED).map_err(|error| {
                let message = error.to_string();
                if message.starts_with("FRAME_DIRECTORY_") || CANCELLED.load(Ordering::Acquire) {
                    message
                } else {
                    format!("INVALID_FRAME_DIRECTORY|{message}")
                }
            })?;
        let directory = fs::canonicalize(directory).map_err(|error| error.to_string())?;
        let frames = saved_frames(&directory, &video, limit)?;
        (Some(directory), frames)
    } else {
        (None, video_frames(options, &input_path, limit)?)
    };
    if let Ok(store) = store_root() {
        cvval_native::onnx_device::configure(&store, frames.frame_count);
    }
    let mut sessions = SessionCache::new(512 * 1024 * 1024);
    let (pipeline, _) = sessions.acquire_with_manifest(
        &package,
        lease.as_ref().map(|lease| lease.manifest.as_slice()),
    )?;
    let result = pipeline.analyze_cache(
        frames.frames.as_mut(),
        &frames.end_marker,
        &CANCELLED,
        frames.width,
        frames.height,
        |_| {},
    )?;
    if CANCELLED.load(Ordering::Acquire) {
        return Err("Processing cancelled".into());
    }
    let (plugin_results, plugin_errors) = plugins::run(&plugins, &result, &CANCELLED);
    let destination = options
        .get("--output")
        .map(PathBuf::from)
        .unwrap_or_else(|| {
            if let Some(directory) = &directory {
                frame_directory::suffix(directory, ".pipeline.json")
            } else {
                Path::new(input).with_extension("pipeline.json")
            }
        });
    let destination = if destination.is_absolute() {
        destination
    } else {
        env::current_dir()
            .map_err(|error| error.to_string())?
            .join(destination)
    };
    if let Some(parent) = destination
        .parent()
        .filter(|path| !path.as_os_str().is_empty())
    {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let staging = destination.with_extension(format!("{unique}.tmp"));
    let write = (|| -> Result<(), String> {
        let file = fs::OpenOptions::new()
            .create_new(true)
            .write(true)
            .open(&staging)
            .map_err(|e| e.to_string())?;
        let mut output = serde_json::to_value(&result).map_err(|e| e.to_string())?;
        output["analysisTools"] = plugin_results.clone();
        output["pluginErrors"] = json!(plugin_errors);
        serde_json::to_writer(file, &output).map_err(|e| e.to_string())?;
        if CANCELLED.load(Ordering::Acquire) {
            return Err("Processing cancelled".into());
        }
        fs::rename(&staging, &destination).map_err(|e| e.to_string())
    })();
    let _ = fs::remove_file(staging);
    write?;
    Ok(
        json!({"input": input, "outputs": [destination], "summary": {"model": model, "targets": verified.manifest.targets.keys().collect::<Vec<_>>(), "frameCount": result.frames.len(), "plugins":plugin_results.as_object().map_or(0, |results| results.len())}}),
    )
}

fn main() {
    if env::args().nth(1).as_deref() == Some("frame-service") {
        if let Err(error) = frame_service::run() {
            eprintln!("Error: {error:?}");
            std::process::exit(1);
        }
        return;
    }
    if env::args().nth(1).as_deref() == Some("service") {
        let result = if env::var_os("CVVAL_INTERNAL_ORT_WORKER").is_some()
            || env::var_os("CVVAL_INTERNAL_ORT_CPU").is_some()
        {
            service::run()
        } else {
            service_worker::run().map_err(Into::into)
        };
        if let Err(error) = result {
            eprintln!("Error: {error:?}");
            std::process::exit(1);
        }
        return;
    }
    #[cfg(unix)]
    unsafe {
        signal(2, cancel);
    }
    let start = Instant::now();
    let args: Vec<_> = env::args().skip(1).collect();
    if args.is_empty() || args.iter().any(|arg| arg == "--help" || arg == "-h") {
        println!("Usage: cv-val <inspect|validate|export|models|plugins|analyze|decode> [options]\n\nOptions: --input --output --format --type --model --add-model --remove-model --add-plugin --remove-plugin --plugin --exclude-plugin --frames --frames-dir --mock --json --quiet --verbose --config --cwd --model-root --help --version");
        return;
    }
    if args.iter().any(|arg| arg == "--version" || arg == "-v") {
        let package: Value =
            serde_json::from_str(include_str!("../../../../../package.json")).unwrap();
        println!("{}", package["version"].as_str().unwrap_or("0.0.0"));
        return;
    }
    if args[0] == "analyze" && env::var_os("CVVAL_INTERNAL_ORT_WORKER").is_none() {
        match gpu_fallback::run(&args) {
            Ok(code) => std::process::exit(code),
            Err(error) => {
                eprintln!("Cannot run analysis worker: {error}");
                std::process::exit(1);
            }
        }
    }
    let mut json_output = false;
    let command = env::args().nth(1).unwrap_or_else(|| "unknown".into());
    let result = options().and_then(|options| {
        json_output = options.contains_key("--json");
        match command.as_str() {
            "models" => models(&options),
            "plugins" => plugins(&options),
            "analyze" => analyze(&options),
            "decode" => decode(&options),
            _ => cvval_native::cli_analysis_file::run(
                &command,
                options.get("--input").ok_or("Missing --input")?,
                options.get("--output").map(String::as_str),
                options
                    .get("--format")
                    .map(String::as_str)
                    .unwrap_or("json"),
            ),
        }
    });
    let duration = start.elapsed().as_millis();
    match result {
        Ok(mut value) => {
            let fields = value.as_object_mut().unwrap();
            fields.insert("ok".into(), json!(true));
            fields.insert("command".into(), json!(command));
            fields.entry("warnings").or_insert(json!([]));
            fields.insert("durationMs".into(), json!(duration));
            if json_output {
                println!("{value}");
            } else {
                println!("{command} completed in {duration}ms");
                if let Some(summary) = value.get("summary") {
                    println!("{}", serde_json::to_string_pretty(summary).unwrap());
                }
            }
        }
        Err(message) => {
            let (explicit_code, message) = message
                .split_once('|')
                .map_or((None, message.as_str()), |(code, text)| (Some(code), text));
            let (code, exit) = match message {
                "Missing --input" => ("MISSING_INPUT", 2),
                "Missing --model or --type" => ("MISSING_ANALYSIS_TYPE", 2),
                "Invalid analysis type" => ("INVALID_ANALYSIS_TYPE", 2),
                "Invalid frame count" => ("INVALID_FRAME_COUNT", 2),
                "Invalid export format" => ("INVALID_FORMAT", 2),
                "Mock analysis is no longer supported" => ("MOCK_UNSUPPORTED", 2),
                "Processing cancelled" => ("ANALYSIS_CANCELLED", 1),
                _ => {
                    let code = explicit_code.unwrap_or("UNEXPECTED_ERROR");
                    (
                        code,
                        if [
                            "INVALID_FRAMES_DIR",
                            "UNKNOWN_COMMAND",
                            "UNKNOWN_OPTION",
                            "INVALID_FORMAT",
                            "INVALID_ANALYSIS_TYPE",
                            "INVALID_FRAME_COUNT",
                        ]
                        .contains(&code)
                        {
                            2
                        } else {
                            1
                        },
                    )
                }
            };
            let value = json!({"ok":false,"command":command,"error":{"code":code,"message":message},"warnings":[],"durationMs":duration});
            if json_output {
                println!("{value}");
            } else {
                eprintln!("{}: {}", code, value["error"]["message"].as_str().unwrap());
            }
            std::process::exit(exit);
        }
    }
}
