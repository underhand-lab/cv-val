//! On-demand frames over stdio. Requests are JSON lines. Replies are JSON lines, and a `frame`
//! reply is followed by `bytes` bytes of RGB24 pixels.
use super::service::read_request;
use cvval_native::frame_buffer::{FrameBuffer, FrameViewer, RgbFrame};
use serde::Deserialize;
use serde_json::{json, Value};
use std::{
    io::{self, Write},
    path::PathBuf,
    sync::mpsc::{self, Receiver},
    thread,
};

const DEFAULT_BUFFER_BYTES: usize = 256 * 1024 * 1024;

#[derive(Deserialize)]
#[serde(tag = "op", rename_all = "kebab-case", rename_all_fields = "camelCase")]
enum Request {
    Open {
        id: u64,
        input: PathBuf,
        max_bytes: Option<usize>,
    },
    /// The exact frame. The buffer follows these requests.
    Frame { id: u64, index: usize },
    /// The closest keyframe at or before `index`, for scrubbing.
    Preview { id: u64, index: usize },
}

struct Job {
    id: u64,
    ticket: u64,
    preview: Option<usize>,
}

fn send(message: Value, pixels: &[u8]) -> io::Result<()> {
    let mut output = io::stdout().lock();
    writeln!(output, "{message}")?;
    output.write_all(pixels)?;
    output.flush()
}

fn send_error(id: Option<u64>, error: impl std::fmt::Display) -> io::Result<()> {
    send(
        json!({"kind":"error","id":id,"message":error.to_string()}),
        &[],
    )
}

fn send_frame(id: u64, frame: RgbFrame) -> io::Result<()> {
    let header = json!({"kind":"frame","id":id,"index":frame.index,
        "timestampMs":frame.timestamp_ms,"bytes":frame.pixels.len()});
    send(header, &frame.pixels)
}

fn answer(buffer: &FrameBuffer, viewer: &mut FrameViewer<'_>, job: &Job) -> io::Result<()> {
    if !buffer.is_current(job.ticket) {
        return send(json!({"kind":"superseded","id":job.id}), &[]);
    }
    let (result, empty) = match job.preview {
        Some(index) => (viewer.preview(index), "no-preview"),
        None => (viewer.frame(job.ticket), "superseded"),
    };
    match result {
        Ok(Some(frame)) => send_frame(job.id, frame),
        Ok(None) => send(json!({"kind":empty,"id":job.id}), &[]),
        Err(error) => send_error(Some(job.id), error),
    }
}

fn answer_all(buffer: &FrameBuffer, jobs: Receiver<Job>) -> io::Result<()> {
    let mut viewer = buffer.viewer();
    jobs.iter()
        .try_for_each(|job| answer(buffer, &mut viewer, &job))
}

fn next_request(input: &mut impl io::BufRead) -> io::Result<Option<Request>> {
    while let Some(line) = read_request(input)? {
        match line {
            Err(()) => send_error(None, "Request too large")?,
            Ok(line) => match serde_json::from_slice(&line) {
                Ok(request) => return Ok(Some(request)),
                Err(error) => send_error(None, error)?,
            },
        }
    }
    Ok(None)
}

fn open(input: &mut impl io::BufRead) -> io::Result<Option<FrameBuffer>> {
    while let Some(request) = next_request(input)? {
        match request {
            Request::Open {
                id,
                input,
                max_bytes,
            } => match FrameBuffer::open(&input, max_bytes.unwrap_or(DEFAULT_BUFFER_BYTES)) {
                Ok(buffer) => {
                    send(json!({"kind":"opened","id":id,"video":buffer.video}), &[])?;
                    return Ok(Some(buffer));
                }
                Err(error) => send_error(Some(id), error)?,
            },
            Request::Frame { id, .. } | Request::Preview { id, .. } => {
                send_error(Some(id), "No video is open")?;
            }
        }
    }
    Ok(None)
}

pub fn run() -> io::Result<()> {
    let mut input = io::stdin().lock();
    let Some(buffer) = open(&mut input)? else {
        return Ok(());
    };
    let (jobs, receiver) = mpsc::channel();
    thread::scope(|scope| {
        let viewer = scope.spawn(|| answer_all(&buffer, receiver));
        let result = (|| {
            while let Some(request) = next_request(&mut input)? {
                let job = match request {
                    Request::Open { id, .. } => {
                        send_error(Some(id), "A video is already open")?;
                        continue;
                    }
                    Request::Preview { id, index } => Job {
                        id,
                        ticket: buffer.interrupt(),
                        preview: Some(index),
                    },
                    Request::Frame { id, index } => match buffer.move_to(index) {
                        Ok(ticket) => Job {
                            id,
                            ticket,
                            preview: None,
                        },
                        Err(error) => {
                            send_error(Some(id), error)?;
                            continue;
                        }
                    },
                };
                if jobs.send(job).is_err() {
                    break;
                }
            }
            Ok(())
        })();
        // Wakes a pending wait so the viewer thread can finish.
        buffer.interrupt();
        drop(jobs);
        let viewed = viewer
            .join()
            .unwrap_or_else(|_| Err(io::Error::other("Frame viewer stopped")));
        result.and(viewed)
    })
}
