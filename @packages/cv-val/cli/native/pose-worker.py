import ctypes
import json
from pathlib import Path
import sys

import mediapipe as mp
import numpy as np

if getattr(sys, "frozen", False):
    from mediapipe.tasks.python.core import mediapipe_c_bindings

    # The frozen namespace has no origin for importlib.resources on Python 3.9.
    suffix = {"darwin": "dylib", "win32": "dll"}.get(sys.platform, "so")
    library = Path(sys._MEIPASS) / "mediapipe" / "tasks" / "c" / f"libmediapipe.{suffix}"
    mediapipe_c_bindings._shared_lib = ctypes.CDLL(str(library))

model, width, height = sys.argv[1:]
width, height = int(width), int(height)
size = width * height * 3
options = mp.tasks.vision.PoseLandmarkerOptions(
    base_options=mp.tasks.BaseOptions(model_asset_path=model),
    running_mode=mp.tasks.vision.RunningMode.VIDEO,
    num_poses=1,
    min_pose_detection_confidence=0.3,
    min_tracking_confidence=0.3,
)
stream = sys.stdin.buffer
def track(detector):
    last = -1
    print("null", flush=True)
    for line in stream:
        if line == b"reset\n":
            return True
        timestamp = max(int(float(line)), last + 1)
        last = timestamp
        pixels = stream.read(size)
        if len(pixels) != size:
            raise ValueError("Incomplete RGB frame")
        image = mp.Image(
            image_format=mp.ImageFormat.SRGB,
            data=np.frombuffer(pixels, dtype=np.uint8).reshape((height, width, 3)),
        )
        result = detector.detect_for_video(image, timestamp)
        output = None
        if result.pose_landmarks:
            points = result.pose_landmarks[0]
            world = result.pose_world_landmarks[0]
            output = {
                "points": [[p.x, p.y, p.z] for p in points],
                "world": [[p.x, -p.y, p.z] for p in world],
                "scores": [p.visibility or 0 for p in points],
            }
        print(json.dumps(output, allow_nan=False), flush=True)
    return False


while True:
    with mp.tasks.vision.PoseLandmarker.create_from_options(options) as detector:
        reset = track(detector)
    if not reset:
        break
