use crate::{
    onnx_pipeline::OnnxPipeline,
    package::{open_package, open_package_bytes},
    wasm_pipeline::WasmPipeline,
};
use std::{
    collections::BTreeMap,
    path::{Path, PathBuf},
};

struct Entry {
    root: PathBuf,
    fingerprint: [u8; 32],
    pipeline: Pipeline,
}

pub enum Pipeline {
    Onnx(OnnxPipeline),
    Wasm(WasmPipeline),
    Generic(crate::generic_pipeline::GenericPipeline),
}

impl Pipeline {
    /// Whether the loaded devices still fit the number of frames about to be analyzed.
    fn suits(&self) -> bool {
        match self {
            Self::Generic(pipeline) => pipeline.suits(),
            Self::Wasm(pipeline) => pipeline.suits(),
            Self::Onnx(_) => true,
        }
    }

    fn reset(&mut self) -> Result<(), String> {
        match self {
            Self::Onnx(pipeline) => pipeline.reset_mapper(),
            Self::Wasm(pipeline) => pipeline.reset(),
            Self::Generic(pipeline) => pipeline.reset(),
        }
    }

    pub fn analyze_cache(
        &mut self,
        cache: &mut dyn crate::frame_cache::FrameSource,
        end: &Path,
        cancelled: &std::sync::atomic::AtomicBool,
        width: u32,
        height: u32,
        progress: impl FnMut(u64),
    ) -> Result<crate::contract::PipelineResult, String> {
        match self {
            Self::Onnx(pipeline) => {
                pipeline.analyze_cache(cache, end, cancelled, width, height, progress)
            }
            Self::Wasm(pipeline) => {
                pipeline.analyze_cache(cache, end, cancelled, width, height, progress)
            }
            Self::Generic(pipeline) => {
                pipeline.analyze_cache(cache, end, cancelled, width, height, progress)
            }
        }
    }
}

/// Holds at most one CPU session. The size limit applies to declared package bytes,
/// not the runtime's internal allocations.
pub struct SessionCache {
    entry: Option<Entry>,
    max_package_bytes: u64,
}

impl SessionCache {
    pub fn new(max_package_bytes: u64) -> Self {
        Self {
            entry: None,
            max_package_bytes,
        }
    }

    pub fn clear(&mut self) {
        self.entry = None;
    }

    pub fn acquire(&mut self, root: &Path) -> Result<(&mut Pipeline, bool), String> {
        self.acquire_with_manifest(root, None)
    }

    pub fn acquire_with_manifest(
        &mut self,
        root: &Path,
        manifest: Option<&[u8]>,
    ) -> Result<(&mut Pipeline, bool), String> {
        let verified = match manifest {
            Some(bytes) => open_package_bytes(root, bytes, &BTreeMap::new()),
            None => open_package(root, &BTreeMap::new()),
        };
        let package = match verified {
            Ok(package) => package,
            Err(error) => {
                self.clear();
                return Err(error.to_string());
            }
        };
        let size = package
            .manifest
            .files
            .iter()
            .try_fold(0_u64, |total, asset| total.checked_add(asset.size))
            .ok_or("Package size overflow")?;
        if size > self.max_package_bytes {
            self.clear();
            return Err("Package exceeds session cache limit".into());
        }
        let canonical = match root.canonicalize() {
            Ok(path) => path,
            Err(error) => {
                self.clear();
                return Err(error.to_string());
            }
        };
        let reuse = self.entry.as_ref().is_some_and(|entry| {
            entry.root == canonical
                && entry.fingerprint == package.fingerprint
                && entry.pipeline.suits()
        });
        if reuse {
            if let Err(error) = self.entry.as_mut().unwrap().pipeline.reset() {
                self.clear();
                return Err(error);
            }
        } else {
            self.clear();
            let fingerprint = package.fingerprint;
            let stages = &package.manifest.stages;
            let single = package.manifest.targets.len() == 1;
            let wasm = single && stages.len() == 1 && stages[0]["type"] == "wasm-backend";
            let pipeline = if wasm {
                Pipeline::Wasm(WasmPipeline::open(root, package)?)
            } else {
                Pipeline::Generic(crate::generic_pipeline::GenericPipeline::open(
                    root, package,
                )?)
            };
            self.entry = Some(Entry {
                root: canonical,
                fingerprint,
                pipeline,
            });
        }
        Ok((&mut self.entry.as_mut().unwrap().pipeline, reuse))
    }
}
