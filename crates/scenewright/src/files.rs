//! Reading project files. Natively that is the disk. In a browser there is no disk: the page
//! hands the engine each file's bytes first (`provide`), and reads find them by name.

use std::path::Path;

use anyhow::{Context, Result};

#[cfg(target_arch = "wasm32")]
fn store() -> &'static std::sync::Mutex<std::collections::HashMap<String, std::sync::Arc<Vec<u8>>>> {
    static STORE: std::sync::OnceLock<std::sync::Mutex<std::collections::HashMap<String, std::sync::Arc<Vec<u8>>>>> = std::sync::OnceLock::new();
    STORE.get_or_init(Default::default)
}

/// (Browser) Make a file's bytes available under `name` — the path scripts and graphs use for it.
#[cfg(target_arch = "wasm32")]
pub fn provide(name: &str, bytes: Vec<u8>) {
    store().lock().unwrap().insert(name.to_string(), std::sync::Arc::new(bytes));
}

/// The whole file.
pub fn read(path: &Path) -> Result<Vec<u8>> {
    #[cfg(not(target_arch = "wasm32"))]
    {
        std::fs::read(path).with_context(|| format!("cannot read {}", path.display()))
    }
    #[cfg(target_arch = "wasm32")]
    {
        let name = path.to_string_lossy();
        store().lock().unwrap().get(name.as_ref()).map(|b| b.as_ref().clone()).with_context(|| format!("{name} has not been loaded into the page"))
    }
}

/// When the file last changed (a constant in a browser, where files are fetched once).
pub fn modified(path: &Path) -> Result<std::time::SystemTime> {
    #[cfg(not(target_arch = "wasm32"))]
    {
        std::fs::metadata(path).and_then(|m| m.modified()).with_context(|| format!("cannot read {}", path.display()))
    }
    #[cfg(target_arch = "wasm32")]
    {
        let _ = path;
        Ok(std::time::SystemTime::UNIX_EPOCH)
    }
}
