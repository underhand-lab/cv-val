"""Normalize the TFLite options used by the two Pose Lite subgraphs."""


def graph_options(name, options, read_field, read_parameter):
    def integer(index, default=0):
        return read_field(options, index, "i", default) if options is not None else default

    def byte(index):
        return read_field(options, index, "B") if options is not None else 0

    if name in {"CONV_2D", "DEPTHWISE_CONV_2D"}:
        depthwise = name == "DEPTHWISE_CONV_2D"
        dilation = 5 if depthwise else 4
        result = {
            "padding": byte(0),
            "stride": [integer(2), integer(1)],
            "activation": byte(4 if depthwise else 3),
            "dilation": [integer(dilation + 1, 1), integer(dilation, 1)],
        }
        if depthwise:
            result["depth_multiplier"] = integer(3)
        return result
    if name == "MAX_POOL_2D":
        return {"padding": byte(0), "stride": [integer(2), integer(1)],
                "filter": [integer(4), integer(3)], "activation": byte(5)}
    if name == "RESIZE_BILINEAR":
        return {"align_corners": bool(byte(2)), "half_pixel_centers": bool(byte(3)),
                "size": read_parameter(1)}
    if name == "PAD":
        return {"paddings": read_parameter(1)}
    if name == "CONCATENATION":
        return {"axis": integer(0), "activation": byte(1)}
    if name == "DEPTH_TO_SPACE":
        return {"block_size": integer(0)}
    if name == "ADD":
        return {"activation": byte(0)}
    if name in {"RESHAPE", "LOGISTIC"}:
        return {}
    raise ValueError(f"Unsupported frame operation {name}")
