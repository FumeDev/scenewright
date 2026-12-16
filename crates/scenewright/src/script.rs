#![cfg_attr(target_arch = "wasm32", allow(unused_imports, dead_code))]
//! Authoring scripts: TypeScript → (types stripped) → sandboxed QuickJS → a `Graph`.
//!
//! The script runs once per edit, never per frame. It has no I/O beyond reading project files,
//! a seeded `Math.random` and a frozen clock, so the same sources always give the same graph.
//! Every node carries the script call stack that created it, mapped back to `.ts` lines.

use std::cell::RefCell;
use std::collections::HashMap;
use std::path::{Component, Path, PathBuf};
use std::rc::Rc;
#[cfg(not(target_arch = "wasm32"))]
use std::time::{Duration, Instant};

use anyhow::{anyhow, Context as _, Result};
use oxc::allocator::Allocator;
use oxc::ast::ast::{CallExpression, Expression, TaggedTemplateExpression};
use oxc::ast_visit::{walk, Visit};
use oxc::codegen::{Codegen, CodegenOptions};
use oxc::parser::Parser;
use oxc::semantic::SemanticBuilder;
use oxc::span::SourceType;
use oxc::transformer::{TransformOptions, Transformer};
#[cfg(not(target_arch = "wasm32"))]
use rquickjs::loader::{Loader, Resolver};
#[cfg(not(target_arch = "wasm32"))]
use rquickjs::module::Declared;
#[cfg(not(target_arch = "wasm32"))]
use rquickjs::{CatchResultExt, CaughtError, Context, Ctx, Function, Module, Object, Runtime};

use crate::diag::{Diagnostic, Failure, Site};
use crate::graph::Graph;
use crate::vector::{Fonts, TextLayout, TextStyle};

/// The engine's own library: (module name as scripts import it, file under lib/, source).
pub const LIBS: &[(&str, &str, &str)] = &[
    ("scenewright", "scenewright/index.ts", include_str!("../../../lib/scenewright/index.ts")),
    ("scenewright/studies", "scenewright/studies.ts", include_str!("../../../lib/scenewright/studies.ts")),
    ("scenewright/std", "scenewright/std.ts", include_str!("../../../lib/scenewright/std.ts")),
    ("scenewright/stage", "scenewright/stage.ts", include_str!("../../../lib/scenewright/stage.ts")),
    ("scenewright/trace", "scenewright/trace.ts", include_str!("../../../lib/scenewright/trace.ts")),
    ("scenewright/splat", "scenewright/splat.ts", include_str!("../../../lib/scenewright/splat.ts")),
    ("scenewright/neural", "scenewright/neural.ts", include_str!("../../../lib/scenewright/neural.ts")),
    ("scenewright/drive", "scenewright/drive.ts", include_str!("../../../lib/scenewright/drive.ts")),
    ("scenewright/face", "scenewright/face.ts", include_str!("../../../lib/scenewright/face.ts")),
    ("scenewright/solid", "scenewright/solid.ts", include_str!("../../../lib/scenewright/solid.ts")),
    ("scenewright/shape", "scenewright/shape.ts", include_str!("../../../lib/scenewright/shape.ts")),
    ("scenewright/author", "scenewright/author.ts", include_str!("../../../lib/scenewright/author.ts")),
    ("scenewright/mechanism", "scenewright/mechanism.ts", include_str!("../../../lib/scenewright/mechanism.ts")),
    ("scenewright/carve", "scenewright/carve.ts", include_str!("../../../lib/scenewright/carve.ts")),
    ("scenewright/strand", "scenewright/strand.ts", include_str!("../../../lib/scenewright/strand.ts")),
    ("scenewright/contact", "scenewright/contact.ts", include_str!("../../../lib/scenewright/contact.ts")),
    ("scenewright/cinema", "scenewright/cinema.ts", include_str!("../../../lib/scenewright/cinema.ts")),
    ("scenewright/surfaces", "scenewright/surfaces.ts", include_str!("../../../lib/scenewright/surfaces.ts")),
    ("scenewright/sculpt", "scenewright/sculpt.ts", include_str!("../../../lib/scenewright/sculpt.ts")),
    ("scenewright/relations", "scenewright/relations.ts", include_str!("../../../lib/scenewright/relations.ts")),
    ("scenewright/rigging", "scenewright/rigging.ts", include_str!("../../../lib/scenewright/rigging.ts")),
    ("scenewright/anatomy", "scenewright/anatomy.ts", include_str!("../../../lib/scenewright/anatomy.ts")),
    ("scenewright/paper", "scenewright/paper.ts", include_str!("../../../lib/scenewright/paper.ts")),
    ("scenewright/forge", "scenewright/forge.ts", include_str!("../../../lib/scenewright/forge.ts")),
    ("scenewright/rope", "scenewright/rope.ts", include_str!("../../../lib/scenewright/rope.ts")),
    ("scenewright/portrait", "scenewright/portrait.ts", include_str!("../../../lib/scenewright/portrait.ts")),
    ("scenewright/tether", "scenewright/tether.ts", include_str!("../../../lib/scenewright/tether.ts")),
    ("scenewright/formation", "scenewright/formation.ts", include_str!("../../../lib/scenewright/formation.ts")),
    ("scenewright/fracture", "scenewright/fracture.ts", include_str!("../../../lib/scenewright/fracture.ts")),
    ("scenewright/liquid", "scenewright/liquid.ts", include_str!("../../../lib/scenewright/liquid.ts")),
    ("scenewright/models", "scenewright/models.ts", include_str!("../../../lib/scenewright/models.ts")),
    ("scenewright/puppet", "scenewright/puppet.ts", include_str!("../../../lib/scenewright/puppet.ts")),
    ("scenewright/optics", "scenewright/optics.ts", include_str!("../../../lib/scenewright/optics.ts")),
    ("scenewright/actor", "scenewright/actor.ts", include_str!("../../../lib/scenewright/actor.ts")),
    ("scenewright/casting", "scenewright/casting.ts", include_str!("../../../lib/scenewright/casting.ts")),
    ("scenewright/cloth", "scenewright/cloth.ts", include_str!("../../../lib/scenewright/cloth.ts")),
    ("scenewright/bodies", "scenewright/bodies.ts", include_str!("../../../lib/scenewright/bodies.ts")),
    ("scenewright/volumes", "scenewright/volumes.ts", include_str!("../../../lib/scenewright/volumes.ts")),
    ("scenewright/footwork", "scenewright/footwork.ts", include_str!("../../../lib/scenewright/footwork.ts")),
    ("scenewright/threading", "scenewright/threading.ts", include_str!("../../../lib/scenewright/threading.ts")),
    ("scenewright/drivekit", "scenewright/drivekit.ts", include_str!("../../../lib/scenewright/drivekit.ts")),
    ("scenewright/tailor", "scenewright/tailor.ts", include_str!("../../../lib/scenewright/tailor.ts")),
    ("scenewright/ensemble", "scenewright/ensemble.ts", include_str!("../../../lib/scenewright/ensemble.ts")),
    ("scenewright/finishes", "scenewright/finishes.ts", include_str!("../../../lib/scenewright/finishes.ts")),
    ("scenewright/grasp", "scenewright/grasp.ts", include_str!("../../../lib/scenewright/grasp.ts")),
    ("scenewright/wardrobe", "scenewright/wardrobe.ts", include_str!("../../../lib/scenewright/wardrobe.ts")),
    ("scenewright/lacing", "scenewright/lacing.ts", include_str!("../../../lib/scenewright/lacing.ts")),
    ("scenewright/layers", "scenewright/layers.ts", include_str!("../../../lib/scenewright/layers.ts")),
    ("scenewright/pickup", "scenewright/pickup.ts", include_str!("../../../lib/scenewright/pickup.ts")),
    ("scenewright/hardware", "scenewright/hardware.ts", include_str!("../../../lib/scenewright/hardware.ts")),
    ("scenewright/transport", "scenewright/transport.ts", include_str!("../../../lib/scenewright/transport.ts")),
    ("scenewright/dressing", "scenewright/dressing.ts", include_str!("../../../lib/scenewright/dressing.ts")),
    ("scenewright/kinematics", "scenewright/kinematics.ts", include_str!("../../../lib/scenewright/kinematics.ts")),
    ("scenewright/assets", "scenewright/assets.ts", include_str!("../../../lib/scenewright/assets.ts")),
    ("scenewright/retarget", "scenewright/retarget.ts", include_str!("../../../lib/scenewright/retarget.ts")),
    ("scenewright/pages", "scenewright/pages.ts", include_str!("../../../lib/scenewright/pages.ts")),
    ("scenewright/rehearse", "scenewright/rehearse.ts", include_str!("../../../lib/scenewright/rehearse.ts")),
    ("scenewright/scene", "scenewright/scene.ts", include_str!("../../../lib/scenewright/scene.ts")),
    ("scenewright/particles", "scenewright/particles.ts", include_str!("../../../lib/scenewright/particles.ts")),
    ("scenewright/world", "scenewright/world.ts", include_str!("../../../lib/scenewright/world.ts")),
    ("scenewright/deformed", "scenewright/deformed.ts", include_str!("../../../lib/scenewright/deformed.ts")),
    ("scenewright/character", "scenewright/character.ts", include_str!("../../../lib/scenewright/character.ts")),
];
/// Set by `--realtime`: scripts are told to use their fast renderers (see `renderTier()` in the core library).
pub static REALTIME_ONLY: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
/// Set once the GPU is open and has ray queries: scripts may then build kernels that use the
/// GPU's ray-tracing hardware (see `hardwareRays()` in the core library). Off by default, so a
/// graph made for another executor (the web player) never contains one.
pub static HARDWARE_RAYS: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
/// Set by `--fast`: path-traced stages render in their fast mode whatever the script says.
pub static FAST_RENDER: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
/// How long a script may run, seconds.
const SCRIPT_SECONDS: u64 = 300;

thread_local! {
    /// Bytes a script may use: half the machine's memory, from 2 to 16 GB.
    static SCRIPT_MEMORY: usize = {
        let total = machine_memory().unwrap_or(8 << 30);
        (total / 2).clamp(2 << 30, 16 << 30) as usize
    };
}

/// The machine's memory in bytes, where it can be asked.
fn machine_memory() -> Option<u64> {
    #[cfg(target_os = "macos")]
    {
        let out = std::process::Command::new("sysctl").args(["-n", "hw.memsize"]).output().ok()?;
        return String::from_utf8_lossy(&out.stdout).trim().parse().ok();
    }
    #[cfg(target_os = "linux")]
    {
        let text = std::fs::read_to_string("/proc/meminfo").ok()?;
        let kb: u64 = text.lines().find(|l| l.starts_with("MemTotal:"))?.split_whitespace().nth(1)?.parse().ok()?;
        return Some(kb * 1024);
    }
    #[allow(unreachable_code)]
    None
}

/// Set by `--no-overrides`: run scripts as written, ignoring any override layer beside them.
pub static NO_OVERRIDES: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

/// The override layer of a script: `film.ts` → `film.overrides.json`, in the same folder.
/// It holds changes made from outside the script (an editor, `sw override`), by id:
/// `{ "overrides": { "title": { "at": [120, 300] } } }`. The script is never rewritten.
pub fn overrides_file(script: &Path) -> PathBuf {
    script.with_extension("overrides.json")
}

/// A call expression in a user's TypeScript file.
#[derive(Clone)]
struct CallSite {
    callee: String,
    start_line: u32,
    start_col: u32,
    end_line: u32,
    /// For tagged templates: the line the template text starts on.
    template_line: Option<u32>,
}

#[derive(Clone)]
pub struct SourceInfo {
    /// The modules this one really imports or re-exports (after types are gone), as written.
    pub imports: Vec<String>,
    /// (dst_line, dst_col, src_line, src_col), 0-based, sorted.
    tokens: Vec<(u32, u32, u32, u32)>,
    calls: Vec<CallSite>,
    /// Path to show the user (relative to the working directory when possible).
    display: String,
    lines: Vec<String>,
}

struct CallCollector<'s> {
    line_starts: &'s [u32],
    calls: Vec<CallSite>,
}

impl CallCollector<'_> {
    fn pos(&self, offset: u32) -> (u32, u32) {
        let line = self.line_starts.partition_point(|s| *s <= offset) - 1;
        (line as u32 + 1, offset - self.line_starts[line] + 1)
    }
    fn name(e: &Expression) -> Option<String> {
        match e {
            Expression::Identifier(id) => Some(id.name.to_string()),
            Expression::StaticMemberExpression(m) => Some(m.property.name.to_string()),
            _ => None,
        }
    }
}

impl<'a> Visit<'a> for CallCollector<'_> {
    fn visit_call_expression(&mut self, it: &CallExpression<'a>) {
        if let Some(callee) = Self::name(&it.callee) {
            let (start_line, start_col) = self.pos(it.span.start);
            let (end_line, _) = self.pos(it.span.end);
            self.calls.push(CallSite { callee, start_line, start_col, end_line, template_line: None });
        }
        walk::walk_call_expression(self, it);
    }
    fn visit_tagged_template_expression(&mut self, it: &TaggedTemplateExpression<'a>) {
        if let Some(callee) = Self::name(&it.tag) {
            let (start_line, start_col) = self.pos(it.span.start);
            let (end_line, _) = self.pos(it.span.end);
            let (template_line, _) = self.pos(it.quasi.span.start);
            self.calls.push(CallSite { callee, start_line, start_col, end_line, template_line: Some(template_line) });
        }
        walk::walk_tagged_template_expression(self, it);
    }
}

/// Strip TypeScript types. Returns JS plus what is needed to map positions back.
pub fn strip_types(name: &str, display: &str, source: &str) -> std::result::Result<(String, SourceInfo), Diagnostic> {
    let allocator = Allocator::default();
    let path = Path::new(name);
    let source_type = SourceType::from_path(path).unwrap_or_else(|_| SourceType::ts());
    let line_starts: Vec<u32> = std::iter::once(0).chain(source.match_indices('\n').map(|(i, _)| i as u32 + 1)).collect();
    let pos = |offset: u32| {
        let line = line_starts.partition_point(|s| *s <= offset) - 1;
        (line as u32 + 1, offset - line_starts[line] + 1)
    };
    let syntax_error = |e: &oxc::diagnostics::OxcDiagnostic| {
        let offset = e.labels.as_ref().and_then(|l| l.first()).map(|l| l.offset() as u32).unwrap_or(0);
        let (line, col) = pos(offset);
        let mut d = Diagnostic::error(format!("syntax error: {}", e.message))
            .at(Site { file: display.to_string(), line, col })
            .source(source.lines().nth(line as usize - 1).unwrap_or(""));
        if let Some(h) = &e.help {
            d = d.note(h.to_string());
        }
        d
    };

    let parsed = Parser::new(&allocator, source, source_type).parse();
    if let Some(e) = parsed.errors.first() {
        return Err(syntax_error(e));
    }
    let mut program = parsed.program;
    let mut collector = CallCollector { line_starts: &line_starts, calls: vec![] };
    collector.visit_program(&program);
    let calls = collector.calls;

    let scoping = SemanticBuilder::new().build(&program).semantic.into_scoping();
    let ret = Transformer::new(&allocator, path, &TransformOptions::default()).build_with_scoping(scoping, &mut program);
    if let Some(e) = ret.errors.first() {
        return Err(syntax_error(e));
    }
    let imports: Vec<String> = program
        .body
        .iter()
        .filter_map(|s| match s {
            oxc::ast::ast::Statement::ImportDeclaration(d) => Some(d.source.value.to_string()),
            oxc::ast::ast::Statement::ExportAllDeclaration(d) => Some(d.source.value.to_string()),
            oxc::ast::ast::Statement::ExportNamedDeclaration(d) => d.source.as_ref().map(|s| s.value.to_string()),
            _ => None,
        })
        .collect();
    let out = Codegen::new()
        .with_options(CodegenOptions { source_map_path: Some(path.to_path_buf()), ..Default::default() })
        .build(&program);
    let mut tokens: Vec<(u32, u32, u32, u32)> = out
        .map
        .map(|m| m.get_tokens().map(|t| (t.get_dst_line(), t.get_dst_col(), t.get_src_line(), t.get_src_col())).collect())
        .unwrap_or_default();
    tokens.sort_unstable();
    let info = SourceInfo { imports, tokens, calls, display: display.to_string(), lines: source.lines().map(str::to_string).collect() };
    Ok((out.code, info))
}

impl SourceInfo {
    /// Map a JS position (1-based) reported by the runtime to a TypeScript site, refined to the
    /// start of the call to `callee` that encloses it.
    fn site(&self, js_line: u32, js_col: u32, callee: &str) -> (Site, Option<u32>) {
        // Prefer the last token at or before the position on the same generated line; if the
        // position precedes every token on its line, take that line's first token.
        let key = (js_line.saturating_sub(1), js_col.saturating_sub(1));
        let idx = self.tokens.partition_point(|(l, c, _, _)| (*l, *c) <= key);
        let before = idx.checked_sub(1).map(|i| self.tokens[i]).filter(|t| t.0 == key.0);
        let after = self.tokens.get(idx).copied().filter(|t| t.0 == key.0);
        let (line, col) = match before.or(after).or(idx.checked_sub(1).map(|i| self.tokens[i])) {
            Some((_, _, sl, sc)) => (sl + 1, sc + 1),
            None => (js_line, js_col),
        };
        if std::env::var_os("SW_DEBUG_SITES").is_some() {
            eprintln!("[site] {} js {}:{} callee {:?} -> ts {}:{}", self.display, js_line, js_col, callee, line, col);
        }
        // The runtime's position can be coarse (an expression-bodied arrow function reports its
        // own start for calls in its body). Prefer the tightest call to `callee` that contains
        // the position; otherwise the first such call after it.
        let named = || self.calls.iter().filter(|c| !callee.is_empty() && c.callee == callee);
        let best = named()
            .filter(|c| c.start_line <= line && line <= c.end_line)
            .min_by_key(|c| (c.end_line - c.start_line, u32::MAX - c.start_line))
            .or_else(|| named().filter(|c| (c.start_line, c.start_col) >= (line, col)).min_by_key(|c| (c.start_line, c.start_col)));
        match best {
            Some(c) => (Site { file: self.display.clone(), line: c.start_line, col: c.start_col }, c.template_line),
            None => (Site { file: self.display.clone(), line, col }, None),
        }
    }
}

#[cfg(not(target_arch = "wasm32"))]
mod preview;
#[cfg(not(target_arch = "wasm32"))]
pub use preview::PreviewCompiler;

#[derive(Default)]
struct State {
    #[cfg(not(target_arch = "wasm32"))]
    preview: Option<PreviewCompiler>,
    /// Directory of the main script; module names are relative to it.
    root: PathBuf,
    sources: HashMap<String, SourceInfo>,
    logs: Vec<String>,
    /// Data the script handed out with `emit()` (for commands that export, like `sw export`).
    emitted: Vec<(String, String)>,
    load_error: Option<Diagnostic>,
    /// Files read while the script ran.
    touched: Vec<PathBuf>,
}

fn normalize(path: &Path) -> PathBuf {
    let mut out = PathBuf::new();
    for c in path.components() {
        match c {
            Component::CurDir => {}
            Component::ParentDir => {
                // Only a real directory name can be cancelled by "..".
                if matches!(out.components().next_back(), Some(Component::Normal(_))) {
                    out.pop();
                } else {
                    out.push("..");
                }
            }
            other => out.push(other),
        }
    }
    out
}

fn display_path(root: &Path, name: &str) -> String {
    let full = normalize(&root.join(name));
    let cwd = std::env::current_dir().unwrap_or_default();
    full.strip_prefix(&cwd).unwrap_or(&full).to_string_lossy().into_owned()
}

fn is_lib(name: &str) -> bool {
    name == "scenewright" || name.starts_with("scenewright/")
}

#[cfg(not(target_arch = "wasm32"))]
struct Modules(Rc<RefCell<State>>);

#[cfg(not(target_arch = "wasm32"))]
impl Resolver for Modules {
    fn resolve<'js>(&mut self, _ctx: &Ctx<'js>, base: &str, name: &str, _attributes: Option<rquickjs::loader::ImportAttributes<'js>>) -> rquickjs::Result<String> {
        if is_lib(name) {
            return match LIBS.iter().any(|l| l.0 == name) {
                true => Ok(name.to_string()),
                false => Err(rquickjs::Error::new_resolving_message(base, name, "unknown scenewright module; import everything from \"scenewright/std\"")),
            };
        }
        if !name.starts_with('.') {
            // A package: packages/<name>/ in the folder of the importing file, or any folder above it.
            let root = self.0.borrow().root.clone();
            let from = if is_lib(base) { root.clone() } else { normalize(&root.join(Path::new(base).parent().unwrap_or(Path::new("")))) };
            if let Some(file) = crate::package::resolve(&from, name) {
                return Ok(crate::package::relative_to(&root, &file).to_string_lossy().into_owned());
            }
            let known: Vec<String> = crate::package::visible_from(&from).into_iter().map(|p| p.0).collect();
            // (Kept short, the important part first: long messages are cut off.)
            let hint = match crate::diag::suggest(name, known.iter().map(String::as_str)) {
                Some(s) => format!("did you mean \"{s}\"? "),
                None if known.is_empty() => String::new(),
                None => format!("packages here: {}. ", known.join(", ")),
            };
            return Err(rquickjs::Error::new_resolving_message(
                base,
                name,
                format!("{hint}Scripts import \"./file.ts\", \"scenewright/std\" and packages (packages/NAME/{} here or above), not npm", crate::package::MANIFEST),
            ));
        }
        let dir = Path::new(base).parent().unwrap_or(Path::new(""));
        let mut rel = normalize(&dir.join(name));
        let root = self.0.borrow().root.clone();
        if rel.extension().is_none() && root.join(rel.with_extension("ts")).exists() {
            rel.set_extension("ts");
        }
        Ok(rel.to_string_lossy().into_owned())
    }
}

#[cfg(not(target_arch = "wasm32"))]
impl Loader for Modules {
    fn load<'js>(&mut self, ctx: &Ctx<'js>, name: &str, _attributes: Option<rquickjs::loader::ImportAttributes<'js>>) -> rquickjs::Result<Module<'js, Declared>> {
        let (source, display) = match LIBS.iter().find(|l| l.0 == name) {
            Some(lib) => (lib.2.to_string(), name.to_string()),
            None => {
                let root = self.0.borrow().root.clone();
                let path = root.join(name);
                if let Some(c) = &self.0.borrow().preview { c.watch(normalize(&path)); }
                self.0.borrow_mut().touched.push(normalize(&path));
                let src = std::fs::read_to_string(&path)
                    .map_err(|e| rquickjs::Error::new_loading_message(name, format!("cannot read {}: {e}", path.display())))?;
                (src, display_path(&root, name))
            }
        };
        let file_name = if is_lib(name) { format!("{name}.ts") } else { name.to_string() };
        let compiler = self.0.borrow().preview.clone();
        match preview::compile(compiler.as_ref(), &file_name, &display, &source) {
            Ok((js, info)) => {
                self.0.borrow_mut().sources.insert(name.to_string(), info);
                Module::declare(ctx.clone(), name, js)
            }
            Err(d) => {
                let msg = d.message.clone();
                self.0.borrow_mut().load_error = Some(d);
                Err(rquickjs::Error::new_loading_message(name, msg))
            }
        }
    }
}

/// Text style as scripts pass it to host functions.
#[derive(serde::Deserialize, Default)]
struct HostStyle {
    size: Option<f64>,
    weight: Option<f64>,
    font: Option<String>,
    #[serde(rename = "maxWidth")]
    max_width: Option<f64>,
    #[serde(rename = "lineHeight")]
    line_height: Option<f64>,
    #[serde(rename = "letterSpacing")]
    letter_spacing: Option<f64>,
    align: Option<String>,
}

impl HostStyle {
    fn parse(json: &str) -> Self {
        serde_json::from_str(json).unwrap_or_default()
    }
    fn style(&self) -> TextStyle<'_> {
        TextStyle {
            size: self.size.unwrap_or(48.0),
            weight: self.weight.unwrap_or(400.0),
            font: self.font.as_deref().filter(|f| !f.is_empty()),
            max_width: self.max_width.filter(|w| *w > 0.0),
            line_height: self.line_height.unwrap_or(1.15),
            letter_spacing: self.letter_spacing.unwrap_or(0.0),
            align: match self.align.as_deref() {
                Some("center") => parley::Alignment::Center,
                Some("right") => parley::Alignment::Right,
                _ => parley::Alignment::Left,
            },
        }
    }
}

#[derive(Debug, Default, Clone, Copy)]
pub struct ScriptTimings {
    /// Reading, type-stripping and running every module, milliseconds.
    pub run_ms: f64,
}

pub struct ScriptOutput {
    pub graph: Graph,
    /// The graph exactly as the script produced it (after provenance mapping).
    pub json: serde_json::Value,
    pub timings: ScriptTimings,
    /// Lines the script printed with `log()`.
    pub logs: Vec<String>,
    /// Named pieces of data the script handed out with `emit()` (base64 or text), for exporting commands.
    pub emitted: Vec<(String, String)>,
    /// Every file the script depends on: its modules, and the media, data and fonts it read.
    pub files: Vec<PathBuf>,
    /// How many ids the override layer changed (0 if there is none).
    pub overrides_applied: usize,
}

/// Parse a QuickJS stack trace into (function, module, line, col).
fn parse_stack(stack: &str) -> Vec<(String, String, u32, u32)> {
    let mut out = Vec::new();
    for line in stack.lines() {
        let l = line.trim();
        let Some(rest) = l.strip_prefix("at ") else { continue };
        let (func, loc) = match rest.rsplit_once(" (") {
            Some((f, loc)) => (f.to_string(), loc.trim_end_matches(')')),
            None => (String::new(), rest),
        };
        let mut parts = loc.rsplitn(3, ':');
        let (Some(col), Some(line_no), Some(file)) = (parts.next(), parts.next(), parts.next()) else { continue };
        if let (Ok(l), Ok(c)) = (line_no.parse(), col.parse()) {
            out.push((func, file.to_string(), l, c));
        }
    }
    out
}

/// Rewrite every call stack in a script's output from positions in the generated JavaScript to
/// sites in the TypeScript the author wrote, and resolve inline kernels to the file and line of
/// their template. `sources` is keyed by module name as stacks show it.
pub fn map_provenance(value: &mut serde_json::Value, sources: &HashMap<String, SourceInfo>) {
    match value {
        serde_json::Value::Array(a) => a.iter_mut().for_each(|v| map_provenance(v, sources)),
        serde_json::Value::Object(o) => {
            let mut template: Option<(String, u32)> = None;
            if let Some(serde_json::Value::Array(frames)) = o.get_mut("stack") {
                let mut mapped = Vec::new();
                for f in frames.iter() {
                    let (Some(file), Some(line), Some(col)) = (f["file"].as_str(), f["line"].as_u64(), f["col"].as_u64()) else { continue };
                    let callee = f["fn"].as_str().unwrap_or("");
                    let Some(info) = sources.get(file) else { continue };
                    let (site, tline) = info.site(line as u32, col as u32, callee);
                    if mapped.is_empty() {
                        if let Some(t) = tline {
                            template = Some((site.file.clone(), t));
                        }
                    }
                    mapped.push(serde_json::json!({ "file": site.file, "line": site.line, "col": site.col }));
                }
                *frames = mapped;
            }
            // An inline kernel object: { code, stack } → { code, file, line }.
            if o.contains_key("code") && !o.contains_key("kind") {
                if let Some((file, line)) = template {
                    o.insert("file".into(), file.into());
                    o.insert("line".into(), line.into());
                }
                o.remove("stack");
            }
            o.values_mut().for_each(|v| map_provenance(v, sources));
        }
        _ => {}
    }
}

/// An exception a script threw, as a diagnostic at the TypeScript line that caused it.
/// `stack` is the runtime's stack trace ("at fn (module:line:col)" lines); `sources` is keyed
/// by module name as the trace shows it.
pub fn explain_exception(message: &str, stack: &str, sources: &HashMap<String, SourceInfo>) -> Diagnostic {
    let mut sites = Vec::new();
    let mut callee = String::new();
    for (func, file, line, col) in &parse_stack(stack) {
        if let (false, Some(info)) = (is_lib(file), sources.get(file)) {
            sites.push(info.site(*line, *col, &callee).0);
        }
        callee = func.clone();
    }
    let mut d = Diagnostic::error(message.to_string()).stack(&sites);
    if let Some(site) = sites.first() {
        if let Some(info) = sources.values().find(|i| i.display == site.file) {
            if let Some(l) = info.lines.get(site.line as usize - 1) {
                d = d.source(l.clone());
            }
        }
    }
    d
}

/// Text measurement for scripts: [width, height] of `text` in the style given as JSON.
pub fn host_measure(fonts: &mut Fonts, text: &str, style: &str) -> Vec<f64> {
    let hs = HostStyle::parse(style);
    let (w, h) = TextLayout::new(fonts, text, &hs.style()).size();
    vec![w, h]
}

/// Word boxes for scripts, as JSON: `{ words, width, height }`.
pub fn host_words(fonts: &mut Fonts, text: &str, style: &str) -> String {
    let hs = HostStyle::parse(style);
    let (words, (width, height)) = crate::vector::layout_words(fonts, text, &hs.style());
    serde_json::json!({ "words": words, "width": width, "height": height }).to_string()
}

/// A scene file placed and flattened for the renderers (see `scene::lower`), as JSON.
pub fn host_scene(file: &Path, view: &str) -> std::result::Result<String, String> {
    let scene = crate::scene::Scene::load(file).map_err(|e| e.0)?;
    let resolved = crate::scene::eval::resolve(&scene).map_err(|e| format!("{}: {}", file.display(), e.0))?;
    lower_scene(&scene, &resolved, file, view)
}

/// Shared by the native and browser hosts. Inline scenes follow exactly the same
/// operation validation, placement and lowering path as a scene read from disk.
pub fn host_inline_scene(ops: &str, dir: &Path, view: Option<&str>) -> std::result::Result<String, String> {
    let ops: Vec<serde_json::Value> = serde_json::from_str(ops).map_err(|e| format!("scene operations: {e}"))?;
    let empty = crate::scene::Scene { dir: dir.to_path_buf(), ..Default::default() };
    let applied = crate::scene::ops::apply(&empty, &ops).map_err(|e| e.0)?;
    if let Some(view) = view {
        lower_scene(&applied.scene, &applied.resolved, Path::new("inline scene"), view)
    } else {
        Ok(crate::scene::report::describe_json(&applied.scene, &applied.resolved).to_string())
    }
}

fn lower_scene(scene: &crate::scene::Scene, resolved: &crate::scene::eval::Resolved, file: &Path, view: &str) -> std::result::Result<String, String> {
    let view: crate::scene::lower::View = serde_json::from_str(view).map_err(|e| format!("scene view: {}", crate::scene::explain_serde(&e.to_string())))?;
    let out = crate::scene::lower::lower_resolved(scene, resolved, &view).map_err(|e| format!("{}: {}", file.display(), e.0))?;
    Ok(out.to_string())
}

/// Ray hierarchies for scripts: meshes as JSON in, packed tables as JSON out (see `traceMeshes`).
pub fn host_bvh(json: &str) -> std::result::Result<String, String> {
    use base64::Engine as _;
    #[derive(serde::Deserialize)]
    struct MeshIn {
        vertices: Vec<f32>,
        indices: Vec<u32>,
        #[serde(default)]
        tags: Vec<u32>,
        /// Meters every box of the hierarchy is grown by: for a mesh whose vertices move (a
        /// blend shape), the most any of them moves, so the hierarchy stays valid as they do.
        #[serde(default)]
        pad: f32,
    }
    let meshes: Vec<MeshIn> = serde_json::from_str(json).map_err(|e| format!("traceMeshes(): {e}"))?;
    let (mut nodes, mut tris, mut tags, mut table) = (Vec::new(), Vec::new(), Vec::new(), Vec::new());
    for (k, m) in meshes.iter().enumerate() {
        let mut b = crate::bvh::build_tagged(&m.vertices, &m.indices, &m.tags).map_err(|e| format!("traceMeshes(): mesh {k}: {e}"))?;
        if m.pad > 0.0 {
            // Node: lo (3 f32), a (u32), hi (3 f32), b (u32).
            for node in b.nodes.chunks_exact_mut(crate::bvh::NODE_BYTES) {
                for (at, sign) in [(0usize, -1.0f32), (16, 1.0)] {
                    for c in 0..3 {
                        let o = at + c * 4;
                        let v = f32::from_le_bytes([node[o], node[o + 1], node[o + 2], node[o + 3]]) + sign * m.pad;
                        node[o..o + 4].copy_from_slice(&v.to_le_bytes());
                    }
                }
            }
        }
        tags.extend_from_slice(&b.tags);
        table.push(serde_json::json!({ "node": nodes.len() / crate::bvh::NODE_BYTES, "tri": tris.len() / crate::bvh::TRI_BYTES, "nodes": b.node_count, "tris": b.tri_count, "depth": b.depth }));
        nodes.extend_from_slice(&b.nodes);
        tris.extend_from_slice(&b.tris);
    }
    let enc = base64::engine::general_purpose::STANDARD;
    Ok(serde_json::json!({
        "nodeCount": nodes.len() / crate::bvh::NODE_BYTES,
        "triCount": tris.len() / crate::bvh::TRI_BYTES,
        "nodes": enc.encode(&nodes),
        "tris": enc.encode(&tris),
        "tags": enc.encode(&tags),
        "meshes": table,
    })
    .to_string())
}

// ---------------------------------------------------------------- solids and surfaces for scripts

thread_local! {
    /// Surfaces a script has prepared for queries (`surface()` in the library), by number.
    static SURFACES: RefCell<Vec<crate::solid::Surface>> = const { RefCell::new(Vec::new()) };
}

fn b64_f32(v: &[f32]) -> String {
    use base64::Engine as _;
    base64::engine::general_purpose::STANDARD.encode(bytemuck::cast_slice::<f32, u8>(v))
}
fn b64_u32(v: &[u32]) -> String {
    use base64::Engine as _;
    base64::engine::general_purpose::STANDARD.encode(bytemuck::cast_slice::<u32, u8>(v))
}

#[derive(serde::Deserialize)]
struct MeshJson {
    vertices: crate::solid::Packed<f32>,
    indices: crate::solid::Packed<u32>,
    #[serde(default)]
    name: String,
}

/// `solid()`: mesh a solid tree. Positions, normals and triangles come back as base64.
pub fn host_solid(json: &str, cell: f64, tolerance: f64) -> std::result::Result<String, String> {
    let m = crate::solid::mesh_solid_cached(json, cell as f32, (tolerance >= 0.0).then_some(tolerance as f32))?;
    Ok(serde_json::json!({
        "positions": b64_f32(&m.positions), "normals": b64_f32(&m.normals), "indices": b64_u32(&m.indices),
        "vertices": m.cells, "seconds": m.seconds,
    })
    .to_string())
}

/// `surface()`: prepare a mesh for queries; returns its number.
pub fn host_surface(json: &str) -> std::result::Result<u32, String> {
    let m: MeshJson = serde_json::from_str(json).map_err(|e| format!("surface(): {e}"))?;
    let s = crate::solid::Surface::from_mesh(&m.vertices.get()?, &m.indices.get()?);
    if s.is_empty() {
        return Err("surface(): the mesh has no triangles".into());
    }
    Ok(SURFACES.with(|all| {
        let mut all = all.borrow_mut();
        all.push(s);
        (all.len() - 1) as u32
    }))
}

/// Queries on a prepared surface, many at once: `{ closest: [[x,y,z]…], limit }`,
/// `{ rays: [[[ox,oy,oz],[dx,dy,dz]]…], far }` or `{ inside: [[x,y,z]…] }`.
pub fn host_query(id: u32, json: &str) -> std::result::Result<String, String> {
    #[derive(serde::Deserialize)]
    struct Q {
        #[serde(default)]
        closest: Vec<[f32; 3]>,
        #[serde(default)]
        rays: Vec<[[f32; 3]; 2]>,
        #[serde(default)]
        inside: Vec<[f32; 3]>,
        #[serde(default)]
        limit: Option<f32>,
        #[serde(default)]
        far: Option<f32>,
    }
    let q: Q = serde_json::from_str(json).map_err(|e| format!("surface query: {e}"))?;
    SURFACES.with(|all| {
        let all = all.borrow();
        let s = all.get(id as usize).ok_or("surface query: no such surface (made in another run?)")?;
        let hit = |h: Option<crate::solid::Hit>| match h {
            Some(h) => serde_json::json!({ "point": h.point, "normal": h.normal, "distance": h.distance }),
            None => serde_json::Value::Null,
        };
        let closest: Vec<_> = q.closest.iter().map(|p| hit(s.closest(*p, q.limit.unwrap_or(1e4)))).collect();
        let rays: Vec<_> = q
            .rays
            .iter()
            .map(|[o, d]| {
                let l = (d[0] * d[0] + d[1] * d[1] + d[2] * d[2]).sqrt().max(1e-20);
                hit(s.raycast(*o, [d[0] / l, d[1] / l, d[2] / l], q.far.unwrap_or(1e4)))
            })
            .collect();
        let inside: Vec<bool> = q.inside.iter().map(|p| s.inside(*p)).collect();
        Ok(serde_json::json!({ "closest": closest, "rays": rays, "inside": inside }).to_string())
    })
}

/// `checkShape()`: holes, non-manifold edges, inside-out faces, faceting and sunk parts, per part.
pub fn host_check_parts(json: &str, facet_angle: f64) -> std::result::Result<String, String> {
    let parts: Vec<MeshJson> = serde_json::from_str(json).map_err(|e| format!("checkShape(): {e}"))?;
    let list: Vec<(String, Vec<f32>, Vec<u32>)> = parts.into_iter().map(|m| Ok((m.name, m.vertices.get()?, m.indices.get()?))).collect::<std::result::Result<_, String>>()?;
    let r = crate::solid::check_parts(&list, facet_angle as f32);
    Ok(serde_json::Value::Array(
        r.into_iter()
            .map(|p| {
                serde_json::json!({
                    "name": p.name, "triangles": p.triangles, "openEdges": p.open_edges, "holeAt": p.hole_at, "nonManifold": p.nonmanifold,
                    "inverted": p.inverted, "faceted": p.faceted, "worstFacet": p.worst_facet, "facetAt": p.facet_at, "sunk": p.sunk, "sunkIn": p.sunk_in,
                })
            })
            .collect(),
    )
    .to_string())
}

/// `bake()`: per-vertex openness (ambient occlusion) and curvature, as base64 f32 arrays.
pub fn host_bake(json: &str) -> std::result::Result<String, String> {
    #[derive(serde::Deserialize)]
    struct In {
        vertices: crate::solid::Packed<f32>,
        indices: crate::solid::Packed<u32>,
        #[serde(default)]
        occluders: Vec<MeshJson>,
        #[serde(default)]
        rays: Option<usize>,
        #[serde(default)]
        reach: Option<f32>,
    }
    let b: In = serde_json::from_str(json).map_err(|e| format!("bake(): {e}"))?;
    let occ: Vec<(Vec<f32>, Vec<u32>)> = b.occluders.into_iter().map(|m| Ok((m.vertices.get()?, m.indices.get()?))).collect::<std::result::Result<_, String>>()?;
    let (open, curv) = crate::solid::bake(&b.vertices.get()?, &b.indices.get()?, &occ, b.rays.unwrap_or(48), b.reach.unwrap_or(0.4));
    Ok(serde_json::json!({ "open": b64_f32(&open), "curvature": b64_f32(&curv) }).to_string())
}

/// Run an authoring script and return the graph it default-exports.
///
/// The result is kept on disk (in the user's cache folder) with the list of every file the run
/// read and the switches it ran under; the next run with all of them unchanged reuses it instead
/// of running the script again. A long film's script can take many seconds; rendering it in
/// pieces, or re-rendering one shot, then pays that once. `SW_NO_CACHE=1` turns this off.
#[cfg(not(target_arch = "wasm32"))]
pub fn run_script(path: &Path, fonts: &mut Fonts) -> Result<ScriptOutput> {
    let cached = std::env::var_os("SW_NO_CACHE").is_none();
    let key = cache_key(path);
    if let (true, Some(key)) = (cached, &key) {
        if let Some(out) = cache_load(key, fonts) {
            return Ok(out);
        }
    }
    let out = run_script_now(path, fonts, None)?;
    if let (true, Some(key)) = (cached, &key) {
        cache_store(key, &out);
    }
    Ok(out)
}

/// Where cached script results live, and the name of this script's entry under this run's switches.
#[cfg(not(target_arch = "wasm32"))]
fn cache_key(path: &Path) -> Option<PathBuf> {
    use std::hash::{Hash, Hasher};
    use std::sync::atomic::Ordering::Relaxed;
    let base = std::env::var_os("XDG_CACHE_HOME").map(PathBuf::from).or_else(|| std::env::var_os("HOME").map(|h| PathBuf::from(h).join(if cfg!(target_os = "macos") { "Library/Caches" } else { ".cache" })))?;
    let mut h = std::collections::hash_map::DefaultHasher::new();
    path.canonicalize().ok()?.hash(&mut h);
    (REALTIME_ONLY.load(Relaxed), NO_OVERRIDES.load(Relaxed), HARDWARE_RAYS.load(Relaxed), FAST_RENDER.load(Relaxed)).hash(&mut h);
    // A different engine build may build a different graph from the same script.
    let exe = std::env::current_exe().ok().and_then(|e| std::fs::metadata(e).ok()).and_then(|m| m.modified().ok());
    format!("{exe:?}").hash(&mut h);
    Some(base.join("scenewright").join("scripts").join(format!("{:016x}.json", h.finish())))
}

#[cfg(not(target_arch = "wasm32"))]
fn file_stamp(p: &Path) -> Option<(u64, u128)> {
    let m = std::fs::metadata(p).ok()?;
    Some((m.len(), m.modified().ok()?.duration_since(std::time::UNIX_EPOCH).ok()?.as_nanos()))
}

#[cfg(not(target_arch = "wasm32"))]
fn cache_load(key: &Path, fonts: &mut Fonts) -> Option<ScriptOutput> {
    let started = Instant::now();
    let text = std::fs::read(key).ok()?;
    let entry: serde_json::Value = serde_json::from_slice(&text).ok()?;
    let files: Vec<(PathBuf, u64, u128)> = serde_json::from_value(entry.get("files")?.clone()).ok()?;
    // Every file the last run read must be as it was (and still be there, or still be missing).
    for (f, len, time) in &files {
        match file_stamp(f) {
            Some((l, t)) if l == *len && t == *time => {}
            None if *len == u64::MAX => {}
            _ => return None,
        }
    }
    let json = entry.get("graph")?.clone();
    let graph: Graph = serde_json::from_value(json.clone()).ok()?;
    // Fonts the script loaded must be loaded again: rendering needs them.
    for (f, _, _) in &files {
        if matches!(f.extension().and_then(|e| e.to_str()).map(str::to_ascii_lowercase).as_deref(), Some("ttf" | "otf" | "ttc")) {
            if let Ok(bytes) = std::fs::read(f) {
                fonts.load_file(bytes);
            }
        }
    }
    Some(ScriptOutput {
        graph,
        json,
        timings: ScriptTimings { run_ms: started.elapsed().as_secs_f64() * 1e3 },
        logs: serde_json::from_value(entry.get("logs")?.clone()).ok()?,
        emitted: entry.get("emitted").and_then(|e| serde_json::from_value(e.clone()).ok()).unwrap_or_default(),
        files: files.into_iter().map(|f| f.0).collect(),
        overrides_applied: entry.get("overrides_applied")?.as_u64()? as usize,
    })
}

/// Keep the script cache under 2 GB (`SW_CACHE_GB` to change): the least recently used entries
/// go first, never the one just written. (Each entry is a whole graph; a long film's is hundreds
/// of megabytes, and without a limit they fill the disk.)
#[cfg(not(target_arch = "wasm32"))]
fn cache_prune(dir: &Path, keep: &Path) {
    let limit = std::env::var("SW_CACHE_GB").ok().and_then(|v| v.parse::<f64>().ok()).unwrap_or(2.0) * 1e9;
    let Ok(read) = std::fs::read_dir(dir) else { return };
    let mut entries: Vec<(PathBuf, u64, std::time::SystemTime)> = read
        .filter_map(|e| e.ok())
        .filter_map(|e| {
            let m = e.metadata().ok()?;
            let used = m.accessed().or_else(|_| m.modified()).ok()?;
            Some((e.path(), m.len(), used))
        })
        .collect();
    let mut total: u64 = entries.iter().map(|e| e.1).sum();
    entries.sort_by_key(|e| e.2);
    for (path, size, _) in entries {
        if (total as f64) <= limit {
            break;
        }
        if path == keep {
            continue;
        }
        if std::fs::remove_file(&path).is_ok() {
            total -= size;
        }
    }
}

#[cfg(not(target_arch = "wasm32"))]
fn cache_store(key: &Path, out: &ScriptOutput) {
    let files: Vec<(PathBuf, u64, u128)> = out.files.iter().map(|f| match file_stamp(f) {
        Some((l, t)) => (f.clone(), l, t),
        None => (f.clone(), u64::MAX, 0),
    }).collect();
    let entry = serde_json::json!({ "files": files, "graph": out.json, "logs": out.logs, "emitted": out.emitted, "overrides_applied": out.overrides_applied });
    if let Some(dir) = key.parent() {
        let _ = std::fs::create_dir_all(dir);
    }
    // Written whole, then moved into place: a reader never sees half a file.
    let tmp = key.with_extension("tmp");
    if std::fs::write(&tmp, serde_json::to_vec(&entry).unwrap_or_default()).is_ok() {
        let _ = std::fs::rename(&tmp, key);
        if let Some(dir) = key.parent() {
            cache_prune(dir, key);
        }
    }
}

#[cfg(not(target_arch = "wasm32"))]
pub fn run_operations(path: &Path) -> Result<serde_json::Value> {
    let (ops, _, _, _, _) = run_module(path, &mut Fonts::new(), Export::Operations, None)?;
    anyhow::ensure!(ops.is_array(), "a scene program must default-export an array of operations");
    Ok(ops)
}

#[cfg(not(target_arch = "wasm32"))]
enum Export { Film, Operations, Checks, Study(Vec<f64>) }

/// Evaluate a named probe or just run a module for its console messages.
/// No graph compilation, frame cache, hardware adapter, or default export required.
#[cfg(not(target_arch = "wasm32"))]
pub fn run_study(path: &Path, times: &[f64]) -> Result<serde_json::Value> {
    anyhow::ensure!(!times.is_empty() && times.iter().all(|t| t.is_finite()),
        "study times must be finite seconds");
    let (samples, st, ..) = run_module(path, &mut Fonts::new(), Export::Study(times.to_vec()), None)?;
    Ok(serde_json::json!({"samples": samples, "logs": st.logs}))
}

/// Run named film requirements in a fresh VM. Never reuse a cached graph as evidence.
#[cfg(not(target_arch = "wasm32"))]
pub fn run_checks(path: &Path) -> Result<serde_json::Value> {
    let (mut report, st, ..) = run_module(path, &mut Fonts::new(), Export::Checks, None)?;
    map_provenance(&mut report, &st.sources);
    Ok(report)
}

#[cfg(not(target_arch = "wasm32"))]
fn run_module(path:&Path, fonts:&mut Fonts, export:Export, preview:Option<PreviewCompiler>) -> Result<(serde_json::Value,State,PathBuf,PathBuf,f64)> {
    let path = path.canonicalize().with_context(|| format!("script not found: {}", path.display()))?;
    let root = path.parent().unwrap_or(Path::new(".")).to_path_buf();
    let main = path.file_name().and_then(|n| n.to_str()).ok_or_else(|| anyhow!("bad script path"))?.to_string();
    let state = Rc::new(RefCell::new(State { root: root.clone(), preview, ..Default::default() }));
    let shared_fonts = Rc::new(RefCell::new(std::mem::take(fonts)));
    // The override layer, if the script has one: handed to the library as JSON text.
    let layer_file = overrides_file(&path);
    let overrides_text = match (NO_OVERRIDES.load(std::sync::atomic::Ordering::Relaxed), std::fs::read_to_string(&layer_file)) {
        (false, Ok(text)) => {
            let parsed: serde_json::Value = serde_json::from_str(&text).map_err(|e| anyhow!("{} is not valid JSON: {e}", layer_file.display()))?;
            parsed.get("overrides").cloned().unwrap_or(serde_json::json!({})).to_string()
        }
        _ => "{}".to_string(),
    };

    let started = Instant::now();
    let result = (|| -> Result<serde_json::Value> {
        let rt = Runtime::new()?;
        // Long films build big graphs: allow half the machine's memory (at least 2 GB, at most
        // 16), a deep stack, and five minutes. Each limit, when hit, is named in the error.
        rt.set_memory_limit(SCRIPT_MEMORY.with(|m| *m));
        rt.set_max_stack_size(64 * 1024 * 1024);
        let deadline = Instant::now() + Duration::from_secs(SCRIPT_SECONDS);
        let timed_out = Rc::new(std::cell::Cell::new(false));
        let flag = timed_out.clone();
        rt.set_interrupt_handler(Some(Box::new(move || {
            let late = Instant::now() > deadline;
            if late {
                flag.set(true);
            }
            late
        })));
        rt.set_loader(Modules(state.clone()), Modules(state.clone()));
        let ctx = Context::full(&rt)?;

        ctx.with(|ctx| -> Result<serde_json::Value> {
            let host = Object::new(ctx.clone())?;
            let f = shared_fonts.clone();
            host.set(
                "measure",
                Function::new(ctx.clone(), move |text: String, style: String| -> Vec<f64> {
                    let hs = HostStyle::parse(&style);
                    let (w, h) = TextLayout::new(&mut f.borrow_mut(), &text, &hs.style()).size();
                    vec![w, h]
                })?,
            )?;
            let f = shared_fonts.clone();
            host.set(
                "words",
                Function::new(ctx.clone(), move |text: String, style: String| -> String {
                    let hs = HostStyle::parse(&style);
                    let (words, (width, height)) = crate::vector::layout_words(&mut f.borrow_mut(), &text, &hs.style());
                    serde_json::json!({ "words": words, "width": width, "height": height }).to_string()
                })?,
            )?;
            host.set(
                "pathBounds",
                Function::new(ctx.clone(), move |ctx: Ctx<'_>, d: String| -> rquickjs::Result<Vec<f64>> {
                    crate::vector::Prepared::path_bounds(&d).map(|b| b.to_vec()).map_err(|e| rquickjs::Exception::throw_message(&ctx, &format!("path(): {e}")))
                })?,
            )?;
            let s = state.clone();
            host.set(
                "media",
                Function::new(ctx.clone(), move |ctx: Ctx<'_>, file: String, from: String, what: String| -> rquickjs::Result<String> {
                    let root = s.borrow().root.clone();
                    let dir = Path::new(&from).parent().unwrap_or(Path::new("")).to_path_buf();
                    let full = if Path::new(&file).is_absolute() { PathBuf::from(&file) } else { root.join(normalize(&dir.join(&file))) };
                    let fail = |msg: String| rquickjs::Exception::throw_message(&ctx, &format!("{what}(\"{file}\"): {msg}"));
                    s.borrow_mut().touched.push(normalize(&full));
                    if !full.exists() {
                        // Name the closest file in that folder: most misses are typos or a wrong "../".
                        let wanted = full.file_name().map(|f| f.to_string_lossy().into_owned()).unwrap_or_default();
                        let siblings: Vec<String> = full
                            .parent()
                            .and_then(|d| std::fs::read_dir(d).ok())
                            .map(|rd| rd.filter_map(|e| e.ok()).map(|e| e.file_name().to_string_lossy().into_owned()).collect())
                            .unwrap_or_default();
                        let hint = match crate::diag::suggest(&wanted, siblings.iter().map(String::as_str)) {
                            Some(s) => format!(" — did you mean \"{s}\"?"),
                            None if siblings.is_empty() => " — that folder does not exist; paths are relative to the script file".to_string(),
                            None => String::new(),
                        };
                        return Err(fail(format!("file not found: {}{hint}", normalize(&full).display())));
                    }
                    if what == "model" {
                        let model = crate::model::load_model(&full).map_err(|e| fail(format!("{e:#}")))?;
                        return serde_json::to_string(&model).map_err(|e| fail(e.to_string()));
                    }
                    if let Some(format) = what.strip_prefix("data:") {
                        let asset = crate::assets::load(format, &full).map_err(|e| fail(format!("{e:#}")))?;
                        return Ok(serde_json::json!({ "path": full.to_string_lossy(), "format": format, "count": asset.count, "stride": asset.stride, "bounds": asset.bounds }).to_string());
                    }
                    if let Some(rate) = what.strip_prefix("voice:") {
                        let rate: f64 = rate.parse().map_err(|_| fail("bad rate".into()))?;
                        let v = crate::media::voice_features(&full, rate).map_err(|e| fail(format!("{e:#}")))?;
                        return serde_json::to_string(&v).map_err(|e| fail(e.to_string()));
                    }
                    if what == "picture" {
                        let (w, h) = crate::media::picture_size(&full).map_err(|e| fail(format!("{e:#}")))?;
                        return Ok(serde_json::json!({ "path": full.to_string_lossy(), "width": w, "height": h }).to_string());
                    }
                    let info = crate::media::probe(&full).map_err(|e| fail(format!("{e:#}")))?;
                    Ok(serde_json::json!({
                        "path": info.path,
                        "duration": info.duration,
                        "width": info.video.as_ref().map(|v| v.width),
                        "height": info.video.as_ref().map(|v| v.height),
                        "fps": info.video.as_ref().map(|v| v.fps),
                        "hasVideo": info.video.is_some(),
                        "hasAudio": info.has_audio,
                    })
                    .to_string())
                })?,
            )?;
            let s = state.clone();
            host.set(
                "read",
                Function::new(ctx.clone(), move |ctx: Ctx<'_>, file: String, from: String| -> rquickjs::Result<String> {
                    let root = s.borrow().root.clone();
                    let dir = Path::new(&from).parent().unwrap_or(Path::new("")).to_path_buf();
                    let rel = normalize(&dir.join(&file));
                    let full = root.join(&rel);
                    s.borrow_mut().touched.push(normalize(&full));
                    match std::fs::read_to_string(&full) {
                        Ok(text) => Ok(format!("{}\n{}", display_path(&root, &rel.to_string_lossy()), text)),
                        Err(e) => Err(rquickjs::Exception::throw_message(&ctx, &format!("load(\"{file}\"): cannot read {}: {e}", full.display()))),
                    }
                })?,
            )?;
            let (s, f) = (state.clone(), shared_fonts.clone());
            host.set(
                "font",
                Function::new(ctx.clone(), move |ctx: Ctx<'_>, file: String, from: String| -> rquickjs::Result<String> {
                    let root = s.borrow().root.clone();
                    let dir = Path::new(&from).parent().unwrap_or(Path::new("")).to_path_buf();
                    let full = root.join(normalize(&dir.join(&file)));
                    let bytes = std::fs::read(&full)
                        .map_err(|e| rquickjs::Exception::throw_message(&ctx, &format!("loadFont(\"{file}\"): cannot read {}: {e}", full.display())))?;
                    match f.borrow_mut().load_file(bytes).into_iter().next() {
                        Some(name) => Ok(name),
                        None => Err(rquickjs::Exception::throw_message(&ctx, &format!("loadFont(\"{file}\"): not a font file the engine can read (use .ttf or .otf)"))),
                    }
                })?,
            )?;
            let s = state.clone();
            host.set(
                "generate",
                Function::new(ctx.clone(), move |ctx: Ctx<'_>, provider: String, request: String, from: String| -> rquickjs::Result<String> {
                    let root = s.borrow().root.clone();
                    let dir = root.join(normalize(Path::new(&from).parent().unwrap_or(Path::new(""))));
                    match crate::generate::resolve(&dir, &provider, &request) {
                        Ok(path) => Ok(path.to_string_lossy().into_owned()),
                        Err(e) => Err(rquickjs::Exception::throw_message(&ctx, &format!("generate(\"{provider}\"): {e:#}"))),
                    }
                })?,
            )?;
            let layer = overrides_text.clone();
            host.set("overrides", Function::new(ctx.clone(), move || -> String { layer.clone() })?)?;
            host.set(
                "option",
                Function::new(ctx.clone(), move |name: String| -> String {
                    match name.as_str() {
                        "tier" if REALTIME_ONLY.load(std::sync::atomic::Ordering::Relaxed) => "realtime".to_string(),
                        "rays" if HARDWARE_RAYS.load(std::sync::atomic::Ordering::Relaxed) => "hardware".to_string(),
                        "quality" if FAST_RENDER.load(std::sync::atomic::Ordering::Relaxed) => "fast".to_string(),
                        _ => String::new(),
                    }
                })?,
            )?;
            SURFACES.with(|all| all.borrow_mut().clear());
            host.set(
                "solid",
                Function::new(ctx.clone(), move |ctx: Ctx<'_>, json: String, cell: f64, tolerance: f64| -> rquickjs::Result<String> {
                    host_solid(&json, cell, tolerance).map_err(|m| rquickjs::Exception::throw_message(&ctx, &m))
                })?,
            )?;
            host.set(
                "surface",
                Function::new(ctx.clone(), move |ctx: Ctx<'_>, json: String| -> rquickjs::Result<u32> {
                    host_surface(&json).map_err(|m| rquickjs::Exception::throw_message(&ctx, &m))
                })?,
            )?;
            host.set(
                "query",
                Function::new(ctx.clone(), move |ctx: Ctx<'_>, id: u32, json: String| -> rquickjs::Result<String> {
                    host_query(id, &json).map_err(|m| rquickjs::Exception::throw_message(&ctx, &m))
                })?,
            )?;
            host.set(
                "checkParts",
                Function::new(ctx.clone(), move |ctx: Ctx<'_>, json: String, angle: f64| -> rquickjs::Result<String> {
                    host_check_parts(&json, angle).map_err(|m| rquickjs::Exception::throw_message(&ctx, &m))
                })?,
            )?;
            host.set(
                "bake",
                Function::new(ctx.clone(), move |ctx: Ctx<'_>, json: String| -> rquickjs::Result<String> {
                    host_bake(&json).map_err(|m| rquickjs::Exception::throw_message(&ctx, &m))
                })?,
            )?;
            host.set(
                "bvh",
                Function::new(ctx.clone(), move |ctx: Ctx<'_>, json: String| -> rquickjs::Result<String> {
                    host_bvh(&json).map_err(|m| rquickjs::Exception::throw_message(&ctx, &m))
                })?,
            )?;
            let s = state.clone();
            host.set(
                "scene",
                Function::new(ctx.clone(), move |ctx: Ctx<'_>, file: String, from: String, view: String| -> rquickjs::Result<String> {
                    let root = s.borrow().root.clone();
                    let dir = Path::new(&from).parent().unwrap_or(Path::new("")).to_path_buf();
                    let full = if Path::new(&file).is_absolute() { PathBuf::from(&file) } else { root.join(normalize(&dir.join(&file))) };
                    s.borrow_mut().touched.push(normalize(&full));
                    host_scene(&full, &view).map_err(|m| rquickjs::Exception::throw_message(&ctx, &m))
                })?,
            )?;
            let s = state.clone();
            host.set(
                "inlineScene",
                Function::new(ctx.clone(), move |ctx: Ctx<'_>, ops: String, from: String, view: String| -> rquickjs::Result<String> {
                    let dir = s.borrow().root.join(Path::new(&from).parent().unwrap_or(Path::new("")));
                    host_inline_scene(&ops, &dir, Some(&view)).map_err(|m| rquickjs::Exception::throw_message(&ctx, &m))
                })?,
            )?;
            let s = state.clone();
            host.set(
                "inspectScene",
                Function::new(ctx.clone(), move |ctx: Ctx<'_>, ops: String, from: String| -> rquickjs::Result<String> {
                    let dir = s.borrow().root.join(Path::new(&from).parent().unwrap_or(Path::new("")));
                    host_inline_scene(&ops, &dir, None).map_err(|m| rquickjs::Exception::throw_message(&ctx, &m))
                })?,
            )?;
            let s = state.clone();
            host.set(
                "emit",
                Function::new(ctx.clone(), move |name: String, data: String| {
                    s.borrow_mut().emitted.push((name, data));
                })?,
            )?;
            let s = state.clone();
            host.set(
                "log",
                Function::new(ctx.clone(), move |msg: String| {
                    eprintln!("[script] {msg}");
                    s.borrow_mut().logs.push(msg);
                })?,
            )?;
            host.set(
                "shaderFunction",
                Function::new(ctx.clone(), |ctx: Ctx<'_>, name: String| -> rquickjs::Result<String> {
                    crate::studies::function(&name).map(str::to_owned).map_err(|e| rquickjs::Exception::throw_message(&ctx, &e.to_string()))
                })?,
            )?;
            host.set(
                "study",
                Function::new(ctx.clone(), |ctx: Ctx<'_>, id: String| -> rquickjs::Result<String> {
                    crate::studies::kernel(&id).map_err(|e| rquickjs::Exception::throw_message(&ctx, &e.to_string()))
                })?,
            )?;
            crate::scene::readback::install_geometry(&ctx, &host)?;
            crate::scene::cloth::install(&ctx, &host)?;
            if matches!(export, Export::Checks) {
                crate::scene::rehearsal::install(&ctx, &host, root.clone())?;
                crate::scene::readback::install(&ctx, &host, path.clone())?;
            }
            ctx.globals().set("__sw", host)?;
            // QuickJS embeds no browser console. Forward to the existing stderr
            // log so JSON on stdout remains parseable. Preserve non-finite values.
            ctx.eval::<(), _>(r#"
                (() => {
                    const pretty = x => {
                        if (typeof x !== 'object' || x === null) return String(x);
                        try {
                            return JSON.stringify(x, (k,v) => {
                                if (typeof v === 'number' && !Number.isFinite(v)) return String(v);
                                if (typeof v === 'bigint') return String(v)+'n';
                                if (ArrayBuffer.isView(v)) return Array.from(v);
                                return v;
                            });
                        } catch { return '[unserializable object]'; }
                    };
                    const log = (...values) => __sw.log(values.map(pretty).join(' '));
                    globalThis.console = {
                        log, info:log, debug:log, warn:log, error:log, table:log, dir:log,
                        assert(cond,...args) { if (!cond) log('Assertion failed',...args); }
                    };
                })()
            "#)?;

            let main_src = std::fs::read_to_string(&path)?;
            let (js, info) = preview::compile(state.borrow().preview.as_ref(), &main, &display_path(&root, &main), &main_src).map_err(Failure::one)?;
            state.borrow_mut().sources.insert(main.clone(), info);

            let run = || -> rquickjs::Result<String> {
                let (module, promise) = Module::declare(ctx.clone(), main.clone(), js)?.eval()?;
                promise.finish::<()>()?;
                if let Export::Study(times) = &export {
                    let probe: rquickjs::Value = module.get("study")?;
                    if probe.is_undefined() && state.borrow().logs.is_empty() {
                        return Err(rquickjs::Exception::throw_message(&ctx,
                            "Add export const study = (t:number) => ({...}) or console.log(...) to this script"));
                    }
                    let sample: Function = ctx.eval(r#"
                        (probe,times) => {
                            if (probe === undefined) return "[]";
                            if (typeof probe !== 'function')
                                throw Error("Use export const study = (t:number) => ({...})");
                            const rows = JSON.parse(times).map(time => {
                                const value = probe(time);
                                if (value === undefined || typeof value === 'function' ||
                                    typeof value === 'symbol' || typeof value?.then === 'function')
                                    throw Error("study("+time+") must return a synchronous JSON value");
                                // Snapshot now. Many solvers reuse scratch arrays.
                                return JSON.stringify({time,value}, (k,v) => {
                                    if (typeof v === 'number' && !Number.isFinite(v))
                                        throw Error("study("+time+") returned "+v+" at "+k);
                                    if (typeof v === 'bigint')
                                        throw Error("study("+time+") returned a BigInt at "+k+", convert to a string");
                                    return ArrayBuffer.isView(v) ? Array.from(v) : v;
                                });
                            });
                            return '['+rows.join(',')+']';
                        }
                    "#)?;
                    return sample.call((probe, serde_json::to_string(times).unwrap()));
                }
                let default: rquickjs::Value = module.get("default")?;
                if matches!(export, Export::Checks) {
                    let checks: rquickjs::Value = module.get("checks")?;
                    if checks.is_undefined() {
                        return Ok("null".into());
                    }
                    let check = checks.as_function().ok_or_else(|| rquickjs::Exception::throw_message(&ctx, "export const checks = rehearse({...}) from scenewright/rehearse"))?;
                    let result: rquickjs::Value = check.call((default,))?;
                    return ctx.json_stringify(result)?.ok_or(rquickjs::Error::Unknown)?.to_string();
                }
                if matches!(export, Export::Operations) {
                    if !default.is_array() {
                        return Err(rquickjs::Exception::throw_message(&ctx, "a scene program must default-export an array of operations"));
                    }
                    return ctx.json_stringify(default)?.ok_or(rquickjs::Error::Unknown)?.to_string();
                }
                if default.is_undefined() {
                    return Err(rquickjs::Exception::throw_message(&ctx, "the script has no default export. End it with `export default video({ … }, () => …)` (a film) or `export default element({ … }, () => …)` (a 3D element)"));
                }
                // A file that exports an element is checked and rendered as a turntable film of it.
                let default = match ctx.globals().get::<_, Function>("__swFilmOf") {
                    Ok(film_of) => film_of.call::<_, rquickjs::Value>((default,))?,
                    Err(_) => default,
                };
                ctx.json_stringify(default)?.ok_or(rquickjs::Error::Unknown)?.to_string()
            };
            // What a limit looks like from inside: QuickJS reports some of them only as an
            // "unknown error". Name the limit, and what usually fills it.
            // (The runtime cannot be asked how much memory it uses from in here: it is busy.)
            let limit_hit = |base: String| -> String {
                let limit = SCRIPT_MEMORY.with(|m| *m) as u64;
                if timed_out.get() {
                    format!("the script ran longer than {SCRIPT_SECONDS} s and was stopped ({base})")
                } else if base.contains("out of memory") || base.contains("unknown error") {
                    format!("the script ran out of memory: a script may use {:.1} GB ({base})", limit as f64 / 1e9)
                } else {
                    base
                }
            };
            match run().catch(&ctx) {
                Ok(json) => Ok(serde_json::from_str(&json)?),
                Err(err) => {
                    let st = state.borrow();
                    if let Some(d) = &st.load_error {
                        return Err(Failure::one(d.clone()).into());
                    }
                    let (message, stack) = match &err {
                        CaughtError::Exception(e) => (e.message().unwrap_or_else(|| "script threw an exception".into()), e.stack().unwrap_or_default()),
                        other => (other.to_string(), String::new()),
                    };
                    if std::env::var_os("SW_SCRIPT_STACK").is_some() {
                        eprintln!("{message}\n{stack}");
                    }
                    let message = limit_hit(message);
                    let memory = message.starts_with("the script ran out of memory");
                    let frames = parse_stack(&stack);
                    let mut sites = Vec::new();
                    let mut callee = String::new();
                    for (func, file, line, col) in &frames {
                        if let (false, Some(info)) = (is_lib(file), st.sources.get(file)) {
                            sites.push(info.site(*line, *col, &callee).0);
                        }
                        callee = func.clone();
                    }
                    let mut d = Diagnostic::error(message).stack(&sites);
                    if memory {
                        d = d.note("long motion written as keyframes is the usual cause (thousands of [t, value] entries per signal): sample it with sampled(fn, { rate }) — a few percent of the size — or use race()/cameras(), which already do");
                    }
                    if let Some(site) = sites.first() {
                        if let Some(info) = st.sources.values().find(|i| i.display == site.file) {
                            if let Some(l) = info.lines.get(site.line as usize - 1) {
                                d = d.source(l.clone());
                            }
                        }
                    }
                    Err(Failure::one(d).into())
                }
            }
        })
    })();
    // The runtime is gone; take the fonts back.
    *fonts = Rc::try_unwrap(shared_fonts).map(RefCell::into_inner).unwrap_or_default();
    let st = std::mem::take(&mut *state.borrow_mut());
    Ok((result?, st, path, layer_file, started.elapsed().as_secs_f64() * 1e3))
}

#[cfg(not(target_arch = "wasm32"))]
pub(crate) fn run_uncached_film(path: &Path, fonts: &mut Fonts) -> Result<ScriptOutput> {
    run_script_now(path, fonts, None)
}

#[cfg(not(target_arch = "wasm32"))]
fn run_script_now(path: &Path, fonts: &mut Fonts, preview: Option<PreviewCompiler>) -> Result<ScriptOutput> {
    let (mut json, st, path, layer_file, run_ms) = run_module(path, fonts, Export::Film, preview)?;
    map_provenance(&mut json, &st.sources);
    let graph: Graph = serde_json::from_value(json.clone()).map_err(|e| {
        Failure::one(
            Diagnostic::error(format!("the script's default export is not a valid video graph: {e}"))
                .note("the default export must be the value returned by video({ size, fps, duration }, () => outputNode)"),
        )
    })?;
    let mut files = vec![path.clone()];
    files.extend(st.touched.iter().cloned());
    files.push(layer_file);
    files.sort();
    files.dedup();
    let overrides_applied = graph.editable.iter().filter(|e| e.overridden).count();
    Ok(ScriptOutput { graph, json, timings: ScriptTimings { run_ms }, logs: st.logs.clone(), emitted: st.emitted.clone(), files, overrides_applied })
}
