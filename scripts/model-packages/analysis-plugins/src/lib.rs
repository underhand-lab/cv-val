mod ball;
mod ball_events;
mod pose;
mod series;

use serde_json::Value;
use std::alloc::{alloc, Layout};
use std::slice;

static mut PLUGIN_ID: [u8; 128] = [0; 128];
static mut PLUGIN_ID_LEN: usize = 0;
static mut USER_WEIGHT_BITS: u64 = 70.0_f64.to_bits();
static mut ANALYSIS_FPS_BITS: u64 = 30.0_f64.to_bits();

#[no_mangle]
pub extern "C" fn cvval_plugin_alloc(size: i32) -> i32 {
    if size <= 0 {
        return 0;
    }
    let layout = match Layout::from_size_align(size as usize, 8) {
        Ok(value) => value,
        Err(_) => return 0,
    };
    unsafe { alloc(layout) as i32 }
}

#[no_mangle]
pub extern "C" fn cvval_plugin_init(ptr: i32, len: i32) -> i32 {
    if ptr < 0 || len <= 0 {
        return 1;
    }
    let bytes = unsafe { slice::from_raw_parts(ptr as *const u8, len as usize) };
    let Ok(config) = serde_json::from_slice::<Value>(bytes) else {
        return 2;
    };
    let Some(id) = config.get("pluginId").and_then(Value::as_str) else {
        return 3;
    };
    if id.len() > 128 {
        return 4;
    }
    unsafe {
        std::ptr::copy_nonoverlapping(
            id.as_ptr(),
            std::ptr::addr_of_mut!(PLUGIN_ID).cast::<u8>(),
            id.len(),
        );
        PLUGIN_ID_LEN = id.len();
    }
    let weight = config
        .get("options")
        .and_then(|options| options.get("userWeightKg"))
        .and_then(Value::as_f64)
        .unwrap_or(70.0);
    if !weight.is_finite() || weight <= 0.0 {
        return 5;
    }
    let fps = config
        .get("options")
        .and_then(|options| options.get("fps"))
        .and_then(Value::as_f64)
        .unwrap_or(30.0);
    if !fps.is_finite() || fps <= 0.0 {
        return 6;
    }
    unsafe {
        std::ptr::addr_of_mut!(USER_WEIGHT_BITS).write(weight.to_bits());
        std::ptr::addr_of_mut!(ANALYSIS_FPS_BITS).write(fps.to_bits());
    }
    0
}

pub fn user_weight_kg() -> f64 {
    f64::from_bits(unsafe { std::ptr::addr_of!(USER_WEIGHT_BITS).read() })
}

pub fn analysis_fps() -> f64 {
    f64::from_bits(unsafe { std::ptr::addr_of!(ANALYSIS_FPS_BITS).read() })
}

#[no_mangle]
pub extern "C" fn cvval_plugin_run(ptr: i32, len: i32) -> i64 {
    if ptr < 0 || len < 0 {
        return 0;
    }
    let bytes = unsafe { slice::from_raw_parts(ptr as *const u8, len as usize) };
    let id = unsafe {
        std::str::from_utf8(slice::from_raw_parts(
            std::ptr::addr_of!(PLUGIN_ID).cast::<u8>(),
            PLUGIN_ID_LEN,
        ))
        .unwrap_or("")
        .to_owned()
    };
    let result = std::panic::catch_unwind(|| run(bytes, &id))
        .ok()
        .and_then(Result::ok);
    let Some(output) = result else {
        return 0;
    };
    let output = serde_json::to_vec(&output)
        .unwrap_or_default()
        .into_boxed_slice();
    let len = output.len() as u32;
    let ptr = Box::into_raw(output) as *mut u8 as u32;
    (((ptr as u64) << 32) | len as u64) as i64
}

fn run(bytes: &[u8], id: &str) -> Result<Value, String> {
    let input: Value = serde_json::from_slice(bytes).map_err(|e| e.to_string())?;
    validate_input(&input, id)?;
    match id {
        "pose-angle" => pose::angles(&input),
        "pose-angle-velocity" => pose::angle_velocity(&input),
        "pose-joint-velocity" => pose::joint_velocity(&input),
        "pose-joint-height" => pose::joint_height(&input),
        "pose-grf" => pose::grf(&input),
        "ball-speed-angle" => ball::speed_angle(&input),
        "bat-bbox-series" => ball::bat_series(&input),
        _ => Err(format!("unsupported plugin id: {id}")),
    }
}

fn validate_input(input: &Value, id: &str) -> Result<(), String> {
    let (target, schemas): (_, &[&str]) = match id {
        "pose-angle"
        | "pose-angle-velocity"
        | "pose-joint-velocity"
        | "pose-joint-height"
        | "pose-grf" => ("pose", &["pose.joints.v2"]),
        "ball-speed-angle" => ("ball", &["ball.bbox.v2"]),
        "bat-bbox-series" => ("bat", &["bat.bbox.v1", "bat.mask.v1"]),
        _ => return Err(format!("unsupported plugin id: {id}")),
    };
    let actual = input
        .get("targets")
        .and_then(|targets| targets.get(target))
        .and_then(|value| value.get("id"))
        .and_then(Value::as_str);
    if !actual.is_some_and(|actual| schemas.contains(&actual)) {
        return Err(format!("unsupported {target} schema"));
    }
    input_frames(input)?;
    Ok(())
}

pub fn input_frames(input: &Value) -> Result<&[Value], String> {
    input
        .get("frames")
        .and_then(Value::as_array)
        .map(Vec::as_slice)
        .ok_or("missing frames".into())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn emits_columnar_series_aligned_to_frame_metadata_and_preserves_nulls() {
        let input = json!({"pluginId":"pose-angle-velocity","frames":[
            {"frameIndex":0,"timestampUs":0,"targets":{"pose":{"status":"not_detected","items":[]}}},
            {"frameIndex":1,"timestampUs":33000,"targets":{"pose":{"status":"detected","items":[{"joints":{}}]}}}
        ]});
        let input = json!({"targets":{"pose":{"id":"pose.joints.v2"}},"frames":input["frames"]});
        let result = run(&serde_json::to_vec(&input).unwrap(), "pose-angle-velocity").unwrap();
        assert_eq!(result["frames"].as_array().unwrap().len(), 2);
        assert_eq!(result["values"]["R_ELBOW"][0], Value::Null);
        assert_eq!(result["frames"][1]["frameIndex"], 1);
    }

    #[test]
    fn emits_ball_metrics_for_selected_boxes() {
        let input = json!({"pluginId":"ball-speed-angle","fps":30,"frames":[
            {"frameIndex":0,"timestampUs":0,"targets":{"ball":{"status":"detected","items":[{"x":0,"y":0,"width":20,"height":20,"confidence":0.8}]}}},
            {"frameIndex":1,"timestampUs":33333,"targets":{"ball":{"status":"detected","items":[{"x":10,"y":0,"width":20,"height":20,"confidence":0.8}]}}}
        ]});
        let input =
            json!({"targets":{"ball":{"id":"ball.bbox.v2"}},"frames":input["frames"],"fps":30});
        let result = run(&serde_json::to_vec(&input).unwrap(), "ball-speed-angle").unwrap();
        assert_eq!(result["values"]["speed"][0], Value::Null);
        assert!(result["values"]["speed"][1].as_f64().unwrap() > 0.0);
    }

    #[test]
    fn refuses_unknown_schema_profiles() {
        let input = json!({"targets":{"pose":{"id":"pose.custom.v1"}},"frames":[]});
        assert!(run(&serde_json::to_vec(&input).unwrap(), "pose-angle").is_err());
    }

    #[test]
    fn keeps_missed_targets_as_null_for_all_calculators() {
        for (id, target, schema) in [
            ("pose-angle", "pose", "pose.joints.v2"),
            ("pose-angle-velocity", "pose", "pose.joints.v2"),
            ("pose-joint-velocity", "pose", "pose.joints.v2"),
            ("pose-joint-height", "pose", "pose.joints.v2"),
            ("pose-grf", "pose", "pose.joints.v2"),
            ("ball-speed-angle", "ball", "ball.bbox.v2"),
            ("bat-bbox-series", "bat", "bat.bbox.v1"),
            ("bat-bbox-series", "bat", "bat.mask.v1"),
        ] {
            let input = json!({"targets":{target:{"id":schema}},"frames":[
                {"frameIndex":0,"timestampUs":0,"targets":{target:{"status":"not_detected","items":[]}}},
                {"frameIndex":1,"timestampUs":33333,"targets":{target:{"status":"not_detected","items":[]}}}
            ]});
            let result = run(&serde_json::to_vec(&input).unwrap(), id).unwrap();
            assert_eq!(result["frames"].as_array().unwrap().len(), 2, "{id}");
            assert!(
                result["values"]
                    .as_object()
                    .unwrap()
                    .values()
                    .all(|column| column.as_array().unwrap()[0].is_null()),
                "{id}"
            );
            assert!(
                result["values"]
                    .as_object()
                    .unwrap()
                    .values()
                    .all(|column| column.as_array().unwrap()[1].is_null()),
                "{id}"
            );
        }
    }
}
