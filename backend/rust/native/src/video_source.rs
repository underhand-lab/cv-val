use ffmpeg_next as ffmpeg;
use std::{io, path::Path};

pub(crate) fn invalid(error: impl std::fmt::Display) -> io::Error {
    io::Error::other(error.to_string())
}

/// An opened video file and the stream properties shared by every decoding path.
pub(crate) struct VideoSource {
    pub input: ffmpeg::format::context::Input,
    pub index: usize,
    pub time_base: f64,
    pub fps: f64,
    pub duration: f64,
    pub rotation: i32,
}

impl VideoSource {
    pub fn open(video: &Path) -> io::Result<Self> {
        ffmpeg::init().map_err(invalid)?;
        let input = ffmpeg::format::input(video).map_err(invalid)?;
        let stream = input
            .streams()
            .best(ffmpeg::media::Type::Video)
            .ok_or_else(|| invalid("Video track not found"))?;
        let index = stream.index();
        let time_base = stream.time_base();
        if time_base.denominator() <= 0 {
            return Err(invalid("Invalid video time base"));
        }
        let seconds = f64::from(time_base.numerator()) / f64::from(time_base.denominator());
        let rate = stream.avg_frame_rate();
        let fps = if rate.denominator() > 0 && rate.numerator() > 0 {
            f64::from(rate.numerator()) / f64::from(rate.denominator())
        } else {
            30.0
        };
        let duration = if stream.duration() > 0 {
            stream.duration() as f64 * f64::from(time_base.numerator())
                / f64::from(time_base.denominator())
        } else {
            0.0
        };
        let rotation = stream
            .side_data()
            .find(|side| side.kind() == ffmpeg::codec::packet::side_data::Type::DisplayMatrix)
            .and_then(|side| {
                let bytes = side.data();
                if bytes.len() < 36 {
                    return None;
                }
                let mut matrix = [0_i32; 9];
                for (index, item) in matrix.iter_mut().enumerate() {
                    *item = i32::from_ne_bytes(bytes[index * 4..index * 4 + 4].try_into().unwrap());
                }
                let angle = unsafe { ffmpeg::ffi::av_display_rotation_get(matrix.as_ptr()) };
                if angle.is_finite() {
                    Some(-(angle.round() as i32))
                } else {
                    None
                }
            })
            .unwrap_or(0);
        let rotation = ((rotation + 180).rem_euclid(360)) - 180;
        if ![0, 90, -90, -180].contains(&rotation) {
            return Err(invalid("Unsupported video orientation"));
        }
        Ok(Self {
            input,
            index,
            time_base: seconds,
            fps,
            duration,
            rotation,
        })
    }

    /// Zero threads lets libavcodec pick a count; its own default is a single thread.
    pub fn decoder(&self, threads: i32) -> io::Result<ffmpeg::decoder::Video> {
        let stream = self
            .input
            .stream(self.index)
            .ok_or_else(|| invalid("Video track not found"))?;
        let mut context = ffmpeg::codec::context::Context::from_parameters(stream.parameters())
            .map_err(invalid)?;
        // Unlike `set_threading`, this keeps both frame and slice threading enabled.
        unsafe { (*context.as_mut_ptr()).thread_count = threads };
        context.decoder().video().map_err(invalid)
    }
}

/// Converts decoded frames to upright, tightly packed RGB24.
pub(crate) struct Converter {
    scaler: Option<ffmpeg::software::scaling::Context>,
    scaled: ffmpeg::frame::Video,
    rotation: i32,
}

impl Converter {
    pub fn new(rotation: i32) -> Self {
        Self {
            scaler: None,
            scaled: ffmpeg::frame::Video::empty(),
            rotation,
        }
    }

    pub fn convert(&mut self, frame: &ffmpeg::frame::Video, rgb: &mut Vec<u8>) -> io::Result<()> {
        if self.scaler.is_none() {
            self.scaler = Some(
                ffmpeg::software::scaling::Context::get(
                    frame.format(),
                    frame.width(),
                    frame.height(),
                    ffmpeg::format::Pixel::RGB24,
                    frame.width(),
                    frame.height(),
                    ffmpeg::software::scaling::flag::Flags::BILINEAR,
                )
                .map_err(invalid)?,
            );
        }
        let scaler = self.scaler.as_mut().unwrap();
        scaler.run(frame, &mut self.scaled).map_err(invalid)?;
        let (width, height) = (frame.width() as usize, frame.height() as usize);
        rgb.resize(width * height * 3, 0);
        orient(
            self.scaled.data(0),
            self.scaled.stride(0),
            width,
            height,
            self.rotation,
            rgb,
        );
        Ok(())
    }
}

/// Copies packed RGB24 rows into `target`, applying the display rotation.
fn orient(
    source: &[u8],
    stride: usize,
    width: usize,
    height: usize,
    rotation: i32,
    target: &mut [u8],
) {
    let row = width * 3;
    match rotation {
        90 | -90 => {
            // Small bands of source rows keep both the reads and the writes in cache.
            const BAND: usize = 16;
            for start in (0..height).step_by(BAND) {
                let end = (start + BAND).min(height);
                for x in 0..width {
                    for y in start..end {
                        let (dx, dy) = if rotation == 90 {
                            (height - 1 - y, x)
                        } else {
                            (y, width - 1 - x)
                        };
                        let from = y * stride + x * 3;
                        let to = (dy * height + dx) * 3;
                        target[to..to + 3].copy_from_slice(&source[from..from + 3]);
                    }
                }
            }
        }
        180 | -180 => {
            for (y, output) in target.chunks_exact_mut(row).rev().enumerate() {
                let input = &source[y * stride..y * stride + row];
                for (to, from) in output.chunks_exact_mut(3).rev().zip(input.chunks_exact(3)) {
                    to.copy_from_slice(from);
                }
            }
        }
        _ => {
            for (y, output) in target.chunks_exact_mut(row).enumerate() {
                output.copy_from_slice(&source[y * stride..y * stride + row]);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::orient;

    #[test]
    fn orients_padded_rows() {
        // Larger than one band in both directions, with padding after each row.
        let (width, height, stride) = (37, 21, 37 * 3 + 5);
        let source: Vec<u8> = (0..stride * height).map(|i| (i * 31 % 251) as u8).collect();
        for rotation in [0, 90, -90, 180, -180] {
            let output_width = if rotation == 90 || rotation == -90 {
                height
            } else {
                width
            };
            let mut target = vec![0; width * height * 3];
            orient(&source, stride, width, height, rotation, &mut target);
            for y in 0..height {
                for x in 0..width {
                    let (dx, dy) = match rotation {
                        90 => (height - 1 - y, x),
                        -90 => (y, width - 1 - x),
                        180 | -180 => (width - 1 - x, height - 1 - y),
                        _ => (x, y),
                    };
                    let to = (dy * output_width + dx) * 3;
                    let from = y * stride + x * 3;
                    assert_eq!(
                        target[to..to + 3],
                        source[from..from + 3],
                        "{rotation} {x},{y}"
                    );
                }
            }
        }
    }
}
