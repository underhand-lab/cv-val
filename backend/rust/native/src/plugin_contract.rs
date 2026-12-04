use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{BTreeMap, BTreeSet};

pub const ABI_VERSION: u32 = 1;
pub const MANIFEST_LIMIT: usize = 256 * 1024;
pub const INPUT_LIMIT: usize = 128 * 1024 * 1024;
pub const OUTPUT_LIMIT: usize = 16 * 1024 * 1024;
pub const PACKAGE_LIMIT: u64 = 512 * 1024 * 1024;

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PluginManifest {
    pub schema_version: u32,
    pub id: String,
    pub name: String,
    pub version: String,
    pub label: String,
    pub abi_version: u32,
    pub module: String,
    #[serde(default)]
    pub requires_labels: BTreeSet<String>,
    pub input: PluginInput,
    pub output: PluginOutput,
    pub limits: PluginLimits,
    pub files: Vec<PluginFile>,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct PluginInput {
    pub schema: String,
    pub targets: BTreeMap<String, Vec<String>>,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct PluginOutput {
    pub schema: String,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PluginLimits {
    pub memory_bytes: u64,
    pub fuel: u64,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct PluginFile {
    pub path: String,
    pub size: u64,
    pub sha256: String,
}

impl PluginManifest {
    pub fn parse(bytes: &[u8]) -> Result<Self, String> {
        if bytes.len() > MANIFEST_LIMIT {
            return Err("Plugin manifest exceeds size limit".into());
        }
        let manifest: Self = serde_json::from_slice(bytes)
            .map_err(|error| format!("Invalid plugin manifest: {error}"))?;
        manifest.validate()?;
        Ok(manifest)
    }

    pub fn validate(&self) -> Result<(), String> {
        if self.schema_version != 1 || self.abi_version != ABI_VERSION {
            return Err("Unsupported plugin schema or ABI version".into());
        }
        if !valid_id(&self.id)
            || self.name != self.id
            || self.version.is_empty()
            || self.version.len() > 64
            || self.label.is_empty()
        {
            return Err("Invalid plugin identity".into());
        }
        if self.module != "plugin.wasm"
            || self.input.schema != "cvval.primary-result.v1"
            || self.output.schema.is_empty()
        {
            return Err("Invalid plugin schema declaration".into());
        }
        if self.limits.memory_bytes == 0
            || self.limits.memory_bytes > 512 * 1024 * 1024
            || self.limits.fuel == 0
            || self.limits.fuel > 50_000_000_000
        {
            return Err("Invalid plugin resource limits".into());
        }
        if self.input.targets.is_empty()
            || self.input.targets.len() != self.requires_labels.len()
            || self
                .input
                .targets
                .keys()
                .any(|id| !self.requires_labels.contains(id))
            || self.input.targets.values().any(|schemas| {
                schemas.is_empty() || {
                    let unique: BTreeSet<_> = schemas.iter().collect();
                    unique.len() != schemas.len() || schemas.iter().any(|schema| schema.is_empty())
                }
            })
        {
            return Err("Plugin target and schema requirements must match".into());
        }
        let mut paths = BTreeSet::new();
        if self.files.is_empty() || self.files.len() > 1024 {
            return Err("Invalid plugin file list".into());
        }
        let mut module_found = false;
        let mut total_size = 0_u64;
        for file in &self.files {
            if !safe_relative_path(&file.path)
                || !paths.insert(&file.path)
                || file.size == 0
                || file.sha256.len() != 64
                || !file
                    .sha256
                    .bytes()
                    .all(|byte| byte.is_ascii_hexdigit() && !byte.is_ascii_uppercase())
            {
                return Err("Invalid plugin file metadata".into());
            }
            total_size = total_size
                .checked_add(file.size)
                .filter(|size| *size <= PACKAGE_LIMIT)
                .ok_or("Plugin package exceeds size limit")?;
            module_found |= file.path == self.module;
        }
        if !module_found {
            return Err("Plugin module is not declared in files".into());
        }
        Ok(())
    }

    pub fn compatible_targets(&self, targets: &BTreeMap<String, String>) -> Result<(), String> {
        for (target, schemas) in &self.input.targets {
            match targets.get(target) {
                Some(actual) if schemas.contains(actual) => {}
                Some(actual) => {
                    return Err(format!(
                    "Plugin target schema mismatch for {target}: expected one of {}, got {actual}",
                    schemas.join(", ")
                ))
                }
                None => return Err(format!("Plugin requires unavailable target: {target}")),
            }
        }
        Ok(())
    }

    pub fn compatible_result(
        &self,
        targets: &BTreeMap<String, crate::contract::TargetSchema>,
    ) -> Result<(), String> {
        let schemas = targets
            .iter()
            .map(|(id, schema)| (id.clone(), schema.id.clone()))
            .collect();
        self.compatible_targets(&schemas)
    }
}

pub fn validate_plugin_output(bytes: &[u8]) -> Result<Value, String> {
    if bytes.len() > OUTPUT_LIMIT {
        return Err("Plugin output exceeds size limit".into());
    }
    let value: Value = serde_json::from_slice(bytes)
        .map_err(|error| format!("Invalid plugin JSON output: {error}"))?;
    if !value.is_object() {
        return Err("Plugin output must be a JSON object".into());
    }
    Ok(value)
}

pub fn encode_plugin_input<T: Serialize>(input: &T) -> Result<Vec<u8>, String> {
    let bytes = serde_json::to_vec(input).map_err(|error| error.to_string())?;
    if bytes.len() > INPUT_LIMIT {
        return Err("Plugin input exceeds size limit".into());
    }
    Ok(bytes)
}

fn valid_id(value: &str) -> bool {
    !value.is_empty()
        && value.len() <= 128
        && (value.as_bytes()[0].is_ascii_lowercase() || value.as_bytes()[0].is_ascii_digit())
        && value.bytes().all(|byte| {
            byte.is_ascii_lowercase() || byte.is_ascii_digit() || byte == b'-' || byte == b'_'
        })
}

fn safe_relative_path(value: &str) -> bool {
    !value.is_empty()
        && !value.starts_with('/')
        && !value.contains('\\')
        && value
            .split('/')
            .all(|part| !part.is_empty() && part != "." && part != ".." && !part.contains(':'))
}
