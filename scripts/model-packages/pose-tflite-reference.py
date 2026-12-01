"""Write CPU TFLite references for the Pose Lite WebGL graph probe."""
import argparse
from pathlib import Path
from zipfile import ZipFile

import numpy as np
import tensorflow as tf


parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("task", type=Path)
parser.add_argument("rgb", type=Path, help="600×400 RGB24 input")
parser.add_argument("output", type=Path)
parser.add_argument("--input-tensors", type=Path, help="Read preprocessed <model>.f32 tensors from this directory")
args = parser.parse_args()

rgb = None if args.input_tensors else np.frombuffer(args.rgb.read_bytes(), np.uint8).reshape(400, 600, 3)
args.output.mkdir(parents=True, exist_ok=True)
with ZipFile(args.task) as archive:
    for model in archive.namelist():
        if not model.endswith(".tflite"):
            continue
        interpreter = tf.lite.Interpreter(model_content=archive.read(model), num_threads=1)
        interpreter.allocate_tensors()
        source, = interpreter.get_input_details()
        batch, height, width, channels = source["shape"]
        if batch != 1 or channels != 3 or source["dtype"] != np.float32:
            raise ValueError(f"Unexpected input shape for {model}")
        if args.input_tensors:
            tensor = np.frombuffer((args.input_tensors / f"{Path(model).stem}.f32").read_bytes(), "<f4")
            tensor = tensor.reshape(source["shape"])
        else:
            rows = np.arange(height) * 400 // height
            columns = np.arange(width) * 600 // width
            tensor = (rgb[rows[:, None], columns] / 255.0)[None].astype(np.float32)
        interpreter.set_tensor(source["index"], tensor)
        interpreter.invoke()
        for output in interpreter.get_output_details():
            values = interpreter.get_tensor(output["index"])
            if values.dtype != np.float32 or not np.isfinite(values).all():
                raise ValueError(f"Unexpected CPU tensor output for {model}")
            filename = f"{Path(model).stem}-{output['index']}.f32"
            (args.output / filename).write_bytes(values.astype("<f4", copy=False).tobytes())
            print(f"{filename}: {values.shape}, {values.size} float32 values")
