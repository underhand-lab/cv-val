use wasmparser::{Parser, Payload};

pub fn memory_limit(bytes: &[u8]) -> Result<u64, String> {
    let mut result = None;
    for payload in Parser::new(0).parse_all(bytes) {
        match payload.map_err(|e| e.to_string())? {
            Payload::StartSection { .. } => {
                return Err("Wasm start functions are not allowed".into())
            }
            Payload::MemorySection(section) => {
                for entry in section {
                    let memory = entry.map_err(|e| e.to_string())?;
                    let maximum = memory
                        .maximum
                        .filter(|max| *max <= 8192 && memory.initial <= *max)
                        .ok_or("Invalid Wasm memory limits")?;
                    if memory.memory64 || memory.shared || result.replace(maximum).is_some() {
                        return Err("Invalid Wasm memory limits".into());
                    }
                }
            }
            _ => {}
        }
    }
    result.ok_or("Wasm must define exactly one memory".into())
}
