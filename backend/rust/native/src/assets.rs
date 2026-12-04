use crate::contract::{Asset, PipelineManifest};
use sha2::{Digest, Sha256};
use std::collections::HashSet;
use std::fs::{self, File};
use std::io::{self, Read};
use std::path::{Path, PathBuf};

const PACKAGE_LIMIT: u64 = 512 * 1024 * 1024;

fn invalid(message: impl Into<String>) -> io::Error {
    io::Error::new(io::ErrorKind::InvalidData, message.into())
}

fn valid_component(component: &str) -> bool {
    let bytes = component.as_bytes();
    if bytes.is_empty()
        || !bytes[0].is_ascii_lowercase() && !bytes[0].is_ascii_digit()
        || component.ends_with('.')
    {
        return false;
    }
    if !bytes
        .iter()
        .all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit() || b"._-".contains(byte))
    {
        return false;
    }
    let stem = component.split('.').next().unwrap_or_default();
    if matches!(stem, "con" | "prn" | "aux" | "nul") {
        return false;
    }
    let reserved = stem
        .strip_prefix("com")
        .or_else(|| stem.strip_prefix("lpt"));
    !reserved
        .is_some_and(|digit| matches!(digit, "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9"))
}

fn asset_path(root: &Path, name: &str) -> io::Result<PathBuf> {
    if name.len() > 240 || !name.starts_with("assets/") || !name.split('/').all(valid_component) {
        return Err(invalid(format!("Invalid asset path: {name}")));
    }
    let mut path = root.to_path_buf();
    for component in name.split('/') {
        path.push(component);
        if fs::symlink_metadata(&path)?.file_type().is_symlink() {
            return Err(invalid(format!("Symbolic link in asset path: {name}")));
        }
    }
    Ok(path)
}

/// Reads and hashes the exact bytes the caller will use, with a bounded allocation.
pub fn read_verified_asset(root: &Path, asset: &Asset) -> io::Result<Vec<u8>> {
    if asset.size == 0 || asset.size > PACKAGE_LIMIT {
        return Err(invalid(format!("Invalid asset size: {}", asset.path)));
    }
    let file = File::open(asset_path(root, &asset.path)?)?;
    if !file.metadata()?.is_file() {
        return Err(invalid(format!("Asset is not a file: {}", asset.path)));
    }
    let mut bytes = Vec::new();
    file.take(asset.size + 1).read_to_end(&mut bytes)?;
    if bytes.len() as u64 != asset.size || format!("{:x}", Sha256::digest(&bytes)) != asset.sha256 {
        return Err(invalid(format!(
            "Asset size or SHA-256 mismatch: {}",
            asset.path
        )));
    }
    Ok(bytes)
}

pub fn read_model(root: &Path, manifest: &PipelineManifest, paths: &[&str]) -> io::Result<Vec<u8>> {
    if paths.is_empty() {
        return Err(invalid("Missing ONNX model"));
    }
    let mut model = Vec::new();
    let mut size = 0_u64;
    for path in paths {
        let asset = manifest
            .files
            .iter()
            .find(|asset| asset.path == *path)
            .ok_or_else(|| invalid(format!("Missing model asset: {path}")))?;
        size = size
            .checked_add(asset.size)
            .filter(|size| *size <= PACKAGE_LIMIT)
            .ok_or_else(|| invalid("ONNX model is too large"))?;
        model.extend_from_slice(&read_verified_asset(root, asset)?);
    }
    Ok(model)
}

pub fn verify_assets(root: &Path, manifest: &PipelineManifest) -> io::Result<()> {
    if manifest.schema_version != 3 || manifest.files.is_empty() || manifest.files.len() >= 1024 {
        return Err(invalid("Invalid pipeline asset list"));
    }
    let mut paths = HashSet::new();
    let mut total = 0_u64;
    for asset in &manifest.files {
        if !paths.insert(asset.path.as_str())
            || asset.size == 0
            || asset.sha256.len() != 64
            || !asset
                .sha256
                .bytes()
                .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte))
        {
            return Err(invalid(format!(
                "Invalid asset declaration: {}",
                asset.path
            )));
        }
        total = total
            .checked_add(asset.size)
            .ok_or_else(|| invalid("Package size overflow"))?;
        if total > PACKAGE_LIMIT {
            return Err(invalid("Pipeline package is too large"));
        }
        let path = asset_path(root, &asset.path)?;
        let mut file = File::open(path)?;
        if !file.metadata()?.is_file() {
            return Err(invalid(format!("Asset is not a file: {}", asset.path)));
        }
        let mut digest = Sha256::new();
        let mut size = 0_u64;
        let mut buffer = [0_u8; 64 * 1024];
        loop {
            let read = file.read(&mut buffer)?;
            if read == 0 {
                break;
            }
            size += read as u64;
            if size > asset.size {
                return Err(invalid(format!("Asset size mismatch: {}", asset.path)));
            }
            digest.update(&buffer[..read]);
        }
        if size != asset.size || format!("{:x}", digest.finalize()) != asset.sha256 {
            return Err(invalid(format!(
                "Asset size or SHA-256 mismatch: {}",
                asset.path
            )));
        }
    }
    Ok(())
}
