"""Add mask outlines to existing bundled YOLO bat v3 packages without repackaging the ONNX model."""
import argparse
import hashlib
import json
import re
from pathlib import Path

SCHEMA = {"type": "object", "required": ["x", "y", "outline", "width", "height"], "additionalProperties": False,
          "properties": {
              "x": {"type": "number"}, "y": {"type": "number"},
              "confidence": {"type": "number", "minimum": 0, "maximum": 1},
              "outline": {"type": "array", "maxItems": 256, "items": {
                  "type": "array", "minItems": 2, "maxItems": 2, "items": {"type": "number"}}},
              "width": {"type": "number", "exclusiveMinimum": 0},
              "height": {"type": "number", "exclusiveMinimum": 0}}}

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("root", type=Path)
parser.add_argument("mapper", type=Path)
args = parser.parse_args()

payloads = {"assets/map.wasm": args.mapper.read_bytes(), "assets/result.json": (json.dumps(SCHEMA) + "\n").encode()}
for directory in sorted(args.root.iterdir()):
    if not re.fullmatch(r"yolo11[nsmxl]-bat", directory.name):
        continue
    manifest_path = directory / "manifest.json"
    manifest = json.loads(manifest_path.read_text())
    stage = next(stage for stage in manifest["stages"] if stage["id"] == "map")
    stage["inputs"] = {"detections": {"type": "tensor", "from": "$detect.Identity:0"},
                       "prototypes": {"type": "tensor", "from": "$detect.Identity_1:0"},
                       "transform": {"type": "transform", "from": "$prepare.transform"}}
    for file in manifest["files"]:
        if payload := payloads.get(file["path"]):
            (directory / file["path"]).write_bytes(payload)
            file.update(size=len(payload), sha256=hashlib.sha256(payload).hexdigest())
    manifest["version"] = "3.1.0"
    manifest["targets"]["bat"]["schemaId"] = "bat.mask.v1"
    manifest_path.write_text(json.dumps(manifest, indent=2) + "\n")
    print(directory.name)
