use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::BTreeMap;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PipelineManifest {
    pub schema_version: u32,
    pub id: String,
    pub version: String,
    pub label: String,
    #[serde(default, deserialize_with = "read_icon")]
    pub icon: Option<String>,
    pub targets: BTreeMap<String, TargetDeclaration>,
    pub stages: Vec<Value>,
    pub outputs: BTreeMap<String, String>,
    pub files: Vec<Asset>,
}

fn read_icon<'de, D: serde::Deserializer<'de>>(deserializer: D) -> Result<Option<String>, D::Error> {
    String::deserialize(deserializer).map(Some)
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TargetDeclaration {
    pub label: String,
    pub schema_id: String,
    pub schema: String,
}

#[derive(Debug, Deserialize)]
pub struct Asset {
    pub path: String,
    pub size: u64,
    pub sha256: String,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PipelineResult {
    pub schema_version: u32,
    pub package_id: String,
    pub package_version: String,
    pub targets: BTreeMap<String, TargetSchema>,
    pub frames: Vec<ResultFrame>,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct TargetSchema {
    pub id: String,
    pub label: Option<String>,
    pub sha256: String,
    pub definition: Value,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ResultFrame {
    pub frame_index: u64,
    pub timestamp_us: u64,
    pub targets: BTreeMap<String, Observation>,
    #[serde(flatten)]
    pub extra: BTreeMap<String, Value>,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct Observation {
    pub status: String,
    pub items: Vec<Value>,
}
