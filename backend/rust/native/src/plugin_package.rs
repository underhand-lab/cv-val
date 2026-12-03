use std::{
    collections::HashSet,
    fs::{self, File, OpenOptions},
    io::{self, Read, Write},
    path::Path,
};
use zip::{CompressionMethod, ZipArchive};

fn invalid(message: impl Into<String>) -> io::Error {
    io::Error::new(io::ErrorKind::InvalidData, message.into())
}

pub(crate) fn safe_path(path: &str) -> bool {
    !path.is_empty()
        && !path.starts_with('/')
        && !path.contains('\\')
        && path.split('/').all(|part| {
            !part.is_empty()
                && part != "."
                && part != ".."
                && !part.starts_with(".lease-")
                && !part.contains(':')
        })
}

pub(crate) fn unpack_zip(source: &Path, destination: &Path, limit: u64) -> io::Result<()> {
    let metadata = fs::symlink_metadata(source)?;
    if !metadata.is_file() || metadata.file_type().is_symlink() || metadata.len() > limit {
        return Err(invalid("Invalid plugin ZIP"));
    }
    let mut archive = ZipArchive::new(File::open(source)?).map_err(io::Error::other)?;
    if archive.len() == 0 || archive.len() > 1024 {
        return Err(invalid("Invalid plugin ZIP entry count"));
    }
    let mut seen = HashSet::new();
    let mut total = 0_u64;
    for index in 0..archive.len() {
        let mut entry = archive.by_index(index).map_err(io::Error::other)?;
        let name = entry.name().trim_end_matches('/');
        if entry.is_symlink()
            || entry.encrypted()
            || !safe_path(name)
            || !seen.insert(name.to_owned())
            || ![CompressionMethod::Stored, CompressionMethod::Deflated]
                .contains(&entry.compression())
        {
            return Err(invalid("Unsupported plugin ZIP entry"));
        }
        if entry.is_dir() {
            fs::create_dir_all(destination.join(name))?;
            continue;
        }
        total = total
            .checked_add(entry.size())
            .filter(|size| *size <= limit)
            .ok_or_else(|| invalid("Plugin ZIP exceeds limit"))?;
        let target = destination.join(name);
        fs::create_dir_all(
            target
                .parent()
                .ok_or_else(|| invalid("Invalid plugin path"))?,
        )?;
        let mut output = OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(target)?;
        let mut copied = 0_u64;
        let mut buffer = [0; 65536];
        loop {
            let count = entry.read(&mut buffer).map_err(io::Error::other)?;
            if count == 0 {
                break;
            }
            copied = copied
                .checked_add(count as u64)
                .filter(|size| *size <= entry.size())
                .ok_or_else(|| invalid("Plugin ZIP entry exceeds declared size"))?;
            output.write_all(&buffer[..count])?;
        }
        if copied != entry.size() {
            return Err(invalid("Plugin ZIP entry size mismatch"));
        }
    }
    Ok(())
}

pub(crate) fn copy_folder(
    source: &Path,
    destination: &Path,
    total: &mut u64,
    count: &mut usize,
    limit: u64,
) -> io::Result<()> {
    for entry in fs::read_dir(source)? {
        let entry = entry?;
        *count += 1;
        if *count > 1024 {
            return Err(invalid("Too many plugin package entries"));
        }
        let kind = entry.file_type()?;
        let segment = entry.file_name().to_string_lossy().into_owned();
        if kind.is_symlink() || !safe_path(&segment) {
            return Err(invalid("Invalid plugin package path"));
        }
        let target = destination.join(entry.file_name());
        if kind.is_dir() {
            fs::create_dir(&target)?;
            copy_folder(&entry.path(), &target, total, count, limit)?;
        } else if kind.is_file() {
            *total = total
                .checked_add(entry.metadata()?.len())
                .filter(|size| *size <= limit)
                .ok_or_else(|| invalid("Plugin package exceeds size limit"))?;
            fs::copy(entry.path(), target)?;
        } else {
            return Err(invalid("Unsupported plugin file type"));
        }
    }
    Ok(())
}

pub(crate) fn collect_files(
    root: &Path,
    directory: &Path,
    files: &mut std::collections::BTreeSet<String>,
) -> io::Result<()> {
    for entry in fs::read_dir(directory)? {
        let entry = entry?;
        let kind = entry.file_type()?;
        if kind.is_symlink() {
            return Err(invalid("Plugin package may not contain symlinks"));
        }
        if kind.is_file() && entry.file_name().to_string_lossy().starts_with(".lease-") {
            continue;
        }
        if kind.is_dir() {
            collect_files(root, &entry.path(), files)?;
        } else if kind.is_file() {
            let relative = entry
                .path()
                .strip_prefix(root)
                .map_err(io::Error::other)?
                .to_string_lossy()
                .replace('\\', "/");
            if !safe_path(&relative) || !files.insert(relative) {
                return Err(invalid("Invalid plugin package path"));
            }
        } else {
            return Err(invalid("Unsupported plugin file type"));
        }
    }
    Ok(())
}
