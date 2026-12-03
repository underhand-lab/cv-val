use serde_json::{json, Map, Value};
use std::collections::BTreeSet;

pub fn build(id: &str, frames: Vec<Value>, values: Vec<Value>) -> Result<Value, String> {
    if frames.len() != values.len() {
        return Err("frame/value count mismatch".into());
    }
    let (label, unit, labels, units) = match id {
        "pose-angle" => ("Angle Analysis", "degree", pose_angle_labels(), json!({})),
        "pose-angle-velocity" => (
            "Angle Velocity Analysis",
            "degree/frame",
            pose_angle_labels(),
            json!({}),
        ),
        "pose-joint-velocity" => (
            "Velocity Analysis",
            "legacy-scaled-world-unit/frame",
            joint_labels(),
            json!({}),
        ),
        "pose-joint-height" => (
            "Height Analysis",
            "legacy-scaled-world-unit",
            joint_labels(),
            json!({}),
        ),
        "pose-grf" => (
            "Ground Reaction Force (GRF)",
            "N",
            json!({"Total_GRF_N":"Total GRF (N)","Left_GRF_N":"Left GRF (N)","Right_GRF_N":"Right GRF (N)"}),
            json!({}),
        ),
        "ball-speed-angle" => (
            "Ball Analysis",
            "mixed",
            json!({"speed":"속도(km/h)","angle":"각도(도)"}),
            json!({"speed":"km/h","angle":"degree"}),
        ),
        "bat-bbox-series" => (
            "Bat Bounding Box",
            "mixed",
            json!({"x":"x","y":"y","width":"width","height":"height","confidence":"confidence"}),
            json!({"x":"pixel","y":"pixel","width":"pixel","height":"pixel","confidence":"1"}),
        ),
        _ => return Err("unknown plugin".into()),
    };
    let output_frames = frames
        .iter()
        .map(|frame| {
            json!({
                "frameIndex": frame.get("frameIndex").cloned().unwrap_or(Value::Null),
                "timestampUs": frame.get("timestampUs").cloned().unwrap_or(Value::Null),
            })
        })
        .collect::<Vec<_>>();
    let keys = values
        .iter()
        .filter_map(Value::as_object)
        .flat_map(|row| row.keys().cloned())
        .collect::<BTreeSet<_>>();
    let columns = keys
        .into_iter()
        .map(|key| {
            let column = values
                .iter()
                .map(|row| row.get(&key).cloned().unwrap_or(Value::Null))
                .collect::<Vec<_>>();
            (key, Value::Array(column))
        })
        .collect::<Map<_, _>>();
    Ok(
        json!({"schemaId":"cvval.analysis-series.v1","label":label,"unit":unit,"units":units,"labels":labels,"frames":output_frames,"values":columns}),
    )
}

pub fn pose_angle_labels() -> Value {
    json!({"R_ELBOW":"Right Elbow","L_ELBOW":"Left Elbow","R_SHOULDER":"Right Shoulder","L_SHOULDER":"Left Shoulder","R_KNEE":"Right Knee","L_KNEE":"Left Knee","R_WRIST":"Right Wrist","L_WRIST":"Left Wrist","SHOULDER":"Shoulder","PELVIS":"Pelvis","TWIST":"Twist"})
}

pub fn joint_labels() -> Value {
    json!({"R_SHOULDER":"Right Shoulder","L_SHOULDER":"Left Shoulder","R_ELBOW":"Right Elbow","L_ELBOW":"Left Elbow","R_WRIST":"Right Wrist","L_WRIST":"Left Wrist","R_HIP":"Right Hip","L_HIP":"Left Hip","R_KNEE":"Right Knee","L_KNEE":"Left Knee","R_ANKLE":"Right Ankle","L_ANKLE":"Left Ankle"})
}
