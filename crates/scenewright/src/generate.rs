//! Files made by outside programs (generative models, services, any tool), kept under a hash of
//! the request so that a project which uses them stays reproducible.
//!
//! A project declares its providers in `scenewright.json`:
//!
//! ```json
//! { "providers": { "paint": { "command": ["python3", "tools/paint.py"], "extension": "png" } } }
//! ```
//!
//! `resolve` returns the stored file for a request, running the provider's command only the
//! first time: `command… <request.json> <output path>`, in the project folder.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use anyhow::{bail, Context, Result};

#[derive(serde::Deserialize)]
struct Provider {
    command: Vec<String>,
    #[serde(default)]
    extension: Option<String>,
}

#[derive(serde::Deserialize, Default)]
struct Project {
    #[serde(default)]
    providers: BTreeMap<String, Provider>,
}

/// A 128-bit content hash as hex (two FNV-1a passes with different seeds; not cryptographic).
pub fn content_hash(bytes: &[u8]) -> String {
    let pass = |seed: u64| bytes.iter().fold(seed, |h, b| (h ^ *b as u64).wrapping_mul(0x0000_0100_0000_01b3));
    format!("{:016x}{:016x}", pass(0xcbf2_9ce4_8422_2325), pass(0x8422_2325_cbf2_9ce4))
}

/// The folder holding `scenewright.json` at or above `dir`, with its settings.
fn project(dir: &Path) -> Result<Option<(PathBuf, Project)>> {
    for d in dir.ancestors() {
        let file = d.join("scenewright.json");
        if file.exists() {
            let text = std::fs::read_to_string(&file).with_context(|| format!("cannot read {}", file.display()))?;
            let p: Project = serde_json::from_str(&text).with_context(|| format!("{} is not valid", file.display()))?;
            return Ok(Some((d.to_path_buf(), p)));
        }
    }
    Ok(None)
}

/// The stored file for `request` (JSON text) to `provider`, made now if it does not exist yet.
pub fn resolve(script_dir: &Path, provider: &str, request: &str) -> Result<PathBuf> {
    if !provider.chars().all(|c| c.is_alphanumeric() || c == '_' || c == '-') || provider.is_empty() {
        bail!("provider names are letters, digits, - and _ (got {provider:?})");
    }
    // Key order in the script must not matter: serde_json keeps object keys sorted.
    let value: serde_json::Value = serde_json::from_str(request).context("the request is not valid JSON")?;
    let canonical = serde_json::to_string(&value)?;
    let hash = content_hash(format!("{provider}\n{canonical}").as_bytes());
    let found = project(script_dir)?;
    let home = found.as_ref().map(|f| f.0.clone()).unwrap_or_else(|| script_dir.to_path_buf());
    let store = home.join(".scenewright/generated").join(provider);
    // Already made (by this machine or checked in with the project)?
    if let Ok(entries) = std::fs::read_dir(&store) {
        for e in entries.flatten() {
            let name = e.file_name().to_string_lossy().into_owned();
            if name.starts_with(&hash) && !name.ends_with(".json") && !name.ends_with(".part") {
                return Ok(e.path());
            }
        }
    }
    if std::env::var_os("SW_OFFLINE").is_some() {
        bail!("this request to {provider:?} is not stored in {} and SW_OFFLINE is set, so nothing may be generated", store.display());
    }
    let Some((_, settings)) = found else {
        bail!("no scenewright.json found at or above {}: declare the provider there, e.g. {{ \"providers\": {{ \"{provider}\": {{ \"command\": [\"python3\", \"tools/{provider}.py\"], \"extension\": \"png\" }} }} }}", script_dir.display());
    };
    let Some(p) = settings.providers.get(provider) else {
        let known: Vec<&str> = settings.providers.keys().map(String::as_str).collect();
        bail!("scenewright.json declares no provider {provider:?} (it has: {})", if known.is_empty() { "none".to_string() } else { known.join(", ") });
    };
    if p.command.is_empty() {
        bail!("provider {provider:?} has an empty command");
    }
    std::fs::create_dir_all(&store)?;
    let request_file = store.join(format!("{hash}.json"));
    std::fs::write(&request_file, serde_json::to_string_pretty(&value)?)?;
    let ext = p.extension.clone().unwrap_or_else(|| "png".into());
    let part = store.join(format!("{hash}.part.{ext}"));
    let out = std::process::Command::new(&p.command[0])
        .args(&p.command[1..])
        .arg(&request_file)
        .arg(&part)
        .current_dir(&home)
        .output()
        .with_context(|| format!("cannot run provider {provider:?} ({})", p.command.join(" ")))?;
    if !out.status.success() || !part.exists() {
        let _ = std::fs::remove_file(&part);
        let err = String::from_utf8_lossy(&out.stderr);
        let tail: Vec<&str> = err.lines().rev().take(6).collect::<Vec<_>>().into_iter().rev().collect();
        bail!("provider {provider:?} did not produce a file ({}): {}", out.status, tail.join(" | "));
    }
    let done = store.join(format!("{hash}.{ext}"));
    std::fs::rename(&part, &done)?;
    Ok(done)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_request_is_made_once_and_found_again_whatever_its_key_order() {
        let dir = std::env::temp_dir().join(format!("sw-generate-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(dir.join("films")).unwrap();
        // A provider that writes the request back out and counts how often it ran.
        std::fs::write(dir.join("scenewright.json"), r#"{ "providers": { "echo": { "command": ["sh", "-c", "cat \"$0\" > \"$1\"; echo run >> runs.txt"], "extension": "txt" } } }"#).unwrap();
        let a = resolve(&dir.join("films"), "echo", r#"{ "prompt": "a red door", "seed": 4 }"#).unwrap();
        let b = resolve(&dir.join("films"), "echo", r#"{ "seed": 4, "prompt": "a red door" }"#).unwrap();
        let c = resolve(&dir.join("films"), "echo", r#"{ "seed": 5, "prompt": "a red door" }"#).unwrap();
        assert_eq!(a, b, "the same request in another key order is the same file");
        assert_ne!(a, c);
        assert!(std::fs::read_to_string(&a).unwrap().contains("a red door"));
        assert_eq!(std::fs::read_to_string(dir.join("runs.txt")).unwrap().lines().count(), 2, "the provider ran once per distinct request");
        assert!(resolve(&dir.join("films"), "nobody", "{}").unwrap_err().to_string().contains("declares no provider"));
        let _ = std::fs::remove_dir_all(&dir);
    }
}
