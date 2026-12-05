"""Wrap validated MediaPipe v2 pose packages in the v3 observation pipeline."""
import argparse
import hashlib
import json
import shutil
from pathlib import Path


def package(source, output):
    nested = json.loads((source / "manifest.json").read_text())
    if nested["schemaVersion"] != 2 or nested["resultType"] != "pose":
        raise ValueError("Expected a v2 pose manifest")
    destination = output / nested["id"]
    root = "assets/pose/"
    files = []
    for asset in nested["files"]:
        path = source / asset["path"]
        if not path.exists() and asset["path"] == nested["engine"]["cpu"]:
            path = source.parent / "engines" / (asset["sha256"] + ".wasm")
        target = destination / (root + asset["path"])
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(path, target)
        files.append({**asset, "path": root + asset["path"]})

    def write(path, value):
        payload = (json.dumps(value, indent=2) + "\n").encode()
        (destination / path).write_bytes(payload)
        files.append({"path": path, "size": len(payload), "sha256": hashlib.sha256(payload).hexdigest()})

    write(root + "manifest.json", nested)
    number = {"type": "number"}
    world_point = {"type": "object", "required": ["x", "y", "z"],
                   "properties": {"x": number, "y": number, "z": number}, "additionalProperties": False}
    point = {"type": "object", "required": ["x", "y", "z", "world", "visibility"],
             "properties": {"x": number, "y": number, "z": number, "world": world_point,
                            "visibility": {"type": "number", "minimum": 0, "maximum": 1}},
             "additionalProperties": False}
    write("assets/result.json", {
        "type": "object", "required": ["joints"], "additionalProperties": False,
        "properties": {"joints": {"type": "object", "minProperties": 1, "additionalProperties": point}},
    })
    icon = "assets/icon.svg"
    svg = (Path(__file__).parent / "icons" / "pose.svg").read_bytes()
    (destination / icon).write_bytes(svg)
    files.append({"path": icon, "size": len(svg), "sha256": hashlib.sha256(svg).hexdigest()})
    manifest = {
        "schemaVersion": 3, "id": nested["id"], "version": "3.1.0", "label": nested["label"],
        "icon": icon,
        "targets": {"pose": {"label": "Pose", "schemaId": "pose.joints.v2", "schema": "assets/result.json"}},
        "stages": [{"id": "pose", "type": "wasm-backend", "package": root + "manifest.json",
                    "inputs": {"frame": {"from": "$input.frame", "type": "frame"}},
                    "outputs": {"result": "result"}}],
        "outputs": {"pose": "$pose.result"}, "files": files,
    }
    (destination / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n")
    print(nested["id"])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    parser.add_argument("packages", nargs="+", type=Path)
    args = parser.parse_args()
    for source in args.packages:
        package(source, args.output)


if __name__ == "__main__":
    main()
