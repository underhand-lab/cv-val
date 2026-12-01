"""List TFLite operator counts and entry tensor shapes for a MediaPipe Pose task."""
import argparse
from collections import Counter
import json
from pathlib import Path
import struct
from zipfile import ZipFile
from pose_texture_schedule import schedule_textures
from pose_texture_constants import densify, write_atlases
from pose_graph_options import graph_options


def inspect_model(data, include_first_convolution=False, include_texture_schedule=False, atlas_output=None):
    # TFLite Model schema, version 3. Offsets are relative to their own fields.
    if data[4:8] != b"TFL3":
        raise ValueError("Expected a TFLite FlatBuffer")

    def scalar(offset, kind="I"):
        return struct.unpack_from("<" + kind, data, offset)[0]

    def field(table, index):
        vtable = table - scalar(table, "i")
        slot = vtable + 4 + index * 2
        offset = scalar(slot, "H") if slot + 2 <= vtable + scalar(vtable, "H") else 0
        return table + offset if offset else None

    def value(table, index, kind="I", default=0):
        offset = field(table, index)
        return scalar(offset, kind) if offset is not None else default

    def vector(table, index, indirect=False):
        offset = field(table, index)
        if offset is None:
            return []
        base = offset + scalar(offset)
        elements = range(base + 4, base + 4 + scalar(base) * 4, 4)
        return [item + scalar(item) if indirect else scalar(item, "i") for item in elements]

    def indirect_field(table, index):
        offset = field(table, index)
        return offset + scalar(offset) if offset is not None else None

    model = scalar(0)
    buffers = vector(model, 4, indirect=True)
    codes = [
        (max(value(code, 0, "b"), value(code, 3)), value(code, 2, default=1))
        for code in vector(model, 1, indirect=True)
    ]
    names = {0: "ADD", 1: "AVERAGE_POOL_2D", 2: "CONCATENATION", 3: "CONV_2D",
             4: "DEPTHWISE_CONV_2D", 5: "DEPTH_TO_SPACE", 6: "DEQUANTIZE", 14: "LOGISTIC", 17: "MAX_POOL_2D",
             18: "MUL", 22: "RESHAPE", 23: "RESIZE_BILINEAR", 32: "CUSTOM", 34: "PAD",
             39: "TRANSPOSE", 40: "MEAN", 47: "EXP", 54: "PRELU", 97: "RESIZE_NEAREST_NEIGHBOR", 124: "DENSIFY"}
    for graph_index, graph in enumerate(vector(model, 2, indirect=True)):
        tensors = vector(graph, 0, indirect=True)
        operators = vector(graph, 3, indirect=True)
        producers = {index: op for op in operators for index in vector(op, 2)}

        def operation(op):
            code, version = codes[value(op, 0)]
            return f"{names.get(code, code)}@{version}"

        def describe(index):
            tensor = tensors[index]
            buffer = buffers[value(tensor, 2)]
            inline = field(buffer, 0)
            size = scalar(inline + scalar(inline)) if inline is not None else value(buffer, 2, "Q")
            return {"shape": vector(tensor, 0), "type": value(tensor, 1, "B"),
                    "constant_bytes": size}

        def constant(index, kind):
            buffer = buffers[value(tensors[index], 2)]
            base = indirect_field(buffer, 0)
            if base is None:
                raise ValueError("Expected inline constant data")
            size = scalar(base)
            length, remainder = divmod(size, struct.calcsize("<" + kind))
            if remainder:
                raise ValueError("Invalid constant buffer size")
            return struct.unpack_from(f"<{length}{kind}", data, base + 4)

        def sparse(index, values, shape):
            sparsity = indirect_field(tensors[index], 6)
            formats = {1: "i", 2: "H", 3: "B"}

            def sparse_vector(table, slot):
                member = indirect_field(table, slot + 1)
                base = indirect_field(member, 0)
                return struct.unpack_from(f"<{scalar(base)}{formats[value(table, slot, 'B')]}", data, base + 4)

            dimensions = []
            for dimension in vector(sparsity, 2, indirect=True):
                mode = value(dimension, 0, "B")
                if mode == 0:
                    dimensions.append((value(dimension, 1, "i"), None, None))
                elif mode == 1:
                    dimensions.append((0, sparse_vector(dimension, 2), sparse_vector(dimension, 4)))
                else:
                    raise ValueError(f"Unsupported sparse dimension format {mode}")
            return densify(values, shape, vector(sparsity, 0), vector(sparsity, 1), dimensions)

        counts = Counter(map(operation, operators))
        first_conv = next((op for op in operators if codes[value(op, 0)][0] == 3), None)
        conv_inputs = [] if first_conv is None else [index for index in vector(first_conv, 1) if index >= 0]
        conv = None if first_conv is None else {
            "inputs": [{**describe(index), "producer": operation(producers[index]) if index in producers else None}
                       for index in conv_inputs],
            "outputs": [describe(index) for index in vector(first_conv, 2)],
        }
        if include_first_convolution and conv is not None:

            def decoded(index):
                op = producers[index]
                source, = vector(op, 1)
                if codes[value(op, 0)][0] != 6 or describe(source)["type"] != 1:
                    raise ValueError("Expected FLOAT16 dequantize input")
                return constant(source, "e")

            image, weights, bias = conv_inputs
            pad = producers[image]
            _, pad_values = vector(pad, 1)
            options = indirect_field(first_conv, 4)
            conv.update(weights=decoded(weights), bias=decoded(bias), pad=constant(pad_values, "i"), tensor_ids=conv_inputs,
                        stride=[value(options, 2, "i"), value(options, 1, "i")],
                        padding=value(options, 0, "B"), activation=value(options, 3, "B"),
                        dilation=[value(options, 5, "i", 1), value(options, 4, "i", 1)])
        result = {
            "operations": dict(sorted(counts.items())),
            "inputs": [describe(index) for index in vector(graph, 1)],
            "outputs": [describe(index) for index in vector(graph, 2)],
            "first_convolution": conv,
        }
        if include_texture_schedule or atlas_output:
            tensor_descriptions = [describe(index) for index in range(len(tensors))]
            result["texture_schedule"] = schedule_textures(
                tensor_descriptions,
                [{"name": operation(op), "inputs": vector(op, 1), "outputs": vector(op, 2)} for op in operators],
                vector(graph, 1), vector(graph, 2),
            )
            result["graph_inputs"] = vector(graph, 1)
            result["graph_outputs"] = vector(graph, 2)
            result["tensors"] = tensor_descriptions
            for step in result["texture_schedule"]["steps"]:
                source = producers[step["outputs"][0]]
                step["options"] = graph_options(step["name"].split("@")[0], indirect_field(source, 4), value,
                                                lambda index: constant(step["inputs"][index], "i"))
        if atlas_output:
            directory, basename = atlas_output
            types = {0: "f", 1: "e", 2: "i"}
            write_atlases(result["texture_schedule"], describe, lambda index: constant(index, types[describe(index)["type"]]),
                          sparse, directory, f"{basename}-{graph_index}")
        yield result


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("task", help="Path to a local MediaPipe .task archive")
    parser.add_argument("--first-convolution", action="store_true", help="Include first-layer constants and options")
    parser.add_argument("--texture-schedule", action="store_true", help="Estimate WebGL texture lifetimes")
    parser.add_argument("--atlas-dir", type=Path, help="Write little-endian constant RGBA32F textures")
    args = parser.parse_args()
    with ZipFile(args.task) as archive:
        print(json.dumps({name: list(inspect_model(archive.read(name), args.first_convolution, args.texture_schedule,
                                                 (args.atlas_dir, Path(name).stem) if args.atlas_dir else None))
                          for name in archive.namelist()
                          if name.endswith(".tflite")}, indent=2))
