use std::{
    collections::HashSet,
    fs::{self, File, OpenOptions},
    io::{self, Read, Write},
    path::Path,
};
use zip::{CompressionMethod, ZipArchive};

fn valid(name: &str, directory: bool) -> bool {
    if name.len() > 240
        || name.is_empty()
        || (name != "manifest.json" && name != "assets" && !name.starts_with("assets/"))
    {
        return false;
    }
    if name == "manifest.json" && directory {
        return false;
    }
    name.split('/').all(|part| {
        if part.is_empty()
            || part.ends_with('.')
            || !part.as_bytes()[0].is_ascii_lowercase() && !part.as_bytes()[0].is_ascii_digit()
        {
            return false;
        }
        if !part.bytes().all(|byte| {
            byte.is_ascii_lowercase() || byte.is_ascii_digit() || b"._-".contains(&byte)
        }) {
            return false;
        }
        let stem = part.split('.').next().unwrap_or_default();
        if ["con", "prn", "aux", "nul"].contains(&stem) {
            return false;
        }
        !stem
            .strip_prefix("com")
            .or_else(|| stem.strip_prefix("lpt"))
            .is_some_and(|suffix| ["1", "2", "3", "4", "5", "6", "7", "8", "9"].contains(&suffix))
    })
}

pub fn unpack(source: &Path, destination: &Path) -> io::Result<()> {
    const LIMIT: u64 = 512 * 1024 * 1024;
    let metadata = fs::symlink_metadata(source)?;
    if !metadata.is_file() || metadata.file_type().is_symlink() || metadata.len() > LIMIT {
        return Err(io::Error::other("Invalid model ZIP"));
    }
    let mut archive = ZipArchive::new(File::open(source)?).map_err(io::Error::other)?;
    if archive.len() >= 1024 {
        return Err(io::Error::other("Too many ZIP entries"));
    }
    let mut total = 0_u64;
    let mut names = HashSet::new();
    for index in 0..archive.len() {
        let mut entry = archive.by_index(index).map_err(io::Error::other)?;
        let mode = entry.unix_mode().map(|mode| mode & 0o170000).unwrap_or(0);
        let directory = entry.is_dir() || mode == 0o040000;
        let name = entry.name().trim_end_matches('/').to_owned();
        let expected_mode = if directory { 0o040000 } else { 0o100000 };
        if mode != 0 && mode != expected_mode
            || (!directory && !entry.is_file())
            || entry.is_symlink()
            || ![CompressionMethod::Stored, CompressionMethod::Deflated]
                .contains(&entry.compression())
            || !valid(&name, directory)
            || !names.insert(name.clone())
            || entry.encrypted()
        {
            return Err(io::Error::other(format!("Unsupported ZIP entry: {name}")));
        }
        let size = entry.size();
        if directory && size != 0 {
            return Err(io::Error::other("Invalid ZIP entry size"));
        }
        total = total
            .checked_add(size)
            .filter(|size| *size <= LIMIT)
            .ok_or_else(|| io::Error::other("ZIP exceeds size limit"))?;
        let target = destination.join(&name);
        if directory {
            fs::create_dir_all(target)?;
            continue;
        }
        fs::create_dir_all(
            target
                .parent()
                .ok_or_else(|| io::Error::other("Invalid ZIP path"))?,
        )?;
        let mut output = OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(target)?;
        let mut bytes = 0_u64;
        let mut buffer = [0_u8; 64 * 1024];
        loop {
            let read = entry.read(&mut buffer).map_err(io::Error::other)?;
            if read == 0 {
                break;
            }
            bytes = bytes
                .checked_add(read as u64)
                .filter(|bytes| *bytes <= size)
                .ok_or_else(|| io::Error::other("ZIP entry exceeds declared size"))?;
            output.write_all(&buffer[..read])?;
        }
        if bytes != size {
            return Err(io::Error::other("ZIP entry size mismatch"));
        }
    }
    Ok(())
}
