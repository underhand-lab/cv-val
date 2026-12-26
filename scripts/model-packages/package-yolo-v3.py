"""Package existing YOLO11 ONNX exports as installable CV-Val v3 directories."""
import argparse
import hashlib
import json
import re
import shutil
import subprocess
import tempfile
from pathlib import Path

import onnx

SHARD_LIMIT = 64 * 1024 * 1024


def save_model(source, destination):
    names = []
    with source.open("rb") as model:
        destination.write_bytes(model.read(SHARD_LIMIT))
        while payload := model.read(SHARD_LIMIT):
            name = f"model-part-{len(names):02}.bin"
            (destination.parent / name).write_bytes(payload)
            names.append(f"assets/{name}")
    return names


def schema(target):
    properties = {
        "x": {"type": "number"}, "y": {"type": "number"},
        "confidence": {"type": "number", "minimum": 0, "maximum": 1},
    }
    required = ["x", "y"]
    if target == "bat":
        properties["outline"] = {"type": "array", "maxItems": 256, "items": {
            "type": "array", "minItems": 2, "maxItems": 2, "items": {"type": "number"}}}
        required.append("outline")
    if target in ("ball", "bat"):
        for size in ("width", "height"):
            properties[size] = {"type": "number", "exclusiveMinimum": 0}
            required.append(size)
    return {"type": "object", "required": required, "additionalProperties": False, "properties": properties}


def package(source, root, mapper, preprocessor):
    model_id = source.stem
    match = re.fullmatch(r"yolo11([nsmxl])-(ball|bat)", model_id)
    if not match:
        raise ValueError(f"Invalid ONNX file name: {source}")
    size, target = match.groups()
    directory = root / model_id
    assets = directory / "assets"
    assets.mkdir(parents=True, exist_ok=True)
    graph = onnx.load(source, load_external_data=False).graph
    parts = save_model(source, assets / "model.onnx")
    expected = {"Identity:0", "Identity_1:0"} if target == "bat" else {"Identity:0"}
    if [port.name for port in graph.input] != ["x:0"] or {port.name for port in graph.output} != expected:
        raise ValueError(f"Unexpected YOLO ports: {source}")
    shutil.copyfile(mapper, assets / "map.wasm")
    shutil.copyfile(preprocessor, assets / "prepare.wasm")
    (assets / "result.json").write_text(json.dumps(schema(target)) + "\n")
    stages = [
        {"id": "prepare", "type": "wasm", "module": "assets/prepare.wasm",
         "inputs": {"frame": {"type": "frame", "from": "$input.frame"}},
         "outputs": {"tensor": "tensor", "transform": "transform"}},
        {"id": "detect", "type": "onnx", "model": "assets/model.onnx",
         "inputs": {"x:0": {"type": "tensor", "from": "$prepare.tensor"}},
         "outputs": {name: "tensor" for name in sorted(expected)}},
        {"id": "map", "type": "wasm", "module": "assets/map.wasm",
         "inputs": {"detections": {"type": "tensor", "from": "$detect.Identity:0"},
                    **({"prototypes": {"type": "tensor", "from": "$detect.Identity_1:0"}} if target == "bat" else {}),
                    "transform": {"type": "transform", "from": "$prepare.transform"}},
         "outputs": {"result": "result"}},
    ]
    if parts:
        stages[1]["modelParts"] = parts
    icon = "assets/icon.svg"
    (directory / icon).write_bytes((Path(__file__).parent / "icons" / f"{target}.svg").read_bytes())
    files = []
    for name in ["assets/model.onnx", "assets/prepare.wasm", "assets/map.wasm", "assets/result.json", icon, *parts]:
        path = directory / name
        with path.open("rb") as file:
            digest = hashlib.sha256()
            for chunk in iter(lambda: file.read(1024 * 1024), b""):
                digest.update(chunk)
        files.append({"path": name, "size": path.stat().st_size, "sha256": digest.hexdigest()})
    schema_id = "ball.bbox.v2" if target == "ball" else "bat.mask.v1"
    manifest = {"schemaVersion": 3, "id": model_id, "version": "3.1.0", "label": f"YOLO11{size} {target.title()}",
                "targets": {target: {"label": target.title(), "schemaId": schema_id, "schema": "assets/result.json"}},
                "icon": icon, "stages": stages, "outputs": {target: "$map.result"}, "files": files}
    (directory / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n")
    print(model_id, flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    parser.add_argument("models", nargs="+", type=Path)
    parser.add_argument("--clang", default="clang")
    parser.add_argument("--wasm-ld", default="wasm-ld")
    args = parser.parse_args()
    with tempfile.TemporaryDirectory() as temp:
        mappers = {}
        preprocessors = {}
        for target in ("ball", "bat"):
            obj = Path(temp) / f"{target}.o"
            mapper = obj.with_suffix(".wasm")
            args_target = ["-DBAT"] if target == "bat" else []
            subprocess.run([args.clang, "--target=wasm32", "-Oz", "-ffreestanding", *args_target, "-c",
                            str(Path(__file__).with_name("yolo-v3-mapper.c")), "-o", str(obj)], check=True)
            subprocess.run([args.wasm_ld, "--no-entry", "--export-memory", "--max-memory=16777216", "--strip-all",
                            str(obj), "-o", str(mapper)], check=True)
            mappers[target] = mapper
            pre_obj = Path(temp) / f"prepare-{target}.o"
            pre_wasm = pre_obj.with_suffix(".wasm")
            preprocess_flags = ["-DCENTERED"] if target == "bat" else []
            subprocess.run([args.clang, "--target=wasm32", "-O2", "-ffreestanding", "-ffp-contract=off", *preprocess_flags, "-c",
                            str(Path(__file__).with_name("yolo-v3-preprocess.c")), "-o", str(pre_obj)], check=True)
            subprocess.run([args.wasm_ld, "--no-entry", "--export-memory", "--max-memory=134217728", "--strip-all",
                            str(pre_obj), "-o", str(pre_wasm)], check=True)
            preprocessors[target] = pre_wasm
        for source in args.models:
            target = source.stem.split("-")[-1]
            package(source, args.output, mappers[target], preprocessors[target])


if __name__ == "__main__":
    main()
