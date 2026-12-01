const sigmoid = value => 1 / (1 + Math.exp(-value));

export function projectRoi({ x, y, size, rotation }, u, v) {
  const dx = (u - 0.5) * size, dy = (v - 0.5) * size;
  const cos = Math.cos(rotation), sin = Math.sin(rotation);
  return [x + cos * dx - sin * dy, y + sin * dx + cos * dy];
}

export function cropPoseInput(rgb, width, height, roi, side, detector = false) {
  const input = new Float32Array(side * side * 3);
  const pixel = (x, y, c) => {
    if (detector && (x < 0 || y < 0 || x >= width || y >= height)) return 0;
    const column = Math.max(0, Math.min(width - 1, x));
    const row = Math.max(0, Math.min(height - 1, y));
    return rgb[(row * width + column) * 3 + c];
  };
  for (let y = 0; y < side; y++) {
    for (let x = 0; x < side; x++) {
      const [sx, sy] = projectRoi(roi, x / side, y / side).map(value => Math.round(value * 32) / 32);
      const left = Math.floor(sx), top = Math.floor(sy), fx = sx - left, fy = sy - top;
      for (let c = 0; c < 3; c++) {
        const a = pixel(left, top, c) * (1 - fx) + pixel(left + 1, top, c) * fx;
        const b = pixel(left, top + 1, c) * (1 - fx) + pixel(left + 1, top + 1, c) * fx;
        const normalized = Math.round(a * (1 - fy) + b * fy) / 255;
        input[(y * side + x) * 3 + c] = detector ? normalized * 2 - 1 : normalized;
      }
    }
  }
  return input;
}

function refine(x, y, heatmap, channel) {
  const column = Math.floor(x * 64), row = Math.floor(y * 64);
  if (column < 0 || column >= 64 || row < 0 || row >= 64) return [x, y];
  let sum = 0, max = 0, weightedX = 0, weightedY = 0;
  for (let yy = Math.max(0, row - 3); yy <= Math.min(63, row + 3); yy++) {
    for (let xx = Math.max(0, column - 3); xx <= Math.min(63, column + 3); xx++) {
      const value = sigmoid(heatmap[(yy * 64 + xx) * 39 + channel]);
      sum += value;
      max = Math.max(max, value);
      weightedX += xx * value;
      weightedY += yy * value;
    }
  }
  return max >= 0.5 && sum ? [weightedX / sum / 64, weightedY / sum / 64] : [x, y];
}

export function projectPoseLandmarks(tensors, roi, width, height) {
  const [landmarks, presence, , heatmap, world] = tensors;
  if (presence[0] < 0.5) return null;
  const result = { points: [], world: [], scores: [] };
  const cos = Math.cos(roi.rotation), sin = Math.sin(roi.rotation);
  for (let index = 0; index < 33; index++) {
    const offset = index * 5;
    const [x, y] = refine(landmarks[offset] / 256, landmarks[offset + 1] / 256, heatmap, index);
    const [px, py] = projectRoi(roi, x, y);
    result.points.push([px / width, py / height, landmarks[offset + 2] / 256 * roi.size / width]);
    const [wx, wy, wz] = world.subarray(index * 3, index * 3 + 3);
    result.world.push([cos * wx - sin * wy, -(sin * wx + cos * wy), wz]);
    result.scores.push(sigmoid(landmarks[offset + 3]));
  }
  return result;
}

export function projectPoseAlignment(tensors, roi) {
  const [landmarks, , , heatmap] = tensors;
  return [33, 34].map(index => {
    const offset = index * 5;
    const [x, y] = refine(landmarks[offset] / 256, landmarks[offset + 1] / 256, heatmap, index);
    return projectRoi(roi, x, y);
  });
}
