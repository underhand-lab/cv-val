use cvval_native::frame_cache::Frame;
use cvval_native::onnx::{OnnxSession, TensorOutput};
use std::collections::BTreeMap;

/// Runs the v3 RGB NHWC square preprocessing contract followed by ONNX inference.
pub fn infer_square(
    session: &mut OnnxSession,
    frame: &Frame,
    width: u32,
    height: u32,
    target_width: u32,
    target_height: u32,
    input_name: &str,
    centered: bool,
) -> Result<BTreeMap<String, TensorOutput>, String> {
    let pixels = prepare_square(frame, width, height, target_width, target_height, centered)?;
    session.run(
        input_name,
        &[1, target_height.into(), target_width.into(), 3],
        &pixels,
    )
}

pub fn prepare_square(
    frame: &Frame,
    width: u32,
    height: u32,
    target_width: u32,
    target_height: u32,
    centered: bool,
) -> Result<Vec<f32>, String> {
    if width == 0
        || height == 0
        || target_width == 0
        || target_height == 0
        || target_width > 1024
        || target_height > 1024
    {
        return Err("Invalid frame dimensions".into());
    }
    let expected = (width as usize)
        .checked_mul(height as usize)
        .and_then(|n| n.checked_mul(3))
        .ok_or("Frame dimensions overflow")?;
    if frame.pixels.len() != expected {
        return Err("Invalid RGB frame size".into());
    }
    let side = width.max(height);
    let mut result = vec![0.0; target_width as usize * target_height as usize * 3];
    let pixel = |x: i64, y: i64, channel: usize| -> f64 {
        if x < 0 || y < 0 || x >= width as i64 || y >= height as i64 {
            0.0
        } else {
            frame.pixels[(y as usize * width as usize + x as usize) * 3 + channel] as f64
        }
    };
    for y in 0..target_height {
        let row = y as f64 * side as f64 / target_height as f64
            - if centered {
                (side - height) as f64 / 2.0
            } else {
                0.0
            };
        let top = row.floor() as i64;
        let bottom = (top + 1).min(side as i64 - 1);
        let fy = row - top as f64;
        for x in 0..target_width {
            let column = x as f64 * side as f64 / target_width as f64
                - if centered {
                    (side - width) as f64 / 2.0
                } else {
                    0.0
                };
            let left = column.floor() as i64;
            let right = (left + 1).min(side as i64 - 1);
            let fx = column - left as f64;
            for channel in 0..3 {
                let a = pixel(left, top, channel) * (1.0 - fx) + pixel(right, top, channel) * fx;
                let b =
                    pixel(left, bottom, channel) * (1.0 - fx) + pixel(right, bottom, channel) * fx;
                result[(y as usize * target_width as usize + x as usize) * 3 + channel] =
                    ((a * (1.0 - fy) + b * fy) / 255.0) as f32;
            }
        }
    }
    Ok(result)
}
