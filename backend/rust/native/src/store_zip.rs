use std::{collections::HashSet, ffi::{c_char, c_int, c_void, CStr, CString}, fs::{self, OpenOptions}, io::{self, Write}, path::Path, ptr};

type Archive = c_void;
type Entry = c_void;
#[link(name = "archive")]
unsafe extern "C" {
    fn archive_read_new() -> *mut Archive;
    fn archive_read_support_filter_all(archive: *mut Archive) -> c_int;
    fn archive_read_support_format_zip(archive: *mut Archive) -> c_int;
    fn archive_read_open_filename(archive: *mut Archive, path: *const c_char, size: usize) -> c_int;
    fn archive_read_next_header(archive: *mut Archive, entry: *mut *mut Entry) -> c_int;
    fn archive_read_data(archive: *mut Archive, buffer: *mut c_void, length: usize) -> isize;
    fn archive_read_free(archive: *mut Archive) -> c_int;
    fn archive_entry_pathname(entry: *mut Entry) -> *const c_char;
    fn archive_entry_filetype(entry: *mut Entry) -> u32;
    fn archive_entry_size(entry: *mut Entry) -> i64;
    fn archive_entry_is_encrypted(entry: *mut Entry) -> c_int;
}
struct Reader(*mut Archive);
impl Drop for Reader { fn drop(&mut self) { unsafe { archive_read_free(self.0); } } }

fn valid(name: &str, directory: bool) -> bool {
    if name.len() > 240 || name.is_empty() || (name != "manifest.json" && name != "assets" && !name.starts_with("assets/")) { return false; }
    if name == "manifest.json" && directory { return false; }
    name.split('/').all(|part| {
        if part.is_empty() || part.ends_with('.') || !part.as_bytes()[0].is_ascii_lowercase() && !part.as_bytes()[0].is_ascii_digit() { return false; }
        if !part.bytes().all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit() || b"._-".contains(&byte)) { return false; }
        let stem = part.split('.').next().unwrap_or_default();
        if ["con", "prn", "aux", "nul"].contains(&stem) { return false; }
        !stem.strip_prefix("com").or_else(|| stem.strip_prefix("lpt"))
            .is_some_and(|suffix| ["1", "2", "3", "4", "5", "6", "7", "8", "9"].contains(&suffix))
    })
}

pub fn unpack(source: &Path, destination: &Path) -> io::Result<()> {
    const LIMIT: u64 = 512 * 1024 * 1024;
    let metadata = fs::symlink_metadata(source)?;
    if !metadata.is_file() || metadata.file_type().is_symlink() || metadata.len() > LIMIT { return Err(io::Error::other("Invalid model ZIP")); }
    let path = CString::new(source.to_string_lossy().as_bytes()).map_err(io::Error::other)?;
    let raw = unsafe { archive_read_new() };
    if raw.is_null() { return Err(io::Error::other("Could not initialize ZIP reader")); }
    let archive = Reader(raw);
    if unsafe { archive_read_support_filter_all(raw) } != 0 || unsafe { archive_read_support_format_zip(raw) } != 0 ||
        unsafe { archive_read_open_filename(raw, path.as_ptr(), 64 * 1024) } != 0 { return Err(io::Error::other("Could not open model ZIP")); }
    let mut total = 0_u64;
    let mut names = HashSet::new();
    loop {
        let mut entry = ptr::null_mut();
        let status = unsafe { archive_read_next_header(archive.0, &mut entry) };
        if status == 1 { break; }
        if status != 0 || entry.is_null() { return Err(io::Error::other("Invalid ZIP entry")); }
        let name = unsafe { archive_entry_pathname(entry) };
        if name.is_null() { return Err(io::Error::other("Missing ZIP entry path")); }
        let name = unsafe { CStr::from_ptr(name) }.to_str().map_err(io::Error::other)?;
        let kind = unsafe { archive_entry_filetype(entry) };
        let directory = kind == 0o040000;
        let name = if directory { name.trim_end_matches('/') } else { name };
        if (!directory && kind != 0o100000) || !valid(name, directory) || !names.insert(name.to_owned()) || names.len() >= 1024 ||
            unsafe { archive_entry_is_encrypted(entry) } > 0 { return Err(io::Error::other(format!("Unsupported ZIP entry: {name}"))); }
        let size = unsafe { archive_entry_size(entry) };
        if size < 0 || directory && size != 0 { return Err(io::Error::other("Invalid ZIP entry size")); }
        total = total.checked_add(size as u64).filter(|size| *size <= LIMIT).ok_or_else(|| io::Error::other("ZIP exceeds size limit"))?;
        let target = destination.join(name);
        if directory { fs::create_dir_all(target)?; continue; }
        fs::create_dir_all(target.parent().ok_or_else(|| io::Error::other("Invalid ZIP path"))?)?;
        let mut output = OpenOptions::new().write(true).create_new(true).open(target)?;
        let mut bytes = 0_i64;
        let mut buffer = [0_u8; 64 * 1024];
        loop {
            let read = unsafe { archive_read_data(raw, buffer.as_mut_ptr().cast(), buffer.len()) };
            if read == 0 { break; }
            if read < 0 { return Err(io::Error::other("Could not read ZIP entry")); }
            bytes += read as i64;
            if bytes > size { return Err(io::Error::other("ZIP entry exceeds declared size")); }
            output.write_all(&buffer[..read as usize])?;
        }
        if bytes != size { return Err(io::Error::other("ZIP entry size mismatch")); }
    }
    Ok(())
}
