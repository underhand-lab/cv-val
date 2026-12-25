"""Add the ONNX engine and models to bundled v3 pose packages for the native host."""
import argparse
import hashlib
import json
from pathlib import Path

ENGINE = "assets/pose-onnx-engine.wasm"
# The detector only runs when tracking is lost.
MODELS = [("assets/pose-detector.onnx", False), ("assets/pose-landmarks-detector.onnx", True)]


def update(directory, engine, models, version):
    outer_path = directory / "manifest.json"
    outer = json.loads(outer_path.read_text())
    nested_path = outer["stages"][0]["package"]
    prefix = str(Path(nested_path).parent)
    nested = json.loads((directory / nested_path).read_text())
    contents = {ENGINE: engine.read_bytes()}
    contents.update((path, (models / Path(path).name).read_bytes()) for path, _ in MODELS)

    def info(path, payload):
        return {"path": path, "size": len(payload), "sha256": hashlib.sha256(payload).hexdigest()}

    def merge(files, added):
        replaced = {entry["path"] for entry in added}
        return [entry for entry in files if entry["path"] not in replaced] + added

    nested["engine"]["onnx"] = {
        "path": ENGINE, "models": [{"path": path, "everyFrame": every} for path, every in MODELS]}
    nested["files"] = merge(nested["files"], [info(path, data) for path, data in contents.items()])
    contents = {f"{prefix}/{path}": data for path, data in contents.items()}
    contents[nested_path] = (json.dumps(nested, indent=2) + "\n").encode()
    for path, data in contents.items():
        (directory / path).write_bytes(data)
    outer["version"] = version
    outer["files"] = merge(outer["files"], [info(path, data) for path, data in contents.items()])
    outer_path.write_text(json.dumps(outer, indent=2) + "\n")
    print(directory.name, version)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("packages", type=Path, help="Directory with mediapipe-pose-{lite,full,heavy}")
    parser.add_argument("engine", type=Path, help="Output of build-pose-onnx-engine.sh")
    parser.add_argument("models", type=Path, help="Directory with convert-pose-onnx.py output per variant")
    parser.add_argument("--version", required=True, help="New package version")
    args = parser.parse_args()
    for variant in ("lite", "full", "heavy"):
        update(args.packages / f"mediapipe-pose-{variant}", args.engine, args.models / variant, args.version)


if __name__ == "__main__":
    main()
