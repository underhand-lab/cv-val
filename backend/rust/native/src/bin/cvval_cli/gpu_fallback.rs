use super::{Temp, CANCELLED};
use std::{env, fs, io, path::Path, process::Command, sync::atomic::Ordering};

pub(super) fn run(args: &[String]) -> io::Result<i32> {
    run_worker(&env::current_exe()?, args)
}

fn run_worker(executable: &Path, args: &[String]) -> io::Result<i32> {
    let mut nonce = [0_u8; 16];
    getrandom::getrandom(&mut nonce).map_err(|error| io::Error::other(error.to_string()))?;
    let directory = env::temp_dir().join(format!("cvval-ort-{:032x}", u128::from_ne_bytes(nonce)));
    fs::create_dir(&directory)?;
    let temporary = Temp(directory);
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
            eprintln!("ONNX Runtime stopped during {stage}; retrying analysis on CPU");
            return worker
                .env_remove("CVVAL_INTERNAL_ORT_STAGE")
                .env("CVVAL_INTERNAL_ORT_CPU", "1")
                .status()
                .map(|status| status.code().unwrap_or(1));
        }
    }
    Ok(status.code().unwrap_or(1))
}

#[cfg(unix)]
fn crashed(status: std::process::ExitStatus) -> bool {
    use std::os::unix::process::ExitStatusExt;
    matches!(status.signal(), Some(6))
}

#[cfg(windows)]
fn crashed(status: std::process::ExitStatus) -> bool {
    matches!(
        status.code().map(|code| code as u32),
        Some(0xC000_0005 | 0xC000_001D | 0xC000_0409 | 0x4000_0015)
    )
}
