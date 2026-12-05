use super::{gpu_fallback, service};
use serde::Deserialize;
use serde_json::json;
use std::{
    env, fs,
    io::{self, BufRead, BufReader, Write},
    path::Path,
    process::{Child, ChildStdin, Command, Stdio},
    sync::mpsc::{self, SyncSender},
    thread,
};

enum Event {
    Request(Result<Vec<u8>, ()>),
    InputClosed,
    Reply(Vec<u8>),
    WorkerClosed,
    Error(io::Error),
}

struct Worker {
    child: Child,
    input: Option<ChildStdin>,
}

impl Worker {
    fn start(events: SyncSender<Event>, marker: Option<&Path>) -> io::Result<Self> {
        let mut command = Command::new(env::current_exe()?);
        command
            .arg("service")
            .env("CVVAL_INTERNAL_ORT_WORKER", "1")
            .stdin(Stdio::piped())
            .stdout(Stdio::piped());
        if let Some(marker) = marker {
            command.env("CVVAL_INTERNAL_ORT_STAGE", marker);
        } else {
            command
                .env_remove("CVVAL_INTERNAL_ORT_STAGE")
                .env("CVVAL_INTERNAL_ORT_CPU", "1");
        }
        let mut child = command.spawn()?;
        let input = child.stdin.take();
        let mut output = BufReader::new(child.stdout.take().unwrap());
        thread::spawn(move || loop {
            let mut line = Vec::new();
            let event = match output.read_until(b'\n', &mut line) {
                Ok(0) => Event::WorkerClosed,
                Ok(_) => Event::Reply(line),
                Err(error) => Event::Error(error),
            };
            let closed = !matches!(event, Event::Reply(_));
            if events.send(event).is_err() || closed {
                break;
            }
        });
        Ok(Self { child, input })
    }

    fn send(&mut self, line: &[u8]) -> io::Result<()> {
        let Some(input) = self.input.as_mut() else {
            return Ok(());
        };
        match input.write_all(line).and_then(|()| input.write_all(b"\n")) {
            // The worker's exit status and stage marker determine whether to retry.
            Err(error) if error.kind() == io::ErrorKind::BrokenPipe => Ok(()),
            result => result,
        }
    }
}

impl Drop for Worker {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

#[derive(Deserialize)]
struct RequestKind<'a> {
    #[serde(borrow)]
    op: std::borrow::Cow<'a, str>,
}

#[derive(Deserialize)]
struct ReplyKind<'a> {
    #[serde(borrow)]
    kind: std::borrow::Cow<'a, str>,
}

fn send_error(output: &mut impl Write, message: &str) -> io::Result<()> {
    writeln!(output, "{}", json!({"kind":"error","message":message}))?;
    output.flush()
}

pub(super) fn run() -> io::Result<()> {
    let directory = gpu_fallback::stage_directory()?;
    let marker = directory.0.join("stage");
    let (send, receive) = mpsc::sync_channel(1);
    let mut worker = Worker::start(send.clone(), Some(&marker))?;
    let input_events = send.clone();
    thread::spawn(move || {
        let stdin = io::stdin();
        let mut input = stdin.lock();
        loop {
            let event = match service::read_request(&mut input) {
                Ok(Some(line)) => Event::Request(line),
                Ok(None) => Event::InputClosed,
                Err(error) => Event::Error(error),
            };
            let closed = !matches!(event, Event::Request(_));
            if input_events.send(event).is_err() || closed {
                break;
            }
        }
    });

    let stdout = io::stdout();
    let mut output = stdout.lock();
    let mut pending = None;
    let mut cancelled = false;
    let mut input_closed = false;
    let mut cpu_only = false;
    for event in receive {
        match event {
            Event::Request(Err(())) => send_error(&mut output, "Request too large")?,
            Event::Request(Ok(line)) => {
                let request = serde_json::from_slice::<RequestKind<'_>>(&line);
                if request.is_ok_and(|request| request.op == "cancel") {
                    cancelled = true;
                    worker.send(&line)?;
                } else if pending.is_some() {
                    send_error(&mut output, "Operation is already running")?;
                } else {
                    worker.send(&line)?;
                    pending = Some(line);
                    cancelled = false;
                }
            }
            Event::Reply(line) => {
                if serde_json::from_slice::<ReplyKind<'_>>(&line)
                    .is_ok_and(|reply| matches!(reply.kind.as_ref(), "result" | "error"))
                {
                    pending = None;
                }
                output.write_all(&line)?;
                output.flush()?;
            }
            Event::InputClosed => {
                input_closed = true;
                worker.input.take();
            }
            Event::WorkerClosed => {
                let status = worker.child.wait()?;
                if input_closed && status.success() {
                    return Ok(());
                }
                if !input_closed && !cpu_only && gpu_fallback::crashed(status) {
                    if let Ok(stage) = fs::read_to_string(&marker) {
                        eprintln!("ONNX Runtime stopped during {stage} ({status}); restarting service on CPU");
                        worker = Worker::start(send.clone(), None)?;
                        cpu_only = true;
                        if let Some(line) = pending.take() {
                            if cancelled {
                                send_error(&mut output, "Processing cancelled")?;
                            } else {
                                worker.send(&line)?;
                                pending = Some(line);
                            }
                        }
                        continue;
                    }
                }
                return Err(io::Error::other(format!(
                    "Native analysis worker exited ({status})"
                )));
            }
            Event::Error(error) => return Err(error),
        }
    }
    Ok(())
}
