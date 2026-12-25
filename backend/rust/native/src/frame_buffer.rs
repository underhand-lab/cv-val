use crate::{
    frame_reader::{Frame, FrameIndex, FrameReader},
    video_ffmpeg::DecodedVideo,
    video_source::{invalid, Converter, VideoSource},
};
use ffmpeg_next as ffmpeg;
use std::{
    collections::{BTreeMap, HashMap},
    io,
    ops::RangeInclusive,
    path::{Path, PathBuf},
    sync::{Arc, Condvar, Mutex, MutexGuard},
    thread::{self, JoinHandle},
};

/// Frames kept on each side of the current one when the memory limit allows it.
const RADIUS: usize = 30;
const MAX_FRAME_BYTES: usize = 64 * 1024 * 1024;

#[derive(Default)]
struct State {
    current: usize,
    generation: u64,
    /// Stepping backwards keeps more frames behind, since refilling that side costs a seek.
    rewinding: bool,
    /// Frame the rewind worker is decoding towards.
    rewind_target: Option<usize>,
    frames: BTreeMap<usize, Arc<Frame>>,
    failed: HashMap<usize, String>,
    closed: bool,
}

struct Shared {
    path: PathBuf,
    index: FrameIndex,
    radius: usize,
    state: Mutex<State>,
    changed: Condvar,
}

impl Shared {
    fn lock(&self) -> MutexGuard<'_, State> {
        self.state.lock().unwrap_or_else(|error| error.into_inner())
    }

    fn wait<'a>(&self, state: MutexGuard<'a, State>) -> MutexGuard<'a, State> {
        self.changed
            .wait(state)
            .unwrap_or_else(|error| error.into_inner())
    }

    /// Frames to keep around the current one; always `2 * radius + 1` at most.
    fn window(&self, state: &State) -> RangeInclusive<usize> {
        let shift = if state.rewinding { self.radius / 2 } else { 0 };
        let start = state.current.saturating_sub(self.radius + shift);
        start..=state.current + self.radius - shift
    }

    /// Next missing frame at or after the current one.
    fn missing_ahead(&self, state: &State) -> Option<usize> {
        let window = self.window(state);
        let rewound = state
            .rewind_target
            .is_some_and(|target| target >= state.current && window.contains(&target));
        if rewound && !state.frames.contains_key(&state.current) {
            return None;
        }
        let end = (window.end() + 1).min(self.index.frame_count());
        (state.current..end)
            .find(|frame| !state.frames.contains_key(frame))
            .filter(|frame| !state.failed.contains_key(frame))
    }

    /// Last missing frame before the current one, once half of that side has been used up.
    fn missing_behind(&self, state: &State) -> Option<usize> {
        if !state.frames.contains_key(&state.current) {
            return None;
        }
        let behind = state.current - self.window(state).start();
        let start = state.current - behind.div_ceil(2);
        (start..state.current)
            .rev()
            .find(|frame| !state.frames.contains_key(frame))
            .filter(|frame| !state.failed.contains_key(frame))
    }

    fn fill(&self, missing: impl Fn(&State) -> Option<usize>, rewinds: bool) {
        let mut reader = None;
        loop {
            let target = {
                let mut state = self.lock();
                loop {
                    if state.closed {
                        return;
                    }
                    match missing(&state) {
                        Some(target) => {
                            if rewinds {
                                state.rewind_target = Some(target);
                            }
                            break target;
                        }
                        None => state = self.wait(state),
                    }
                }
            };
            let result = self.read(&mut reader, target);
            let mut state = self.lock();
            if rewinds {
                state.rewind_target = None;
            }
            if let Err(error) = result {
                reader = None;
                state.failed.insert(target, error.to_string());
            }
            self.changed.notify_all();
        }
    }

    fn read(&self, reader: &mut Option<FrameReader>, target: usize) -> io::Result<()> {
        let reader = match reader {
            Some(reader) => reader,
            None => reader.insert(FrameReader::open(&self.path, 0)?),
        };
        reader.read_to(&self.index, target, self.radius, |position, frame| {
            let mut state = self.lock();
            let window = self.window(&state);
            state.frames.retain(|position, _| window.contains(position));
            if window.contains(&position) {
                state.frames.insert(position, Arc::new(frame));
                self.changed.notify_all();
            }
            // Give up on this target once the viewer has moved away from it.
            !state.closed && window.contains(&target)
        })?;
        Ok(())
    }
}

/// Upright RGB24 pixels of one frame.
pub struct RgbFrame {
    pub index: usize,
    pub timestamp_ms: f64,
    pub pixels: Vec<u8>,
}

/// Decodes a video on demand and keeps the frames around the current one in memory.
pub struct FrameBuffer {
    pub video: DecodedVideo,
    shared: Arc<Shared>,
    workers: Vec<JoinHandle<()>>,
    time_base: f64,
    rotation: i32,
}

impl FrameBuffer {
    /// `max_bytes` bounds the buffered frames; the decoders' own memory comes on top.
    pub fn open(path: &Path, max_bytes: usize) -> io::Result<Self> {
        let mut source = VideoSource::open(path)?;
        let decoder = source.decoder(1)?;
        let (width, height) = (decoder.width(), decoder.height());
        let rgb_bytes = (width as usize)
            .checked_mul(height as usize)
            .and_then(|size| size.checked_mul(3))
            .filter(|size| (1..=MAX_FRAME_BYTES).contains(size))
            .ok_or_else(|| invalid("Invalid video dimensions"))?;
        let raw_bytes = unsafe {
            ffmpeg::ffi::av_image_get_buffer_size(
                decoder.format().into(),
                width as i32,
                height as i32,
                1,
            )
        };
        let frame_bytes = usize::try_from(raw_bytes)
            .ok()
            .filter(|bytes| *bytes > 0)
            .unwrap_or(rgb_bytes);
        let radius = ((max_bytes / frame_bytes).saturating_sub(1) / 2).clamp(1, RADIUS);
        let index = FrameIndex::read(&mut source)?;
        let seconds =
            (index.time(index.frame_count() - 1) - index.time(0)) as f64 * source.time_base;
        let (width, height) = if source.rotation.abs() == 90 {
            (height, width)
        } else {
            (width, height)
        };
        let video = DecodedVideo {
            width,
            height,
            frame_count: index.frame_count() as u64,
            fps: source.fps,
            duration: if source.duration > 0.0 {
                source.duration
            } else {
                seconds + 1.0 / source.fps
            },
        };
        let shared = Arc::new(Shared {
            path: path.to_owned(),
            index,
            radius,
            state: Mutex::default(),
            changed: Condvar::new(),
        });
        let (ahead, behind) = (shared.clone(), shared.clone());
        Ok(Self {
            video,
            shared,
            workers: vec![
                thread::spawn(move || ahead.fill(|state| ahead.missing_ahead(state), false)),
                thread::spawn(move || behind.fill(|state| behind.missing_behind(state), true)),
            ],
            time_base: source.time_base,
            rotation: source.rotation,
        })
    }

    /// Moves the buffer to `frame` and returns a ticket that later moves invalidate.
    pub fn move_to(&self, frame: usize) -> io::Result<u64> {
        if frame >= self.shared.index.frame_count() {
            return Err(invalid("Video frame is out of range"));
        }
        let mut state = self.shared.lock();
        if frame != state.current {
            state.rewinding = frame < state.current && state.frames.contains_key(&frame);
        }
        state.current = frame;
        state.generation += 1;
        self.shared.changed.notify_all();
        Ok(state.generation)
    }

    /// Invalidates earlier tickets without moving the buffer.
    pub fn interrupt(&self) -> u64 {
        let mut state = self.shared.lock();
        state.generation += 1;
        self.shared.changed.notify_all();
        state.generation
    }

    pub fn is_current(&self, ticket: u64) -> bool {
        self.shared.lock().generation == ticket
    }

    /// Waits for the frame `ticket` was issued for. Returns `None` once the ticket is outdated.
    fn wait(&self, ticket: u64) -> io::Result<Option<(usize, Arc<Frame>)>> {
        let mut state = self.shared.lock();
        loop {
            if state.generation != ticket {
                return Ok(None);
            }
            let current = state.current;
            if let Some(frame) = state.frames.get(&current) {
                return Ok(Some((current, frame.clone())));
            }
            if let Some(error) = state.failed.get(&current) {
                return Err(invalid(error));
            }
            state = self.shared.wait(state);
        }
    }

    pub fn viewer(&self) -> FrameViewer<'_> {
        FrameViewer {
            buffer: self,
            converter: Converter::new(self.rotation),
            keyframes: None,
        }
    }
}

impl Drop for FrameBuffer {
    fn drop(&mut self) {
        self.shared.lock().closed = true;
        self.shared.changed.notify_all();
        for worker in self.workers.drain(..) {
            let _ = worker.join();
        }
    }
}

/// Produces RGB pixels from a buffer on one thread.
pub struct FrameViewer<'a> {
    buffer: &'a FrameBuffer,
    converter: Converter,
    keyframes: Option<FrameReader>,
}

impl FrameViewer<'_> {
    pub fn frame(&mut self, ticket: u64) -> io::Result<Option<RgbFrame>> {
        match self.buffer.wait(ticket)? {
            Some((index, frame)) => self.convert(index, &frame).map(Some),
            None => Ok(None),
        }
    }

    /// Decodes the keyframe at or before `frame`. Returns `None` when it is not a visible frame.
    pub fn preview(&mut self, frame: usize) -> io::Result<Option<RgbFrame>> {
        let index = &self.buffer.shared.index;
        if frame >= index.frame_count() {
            return Err(invalid("Video frame is out of range"));
        }
        let reader = match &mut self.keyframes {
            Some(reader) => reader,
            None => self
                .keyframes
                .insert(FrameReader::open(&self.buffer.shared.path, 1)?),
        };
        match reader.read_keyframe(index, frame)? {
            Some((index, frame)) => self.convert(index, &frame).map(Some),
            None => Ok(None),
        }
    }

    fn convert(&mut self, index: usize, frame: &Frame) -> io::Result<RgbFrame> {
        let mut pixels = Vec::new();
        self.converter.convert(frame, &mut pixels)?;
        let time = self.buffer.shared.index.time(index);
        Ok(RgbFrame {
            index,
            timestamp_ms: time as f64 * self.buffer.time_base * 1000.0,
            pixels,
        })
    }
}
