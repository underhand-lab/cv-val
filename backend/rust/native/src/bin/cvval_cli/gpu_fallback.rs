use super::{Temp, CANCELLED};
use std::{env, fs, io, path::Path, process::Command, sync::atomic::Ordering};

pub(super) fn run(args: &[String]) -> io::Result<i32> {
    run_worker(&env::current_exe()?, args)
}

fn run_worker(executable: &Path, args: &[String]) -> io::Result<i32> {
    let temporary = stage_directory()?;
    let marker = temporary.0.join("stage");
    let mut worker = Command::new(executable);
    worker
        .args(args)
        .env("CVVAL_INTERNAL_ORT_WORKER", "1")
        .env_remove("CVVAL_INTERNAL_ORT_CPU")
        .env("CVVAL_INTERNAL_ORT_STAGE", &marker);
    let status = worker.status()?;
    if crashed(status) && !CANCELLED.load(Ordering::Acquire) {
        if let Ok(stage) = fs::read_to_string(&marker) {
            eprintln!("ONNX Runtime stopped during {stage} ({status}); retrying analysis on CPU");
            let status = worker
                .env_remove("CVVAL_INTERNAL_ORT_STAGE")
                .env("CVVAL_INTERNAL_ORT_CPU", "1")
                .status()?;
            return Ok(worker_exit_code(status));
        }
    }
    Ok(worker_exit_code(status))
}

pub(super) fn stage_directory() -> io::Result<Temp> {
    let mut nonce = [0_u8; 16];
    getrandom::getrandom(&mut nonce).map_err(|error| io::Error::other(error.to_string()))?;
    let directory = env::temp_dir().join(format!("cvval-ort-{:032x}", u128::from_ne_bytes(nonce)));
    fs::create_dir(&directory)?;
    Ok(Temp(directory))
}

fn worker_exit_code(status: std::process::ExitStatus) -> i32 {
    status.code().unwrap_or_else(|| {
        eprintln!("Analysis worker terminated ({status})");
        1
    })
}

#[cfg(unix)]
pub(super) fn crashed(status: std::process::ExitStatus) -> bool {
    use std::os::unix::process::ExitStatusExt;
    const SIGILL: i32 = 4;
    const SIGABRT: i32 = 6;
    const SIGSEGV: i32 = 11;
    matches!(status.signal(), Some(SIGILL | SIGABRT | SIGSEGV))
}

#[cfg(windows)]
pub(super) fn crashed(status: std::process::ExitStatus) -> bool {
    matches!(
        status.code().map(|code| code as u32),
        Some(0xC000_0005 | 0xC000_001D | 0xC000_0409 | 0x4000_0015)
    )
}
