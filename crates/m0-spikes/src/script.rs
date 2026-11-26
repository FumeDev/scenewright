//! Authoring scripts: TypeScript → (types stripped) → sandboxed QuickJS → a plain-data graph.
//!
//! The script runs once per edit, never per frame. It has no I/O, a seeded `Math.random`, and a
//! frozen clock, so the same source always yields the same graph. Every node records the source
//! line that created it (provenance), mapped back through the source map to the `.ts` file.

use std::cell::RefCell;
use std::path::Path;
use std::rc::Rc;
use std::time::Instant;

use anyhow::{anyhow, Context as _, Result};
use oxc::allocator::Allocator;
use oxc::codegen::{Codegen, CodegenOptions};
use oxc::parser::Parser;
use oxc::semantic::SemanticBuilder;
use oxc::span::SourceType;
use oxc::transformer::{TransformOptions, Transformer};
use rquickjs::loader::{BuiltinLoader, BuiltinResolver};
use rquickjs::{CatchResultExt, Context, Function, Module, Runtime};

use crate::text::{Fonts, Text};

/// The `scenewright` module as scripts see it. In the real engine most of this is the standard
/// library, itself written in TypeScript; here it is the minimum to prove the path.
const PRELUDE: &str = r#"
const site = () => {
  const lines = (new Error().stack || "").split("\n");
  for (const l of lines) {
    const m = l.match(/\(?([^\s()]+):(\d+):(\d+)\)?\s*$/);
    if (m && m[1] !== "scenewright") return { file: m[1], line: +m[2], col: +m[3] };
  }
  return null;
};
export const key = (...keys) => ({ keys: keys.map(([t, v, ease]) => [t, v, ease ?? "linear"]) });
export const kernel = (src, params = {}) => ({ type: "kernel", src, params, site: site() });
export const text = (str, o = {}) => ({
  type: "text", text: str, size: o.size ?? 48, weight: o.weight ?? 400, at: o.at ?? [0, 0],
  color: o.color ?? [1, 1, 1, 1], opacity: o.opacity ?? 1, y: o.y ?? 0, site: site(),
});
export const measure = (str, o = {}) => {
  const [width, height] = globalThis.__sw_measure(str, o.size ?? 48, o.weight ?? 400);
  return { width, height };
};
export const video = (opts, layers) => ({ ...opts, layers });

// Determinism: seeded randomness, frozen clock.
let s = 0x9e3779b9;
Math.random = () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) / 4294967296; };
Date.now = () => 0;
"#;

#[derive(Debug, Default, Clone, Copy)]
pub struct ScriptTimings {
    pub strip_ms: f64,
    pub runtime_ms: f64,
    pub eval_ms: f64,
}

pub struct ScriptOutput {
    /// The graph as plain JSON.
    pub graph: serde_json::Value,
    pub timings: ScriptTimings,
    /// Maps a (1-based line, 1-based column) in the generated JS back to the .ts source line.
    js_to_ts: Vec<(u32, u32, u32)>,
}

impl ScriptOutput {
    /// Translate a JS position recorded by the prelude into a 1-based line in the TypeScript file.
    pub fn ts_line(&self, js_line: u32, js_col: u32) -> Option<u32> {
        // Tokens are sorted by (dst_line, dst_col); take the last one at or before the position.
        let (l, c) = (js_line.saturating_sub(1), js_col.saturating_sub(1));
        self.js_to_ts
            .iter()
            .take_while(|(dl, dc, _)| (*dl, *dc) <= (l, c))
            .last()
            .map(|(_, _, src_line)| src_line + 1)
    }
}

/// Strip TypeScript types. Returns JS plus (dst_line, dst_col, src_line) tokens, all 0-based.
pub fn strip_types(path: &Path, source: &str) -> Result<(String, Vec<(u32, u32, u32)>)> {
    let allocator = Allocator::default();
    let source_type = SourceType::from_path(path).map_err(|e| anyhow!("{e:?}"))?;
    let parsed = Parser::new(&allocator, source, source_type).parse();
    if let Some(err) = parsed.errors.first() {
        return Err(anyhow!("{:?}", err.clone().with_source_code(source.to_string())));
    }
    let mut program = parsed.program;
    let scoping = SemanticBuilder::new().build(&program).semantic.into_scoping();
    let options = TransformOptions::default();
    let ret = Transformer::new(&allocator, path, &options).build_with_scoping(scoping, &mut program);
    if let Some(err) = ret.errors.first() {
        return Err(anyhow!("{:?}", err.clone().with_source_code(source.to_string())));
    }
    let out = Codegen::new()
        .with_options(CodegenOptions { source_map_path: Some(path.to_path_buf()), ..Default::default() })
        .build(&program);
    let mut tokens: Vec<(u32, u32, u32)> = out
        .map
        .map(|m| m.get_tokens().map(|t| (t.get_dst_line(), t.get_dst_col(), t.get_src_line())).collect())
        .unwrap_or_default();
    tokens.sort();
    Ok((out.code, tokens))
}

/// Run an authoring script and return the graph it default-exports.
pub fn run_script(path: &Path, fonts: Rc<RefCell<Fonts>>) -> Result<ScriptOutput> {
    let source = std::fs::read_to_string(path).with_context(|| format!("reading {}", path.display()))?;
    let name = path.file_name().and_then(|n| n.to_str()).unwrap_or("main.ts").to_string();

    let t = Instant::now();
    let (js, js_to_ts) = strip_types(path, &source)?;
    let strip_ms = t.elapsed().as_secs_f64() * 1e3;

    let t = Instant::now();
    let rt = Runtime::new()?;
    rt.set_memory_limit(512 * 1024 * 1024);
    rt.set_loader(
        BuiltinResolver::default().with_module("scenewright"),
        BuiltinLoader::default().with_module("scenewright", PRELUDE),
    );
    let ctx = Context::full(&rt)?;
    let runtime_ms = t.elapsed().as_secs_f64() * 1e3;

    let t = Instant::now();
    let json: String = ctx.with(|ctx| -> Result<String> {
        // Host function: text measurement, so scripts can do real layout with real numbers.
        let measure = Function::new(ctx.clone(), move |text: String, size: f64, weight: f64| -> Vec<f64> {
            let (w, h) = Text::new(&mut fonts.borrow_mut(), &text, size as f32, weight as f32).size();
            vec![w, h]
        })?;
        ctx.globals().set("__sw_measure", measure)?;

        let run = || -> rquickjs::Result<String> {
            let (module, promise) = Module::declare(ctx.clone(), name.clone(), js.clone())?.eval()?;
            promise.finish::<()>()?;
            let default: rquickjs::Value = module.get("default")?;
            let s = ctx.json_stringify(default)?.ok_or(rquickjs::Error::Unknown)?;
            s.to_string()
        };
        run().catch(&ctx).map_err(|e| anyhow!("script error: {e}"))
    })?;
    let eval_ms = t.elapsed().as_secs_f64() * 1e3;

    let graph: serde_json::Value = serde_json::from_str(&json)?;
    Ok(ScriptOutput { graph, timings: ScriptTimings { strip_ms, runtime_ms, eval_ms }, js_to_ts })
}
