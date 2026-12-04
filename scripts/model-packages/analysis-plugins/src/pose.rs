use crate::{input_frames, series};
use serde_json::{json, Map, Value};
use std::collections::BTreeMap;
#[path = "pose/grf.rs"]
mod grf_impl;
pub use grf_impl::grf;

const ANGLES: [(&str, &str, &str, &str); 8] = [
    ("R_ELBOW", "R_SHOULDER", "R_ELBOW", "R_WRIST"),
    ("L_ELBOW", "L_SHOULDER", "L_ELBOW", "L_WRIST"),
    ("R_SHOULDER", "L_SHOULDER", "R_SHOULDER", "R_ELBOW"),
    ("L_SHOULDER", "R_SHOULDER", "L_SHOULDER", "L_ELBOW"),
    ("R_KNEE", "R_HIP", "R_KNEE", "R_ANKLE"),
    ("L_KNEE", "L_HIP", "L_KNEE", "L_ANKLE"),
    ("R_WRIST", "R_ELBOW", "R_WRIST", "R_PINKY"),
    ("L_WRIST", "L_ELBOW", "L_WRIST", "L_PINKY"),
];
const JOINTS: [&str; 12] = [
    "R_SHOULDER",
    "L_SHOULDER",
    "R_ELBOW",
    "L_ELBOW",
    "R_WRIST",
    "L_WRIST",
    "R_HIP",
    "L_HIP",
    "R_KNEE",
    "L_KNEE",
    "R_ANKLE",
    "L_ANKLE",
];

pub(super) fn pose(frame: &Value) -> Option<&Value> {
    let observation = frame.get("targets")?.get("pose")?;
    if observation.get("status")?.as_str()? != "detected" {
        return None;
    }
    frame
        .get("targets")?
        .get("pose")?
        .get("items")?
        .as_array()?
        .first()
}

pub(super) fn joints(frame: &Value) -> BTreeMap<String, [f64; 3]> {
    pose(frame)
        .and_then(|p| p.get("joints"))
        .and_then(Value::as_object)
        .map(|map| {
            map.iter()
                .filter_map(|(name, joint)| {
                    let world = joint.get("world").unwrap_or(joint);
                    let coords = [
                        world.get("x")?.as_f64()?,
                        world.get("y")?.as_f64()?,
                        world.get("z")?.as_f64()?,
                    ];
                    Some((name.clone(), coords))
                })
                .collect()
        })
        .unwrap_or_default()
}

pub(super) fn get<'a>(joints: &'a BTreeMap<String, [f64; 3]>, name: &str) -> Option<[f64; 3]> {
    joints.get(name).copied()
}
fn sub(a: [f64; 3], b: [f64; 3]) -> [f64; 3] {
    [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}
fn angle(a: [f64; 3], b: [f64; 3]) -> Option<f64> {
    let dot = a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    let na = (a[0] * a[0] + a[1] * a[1] + a[2] * a[2]).sqrt();
    let nb = (b[0] * b[0] + b[1] * b[1] + b[2] * b[2]).sqrt();
    if na * nb == 0.0 {
        None
    } else {
        Some((dot / (na * nb)).clamp(-1.0, 1.0).acos().to_degrees())
    }
}

fn angle_values(map: &BTreeMap<String, [f64; 3]>) -> Map<String, Value> {
    let mut out = Map::new();
    for (key, a, b, c) in ANGLES {
        out.insert(
            key.into(),
            get(map, a)
                .zip(get(map, b))
                .zip(get(map, c))
                .and_then(|((a, b), c)| angle(sub(a, b), sub(b, c)))
                .map_or(Value::Null, |v| json!(v)),
        );
    }
    for (key, left, right) in [
        ("SHOULDER", "L_SHOULDER", "R_SHOULDER"),
        ("PELVIS", "L_HIP", "R_HIP"),
    ] {
        let value = get(map, left).zip(get(map, right)).map(|(l, r)| {
            let x = l[0] - r[0];
            let z = l[2] - r[2];
            (-z).atan2(x).to_degrees()
        });
        out.insert(key.into(), value.map_or(Value::Null, |v| json!(v)));
    }
    let twist = out
        .get("SHOULDER")
        .and_then(Value::as_f64)
        .zip(out.get("PELVIS").and_then(Value::as_f64))
        .map(|(s, p)| (s - p + 180.0).rem_euclid(360.0) - 180.0);
    out.insert("TWIST".into(), twist.map_or(Value::Null, |v| json!(v)));
    out
}

pub fn angles(input: &Value) -> Result<Value, String> {
    let frames = input_frames(input)?;
    let values = frames
        .iter()
        .map(|f| Value::Object(angle_values(&joints(f))))
        .collect();
    series::build("pose-angle", frames.to_vec(), values)
}
pub fn angle_velocity(input: &Value) -> Result<Value, String> {
    let frames = input_frames(input)?;
    let mut prev: Option<Map<String, Value>> = None;
    let values = frames
        .iter()
        .map(|f| {
            let current = angle_values(&joints(f));
            let mut out = Map::new();
            for (key, value) in &current {
                let v = prev
                    .as_ref()
                    .and_then(|p| p.get(key))
                    .and_then(Value::as_f64)
                    .zip(value.as_f64())
                    .map(|(a, b)| (b - a).abs())
                    .map_or(Value::Null, |v| json!(v));
                out.insert(key.clone(), v);
            }
            prev = Some(current);
            Value::Object(out)
        })
        .collect();
    series::build("pose-angle-velocity", frames.to_vec(), values)
}
pub fn joint_velocity(input: &Value) -> Result<Value, String> {
    let frames = input_frames(input)?;
    let mut prev: BTreeMap<String, [f64; 3]> = BTreeMap::new();
    let values = frames
        .iter()
        .enumerate()
        .map(|(index, f)| {
            let curr = joints(f);
            let before = if index == 0 { &curr } else { &prev };
            let mut out = Map::new();
            for name in JOINTS {
                let v = before.get(name).zip(curr.get(name)).map(|(a, b)| {
                    let d = sub(*a, *b);
                    (d[0] * d[0] + d[1] * d[1] + d[2] * d[2]).sqrt() * 100.0
                });
                out.insert(name.into(), v.map_or(Value::Null, |v| json!(v)));
            }
            prev = curr;
            Value::Object(out)
        })
        .collect();
    series::build("pose-joint-velocity", frames.to_vec(), values)
}
pub fn joint_height(input: &Value) -> Result<Value, String> {
    let frames = input_frames(input)?;
    let values = frames
        .iter()
        .map(|f| {
            let joints = joints(f);
            let mut out = Map::new();
            for name in JOINTS {
                out.insert(
                    name.into(),
                    get(&joints, name).map_or(Value::Null, |v| json!(v[1] * 100.0)),
                );
            }
            Value::Object(out)
        })
        .collect();
    series::build("pose-joint-height", frames.to_vec(), values)
}
