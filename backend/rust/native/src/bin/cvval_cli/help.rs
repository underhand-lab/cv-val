const GENERAL: &str = "Usage: cv-val <command> [options]

Analyze baseball videos (pose, ball, bat) and read the results.

Commands:
  analyze    Analyze a video and write a .pipeline.json result
  decode     Save the frames of a video
  inspect    Summarize a result or data file
  validate   Check a result or data file
  export     Convert a result or data file to JSON or CSV
  models     List, install or remove models
  plugins    List, install or remove analysis plugins

Run `cv-val <command> --help` for the options of a command.

Common options:
  --json            Print one JSON object on stdout
  --quiet           Hide progress messages on stderr
  --verbose         Accepted for scripts
  --config <file>   Read defaults from a JSON file
  --cwd <dir>       Run in this directory
  --help, --version

Other options: --input --output --format --type --model --model-root --frames
  --frames-dir --add-model --remove-model --add-plugin --remove-plugin
  --plugin --exclude-plugin --mock (no longer supported)

Exit codes: 0 success, 1 failure, 2 invalid usage.";

const ANALYZE: &str =
    "Usage: cv-val analyze --input <video|frames-dir> (--type <type> | --model <id>) [options]

  --input <path>          Video file, or a directory written by decode
  --type <type>           pose, ball or bat
  --model <id>            Model ID. Default: mediapipe-pose-lite, yolo11n-ball, yolo11n-bat
  --output <file>         Result file. Default: <input name>.pipeline.json next to the input
  --frames <count>        Analyze only the first <count> frames
  --frames-dir <dir>      Where to save the frames. Default: <video file name>.frames
                          in the current directory. Saved frames can be large
  --plugin <id>           Run only this plugin. Repeatable
  --exclude-plugin <id>   Skip this plugin. Repeatable
  --model-root <dir>      Directory of the bundled models
  --json, --quiet

Example: cv-val analyze --input pitch.mp4 --type pose --json";

const DECODE: &str = "Usage: cv-val decode --input <video> [options]

  --input <video>      Video file
  --frames-dir <dir>   Default: <video file name>.frames in the current directory
  --json, --quiet";

const INSPECT: &str = "Usage: cv-val inspect --input <file> [--json]

  --input <file>   .pipeline.json (any .json), .cvp, .cvbl, .cvbt or .cvval

For analysis results, the summary has the model, frameCount and detectedFrames per target.

Example: cv-val inspect --input pitch.pipeline.json --json";

const VALIDATE: &str = "Usage: cv-val validate --input <file> [--json]

  --input <file>   .pipeline.json (any .json), .cvp, .cvbl, .cvbt or .cvval

Example: cv-val validate --input pitch.pipeline.json --json";

const EXPORT: &str =
    "Usage: cv-val export --input <file> [--format json|csv] [--output <file>] [--json]

  --input <file>     .pipeline.json (any .json), .cvp, .cvbl, .cvbt or .cvval
  --format <format>  json (default) or csv
  --output <file>    Default: next to the input. JSON export of a .json input
                     is written as <name>.export.json

The CSV of an analysis result has one row per frame and target:
frame,timestampUs,target,status,items

Example: cv-val export --input pitch.pipeline.json --format csv";

const MODELS: &str = "Usage: cv-val models [--add-model <path> | --remove-model <id>] [--json]

  --add-model <path>   Install a model package
  --remove-model <id>  Remove an installed model
  --model-root <dir>   Directory of the bundled models

Example: cv-val models --json";

const PLUGINS: &str = "Usage: cv-val plugins [--add-plugin <path> | --remove-plugin <id>] [--json]

  --add-plugin <path>   Install an analysis plugin
  --remove-plugin <id>  Remove an installed plugin

Installed plugins run on every analyze unless --plugin or --exclude-plugin is given.";

pub fn text(command: &str) -> &'static str {
    match command {
        "analyze" => ANALYZE,
        "decode" => DECODE,
        "inspect" => INSPECT,
        "validate" => VALIDATE,
        "export" => EXPORT,
        "models" => MODELS,
        "plugins" => PLUGINS,
        _ => GENERAL,
    }
}
