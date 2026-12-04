use super::{get, joints, pose};
use crate::{input_frames, series};
use serde_json::{json, Map, Value};

pub fn grf(input: &Value) -> Result<Value, String> {
    let frames = input_frames(input)?;
    let fps = crate::analysis_fps();
    let positions = frames.iter().map(com).collect::<Vec<_>>();
    let mut acceleration = vec![None; frames.len()];
    for i in 2..frames.len() {
        if let (Some(a), Some(b), Some(c)) = (positions[i], positions[i - 1], positions[i - 2]) {
            acceleration[i] = Some((a[1] - 2.0 * b[1] + c[1]) * fps * fps);
        }
    }
    let filtered = (0..acceleration.len())
        .map(|i| {
            let values = acceleration[i.saturating_sub(2)..(i + 3).min(acceleration.len())]
                .iter()
                .filter_map(|value| *value)
                .collect::<Vec<_>>();
            (!values.is_empty()).then(|| values.iter().sum::<f64>() / values.len() as f64)
        })
        .collect::<Vec<_>>();
    let weight = crate::user_weight_kg();
    let values = frames
        .iter()
        .enumerate()
        .map(|(i, frame)| {
            let total = filtered[i]
                .zip(positions[i])
                .map(|(a, _)| weight * (9.81 + a));
            let ratio = ankle_ratio(frame, positions[i]);
            let mut out = Map::new();
            out.insert(
                "Total_GRF_N".into(),
                total.map_or(Value::Null, |v| json!(v)),
            );
            out.insert(
                "Left_GRF_N".into(),
                total.zip(ratio).map_or(Value::Null, |(v, r)| json!(v * r)),
            );
            out.insert(
                "Right_GRF_N".into(),
                total
                    .zip(ratio)
                    .map_or(Value::Null, |(v, r)| json!(v * (1.0 - r))),
            );
            Value::Object(out)
        })
        .collect();
    series::build("pose-grf", frames.to_vec(), values)
}

fn com(frame: &Value) -> Option<[f64; 3]> {
    const SEGMENTS: [(f64, &str, &str, f64); 14] = [
        (0.081, "NOSE", "NOSE", 0.5),
        (0.497, "L_HIP", "R_SHOULDER", 0.5),
        (0.028, "L_SHOULDER", "L_ELBOW", 0.436),
        (0.028, "R_SHOULDER", "R_ELBOW", 0.436),
        (0.016, "L_ELBOW", "L_WRIST", 0.430),
        (0.016, "R_ELBOW", "R_WRIST", 0.430),
        (0.006, "L_WRIST", "L_WRIST", 0.506),
        (0.006, "R_WRIST", "R_WRIST", 0.506),
        (0.100, "L_HIP", "L_KNEE", 0.433),
        (0.100, "R_HIP", "R_KNEE", 0.433),
        (0.046, "L_KNEE", "L_ANKLE", 0.433),
        (0.046, "R_KNEE", "R_ANKLE", 0.433),
        (0.014, "L_ANKLE", "L_ANKLE", 0.5),
        (0.014, "R_ANKLE", "R_ANKLE", 0.5),
    ];
    let map = joints(frame);
    let source = pose(frame)?.get("joints")?.as_object()?;
    let mut sum = [0.0; 3];
    let mut mass = 0.0;
    for (ratio, proximal, distal, t) in SEGMENTS {
        let visible = |name: &str| {
            source
                .get(name)
                .and_then(|j| j.get("visibility"))
                .and_then(Value::as_f64)
                .map_or(true, |score| score > 0.5)
        };
        if let (Some(a), Some(b)) = (get(&map, proximal), get(&map, distal)) {
            if visible(proximal) && visible(distal) {
                for axis in 0..3 {
                    sum[axis] += (a[axis] + (b[axis] - a[axis]) * t) * ratio;
                }
                mass += ratio;
            }
        }
    }
    (mass > 0.0).then(|| [sum[0] / mass, sum[1] / mass, sum[2] / mass])
}

fn ankle_ratio(frame: &Value, center: Option<[f64; 3]>) -> Option<f64> {
    let (Some(center), Some(left), Some(right)) = (
        center,
        get(&joints(frame), "L_ANKLE"),
        get(&joints(frame), "R_ANKLE"),
    ) else {
        return Some(0.5);
    };
    let span = right[0] - left[0];
    Some(if span.abs() <= 0.01 {
        0.5
    } else {
        ((right[0] - center[0]) / span).clamp(0.0, 1.0)
    })
}
