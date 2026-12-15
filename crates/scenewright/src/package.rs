//! Packages: folders of reusable script code with a manifest, documentation and golden-frame tests.
//!
//! A package is `packages/<name>/` holding `sw-package.json`. Any script in the folder that
//! contains `packages/` — or anywhere below it — imports it by name: `import { drape } from "cloth"`.
//!
//! ```json
//! { "name": "cloth", "version": "0.1.0", "description": "Cloth that drapes and blows.",
//!   "main": "index.ts",
//!   "tests": [{ "name": "drape", "script": "tests/drape.ts", "at": [0, 1, 2.5] }] }
//! ```
//!
//! Each test renders its script at the listed times and compares the pictures with those stored
//! in `golden/`: a package that worked yesterday is known to work today.

use std::path::{Component, Path, PathBuf};

use anyhow::{Context, Result};
use serde::Deserialize;

pub const MANIFEST: &str = "sw-package.json";

#[derive(Deserialize, Clone, Debug)]
pub struct Manifest {
    pub name: String,
    #[serde(default)]
    pub version: Option<String>,
    #[serde(default)]
    pub description: Option<String>,
    /// The file `import … from "<name>"` loads. Default "index.ts".
    #[serde(default)]
    pub main: Option<String>,
    #[serde(default)]
    pub tests: Vec<Test>,
}

#[derive(Deserialize, Clone, Debug)]
pub struct Test {
    pub name: String,
    /// The script to render, relative to the package folder.
    pub script: String,
    /// Times in seconds to compare.
    pub at: Vec<f64>,
    /// Largest mean difference allowed, as a share of full brightness. Default 0.004 (one 8-bit level).
    #[serde(default)]
    pub tolerance: Option<f64>,
    /// Preview scale the pictures are rendered and stored at. Default 0.5.
    #[serde(default)]
    pub scale: Option<f64>,
    /// Sample limit for multi-sample kernels (path tracing), to keep tests quick.
    #[serde(default)]
    pub samples: Option<u32>,
}

pub fn read_manifest(dir: &Path) -> Result<Manifest> {
    let file = dir.join(MANIFEST);
    let text = std::fs::read_to_string(&file).with_context(|| format!("cannot read {}", file.display()))?;
    serde_json::from_str(&text).with_context(|| format!("{} is not a valid package manifest", file.display()))
}

/// Every package a script in `dir` can import: (name, folder), nearest `packages/` first.
pub fn visible_from(dir: &Path) -> Vec<(String, PathBuf)> {
    let mut out: Vec<(String, PathBuf)> = Vec::new();
    for d in dir.ancestors() {
        let Ok(entries) = std::fs::read_dir(d.join("packages")) else { continue };
        let mut found: Vec<PathBuf> = entries.flatten().map(|e| e.path()).filter(|p| p.join(MANIFEST).exists()).collect();
        found.sort();
        for p in found {
            let name = p.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
            if !out.iter().any(|o| o.0 == name) {
                out.push((name, p));
            }
        }
    }
    out
}

/// The file an import of `name` ("cloth" or "cloth/extra") from a script in `dir` refers to.
pub fn resolve(dir: &Path, name: &str) -> Option<PathBuf> {
    let (package, rest) = name.split_once('/').map(|(a, b)| (a, Some(b))).unwrap_or((name, None));
    let (_, folder) = visible_from(dir).into_iter().find(|p| p.0 == package)?;
    let file = match rest {
        Some(sub) => {
            let p = folder.join(sub);
            if p.extension().is_none() {
                p.with_extension("ts")
            } else {
                p
            }
        }
        None => folder.join(read_manifest(&folder).ok().and_then(|m| m.main).unwrap_or_else(|| "index.ts".into())),
    };
    file.exists().then_some(file)
}

/// `file` as a path relative to `root` (both absolute), with ".." where it leaves it.
pub fn relative_to(root: &Path, file: &Path) -> PathBuf {
    let a: Vec<Component> = root.components().collect();
    let b: Vec<Component> = file.components().collect();
    let common = a.iter().zip(&b).take_while(|(x, y)| x == y).count();
    let mut out = PathBuf::new();
    for _ in common..a.len() {
        out.push("..");
    }
    for c in &b[common..] {
        out.push(c);
    }
    out
}

/// One documented export of a TypeScript module.
pub struct Export {
    pub name: String,
    /// "function", "interface", "class", "type" or "const".
    pub kind: &'static str,
    /// The declaration up to its body, on one or more lines.
    pub signature: String,
    /// The doc comment's text, without the comment marks.
    pub doc: String,
    /// Interface fields or public class method signatures, with their comments.
    pub body: Option<String>,
}

/// The exported functions, classes, interfaces, types and constants of a TypeScript source, with the doc
/// comment that precedes each. A reader for humans and models, not a parser: it follows the
/// engine library's style (declarations start at the beginning of a line).
pub fn exports(source: &str) -> Vec<Export> {
    let mut out = Vec::new();
    let lines: Vec<&str> = source.lines().collect();
    let mut i = 0;
    while i < lines.len() {
        let line = lines[i];
        let Some(rest) = line.strip_prefix("export ") else {
            i += 1;
            continue;
        };
        let (kind, after): (&'static str, &str) = if let Some(r) = rest.strip_prefix("function ") {
            ("function", r)
        } else if let Some(r) = rest.strip_prefix("interface ") {
            ("interface", r)
        } else if let Some(r) = rest.strip_prefix("class ") {
            ("class", r)
        } else if let Some(r) = rest.strip_prefix("type ") {
            ("type", r)
        } else if let Some(r) = rest.strip_prefix("const ") {
            ("const", r)
        } else {
            i += 1;
            continue;
        };
        let name: String = after.chars().take_while(|c| c.is_alphanumeric() || *c == '_').collect();
        if name.is_empty() {
            // A re-export such as `export type { T } from "..."`, with no local body.
            i += 1;
            continue;
        }
        // The doc comment directly above.
        let mut doc = String::new();
        if i > 0 && lines[i - 1].trim_end().ends_with("*/") {
            let mut start = i - 1;
            while start > 0 && !lines[start].trim_start().starts_with("/**") {
                start -= 1;
            }
            for l in &lines[start..i] {
                let t = l.trim().trim_start_matches("/**").trim_end_matches("*/").trim_start_matches('*');
                let t = t.strip_prefix(' ').unwrap_or(t);
                doc.push_str(t.trim_end());
                doc.push('\n');
            }
        }
        // The declaration: up to the line that opens the body (functions), or the whole block (interfaces).
        let mut signature = String::new();
        let mut body = None;
        let mut j = i;
        match kind {
            "function" => {
                // Ends at the first line whose last character opens the body.
                loop {
                    let l = lines[j];
                    signature.push_str(l.strip_prefix("export ").unwrap_or(l));
                    if l.trim_end().ends_with('{') || j + 1 >= lines.len() {
                        break;
                    }
                    signature.push('\n');
                    j += 1;
                }
                signature = signature.trim_end().trim_end_matches('{').trim_end().to_string();
            }
            "class" => {
                // Library style: one-line method declarations indented two spaces.
                // Keep inline object types and defaults in the argument list.
                signature = rest.trim_end().trim_end_matches('{').trim_end().to_string();
                let mut text = String::new();
                let mut comment = String::new();
                while j + 1 < lines.len() && !line.trim_end().ends_with('}') {
                    j += 1;
                    let l = lines[j];
                    if l == "}" {
                        break;
                    }
                    if l.starts_with("  /**") || l.starts_with("   *") {
                        comment.push_str(l);
                        comment.push('\n');
                        continue;
                    }
                    let Some(member) = l.strip_prefix("  ").filter(|s| !s.starts_with(' ')) else {
                        continue;
                    };
                    if !member.starts_with("private ") && !member.starts_with("protected ") && !member.starts_with("constructor(") {
                        if let Some(start) = member.find('(') {
                            let mut depth = 0;
                            for (offset, c) in member.char_indices().filter(|(n, _)| *n >= start) {
                                match c {
                                    '(' => depth += 1,
                                    ')' => depth -= 1,
                                    '{' if depth == 0 => {
                                        text.push_str(&comment);
                                        text.push_str("  ");
                                        text.push_str(member[..offset].trim_end());
                                        text.push_str(";\n");
                                        break;
                                    }
                                    _ => {}
                                }
                            }
                        }
                    }
                    comment.clear();
                }
                body = Some(text);
            }
            "interface" => {
                signature = rest.trim_end().trim_end_matches('{').trim_end().to_string();
                let mut text = String::new();
                while j + 1 < lines.len() && !line.trim_end().ends_with('}') {
                    j += 1;
                    if lines[j].starts_with('}') {
                        break;
                    }
                    text.push_str(lines[j]);
                    text.push('\n');
                }
                body = Some(text);
            }
            _ => {
                loop {
                    let l = lines[j];
                    signature.push_str(l.strip_prefix("export ").unwrap_or(l));
                    if l.trim_end().ends_with(';') || j + 1 >= lines.len() || (kind == "const" && j > i + 3) {
                        break;
                    }
                    signature.push('\n');
                    j += 1;
                }
                if kind == "const" {
                    // A constant's value can be pages of WGSL: keep its first line.
                    signature = signature.lines().next().unwrap_or("").to_string();
                }
            }
        }
        out.push(Export { name, kind, signature, doc: doc.trim().to_string(), body });
        i = j + 1;
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn exports_are_read_with_their_comments() {
        let src = "/**\n * Draw a thing.\n *   thing(1)\n */\nexport function thing(size: number, options: { id?: string } = {}): Tex {\n  return 1;\n}\n\nexport interface Opts {\n  /** How big. */\n  size?: number;\n}\nfunction hidden() {}\nexport type Name = \"a\" | \"b\";\n";
        let e = exports(src);
        assert_eq!(e.iter().map(|x| x.name.as_str()).collect::<Vec<_>>(), ["thing", "Opts", "Name"]);
        assert_eq!(e[0].signature, "function thing(size: number, options: { id?: string } = {}): Tex");
        assert_eq!(e[0].doc, "Draw a thing.\n  thing(1)");
        assert!(e[1].body.as_deref().unwrap().contains("size?: number;"));
    }

    #[test]
    fn class_docs_show_the_public_api_without_implementation_details() {
        let src = r#"export type { A } from "./a";
/** Make a frame. */
export class Frame {
  private config = 1;
  private read() { return this.config; }
  /** Project this point. */
  project(v: { x: number }, options = {}): number {
    return v.x;
  }
  get depth(): number { return this.read(); }
}
export const next = 1;
"#;
        let e = exports(src);
        assert_eq!(e.len(), 2);
        assert_eq!(e[0].signature, "class Frame");
        assert_eq!(e[0].body.as_deref(), Some("  /** Project this point. */\n  project(v: { x: number }, options = {}): number;\n  get depth(): number;\n"));
        assert_eq!(e[1].name, "next");
    }

    #[test]
    fn relative_paths_climb_out_and_back() {
        assert_eq!(relative_to(Path::new("/a/b/films"), Path::new("/a/packages/cloth/index.ts")), PathBuf::from("../../packages/cloth/index.ts"));
        assert_eq!(relative_to(Path::new("/a/b"), Path::new("/a/b/c.ts")), PathBuf::from("c.ts"));
    }
}
