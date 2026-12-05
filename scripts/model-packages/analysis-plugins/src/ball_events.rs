use serde_json::{json, Value};

pub struct BallEvents {
    confirmation_frames: usize,
    gap_frames: usize,
    detected_frames: usize,
    missed_frames: usize,
    appeared: bool,
    reappearances: usize,
    turns: usize,
    heading: Option<(f64, f64)>,
    turning: bool,
    entries: Vec<Value>,
}

impl BallEvents {
    pub fn new(fps: f64) -> Self {
        Self {
            confirmation_frames: ((fps * 0.05).ceil() as usize).max(2),
            gap_frames: ((fps * 0.15).ceil() as usize).max(2),
            detected_frames: 0,
            missed_frames: 0,
            appeared: false,
            reappearances: 0,
            turns: 0,
            heading: None,
            turning: false,
            entries: Vec::new(),
        }
    }

    pub fn observe(&mut self, frames: &[Value], index: usize, detected: bool) {
        if !detected {
            self.detected_frames = 0;
            self.missed_frames += 1;
            return;
        }

        self.detected_frames += 1;
        if self.detected_frames != self.confirmation_frames {
            return;
        }

        let start = index + 1 - self.confirmation_frames;
        if !self.appeared {
            self.appeared = true;
            self.push(&frames[start], "ball-appeared", "공 첫 등장".into());
        } else if self.missed_frames >= self.gap_frames {
            self.reappearances += 1;
            self.push(
                &frames[start],
                "ball-reappeared",
                format!("공 재등장 {}", self.reappearances),
            );
        }
        self.missed_frames = 0;
    }

    pub fn motion(&mut self, pivot: &Value, displacement: Option<(f64, f64, f64)>) {
        let heading = displacement.and_then(|(dx, dy, width)| {
            let distance = dx.hypot(dy);
            (distance >= width * 0.25).then(|| (dx / distance, dy / distance))
        });
        let turning = self
            .heading
            .zip(heading)
            .is_some_and(|((vx, vy), (ux, uy))| vx * ux + vy * uy <= 0.5);
        if turning && !self.turning {
            self.turns += 1;
            self.push(
                pivot,
                "ball-direction-changed",
                format!("공 방향 전환 {}", self.turns),
            );
        }
        self.heading = heading;
        self.turning = turning;
    }

    fn push(&mut self, frame: &Value, kind: &str, name: String) {
        if let Some(frame_index) = frame["frameIndex"].as_u64() {
            self.entries
                .push(json!({"frameIndex":frame_index,"kind":kind,"name":name}));
        }
    }

    pub fn finish(mut self) -> Vec<Value> {
        self.entries
            .sort_by_key(|event| event["frameIndex"].as_u64());
        self.entries
    }
}
