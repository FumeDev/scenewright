//! Kernel front-end: user WGSL → validated, reflected, bound, ready for the GPU.
//!
//! A kernel is ordinary WGSL with no entry points and no `@group/@binding` attributes:
//!
//! ```wgsl
//! struct Params { strength: f32, tint: vec3f }       // optional uniforms, set by name from the graph
//! var src: texture_2d<f32>;                          // inputs, bound by name from the graph
//! var<storage, read> particles: array<Particle>;
//! fn image(uv: vec2f, t: f32, p: Params) -> vec4f { … }
//! ```
//!
//! The engine appends its own code AFTER the user's, so every diagnostic line is the user's line.
//! It then assigns binding slots in the parsed module and hands the IR straight to wgpu.
//!
//! Kernel shapes (trailing `t: f32` and `p: Params` arguments are each optional):
//!   image    fn image(uv: vec2f, t, p) -> vec4f
//!   compute  fn step(i: u32, t, p)            and optionally fn init(i: u32, t, p)
//!   draw     fn vertex(instance: u32, vertex: u32, t, p) -> V     (V has @builtin(position))
//!            fn fragment(v: V, t, p) -> vec4f

use naga::valid::{Capabilities, ValidationFlags, Validator};
use naga::{AddressSpace, Handle, ImageClass, ImageDimension, Module, ScalarKind, StorageAccess, Type, TypeInner};

use crate::diag::{suggest, Diagnostic, Site};
use crate::graph::Kernel;

pub const STD_WGSL: &str = include_str!("../../../lib/std.wgsl");

const COMMON: &str = r#"
// ---- engine code (appended after the kernel; kernel line numbers are unchanged) ----
struct SwFrame { time: f32, dt: f32, frame: u32, count: u32, resolution: vec2f, row: u32, sample: u32, physical: vec2f, samples: u32, iteration: u32 }
@group(0) @binding(0) var<uniform> sw: SwFrame;
@group(0) @binding(2) var linear_sampler: sampler;
@group(0) @binding(3) var nearest_sampler: sampler;
@group(0) @binding(4) var shadow_sampler: sampler_comparison;
@group(0) @binding(5) var repeat_sampler: sampler;
"#;

/// Size in bytes of the `sw` uniform.
pub const FRAME_UNIFORM_SIZE: u64 = 48;

#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub enum KernelKind {
    Image,
    Compute { step: String, init: Option<String> },
    /// `depth_only`: no color is written, so only `fn vertex` is needed.
    Draw { depth_only: bool },
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Scalar {
    F32,
    I32,
    U32,
}

#[derive(Clone, Debug)]
pub struct ParamInfo {
    pub name: String,
    pub ty: String,
    pub offset: u32,
    pub components: u32,
    pub scalar: Scalar,
}

/// One scalar or vector field of a buffer element: where it sits and how many numbers it holds.
#[derive(Clone, Debug, PartialEq)]
pub struct FieldInfo {
    pub name: String,
    pub offset: u32,
    pub components: u32,
    pub scalar: Scalar,
}

#[derive(Clone, Debug, PartialEq)]
pub enum ResourceKind {
    Texture,
    /// `texture_depth_2d`: the depth buffer of a draw node, bound as "id#depth".
    DepthTexture,
    /// `acceleration_structure`: the GPU's ray-tracing structure of a buffer made with `rays`.
    Accel,
    Storage {
        read_only: bool,
        /// Bytes per element (runtime-sized array) or total bytes (fixed type).
        stride: u32,
        runtime_array: bool,
        /// Fields of one element in declaration order (empty if the layout is not a flat struct).
        fields: Vec<FieldInfo>,
    },
}

fn flat_fields(module: &Module, ty: Handle<Type>) -> Vec<FieldInfo> {
    let leaf = |inner: &TypeInner, offset: u32, name: &str| -> Option<FieldInfo> {
        let (components, scalar) = match inner {
            TypeInner::Scalar(s) => (1, *s),
            TypeInner::Vector { size, scalar } => (*size as u32, *scalar),
            _ => return None,
        };
        let scalar = match scalar.kind {
            ScalarKind::Float => Scalar::F32,
            ScalarKind::Sint => Scalar::I32,
            ScalarKind::Uint => Scalar::U32,
            _ => return None,
        };
        Some(FieldInfo { name: name.to_string(), offset, components, scalar })
    };
    match &module.types[ty].inner {
        TypeInner::Struct { members, .. } => members
            .iter()
            .map(|m| leaf(&module.types[m.ty].inner, m.offset, m.name.as_deref().unwrap_or("")))
            .collect::<Option<Vec<_>>>()
            .unwrap_or_default(),
        other => leaf(other, 0, "value").into_iter().collect(),
    }
}

#[derive(Clone, Debug)]
pub struct ResourceInfo {
    pub name: String,
    pub kind: ResourceKind,
    pub binding: u32,
}

#[derive(Clone)]
pub struct CompiledKernel {
    pub module: Module,
    pub params: Vec<ParamInfo>,
    /// Byte size of the Params uniform, 0 if the kernel has none.
    pub params_size: u32,
    pub resources: Vec<ResourceInfo>,
    /// Resources the kernel file declares but this kernel shape never touches. Binding them is
    /// allowed and ignored, so one bind set can serve every node that shares the file.
    pub unused: Vec<String>,
    pub has_init: bool,
    /// An image kernel returning a struct of `vec4f` layers: the layers' names, in order (the
    /// first is the node's own texture). Empty for a kernel that returns one `vec4f`.
    pub outputs: Vec<String>,
    /// Does the kernel read the clock (`sw.time`, `sw.frame`, or a `t` argument)? If not, and its
    /// inputs do not change either, its result is the same on every frame.
    pub reads_clock: bool,
}

/// Does any reachable function read `sw.time` or `sw.frame` (or copy the whole `sw` struct)?
fn reads_clock(module: &Module) -> bool {
    let Some((sw, _)) = module.global_variables.iter().find(|(_, g)| g.name.as_deref() == Some("sw")) else { return false };
    let scan = |f: &naga::Function| {
        f.expressions.iter().any(|(_, e)| match e {
            naga::Expression::AccessIndex { base, index } => matches!(f.expressions[*base], naga::Expression::GlobalVariable(g) if g == sw) && matches!(index, 0 | 2),
            naga::Expression::Load { pointer } => matches!(f.expressions[*pointer], naga::Expression::GlobalVariable(g) if g == sw),
            _ => false,
        })
    };
    module.functions.iter().any(|(_, f)| scan(f)) || module.entry_points.iter().any(|e| scan(&e.function))
}

struct Mapper<'a> {
    kernel: &'a Kernel,
}

impl Mapper<'_> {
    fn site(&self, offset: usize) -> Option<(Site, String)> {
        let src = &self.kernel.code;
        if offset > src.len() {
            return None;
        }
        let before = &src[..offset];
        let line = before.matches('\n').count() as u32 + 1;
        let line_start = before.rfind('\n').map(|i| i + 1).unwrap_or(0);
        let col = (offset - line_start) as u32 + 1;
        let text = src[line_start..].lines().next().unwrap_or("").to_string();
        let file = self.kernel.file.clone().unwrap_or_else(|| "<kernel>".into());
        Some((Site { file, line: self.kernel.line + line - 1, col }, text))
    }

    fn diag(&self, offset: Option<usize>, message: String) -> Diagnostic {
        let d = Diagnostic::error(message);
        match offset.and_then(|o| self.site(o)) {
            Some((site, text)) => d.at(site).source(text),
            None => {
                let file = self.kernel.file.clone().unwrap_or_else(|| "<kernel>".into());
                d.at(Site { file, line: self.kernel.line, col: 0 })
            }
        }
    }
}

/// Split the std library into (name, deps, code) items.
fn std_items() -> Vec<(&'static str, Vec<&'static str>, &'static str)> {
    let mut out = Vec::new();
    let mut rest = STD_WGSL;
    while let Some(start) = rest.find("//# ") {
        let after = &rest[start + 4..];
        let header_end = after.find('\n').unwrap_or(after.len());
        let header = &after[..header_end];
        let body_start = start + 4 + header_end;
        let next = rest[body_start..].find("//# ").map(|i| body_start + i).unwrap_or(rest.len());
        let (name, deps) = match header.split_once(':') {
            Some((n, d)) => (n.trim(), d.split_whitespace().collect()),
            None => (header.trim(), vec![]),
        };
        out.push((name, deps, &rest[body_start..next]));
        rest = &rest[next..];
    }
    out
}

/// Does the user's code define `fn name` or `const name`?
fn defines(src: &str, name: &str) -> bool {
    for kw in ["fn", "const"] {
        let mut from = 0;
        while let Some(i) = src[from..].find(kw) {
            let at = from + i;
            from = at + kw.len();
            let before_ok = at == 0 || !src.as_bytes()[at - 1].is_ascii_alphanumeric() && src.as_bytes()[at - 1] != b'_';
            let rest = &src[at + kw.len()..];
            let trimmed = rest.trim_start();
            if !before_ok || trimmed.len() == rest.len() || !trimmed.starts_with(name) {
                continue;
            }
            let after = trimmed[name.len()..].chars().next();
            if !matches!(after, Some(c) if c.is_alphanumeric() || c == '_') {
                return true;
            }
        }
    }
    false
}

/// Names of std-library items a kernel can call.
pub fn std_names() -> Vec<&'static str> {
    std_items().into_iter().map(|(n, _, _)| n).filter(|n| n.chars().all(|c| c.is_alphanumeric() || c == '_')).collect()
}

fn std_for(user: &str) -> String {
    let items = std_items();
    let mut dropped: Vec<&str> = items.iter().filter(|(n, _, _)| defines(user, n)).map(|(n, _, _)| *n).collect();
    // Drop anything that depends on a dropped item (its signature may no longer match).
    loop {
        let more: Vec<&str> = items
            .iter()
            .filter(|(n, deps, _)| !dropped.contains(n) && deps.iter().any(|d| dropped.contains(d)))
            .map(|(n, _, _)| *n)
            .collect();
        if more.is_empty() {
            break;
        }
        dropped.extend(more);
    }
    items.iter().filter(|(n, _, _)| !dropped.contains(n)).map(|(_, _, code)| *code).collect()
}

fn type_name(module: &Module, ty: Handle<Type>) -> String {
    let t = &module.types[ty];
    if let Some(n) = &t.name {
        return n.clone();
    }
    match &t.inner {
        TypeInner::Scalar(s) => scalar_name(*s).to_string(),
        TypeInner::Vector { size, scalar } => format!("vec{}{}", *size as u32, &scalar_name(*scalar)[..1]),
        TypeInner::Matrix { columns, rows, .. } => format!("mat{}x{}f", *columns as u32, *rows as u32),
        other => format!("{other:?}"),
    }
}

fn scalar_name(s: naga::Scalar) -> &'static str {
    match s.kind {
        ScalarKind::Float => "f32",
        ScalarKind::Sint => "i32",
        ScalarKind::Uint => "u32",
        ScalarKind::Bool => "bool",
        _ => "?",
    }
}

fn is_scalar(module: &Module, ty: Handle<Type>, kind: ScalarKind) -> bool {
    matches!(&module.types[ty].inner, TypeInner::Scalar(s) if s.kind == kind && s.width == 4)
}

fn is_vecf(module: &Module, ty: Handle<Type>, n: u32) -> bool {
    matches!(&module.types[ty].inner, TypeInner::Vector { size, scalar } if *size as u32 == n && scalar.kind == ScalarKind::Float)
}

fn is_struct(module: &Module, ty: Handle<Type>) -> bool {
    matches!(&module.types[ty].inner, TypeInner::Struct { .. })
}

struct Sig {
    has_t: bool,
    params: Option<Handle<Type>>,
    result: Option<Handle<Type>>,
    lead: Vec<Handle<Type>>,
}

/// Find `name` and split its arguments into `lead` leading args, optional `t: f32`, optional Params struct.
fn signature(module: &Module, name: &str, lead: usize, shape: &str) -> Result<Sig, String> {
    let Some((_, f)) = module.functions.iter().find(|(_, f)| f.name.as_deref() == Some(name)) else {
        let have: Vec<&str> = module
            .functions
            .iter()
            .filter_map(|(_, f)| f.name.as_deref())
            .filter(|n| !n.starts_with("sw_") && !std_names().contains(n))
            .collect();
        let mut msg = format!("kernel must define `{shape}`");
        if let Some(s) = suggest(name, have.iter().copied()) {
            msg.push_str(&format!(" — found `fn {s}`; did you mean to name it `{name}`?"));
        } else if !have.is_empty() {
            msg.push_str(&format!(" — it defines: {}", have.join(", ")));
        }
        return Err(msg);
    };
    let args: Vec<Handle<Type>> = f.arguments.iter().map(|a| a.ty).collect();
    if args.len() < lead {
        return Err(format!("`fn {name}` has {} argument(s); expected `{shape}`", args.len()));
    }
    let tail = &args[lead..];
    let (has_t, params) = match tail {
        [] => (false, None),
        [a] if is_scalar(module, *a, ScalarKind::Float) => (true, None),
        [a] if is_struct(module, *a) => (false, Some(*a)),
        [a, b] if is_scalar(module, *a, ScalarKind::Float) && is_struct(module, *b) => (true, Some(*b)),
        _ => {
            let got: Vec<String> = args.iter().map(|a| type_name(module, *a)).collect();
            return Err(format!(
                "`fn {name}({})` does not match `{shape}` (the trailing `t: f32` and `p: Params` are each optional, in that order)",
                got.join(", ")
            ));
        }
    };
    Ok(Sig { has_t, params, result: f.result.as_ref().map(|r| r.ty), lead: args[..lead].to_vec() })
}

fn call(name: &str, lead: &str, sig: &Sig) -> String {
    let mut args = vec![lead.to_string()];
    if sig.has_t {
        args.push("sw.time".into());
    }
    if sig.params.is_some() {
        args.push("sw_params".into());
    }
    format!("{name}({})", args.join(", "))
}

fn parse(src: &str, map: &Mapper) -> Result<Module, Vec<Diagnostic>> {
    naga::front::wgsl::parse_str(src).map_err(|e| {
        let off = e.location(src).map(|l| l.offset as usize);
        let mut labels = e.labels();
        let first = labels.next().map(|(_, m)| m.to_string()).unwrap_or_default();
        let msg = if first.is_empty() || e.message().contains(&first) { e.message().to_string() } else { format!("{} ({first})", e.message()) };
        let mut d = map.diag(off, msg);
        for (_, m) in labels {
            if !m.is_empty() {
                d = d.note(m.to_string());
            }
        }
        // An unknown name that is close to a library function: say which.
        if let Some(name) = e.message().split("identifier: `").nth(1).and_then(|r| r.split('`').next()) {
            if let Some(s) = suggest(name, std_names().into_iter()) {
                d = d.note(format!("did you mean `{s}`? (kernel library: {})", std_names().join(", ")));
            } else {
                d = d.note(format!("kernel library functions: {}", std_names().join(", ")));
            }
        }
        if off.map(|o| o > map.kernel.code.len()).unwrap_or(false) {
            d = d.note("the error is in engine-generated code; this usually means a kernel function has the wrong argument or return types");
        }
        vec![d]
    })
}

/// Validate, reflect and prepare a kernel. All problems are reported against the user's source.
pub fn compile_kernel(kind: &KernelKind, kernel: &Kernel) -> Result<CompiledKernel, Vec<Diagnostic>> {
    let map = Mapper { kernel };
    let user = &kernel.code;
    let mut base = String::with_capacity(user.len() + STD_WGSL.len() + 2048);
    base.push_str(user);
    base.push('\n');
    base.push_str(COMMON);
    base.push_str(&std_for(user));

    // Pass 1: parse the kernel + library to learn the function signatures.
    let m1 = parse(&base, &map)?;
    let fail = |msg: String| vec![map.diag(None, msg)];

    let mut params_ty: Option<Handle<Type>> = None;
    let mut merge = |p: Option<Handle<Type>>, m: &Module| -> Result<(), String> {
        match (params_ty, p) {
            (Some(a), Some(b)) if a != b => Err(format!(
                "kernel functions take different parameter structs (`{}` and `{}`); use one `Params` struct for all of them",
                type_name(m, a),
                type_name(m, b)
            )),
            (None, Some(b)) => {
                params_ty = Some(b);
                Ok(())
            }
            _ => Ok(()),
        }
    };

    let mut wrapper = String::new();
    let mut has_init = false;
    let mut outputs: Vec<String> = Vec::new();
    match kind {
        KernelKind::Image => {
            let shape = "fn image(uv: vec2f, t: f32, p: Params) -> vec4f";
            let sig = signature(&m1, "image", 1, shape).map_err(&fail)?;
            if !is_vecf(&m1, sig.lead[0], 2) {
                return Err(fail(format!("`fn image`: first argument must be `uv: vec2f`, got `{}`", type_name(&m1, sig.lead[0]))));
            }
            // One picture (vec4f), or several layers made by the same work (a struct of vec4f).
            let layers: Option<Vec<String>> = match sig.result.map(|r| &m1.types[r].inner) {
                Some(TypeInner::Struct { members, .. }) if !members.is_empty() && members.len() <= 8 && members.iter().all(|m| is_vecf(&m1, m.ty, 4)) => {
                    Some(members.iter().map(|m| m.name.clone().unwrap_or_default()).collect())
                }
                _ => None,
            };
            match (sig.result, &layers) {
                (Some(r), None) if is_vecf(&m1, r, 4) => {}
                (Some(_), Some(_)) => {}
                (Some(r), None) => return Err(fail(format!("`fn image` must return vec4f (linear RGBA), or a struct of up to 8 vec4f layers, but returns `{}`", type_name(&m1, r)))),
                (None, _) => return Err(fail("`fn image` must return vec4f (linear RGBA)".into())),
            }
            merge(sig.params, &m1).map_err(&fail)?;
            wrapper.push_str(
                "@vertex fn sw_vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {\n\
                     let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u));\n\
                     return vec4f(p.x * 2.0 - 1.0, 1.0 - p.y * 2.0, 0.0, 1.0);\n}\n",
            );
            match &layers {
                None => wrapper.push_str(&format!(
                    "@fragment fn sw_fs(@builtin(position) pos: vec4f) -> @location(0) vec4f {{\n    return {};\n}}\n",
                    call("image", "pos.xy / sw.physical", &sig)
                )),
                Some(names) => {
                    let fields: Vec<String> = (0..names.len()).map(|k| format!("@location({k}) sw_l{k}: vec4f")).collect();
                    let values: Vec<String> = names.iter().map(|n| format!("sw_r.{n}")).collect();
                    wrapper.push_str(&format!(
                        "struct SwLayers {{ {} }}\n@fragment fn sw_fs(@builtin(position) pos: vec4f) -> SwLayers {{\n    let sw_r = {};\n    return SwLayers({});\n}}\n",
                        fields.join(", "),
                        call("image", "pos.xy / sw.physical", &sig),
                        values.join(", ")
                    ));
                    outputs = names.clone();
                }
            }
        }
        KernelKind::Compute { step, init } => {
            let mut entries = vec![("sw_step", step.as_str())];
            if let Some(i) = init {
                entries.push(("sw_init", i.as_str()));
                has_init = true;
            }
            for (entry, name) in entries {
                let shape = format!("fn {name}(i: u32, t: f32, p: Params)");
                let sig = signature(&m1, name, 1, &shape).map_err(&fail)?;
                if !is_scalar(&m1, sig.lead[0], ScalarKind::Uint) {
                    return Err(fail(format!("`fn {name}`: first argument must be the element index `i: u32`, got `{}`", type_name(&m1, sig.lead[0]))));
                }
                if sig.result.is_some() {
                    return Err(fail(format!("`fn {name}` must not return a value; write results into a `var<storage, read_write>` buffer")));
                }
                merge(sig.params, &m1).map_err(&fail)?;
                wrapper.push_str(&format!(
                    "@compute @workgroup_size(64) fn {entry}(@builtin(global_invocation_id) id: vec3u) {{\n\
                         let i = id.y * sw.row + id.x;\n\
                         if (i < sw.count) {{ {}; }}\n}}\n",
                    call(name, "i", &sig)
                ));
            }
        }
        KernelKind::Draw { depth_only } => {
            let vshape = "fn vertex(instance: u32, vertex: u32, t: f32, p: Params) -> V  (V: a struct with `@builtin(position) position: vec4f`)";
            let vs = signature(&m1, "vertex", 2, vshape).map_err(&fail)?;
            for (i, what) in [(0, "instance"), (1, "vertex")] {
                if !is_scalar(&m1, vs.lead[i], ScalarKind::Uint) {
                    return Err(fail(format!("`fn vertex`: argument {} must be `{what}: u32`, got `{}`", i + 1, type_name(&m1, vs.lead[i]))));
                }
            }
            let Some(vty) = vs.result.filter(|r| is_struct(&m1, *r)) else {
                return Err(fail(format!("`fn vertex` must return a struct. Expected `{vshape}`")));
            };
            let has_position = match &m1.types[vty].inner {
                TypeInner::Struct { members, .. } => members
                    .iter()
                    .any(|m| matches!(m.binding, Some(naga::Binding::BuiltIn(naga::BuiltIn::Position { .. })))),
                _ => false,
            };
            let vname = type_name(&m1, vty);
            if !has_position {
                return Err(fail(format!("struct `{vname}` returned by `fn vertex` needs a `@builtin(position) position: vec4f` member")));
            }
            merge(vs.params, &m1).map_err(&fail)?;
            wrapper.push_str(&format!(
                "@vertex fn sw_vs(@builtin(instance_index) sw_i: u32, @builtin(vertex_index) sw_v: u32) -> {vname} {{\n\
                     return {};\n}}\n",
                call("vertex", "sw_i, sw_v", &vs)
            ));
            if !*depth_only {
                let fshape = format!("fn fragment(v: {vname}, t: f32, p: Params) -> vec4f");
                let fsig = signature(&m1, "fragment", 1, &fshape).map_err(&fail)?;
                if fsig.lead[0] != vty {
                    return Err(fail(format!("`fn fragment`: first argument must be `v: {vname}` (what `fn vertex` returns), got `{}`", type_name(&m1, fsig.lead[0]))));
                }
                match fsig.result {
                    Some(r) if is_vecf(&m1, r, 4) => {}
                    _ => return Err(fail("`fn fragment` must return vec4f (linear RGBA)".into())),
                }
                merge(fsig.params, &m1).map_err(&fail)?;
                wrapper.push_str(&format!(
                    "@fragment fn sw_fs(sw_in: {vname}) -> @location(0) vec4f {{\n\
                         return {};\n}}\n",
                    call("fragment", "sw_in", &fsig)
                ));
            }
        }
    }

    let mut full = base;
    if let Some(p) = params_ty {
        full.push_str(&format!("@group(0) @binding(1) var<uniform> sw_params: {};\n", type_name(&m1, p)));
    }
    full.push_str(&wrapper);

    // Pass 2: the complete module.
    let mut module = parse(&full, &map)?;

    // Reflect Params.
    let mut params = Vec::new();
    let mut params_size = 0;
    if params_ty.is_some() {
        let gv = module.global_variables.iter().find(|(_, g)| g.name.as_deref() == Some("sw_params")).map(|(_, g)| g.ty);
        if let Some(TypeInner::Struct { members, span }) = gv.map(|t| &module.types[t].inner) {
            params_size = *span;
            for m in members {
                let name = m.name.clone().unwrap_or_default();
                let (components, scalar) = match &module.types[m.ty].inner {
                    TypeInner::Scalar(s) => (1, *s),
                    TypeInner::Vector { size, scalar } => (*size as u32, *scalar),
                    _ => {
                        return Err(fail(format!(
                            "Params.{name} has type `{}`; uniform params must be f32, i32, u32, vec2f, vec3f or vec4f",
                            type_name(&module, m.ty)
                        )))
                    }
                };
                let sk = match scalar.kind {
                    ScalarKind::Float => Scalar::F32,
                    ScalarKind::Sint => Scalar::I32,
                    ScalarKind::Uint => Scalar::U32,
                    _ => return Err(fail(format!("Params.{name}: bool is not allowed in uniforms; use u32"))),
                };
                params.push(ParamInfo { ty: type_name(&module, m.ty), name, offset: m.offset, components, scalar: sk });
            }
        }
    }

    // Give every resource the kernel declares a binding slot.
    let handles: Vec<_> = module.global_variables.iter().map(|(h, _)| h).collect();
    let mut errors = Vec::new();
    let mut declared: Vec<String> = Vec::new();
    for h in handles {
        let gv = &module.global_variables[h];
        if gv.binding.is_some() {
            continue;
        }
        let name = gv.name.clone().unwrap_or_default();
        match gv.space {
            AddressSpace::Handle => match &module.types[gv.ty].inner {
                TypeInner::Image { dim: ImageDimension::D2, arrayed: false, class: ImageClass::Sampled { kind: ScalarKind::Float, multi: false } } => {}
                TypeInner::Image { dim: ImageDimension::D2, arrayed: false, class: ImageClass::Depth { multi: false } } => {}
                TypeInner::AccelerationStructure { .. } => {}
                TypeInner::Sampler { .. } => {
                    errors.push(fail(format!("`var {name}: sampler` — kernels do not declare samplers; use the built-in `linear_sampler`, `nearest_sampler`, `repeat_sampler` or `shadow_sampler` (or `sample(tex, uv)`)")));
                    continue;
                }
                _ => {
                    errors.push(fail(format!("`var {name}`: inputs must be `texture_2d<f32>`, `texture_depth_2d` or `acceleration_structure`, got `{}`", type_name(&module, gv.ty))));
                    continue;
                }
            },
            AddressSpace::Storage { .. } => {}
            AddressSpace::Uniform => {
                errors.push(fail(format!("`var<uniform> {name}` — put uniforms in the `Params` struct argument instead; the engine binds it for you")));
                continue;
            }
            _ => continue, // private / function-local globals are fine
        };
        module.global_variables[h].binding = Some(naga::ResourceBinding { group: 1, binding: declared.len() as u32 });
        declared.push(name);
    }
    if !errors.is_empty() {
        return Err(errors.into_iter().flatten().collect());
    }

    // Validate everything the user wrote, reachable or not.
    let validate = |module: &Module| -> Result<(), Vec<Diagnostic>> {
        let mut validator = Validator::new(ValidationFlags::all(), Capabilities::RAY_QUERY);
        let Err(e) = validator.validate(module) else { return Ok(()) };
        let mut msg = e.as_inner().to_string();
        let mut src: Option<&dyn std::error::Error> = std::error::Error::source(e.as_inner());
        while let Some(s) = src {
            msg.push_str(": ");
            msg.push_str(&s.to_string());
            src = s.source();
        }
        let spans: Vec<(usize, String)> = e.spans().map(|(s, l)| (s.to_range().map(|r| r.start).unwrap_or(usize::MAX), l.clone())).collect();
        Err(vec![match spans.iter().find(|(o, _)| *o <= user.len()) {
            Some((o, label)) => map.diag(Some(*o), if label.is_empty() { msg } else { format!("{msg} ({label})") }),
            None => map.diag(None, msg).note("reported by the validator without a position in the kernel source"),
        }])
    };
    validate(&module)?;

    // Drop what this kernel shape does not reach. One file can then hold a simulation's `step`
    // and its `vertex`/`fragment`: each node keeps only its own functions and resources.
    naga::compact::compact(&mut module, naga::compact::KeepUnused::No);

    let read_only_kind = matches!(kind, KernelKind::Image | KernelKind::Draw { .. });
    let mut resources = Vec::new();
    let handles: Vec<_> = module.global_variables.iter().map(|(h, _)| h).collect();
    for h in handles {
        let gv = &module.global_variables[h];
        let Some(binding) = gv.binding.as_ref().filter(|b| b.group == 1).map(|b| b.binding) else { continue };
        let name = gv.name.clone().unwrap_or_default();
        let kind = match gv.space {
            AddressSpace::Handle => match &module.types[gv.ty].inner {
                TypeInner::Image { class: ImageClass::Depth { .. }, .. } => ResourceKind::DepthTexture,
                TypeInner::AccelerationStructure { .. } => ResourceKind::Accel,
                _ => ResourceKind::Texture,
            },
            AddressSpace::Storage { access } => {
                let (stride, runtime_array, fields) = match &module.types[gv.ty].inner {
                    TypeInner::Array { base, stride, size: naga::ArraySize::Dynamic } => (*stride, true, flat_fields(&module, *base)),
                    other => (other.size(module.to_ctx()), false, flat_fields(&module, gv.ty)),
                };
                // Vertex and fragment stages may only read storage buffers.
                if read_only_kind && access.contains(StorageAccess::STORE) {
                    module.global_variables[h].space = AddressSpace::Storage { access: StorageAccess::LOAD };
                }
                ResourceKind::Storage { read_only: read_only_kind || !access.contains(StorageAccess::STORE), stride, runtime_array, fields }
            }
            _ => continue,
        };
        resources.push(ResourceInfo { name, kind, binding });
    }
    if read_only_kind {
        if let Err(mut ds) = validate(&module) {
            for d in &mut ds {
                d.notes.push("image and draw kernels may only READ buffers; write them from a compute kernel".into());
            }
            return Err(ds);
        }
    }
    let unused: Vec<String> = declared.into_iter().filter(|n| !resources.iter().any(|r| r.name == *n)).collect();

    let reads_clock = reads_clock(&module);
    Ok(CompiledKernel { module, params, params_size, resources, unused, has_init, outputs, reads_clock })
}

/// A compiled kernel written back out as WGSL text: the whole module the engine runs (the
/// kernel, the library, the engine's entry points, every binding assigned), for an executor
/// that takes source rather than this crate's modules — a browser.
pub fn kernel_wgsl(k: &CompiledKernel) -> Result<String, String> {
    let info = Validator::new(ValidationFlags::all(), Capabilities::all()).validate(&k.module).map_err(|e| e.as_inner().to_string())?;
    naga::back::wgsl::write_string(&k.module, &info, naga::back::wgsl::WriterFlags::empty()).map_err(|e| e.to_string())
}

/// Pack parameter values into the uniform byte layout.
pub fn pack_param(bytes: &mut [u8], info: &ParamInfo, values: &[f64]) {
    for (i, x) in values.iter().enumerate().take(info.components as usize) {
        let o = info.offset as usize + i * 4;
        let b = match info.scalar {
            Scalar::F32 => (*x as f32).to_le_bytes(),
            Scalar::I32 => (*x as i32).to_le_bytes(),
            Scalar::U32 => (*x as u32).to_le_bytes(),
        };
        bytes[o..o + 4].copy_from_slice(&b);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn k(code: &str) -> Kernel {
        Kernel { code: code.into(), file: Some("test.wgsl".into()), line: 1 }
    }

    #[test]
    fn std_library_compiles_in_every_kernel_shape() {
        let image = compile_kernel(&KernelKind::Image, &k("fn image(uv: vec2f) -> vec4f { return vec4f(fbm2(uv, 4), rand(1u, 2u), noise3(vec3f(uv, 0.0)), 1.0); }"));
        assert!(image.is_ok(), "{:?}", image.err());
    }

    #[test]
    fn reflects_params_and_resources() {
        let c = compile_kernel(
            &KernelKind::Image,
            &k("struct Params { gain: f32, tint: vec3f }\nvar src: texture_2d<f32>;\nfn image(uv: vec2f, t: f32, p: Params) -> vec4f { return sample(src, uv) * p.gain + vec4f(p.tint * t, 0.0); }"),
        )
        .unwrap();
        assert_eq!(c.params.len(), 2);
        assert_eq!(c.params[1].offset, 16);
        assert_eq!(c.resources.len(), 1);
        assert_eq!(c.resources[0].kind, ResourceKind::Texture);
    }

    #[test]
    fn compute_and_draw_shapes() {
        let src = "struct P { pos: vec2f, vel: vec2f }\nvar<storage, read_write> ps: array<P>;\nfn init(i: u32) { ps[i].pos = vec2f(rand(i, 1u), rand(i, 2u)); }\nfn step(i: u32, t: f32) { ps[i].pos += ps[i].vel * sw.dt; }";
        let c = compile_kernel(&KernelKind::Compute { step: "step".into(), init: Some("init".into()) }, &k(src)).unwrap();
        assert!(matches!(&c.resources[0].kind, ResourceKind::Storage { read_only: false, stride: 16, runtime_array: true, fields } if fields.len() == 2));
        let src = "struct P { pos: vec2f, vel: vec2f }\nvar<storage, read> ps: array<P>;\nstruct V { @builtin(position) position: vec4f, @location(0) uv: vec2f }\nfn vertex(i: u32, v: u32) -> V { let c = quad_corner(v); return V(px_to_clip(ps[i].pos + c * 4.0), c); }\nfn fragment(v: V) -> vec4f { return vec4f(1.0 - length(v.uv)); }";
        let d = compile_kernel(&KernelKind::Draw { depth_only: false }, &k(src));
        assert!(d.is_ok(), "{:?}", d.err());
    }

    #[test]
    fn errors_point_at_user_lines() {
        let e = compile_kernel(&KernelKind::Image, &k("fn image(uv: vec2f) -> vec4f {\n  return vec4f(nois2(uv));\n}")).err().unwrap();
        assert_eq!(e[0].site.as_ref().unwrap().line, 2);
        let e = compile_kernel(&KernelKind::Image, &k("fn imge(uv: vec2f) -> vec4f { return vec4f(1.0); }")).err().unwrap();
        assert!(e[0].message.contains("did you mean"), "{}", e[0].message);
        let e = compile_kernel(&KernelKind::Image, &k("fn image(uv: vec2f) -> vec3f { return vec3f(1.0); }")).err().unwrap();
        assert!(e[0].message.contains("must return vec4f"));
    }

    #[test]
    fn user_definitions_override_std() {
        let c = compile_kernel(&KernelKind::Image, &k("fn noise2(p: vec2f) -> f32 { return 0.5; }\nfn image(uv: vec2f) -> vec4f { return vec4f(noise2(uv)); }"));
        assert!(c.is_ok(), "{:?}", c.err());
    }
}
