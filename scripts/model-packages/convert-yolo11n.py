"""Convert the repository's YOLO11 GraphModels without replacing their weights."""
import argparse
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
MODELS = ROOT / "public/external/models/yolo11"
VARIANTS = {
    "ball": ("yolo11n_web_model", "Identity:0"),
    "bat": ("yolo11n-seg_web_model", "Identity:0,Identity_1:0"),
}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    parser.add_argument("--variant", choices=VARIANTS)
    parser.add_argument("--size", choices="nsmlx", default="n")
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=True)
    for variant in [args.variant] if args.variant else VARIANTS:
        directory, outputs = VARIANTS[variant]
        directory = directory.replace("yolo11n", f"yolo11{args.size}")
        subprocess.run([
            sys.executable, "-m", "tf2onnx.convert",
            "--tfjs", str(MODELS / directory / "model.json"),
            "--inputs", "x:0", "--outputs", outputs, "--opset", "17",
            "--output", str(args.output / f"yolo11{args.size}-{variant}.onnx"),
        ], check=True)


if __name__ == "__main__":
    main()
