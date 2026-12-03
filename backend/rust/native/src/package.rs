use crate::assets::verify_assets;
use crate::contract::PipelineManifest;
use crate::manifest::validate_manifest;
use crate::schema::target_schemas;
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::collections::BTreeMap;
use std::fs;
use std::io;
use std::path::Path;

pub struct VerifiedPackage {
    pub manifest: PipelineManifest,
    pub schemas: BTreeMap<String, (String, Value)>,
    pub fingerprint: [u8; 32],
}

/// Validates a package directory before it is used by an execution backend.
pub fn open_package(
    root: &Path,
    existing_hashes: &BTreeMap<String, String>,
) -> io::Result<VerifiedPackage> {
    let path = root.join("manifest.json");
    let metadata = fs::symlink_metadata(&path)?;
    if !metadata.is_file() || metadata.file_type().is_symlink() || metadata.len() > 256 * 1024 {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "Invalid package manifest file",
        ));
    }
    let bytes = fs::read(path)?;
    if bytes.len() > 256 * 1024 {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "Oversized package manifest",
        ));
    }
    open_package_bytes(root, &bytes, existing_hashes)
}

pub fn open_package_bytes(
    root: &Path,
    bytes: &[u8],
    existing_hashes: &BTreeMap<String, String>,
) -> io::Result<VerifiedPackage> {
    if bytes.len() > 256 * 1024 {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "Oversized package manifest",
        ));
    }
    let manifest: PipelineManifest = serde_json::from_slice(bytes)
        .map_err(|error| io::Error::new(io::ErrorKind::InvalidData, error))?;
    validate_manifest(&manifest)
        .map_err(|error| io::Error::new(io::ErrorKind::InvalidData, error))?;
    verify_assets(root, &manifest)?;
    crate::pose_package::validate_pose_packages(root, &manifest)?;
    let schemas = target_schemas(root, &manifest, existing_hashes)
        .map_err(|error| io::Error::new(io::ErrorKind::InvalidData, error))?;
    Ok(VerifiedPackage {
        manifest,
        schemas,
        fingerprint: Sha256::digest(bytes).into(),
    })
}
