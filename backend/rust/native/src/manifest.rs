use crate::contract::PipelineManifest;
use crate::stages::validate_stages;
use std::collections::HashSet;

fn namespaced(value: &str) -> bool {
    let parts: Vec<_> = value.split('.').collect();
    parts.len() >= 2
        && parts.iter().all(|part| {
            let mut chars = part.bytes();
            chars.next().is_some_and(|first| first.is_ascii_lowercase())
                && chars
                    .all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit() || byte == b'-')
        })
}

fn slug(value: &str) -> bool {
    !value.is_empty()
        && value.len() <= 64
        && value.as_bytes()[0].is_ascii_lowercase()
        && value.split('-').all(|part| {
            !part.is_empty()
                && part
                    .bytes()
                    .all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit())
        })
}

fn version(value: &str) -> bool {
    value.len() <= 40
        && value.split('.').count() == 3
        && value.split('.').all(|part| {
            !part.is_empty()
                && (part == "0" || !part.starts_with('0'))
                && part.bytes().all(|byte| byte.is_ascii_digit())
        })
}

fn schema_id(target: &str, value: &str) -> bool {
    let Some(suffix) = value.rsplit('.').next() else {
        return false;
    };
    value.len() <= 120
        && namespaced(value)
        && value.starts_with(&format!("{target}."))
        && suffix.strip_prefix('v').is_some_and(|number| {
            !number.is_empty()
                && !number.starts_with('0')
                && number.bytes().all(|byte| byte.is_ascii_digit())
        })
}

pub fn validate_manifest(manifest: &PipelineManifest) -> Result<(), String> {
    if manifest.schema_version != 3
        || !slug(&manifest.id)
        || !version(&manifest.version)
        || manifest.label.trim().is_empty()
        || manifest.label.len() > 120
    {
        return Err("Invalid pipeline manifest".into());
    }
    if manifest.icon.as_ref().is_some_and(|icon| {
        !icon.ends_with(".svg")
            || !manifest.files.iter().any(|file| {
                file.path == *icon && (1..=65_536).contains(&file.size)
            })
    }) {
        return Err("Missing or invalid pipeline icon".into());
    }
    validate_stages(manifest)?;
    let files: HashSet<_> = manifest
        .files
        .iter()
        .map(|file| file.path.as_str())
        .collect();
    for (id, target) in &manifest.targets {
        if id.len() > 96
            || (!["pose", "ball", "bat"].contains(&id.as_str()) && !namespaced(id))
            || target.label.trim().is_empty()
            || target.label.len() > 120
            || !schema_id(id, &target.schema_id)
        {
            return Err(format!("Invalid pipeline target: {id}"));
        }
        if !target.schema.ends_with(".json") || !files.contains(target.schema.as_str()) {
            return Err(format!("Missing target schema: {id}"));
        }
    }
    Ok(())
}
