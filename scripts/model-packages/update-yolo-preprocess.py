"""Replace built-in preprocessing in existing bundled YOLO v3 packages."""
import argparse
import hashlib
import json
import re
import shutil
from pathlib import Path

parser = argparse.ArgumentParser()
parser.add_argument("root", type=Path)
parser.add_argument("ball", type=Path)
parser.add_argument("bat", type=Path)
args = parser.parse_args()

for directory in sorted(args.root.iterdir()):
    match = re.fullmatch(r"yolo11[nsmxl]-(ball|bat)", directory.name)
    if not match:
        continue
    target = match.group(1)
    manifest_path = directory / "manifest.json"
    manifest = json.loads(manifest_path.read_text())
    stage = manifest["stages"][0]
    expected = "image.rgb-nhwc-centered-square.v1" if target == "bat" else "image.rgb-nhwc-square.v1"
    if stage.get("type") != "builtin" or stage.get("operation") != expected:
        raise ValueError(f"Unexpected preprocessing stage: {directory}")
    source = args.bat if target == "bat" else args.ball
    payload = source.read_bytes()
    shutil.copyfile(source, directory / "assets/prepare.wasm")
    manifest["files"].append({"path": "assets/prepare.wasm", "size": len(payload), "sha256": hashlib.sha256(payload).hexdigest()})
    stage.pop("operation")
    stage.pop("params", None)
    stage["type"] = "wasm"
    stage["module"] = "assets/prepare.wasm"
    manifest_path.write_text(json.dumps(manifest, indent=2) + "\n")
