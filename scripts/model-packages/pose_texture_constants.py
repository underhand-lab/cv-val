"""Materialize TFLite initialization tensors for the RGBA32F texture plan."""
from array import array
from functools import lru_cache
from math import prod
import sys


def densify(values, shape, order, block_map, dimensions):
    rank = len(shape)
    if sorted(order) != list(range(rank + len(block_map))) or len(dimensions) != len(order):
        raise ValueError("Invalid sparse traversal order")
    block_sizes = [dimensions[order.index(rank + index)][0] for index in range(len(block_map))]
    strides = [prod(shape[index + 1:]) for index in range(rank)]
    output = [0] * prod(shape)
    positions = [0] * len(order)

    def write(level, parent):
        if level == len(order):
            indices = positions[:rank]
            for block, axis in enumerate(block_map):
                indices[axis] = indices[axis] * block_sizes[block] + positions[rank + block]
            if any(index < 0 or index >= shape[axis] for axis, index in enumerate(indices)):
                raise ValueError("Sparse tensor coordinate outside dense shape")
            output[sum(index * stride for index, stride in zip(indices, strides))] = values[parent]
            return 1
        size, segments, coordinates = dimensions[level]
        count = 0
        if segments is None:
            for index in range(size):
                positions[order[level]] = index
                count += write(level + 1, parent * size + index)
        else:
            for ordinal in range(segments[parent], segments[parent + 1]):
                positions[order[level]] = coordinates[ordinal]
                count += write(level + 1, ordinal)
        return count

    if write(0, 0) != len(values):
        raise ValueError("Sparse tensor value count mismatch")
    return output


def write_atlases(plan, describe, read_constant, read_sparse, output, basename):
    producers = {index: op for op in plan["initialization_steps"] for index in op["outputs"]}

    @lru_cache(None)
    def read(index):
        op = producers.get(index)
        if op is None:
            return read_constant(index)
        source, = op["inputs"]
        values = read(source)
        if op["name"].startswith("DENSIFY@"):
            return read_sparse(source, values, describe(index)["shape"])
        if op["name"].startswith("DEQUANTIZE@") and describe(source)["type"] == 1:
            return values
        raise ValueError(f"Unsupported initialization operation: {op['name']}")

    atlas = plan["constant_atlas"]
    output.mkdir(parents=True, exist_ok=True)
    for index, texture in enumerate(atlas["textures"]):
        pixels = array("f", [0]) * (texture["width"] * texture["height"] * 4)
        for tensor, placement in atlas["placements"].items():
            if placement["atlas"] != index:
                continue
            values = read(tensor)
            start, length = placement["offset_values"], placement["length"]
            if len(values) != length:
                raise ValueError(f"Constant tensor {tensor} size mismatch")
            pixels[start:start + length] = array("f", values)
        if sys.byteorder != "little":
            pixels.byteswap()
        (output / f"{basename}-{index}.rgba32f").write_bytes(pixels.tobytes())
