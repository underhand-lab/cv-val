"""Inspect bundled TFLite models and capture the current Pose Landmarker reset baseline."""
import argparse
import hashlib
import json
from pathlib import Path
import subprocess
from zipfile import ZipFile

MODELS = Path(__file__).resolve().parents[2] / "public/external/models/mediapipe"


def describe_models(task):
    import numpy as np
    import tensorflow as tf

    expected = {"pose_detector.tflite": 224, "pose_landmarks_detector.tflite": 256}
    with ZipFile(task) as archive:
        assert set(archive.namelist()) == set(expected)
        for name, size in expected.items():
            data = archive.read(name)
            interpreter = tf.lite.Interpreter(model_content=data, num_threads=1)
            interpreter.allocate_tensors()
            (input_tensor,) = interpreter.get_input_details()
            assert input_tensor["shape"].tolist() == [1, size, size, 3]
            interpreter.set_tensor(input_tensor["index"], np.zeros(input_tensor["shape"], dtype=input_tensor["dtype"]))
            interpreter.invoke()
            outputs = []
            for output in interpreter.get_output_details():
                values = interpreter.get_tensor(output["index"])
                assert np.isfinite(values).all()
                outputs.append({"name": output["name"], "shape": list(values.shape), "dtype": str(values.dtype)})
            print(json.dumps({
                "task": task.name, "model": name, "bytes": len(data),
                "sha256": hashlib.sha256(data).hexdigest(),
                "input": input_tensor["shape"].tolist(), "outputs": outputs,
            }), flush=True)


def verify_reset(task, helper, pixels, width, height):
    command = [str(helper.resolve()), str(task), str(width), str(height)]
    clip = b"0\n" + pixels + b"33\n" + pixels
    fresh = subprocess.run(command, input=clip, capture_output=True, timeout=120, check=True)
    repeated = subprocess.run(command, input=clip + b"reset\n0\n" + bytes(len(pixels)) + b"reset\n" + clip,
                              capture_output=True, timeout=120, check=True)
    baseline = [json.loads(line) for line in fresh.stdout.splitlines()]
    output = [json.loads(line) for line in repeated.stdout.splitlines()]
    assert len(baseline) == 3 and baseline[0] is None
    for frame in baseline[1:]:
        assert len(frame["points"]) == len(frame["world"]) == len(frame["scores"]) == 33
    assert output == baseline + [None, None] + baseline
    print(f"{task.name}: 2 frames × 33 landmarks, no pose on blank frame, reset matched fresh process", flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--helper", type=Path, required=True)
    parser.add_argument("--rgb", type=Path, required=True)
    parser.add_argument("--size", nargs=2, type=int, required=True, metavar=("WIDTH", "HEIGHT"))
    args = parser.parse_args()
    pixels = args.rgb.read_bytes()
    width, height = args.size
    assert width > 0 and height > 0 and len(pixels) == width * height * 3
    for variant in ("lite", "full", "heavy"):
        task = MODELS / f"pose_landmarker_{variant}.task"
        describe_models(task)
        verify_reset(task, args.helper, pixels, width, height)


if __name__ == "__main__":
    main()
