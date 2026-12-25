"""Convert the two TFLite models in a MediaPipe Pose task to ONNX.

Requires tensorflow==2.19.0, tf2onnx==1.16.1, onnx==1.17.0 and numpy==1.26.4 on Python 3.9.
"""
import argparse
import inspect
import tempfile
from pathlib import Path
from zipfile import ZipFile

import numpy as np
import onnx
import tensorflow as tf
from onnx import TensorProto, helper, numpy_helper
from onnx.utils import Extractor
from tf2onnx import convert, tflite_utils, tfonnx

# The third output, a segmentation mask, is not used by the pose engine.
MODELS = {
    "pose_detector": ["Identity", "Identity_1"],
    "pose_landmarks_detector": ["Identity", "Identity_1", "Identity_3", "Identity_4"],
}


def replace_once(source, old, new):
    if source.count(old) != 1:
        raise ValueError("Unsupported tf2onnx version")
    return source.replace(old, new)


def support_sparse_weights():
    """Make tf2onnx read weights expanded by TFLite in place of DENSIFY operators."""
    source = inspect.getsource(tflite_utils.parse_tflite_graph)
    source = replace_once(source, "        if not buf.DataIsNone() and tensor.Buffer() > 0:\n", """\
        if i in DENSE_WEIGHTS:
            value = numpy_helper.from_array(DENSE_WEIGHTS[i], name=name)
            onnx_nodes.append(helper.make_node("Const", [], outputs=[name], name=name, value=value))
        elif tensor.Sparsity() is not None:
            pass
        elif not buf.DataIsNone() and tensor.Buffer() > 0:
""")
    source = replace_once(source, "        op_cnt[optype] += 1\n", """\
        if optype == 'TFL_DENSIFY':
            continue
        op_cnt[optype] += 1
""")
    exec(compile(source, "parse_tflite_graph", "exec"), tflite_utils.__dict__)
    tfonnx.parse_tflite_graph = tflite_utils.parse_tflite_graph


def dense_weights(path):
    interpreter = tf.lite.Interpreter(
        path, experimental_preserve_all_tensors=True,
        experimental_op_resolver_type=tf.lite.experimental.OpResolverType.BUILTIN_WITHOUT_DEFAULT_DELEGATES)
    interpreter.allocate_tensors()
    entry, = interpreter.get_input_details()
    interpreter.set_tensor(entry["index"], np.zeros(entry["shape"], np.float32))
    interpreter.invoke()
    return {int(op["outputs"][0]): interpreter.get_tensor(op["outputs"][0]).copy()
            for op in interpreter._get_ops_details() if op["op_name"] == "DENSIFY"}


def store_half_precision(model):
    """Store weights as FLOAT16, as in the source model, when no value changes."""
    casts = []
    for tensor in model.graph.initializer:
        if tensor.data_type != TensorProto.FLOAT:
            continue
        values = numpy_helper.to_array(tensor)
        half = values.astype(np.float16)
        if values.size < 16 or not np.array_equal(half.astype(np.float32), values):
            continue
        name = tensor.name
        tensor.CopyFrom(numpy_helper.from_array(half, name=name + "_half"))
        casts.append(helper.make_node("Cast", [name + "_half"], [name], name=name + "_cast", to=TensorProto.FLOAT))
    nodes = casts + list(model.graph.node)
    del model.graph.node[:]
    model.graph.node.extend(nodes)


def convert_model(source, outputs, destination):
    tflite_utils.DENSE_WEIGHTS = dense_weights(str(source))
    model, _ = convert._convert_common(None, tflite_path=str(source), name=source.stem, opset=17)
    entry, = model.graph.input
    model = Extractor(model).extract_model([entry.name], outputs)
    store_half_precision(model)
    onnx.checker.check_model(model, full_check=True)
    destination.write_bytes(model.SerializeToString(deterministic=True))
    print(destination, destination.stat().st_size)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("task", type=Path, help="MediaPipe .task archive")
    parser.add_argument("output", type=Path, help="Directory for the ONNX models")
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=True)
    support_sparse_weights()
    with tempfile.TemporaryDirectory() as directory, ZipFile(args.task) as archive:
        for name, outputs in MODELS.items():
            source = Path(archive.extract(name + ".tflite", directory))
            convert_model(source, outputs, args.output / (name.replace("_", "-") + ".onnx"))


if __name__ == "__main__":
    main()
