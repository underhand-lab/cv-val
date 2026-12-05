use crate::{ball_events::BallEvents, input_frames, series};
use serde_json::{json, Map, Value};

fn selected_box<'a>(frame: &'a Value, target: &str) -> Option<&'a Value> {
    let observation = frame.get("targets")?.get(target)?;
    if observation.get("status")?.as_str()? != "detected" {
        return None;
    }
    let items = observation.get("items")?.as_array()?;
    items
        .iter()
        .filter(|item| item.get("width").and_then(Value::as_f64).unwrap_or(0.0) > 0.0)
        .max_by(|a, b| {
            a.get("confidence")
                .and_then(Value::as_f64)
                .unwrap_or(0.0)
                .total_cmp(&b.get("confidence").and_then(Value::as_f64).unwrap_or(0.0))
        })
}

fn number(item: &Value, key: &str) -> Option<f64> {
    item.get(key)?.as_f64()
}

pub fn speed_angle(input: &Value) -> Result<Value, String> {
    let frames = input_frames(input)?;
    let fps = crate::analysis_fps();
    let mut events = BallEvents::new(fps);
    let mut previous: Option<(f64, f64, f64, f64)> = None;
    let values = frames
        .iter()
        .enumerate()
        .map(|(index, frame)| {
            let current = selected_box(frame, "ball").and_then(|b| {
                Some((
                    number(b, "x")?,
                    number(b, "y")?,
                    number(b, "width")?,
                    number(b, "height")?,
                ))
            });
            events.observe(frames, index, current.is_some());
            let mut displacement = None;
            let mut speed = Value::Null;
            let mut angle = Value::Null;
            if let (Some((x, y, w, h)), Some((px, py, pw, ph))) = (current, previous) {
                let dx = x - px + (w - pw) / 2.0;
                let dy = y - py + (h - ph) / 2.0;
                displacement = Some((dx, dy, w.max(pw)));
                if w > 0.0 {
                    speed = json!((dx * dx + dy * dy).sqrt() * (0.074 / w) * fps * 3.6);
                }
                angle = json!(-dy.atan2(dx.abs()).to_degrees());
            }
            events.motion(&frames[index.saturating_sub(1)], displacement);
            previous = current;
            json!({"speed":speed,"angle":angle})
        })
        .collect();
    let mut result = series::build("ball-speed-angle", frames.to_vec(), values)?;
    result["events"] = json!(events.finish());
    Ok(result)
}

pub fn bat_series(input: &Value) -> Result<Value, String> {
    let frames = input_frames(input)?;
    let values = frames
        .iter()
        .map(|frame| {
            let item = selected_box(frame, "bat");
            let mut value = Map::new();
            for key in ["x", "y", "width", "height", "confidence"] {
                value.insert(
                    key.into(),
                    item.and_then(|b| b.get(key))
                        .cloned()
                        .unwrap_or(Value::Null),
                );
            }
            Value::Object(value)
        })
        .collect();
    series::build("bat-bbox-series", frames.to_vec(), values)
}
