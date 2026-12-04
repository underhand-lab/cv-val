use super::{invalid, suffix};
use fs4::{FileExt, TryLockError};
use std::{
    fs::{self, File, OpenOptions},
    io::{self, Read, Seek, Write},
    path::{Path, PathBuf},
};

pub(super) struct OutputLock {
    path: PathBuf,
    owned: bool,
    file: File,
}
impl Drop for OutputLock {
    fn drop(&mut self) {
        if self.owned {
            let _ = fs::remove_file(&self.path);
        }
        let _ = FileExt::unlock(&self.file);
    }
}

pub(super) fn lock(path: &Path) -> io::Result<Option<OutputLock>> {
    match fs::symlink_metadata(path) {
        Ok(metadata) if !metadata.is_file() => return Err(invalid("Invalid frame lock path")),
        Err(error) if error.kind() != io::ErrorKind::NotFound => return Err(error),
        _ => {}
    }
    let mut options = OpenOptions::new();
    options.read(true).write(true).create(true).truncate(false);
    #[cfg(windows)]
    {
        use std::os::windows::fs::OpenOptionsExt;
        // Deny other readers and writers, while allowing this lock path to be unlinked.
        const FILE_SHARE_DELETE: u32 = 4;
        options.share_mode(FILE_SHARE_DELETE);
    }
    let file = match options.open(path) {
        Ok(file) => file,
        #[cfg(windows)]
        Err(error) if error.raw_os_error() == Some(32) => return Ok(None),
        Err(error) => return Err(error),
    };
    match FileExt::try_lock(&file) {
        Ok(()) => {}
        Err(TryLockError::WouldBlock) => return Ok(None),
        Err(TryLockError::Error(error)) => return Err(error),
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::MetadataExt;
        let owned = file.metadata()?;
        if !fs::symlink_metadata(path)
            .is_ok_and(|current| current.dev() == owned.dev() && current.ino() == owned.ino())
        {
            return Ok(None);
        }
    }
    Ok(Some(OutputLock {
        path: path.into(),
        owned: false,
        file,
    }))
}

impl OutputLock {
    pub(super) fn reap(&mut self, directory: &Path) -> io::Result<()> {
        if self.file.metadata()?.len() > 128 {
            return Err(invalid("Invalid frame lock contents"));
        }
        let mut marker = String::new();
        self.file.rewind()?;
        self.file.read_to_string(&mut marker)?;
        if marker.is_empty() {
            self.owned = true;
            return Ok(());
        }
        let Some(staging) = marker.strip_prefix("cvval-frame-v1 ") else {
            return Err(invalid("Invalid frame lock contents"));
        };
        let valid = staging.split_once('.').is_some_and(|(pid, nonce)| {
            pid.parse::<u32>().is_ok_and(|pid| pid > 0)
                && nonce.len() == 32
                && nonce.bytes().all(|byte| byte.is_ascii_hexdigit())
        });
        if !valid {
            return Err(invalid("Invalid frame lock staging path"));
        }
        self.owned = true;
        let staging = suffix(directory, &format!(".{staging}.partial"));
        if fs::symlink_metadata(&staging).is_ok_and(|m| m.is_dir()) {
            fs::remove_dir_all(staging)?;
        }
        Ok(())
    }

    pub(super) fn staging(&mut self, directory: &Path, nonce: &str) -> io::Result<PathBuf> {
        let staging = format!("{}.{nonce}", std::process::id());
        let marker = format!("cvval-frame-v1 {staging}");
        self.file.rewind()?;
        self.file.write_all(marker.as_bytes())?;
        self.file.set_len(marker.len() as u64)?;
        Ok(suffix(directory, &format!(".{staging}.partial")))
    }
}
