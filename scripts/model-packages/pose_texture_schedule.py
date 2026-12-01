"""Estimate texture lifetimes for the WebGL RGBA32F graph executor."""
from math import ceil, prod

MAX_SIDE = 1024


def pack_constants(tensors, indices):
    capacity = MAX_SIDE * MAX_SIDE
    atlases = []
    used = []
    placements = {}
    for tensor in sorted(indices, key=lambda index: prod(tensors[index]["shape"]), reverse=True):
        values = prod(tensors[tensor]["shape"])
        texels = (values + 3) // 4
        if not 0 < texels <= capacity:
            raise ValueError(f"Unsupported constant texture size for tensor {tensor}")
        atlas = next((index for index, offset in enumerate(used) if offset + texels <= capacity), len(used))
        if atlas == len(used):
            used.append(0)
        placements[tensor] = {"atlas": atlas, "offset_values": used[atlas] * 4, "length": values}
        used[atlas] += texels
    for texels in used:
        width = min(MAX_SIDE, texels)
        atlases.append({"width": width, "height": ceil(texels / width)})
    return {"textures": atlases, "placements": placements,
            "bytes": sum(atlas["width"] * atlas["height"] * 16 for atlas in atlases)}


def schedule_textures(tensors, operators, inputs, outputs):
    constant_ops = {"DENSIFY", "DEQUANTIZE"}
    constants = {index for index, tensor in enumerate(tensors) if tensor["constant_bytes"]}
    frame_ops = []
    folded = []
    for operation in operators:
        source = [index for index in operation["inputs"] if index >= 0]
        if operation["name"].split("@")[0] in constant_ops and source and all(index in constants for index in source):
            constants.update(operation["outputs"])
            folded.append(operation)
        else:
            frame_ops.append({**operation, "inputs": source})

    last_user = {tensor: index for index, op in enumerate(frame_ops) for tensor in op["inputs"]}
    last_user.update(dict.fromkeys(outputs, len(frame_ops)))
    constant_uploads = sorted(constants.intersection(last_user))
    active = {}
    allocated = 0
    peak = 0
    peak_count = 0

    def allocate(tensor):
        nonlocal allocated, peak, peak_count
        if tensor in active:
            raise ValueError(f"Tensor {tensor} was allocated twice")
        shape = tensors[tensor]["shape"]
        if any(dimension <= 0 for dimension in shape):
            raise ValueError(f"Dynamic texture shape for tensor {tensor}: {shape}")
        texels = ceil(prod(shape) / 4)
        width = min(MAX_SIDE, texels)
        height = ceil(texels / width)
        if height > MAX_SIDE:
            raise ValueError(f"Tensor {tensor} needs more than one 1024×1024 texture")
        size = width * height * 16
        active[tensor] = size
        allocated += size
        peak = max(peak, allocated)
        peak_count = max(peak_count, len(active))

    for tensor in [*constant_uploads, *inputs]:
        allocate(tensor)
    constants_bytes = sum(active[tensor] for tensor in constant_uploads)
    frames = []
    for index, operation in enumerate(frame_ops):
        if any(tensor not in active for tensor in operation["inputs"]):
            raise ValueError(f"Missing texture at operation {index}: {operation['name']}")
        for tensor in operation["outputs"]:
            allocate(tensor)
        release = sorted(tensor for tensor in set(operation["inputs"] + operation["outputs"])
                         if tensor not in constants and last_user.get(tensor, index) == index)
        for tensor in release:
            allocated -= active.pop(tensor)
        frames.append({**operation, "release": release})
    if set(active) != set(constant_uploads + outputs):
        raise ValueError("Unexpected live textures at graph output")
    return {
        "folded_ops": len(folded),
        "initialization_steps": folded,
        "frame_ops": len(frames),
        "constant_uploads": constant_uploads,
        "constant_bytes": constants_bytes,
        "constant_atlas": pack_constants(tensors, constant_uploads),
        "peak_frame_texture_count": peak_count - len(constant_uploads),
        "peak_frame_texture_bytes": peak - constants_bytes,
        "peak_texture_count": peak_count,
        "peak_texture_bytes": peak,
        "steps": frames,
    }
