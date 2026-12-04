"""Install the observation-producing bridge into bundled v3 packages."""
import hashlib
import json
import sys
from pathlib import Path

root, bridge = Path(sys.argv[1]), Path(sys.argv[2]).read_bytes()

def info(path, payload):
    return {"path": path, "size": len(payload), "sha256": hashlib.sha256(payload).hexdigest()}

for directory in sorted(root.glob("mediapipe-pose-*")):
    outer_path = directory / "manifest.json"
    outer = json.loads(outer_path.read_text())
    stage = outer["stages"][0]
    if stage.get("type") != "wasm-pose":
        raise ValueError(f"Unexpected package stage: {directory}")
    nested_path = stage["package"]
    nested_file = directory / nested_path
    nested = json.loads(nested_file.read_text())
    prefix = str(Path(nested_path).parent)
    bridge_path = nested["backend"]["path"]
    (directory / prefix / bridge_path).write_bytes(bridge)
    nested["files"] = [info(bridge_path, bridge) if entry["path"] == bridge_path else entry for entry in nested["files"]]
    nested_bytes = (json.dumps(nested, indent=2) + "\n").encode()
    nested_file.write_bytes(nested_bytes)
    outer["files"] = [info(nested_path, nested_bytes) if entry["path"] == nested_path else
                      info(f"{prefix}/{bridge_path}", bridge) if entry["path"] == f"{prefix}/{bridge_path}" else entry
                      for entry in outer["files"]]
    stage["type"] = "wasm-backend"
    outer_path.write_text(json.dumps(outer, indent=2) + "\n")
