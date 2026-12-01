// BlazePose detector postprocessing for the first, highest-scoring person.
const inputSide = 224;
const anchors = [];
for (const [stride, copies] of [[8, 2], [16, 2], [32, 6]]) {
  const side = Math.ceil(inputSide / stride);
  for (let y = 0; y < side; y++) {
    for (let x = 0; x < side; x++) {
      for (let anchor = 0; anchor < copies; anchor++) anchors.push([(x + 0.5) / side, (y + 0.5) / side]);
    }
  }
}

function overlap(a, b) {
  const width = Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0]));
  const height = Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));
  const intersection = width * height;
  const area = box => (box[2] - box[0]) * (box[3] - box[1]);
  return intersection ? intersection / (area(a) + area(b) - intersection) : 0;
}

export function detectPoseRoi(boxes, logits, project, minConfidence = 0.3) {
  if (boxes.length !== anchors.length * 12 || logits.length !== anchors.length) throw new Error('Invalid pose detector tensors');
  const detections = [];
  for (const [index, [x, y]] of anchors.entries()) {
    const probability = 1 / (1 + Math.exp(-Math.max(-100, Math.min(100, logits[index]))));
    if (!(probability >= minConfidence)) continue;
    const base = index * 12;
    const width = boxes[base + 2] / inputSide, height = boxes[base + 3] / inputSide;
    if (width < 0 || height < 0) continue;
    const point = offset => [x + boxes[base + offset] / inputSide, y + boxes[base + offset + 1] / inputSide];
    const [cx, cy] = point(0);
    detections.push({ probability, box: [cx - width / 2, cy - height / 2, cx + width / 2, cy + height / 2],
      alignment: [...point(4), ...point(6)] });
  }
  if (!detections.length) return null;
  detections.sort((a, b) => b.probability - a.probability);
  const first = detections[0];
  const alignment = [0, 0, 0, 0];
  let weight = 0;
  for (const detection of detections) {
    if (detection !== first && overlap(first.box, detection.box) <= 0.5) continue;
    detection.alignment.forEach((value, axis) => { alignment[axis] += value * detection.probability; });
    weight += detection.probability;
  }
  const center = project(alignment[0] / weight, alignment[1] / weight);
  const scalePoint = project(alignment[2] / weight, alignment[3] / weight);
  const roi = alignmentToPoseRoi(center, scalePoint);
  return roi && { ...roi, confidence: first.probability };
}

export function alignmentToPoseRoi([x, y], [sx, sy]) {
  const size = Math.hypot(sx - x, sy - y) * 2.5;
  if (!Number.isFinite(size) || size <= 0) return null;
  const angle = Math.PI / 2 + Math.atan2(sy - y, sx - x);
  const rotation = angle - 2 * Math.PI * Math.floor((angle + Math.PI) / (2 * Math.PI));
  return { x, y, size, rotation };
}
