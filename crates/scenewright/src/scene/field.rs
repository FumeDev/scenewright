//! Typed, topologically ordered scalar/vec3 field IR. One instruction stream drives
//! geometry, CLI queries and code generation. User names never become shader source.
use super::{err, Material, Result, Scene, SceneError, V3};
use super::mesh::{CurveExpr, CurveQuery, Lookup, LookupExpr, MeasuredCurve, Prepared};
use serde_json::{json, Value};
use std::collections::BTreeMap;
type Fields = BTreeMap<String, Value>;

#[derive(Clone, Debug, PartialEq)]
enum Op {
    Surface(Lookup),
    Path(CurveQuery),
    Const(V3),
    Position,
    Normal,
    UV,
    Time,
    World,
    View,
    Compose,
    X,
    Y,
    Z,
    Length,
    Normalize,
    Dot,
    Cross,
    Distance,
    Noise,
    Fbm(u8),
    Add,
    Sub,
    Mul,
    Div,
    Min,
    Max,
    Sin,
    Cos,
    Abs,
    Floor,
    Fract,
    Sqrt,
    Pow,
    Smoothstep,
    Mix,
    Clamp,
}
use Op::*;
#[derive(Clone, Debug, PartialEq)]
struct Node {
    op: Op,
    args: Vec<usize>,
    vector: bool,
}

#[derive(Default, Debug)]
pub struct Program {
    nodes: Vec<Node>,
    surfaces: Vec<Prepared>,
    curves: Vec<MeasuredCurve>,
    names: BTreeMap<String, usize>,
    stack: Vec<String>,
}

fn hash(p: [f32; 3]) -> f32 {
    let fract = |x: f32| x - x.floor();
    let mut q = p.map(|x| fract(x * 0.1031));
    let d = q[0] * (q[2] + 31.32) + q[1] * (q[1] + 31.32) + q[2] * (q[0] + 31.32);
    for x in &mut q {
        *x += d;
    }
    fract((q[0] + q[1]) * q[2])
}
fn noise(p: V3) -> f64 {
    let p = p.map(|x| x as f32);
    let i = p.map(f32::floor);
    let u = p.map(|x| {
        let f = x - x.floor();
        f * f * (3. - 2. * f)
    });
    let mut h: [f32; 8] =
        std::array::from_fn(|k| hash(std::array::from_fn(|j| i[j] + ((k >> j) & 1) as f32)));
    for (axis, t) in u.into_iter().enumerate() {
        for j in 0..(4 >> axis) {
            h[j] = h[2 * j] * (1. - t) + h[2 * j + 1] * t;
        }
    }
    h[0] as f64
}
fn dot(a: V3, b: V3) -> f64 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}
impl Node {
    fn eval(&self, values: &[V3], p: V3, n: V3, uv: [f64; 2], time: f64) -> V3 {
        let arg = |i| {
            self.args
                .get(i)
                .map(|&k: &usize| values[k])
                .unwrap_or_default()
        };
        let (a, b, c) = (arg(0), arg(1), arg(2));
        match self.op {
            Const(v) => v,
            Position | World => p,
            Normal => n,
            UV => [uv[0], uv[1], 0.],
            Time => [time; 3],
            View => [0., 0., 1.],
            Compose => [a[0], b[0], c[0]],
            X => [a[0]; 3],
            Y => [a[1]; 3],
            Z => [a[2]; 3],
            Noise => [noise(a); 3],
            Fbm(count) => {
                let (mut q, mut amp, mut sum) = (a, 0.5, 0.);
                for _ in 0..count {
                    sum += amp * noise(q);
                    amp *= 0.5;
                    q = std::array::from_fn(|i| q[i] * 2.02 + [13.7, 7.1, 3.3][i]);
                }
                [sum; 3]
            }
            Dot => [dot(a, b); 3],
            Length => [dot(a, a).sqrt(); 3],
            Normalize => a.map(|v| v / dot(a, a).sqrt().max(1e-12)),
            Distance => {
                let d = std::array::from_fn(|i| a[i] - b[i]);
                [dot(d, d).sqrt(); 3]
            }
            Cross => std::array::from_fn(|i| {
                a[(i + 1) % 3] * b[(i + 2) % 3] - a[(i + 2) % 3] * b[(i + 1) % 3]
            }),
            _ => std::array::from_fn(|i| {
                let (x, y, z) = (a[i], b[i], c[i]);
                match self.op {
                    Add => x + y,
                    Sub => x - y,
                    Mul => x * y,
                    Div => x / y,
                    Min => x.min(y),
                    Max => x.max(y),
                    Pow => x.powf(y),
                    Abs => x.abs(),
                    Floor => x.floor(),
                    Fract => x - x.floor(),
                    Sin => x.sin(),
                    Cos => x.cos(),
                    Sqrt => x.sqrt(),
                    Smoothstep => {
                        let t = ((z - x) / (y - x)).clamp(0., 1.);
                        t * t * (3. - 2. * t)
                    }
                    Clamp => x.max(y).min(z),
                    Mix => x * (1. - z) + y * z,
                    _ => unreachable!(),
                }
            }),
        }
    }
}
impl Program {
    fn push(&mut self, node: Node) -> Result<usize> {
        if let Some(i) = self.nodes.iter().position(|v| v == &node) {
            return Ok(i);
        }
        if self.nodes.len() >= 1024 {
            return err("field graph exceeds 1024 instructions");
        }
        self.nodes.push(node);
        Ok(self.nodes.len() - 1)
    }
    fn build(&mut self, v: &Value, fields: &Fields, depth: usize) -> Result<usize> {
        if depth > 64 {
            return err("field nesting exceeds 64");
        }
        let leaf = |op, vector| Node {
            op,
            vector,
            args: vec![],
        };
        if let Some(x) = v.as_f64() {
            if !(x as f32).is_finite() {
                return err("field literal exceeds f32 range");
            }
            return self.push(leaf(Const([x; 3]), false));
        }
        if let Some(s) = v.as_str() {
            return self.push(leaf(
                match s {
                    "position" => Position,
                    "normal" => Normal,
                    "uv" => UV,
                    "time" => Time,
                    "world" => World,
                    "view" => View,
                    _ => return err(format!("unknown field input {s:?}")),
                },
                s != "time",
            ));
        }
        let (key, arg) = if v.is_array() {
            ("vec3", v)
        } else {
            let Some(m) = v.as_object().filter(|m| m.len() == 1) else {
                return err(format!(
                    "field needs a number, vector, input or one operator, got {v}"
                ));
            };
            let (k, x) = m.iter().next().unwrap();
            (k.as_str(), x)
        };
        if key == "field" {
            let Some(name) = arg.as_str() else {
                return err("field reference needs a name");
            };
            if let Some(i) = self.names.get(name) {
                return Ok(*i);
            }
            if self.stack.iter().any(|x| x == name) {
                return err(format!("field cycle {} -> {name}", self.stack.join(" -> ")));
            }
            let value = fields
                .get(name)
                .ok_or_else(|| SceneError(format!("unknown field {name:?}")))?;
            self.stack.push(name.to_owned());
            let i = self.build(value, fields, depth + 1)?;
            self.stack.pop();
            self.names.insert(name.to_owned(), i);
            return Ok(i);
        }
        if key == "curve" {
            let expr: CurveExpr = serde_json::from_value(arg.clone())
                .map_err(|e| SceneError(format!("curve field: {e}")))?;
            let input = match expr.fraction.as_ref().or(expr.at.as_ref()) {
                Some(v) => self.build(v, fields, depth + 1)?,
                None => self.push(leaf(Position, true))?,
            };
            if self.nodes[input].vector == expr.fraction.is_some() {
                return err("curve field requires a vector at or a scalar fraction");
            }
            let (query, vector) = expr.prepare(&mut self.curves).map_err(SceneError)?;
            return self.push(Node { op: Path(query), args: vec![input], vector });
        }
        if key == "surface" {
            let expr: LookupExpr = serde_json::from_value(arg.clone())
                .map_err(|e| SceneError(format!("surface field: {e}")))?;
            let mut args = vec![self.build(&expr.at, fields, depth + 1)?];
            if let Some(ray) = &expr.ray {
                args.push(self.build(ray, fields, depth + 1)?);
            }
            if args.iter().any(|&i| !self.nodes[i].vector) {
                return err("surface field requires vector at and ray expressions");
            }
            let (lookup, vector) = expr.prepare(&mut self.surfaces).map_err(SceneError)?;
            return self.push(Node { op: Surface(lookup), args, vector });
        }
        let (op, count) = match key {
            "vec3" => (Compose, 3),
            "x" => (X, 1),
            "y" => (Y, 1),
            "z" => (Z, 1),
            "length" => (Length, 1),
            "normalize" => (Normalize, 1),
            "dot" => (Dot, 2),
            "cross" => (Cross, 2),
            "distance" => (Distance, 2),
            "noise" => (Noise, 1),
            "fbm" => {
                let Some(n) = arg
                    .get(1)
                    .and_then(Value::as_u64)
                    .filter(|n| (1..=12).contains(n))
                else {
                    return err("fbm takes [position, octaves (1–12)]");
                };
                (Fbm(n as u8), 2)
            }
            "add" => (Add, 2),
            "sub" => (Sub, 2),
            "mul" => (Mul, 2),
            "div" => (Div, 2),
            "min" => (Min, 2),
            "max" => (Max, 2),
            "sin" => (Sin, 1),
            "cos" => (Cos, 1),
            "abs" => (Abs, 1),
            "floor" => (Floor, 1),
            "fract" => (Fract, 1),
            "sqrt" => (Sqrt, 1),
            "pow" => (Pow, 2),
            "smoothstep" => (Smoothstep, 3),
            "mix" => (Mix, 3),
            "clamp" => (Clamp, 3),
            _ => return err(format!("unknown field operator {key:?}")),
        };
        let children = if count == 1 {
            std::slice::from_ref(arg)
        } else {
            arg.as_array()
                .filter(|a| a.len() == count)
                .ok_or_else(|| SceneError(format!("{key} expects {count} arguments")))?
                .as_slice()
        };
        let mut args = vec![];
        for child in children {
            args.push(self.build(child, fields, depth + 1)?);
        }
        let any = args.iter().any(|&i| self.nodes[i].vector);
        let all = args.iter().all(|&i| self.nodes[i].vector);
        let vector = match op {
            Compose if any => return err("a vector needs three scalar components"),
            Fbm(_) if !self.nodes[args[0]].vector => {
                return err("fbm needs a vector as its first argument")
            }
            X | Y | Z | Length | Normalize | Noise | Dot | Cross | Distance if !all => {
                return err(format!("{key} expects vector inputs"))
            }
            Compose | Cross | Normalize => true,
            X | Y | Z | Length | Dot | Distance | Noise | Fbm(_) => false,
            _ => any,
        };
        let node = Node { op, args, vector };
        if node
            .args
            .iter()
            .all(|&k| matches!(self.nodes[k].op, Const(_)))
        {
            let vals = self
                .nodes
                .iter()
                .map(|n| if let Const(a) = n.op { a } else { [0.; 3] })
                .collect::<std::vec::Vec<_>>();
            let val = node.eval(&vals, [0.; 3], [0.; 3], [0.; 2], 0.);
            if !val.iter().all(|x| (*x as f32).is_finite()) {
                return err(format!("{key} gives a non-finite field value"));
            }
            return self.push(leaf(Const(val), vector));
        }
        self.push(node)
    }
    pub fn compile(expr: &Value, fields: &Fields) -> Result<Self> {
        let mut p = Self::default();
        let k = p.build(expr, fields, 0)?;
        p.nodes.truncate(k + 1);
        Ok(p)
    }
    pub(crate) fn local(expr: &Value) -> Result<Self> {
        let p = if let Some(deps) = expr.get("dependencies") {
            Self::compile(
                &expr["expression"],
                &serde_json::from_value(deps.clone()).map_err(|e| SceneError(e.to_string()))?,
            )?
        } else {
            Self::compile(expr, &Fields::new())?
        };
        p.require_local()?;
        Ok(p)
    }
    pub fn scalar(expr: &Value) -> Result<Self> {
        let p = Self::local(expr)?;
        if p.vector() {
            return err("expected a scalar field");
        }
        Ok(p)
    }
    pub(super) fn require_local(&self) -> Result<()> {
        if self
            .nodes
            .iter()
            .any(|n| matches!(n.op, World | View | Time))
        {
            return err("static geometry uses local position, normal and uv only");
        }
        Ok(())
    }
    pub fn vector(&self) -> bool {
        self.nodes.last().unwrap().vector
    }
    pub fn instructions(&self) -> usize {
        self.nodes.len()
    }
    pub fn evaluate(&self, p: V3, n: V3, uv: [f64; 2], t: f64) -> V3 {
        let mut vals = std::vec::Vec::with_capacity(self.nodes.len());
        for node in &self.nodes {
            let value = if let Surface(lookup) = &node.op {
                lookup.sample(&self.surfaces, vals[node.args[0]], node.args.get(1).map(|&i| vals[i]))
            } else if let Path(query) = &node.op {
                query.sample(&self.curves, vals[node.args[0]])
            } else {
                node.eval(&vals, p, n, uv, t)
            };
            vals.push(value);
        }
        *vals.last().unwrap()
    }
    pub fn sample(&self, p: V3, n: V3, uv: [f64; 2], t: f64) -> f64 {
        self.evaluate(p, n, uv, t)[0]
    }
    pub(super) fn validate_time(&self) -> Result<()> {
        if self
            .nodes
            .iter()
            .any(|n| matches!(n.op, Position | Normal | World | UV | View | Surface(_) | Path(_)))
        {
            return err("motion drivers can depend on time and constants only");
        }
        Ok(())
    }
    pub fn dependencies(&self) -> impl Iterator<Item = &str> {
        self.names.keys().map(String::as_str)
    }
    pub fn constant(&self) -> Result<Value> {
        let Const(v) = self.nodes.last().unwrap().op else {
            return err("expected a constant expression");
        };
        Ok(if self.vector() { json!(v) } else { json!(v[0]) })
    }
    pub(super) fn wgsl(&self, prefix: &str, domain: bool) -> Result<(String, String)> {
        self.wgsl_at(prefix, domain, "pt.local")
    }
    fn wgsl_at(&self, prefix: &str, domain: bool, position: &str) -> Result<(String, String)> {
        if !self.surfaces.is_empty() || !self.curves.is_empty() {
            return err("surface and curve lookups are CPU geometry fields and cannot run in a shader");
        }
        let mut code = String::new();
        // Only instructions feeding a frequency-sensitive surface operation
        // need offsets. The expression graph is topologically sorted, so emit
        // each pair once, including for a warp shared by several octaves.
        let mut varying = vec![false; self.nodes.len()];
        let mut needed = vec![false; self.nodes.len()];
        if !domain {
            for (i, n) in self.nodes.iter().enumerate() {
                varying[i] =
                    matches!(n.op, Position | World | UV) || n.args.iter().any(|&k| varying[k]);
            }
            for (i, n) in self.nodes.iter().enumerate().rev() {
                if needed[i] || matches!(n.op, Noise | Fbm(_) | Sin | Cos) {
                    for &k in &n.args {
                        needed[k] |= varying[k];
                    }
                }
            }
        }
        for (i, n) in self.nodes.iter().enumerate() {
            let name = format!("{prefix}{i}");
            let ty = if n.vector { "vec3f" } else { "f32" };
            let arg = |k: usize, suffix: &str| {
                let s = if !suffix.is_empty() && !needed[k] {
                    if self.nodes[k].vector {
                        "vec3f(0.0)".into()
                    } else {
                        "0.0".into()
                    }
                } else {
                    format!("{prefix}{k}{suffix}")
                };
                if n.vector && !self.nodes[k].vector && n.op != Compose {
                    format!("vec3f({s})")
                } else {
                    s
                }
            };
            let filtered = varying[i] && matches!(n.op, Noise | Fbm(_) | Sin | Cos);
            if filtered {
                let x = arg(n.args[0], "Dx");
                let y = arg(n.args[0], "Dy");
                let factor = match n.op {
                    Noise | Fbm(_) => format!("sw_filter_width({x}, {y})"),
                    _ if n.vector => format!("sw_wave_filter3({x}, {y})"),
                    _ => format!("sw_wave_filter({x}, {y})"),
                };
                code += &format!("    let {name}Filter = {factor};\n");
            }
            let expression = |a: &[String]| -> Result<String> {
                let f = |v: f64| format!("{:?}", v as f32);
                let value = match n.op {
                    Const(v) if n.vector => format!("vec3f({}, {}, {})", f(v[0]), f(v[1]), f(v[2])),
                    Const(v) => f(v[0]),
                    Position | World if domain => "p".into(),
                    Time if domain => "t".into(),
                    Normal | UV | View if domain => {
                        return err("environment/volume fields have no surface normal, uv or view")
                    }
                    Position => position.into(),
                    Normal => "pt.normal".into(),
                    UV => "vec3f(pt.uv, 0.0)".into(),
                    Time => "pt.time".into(),
                    World => "pt.world".into(),
                    View => "pt.view".into(),
                    X | Y | Z => format!("{}.{}", a[0], format!("{:?}", n.op).to_lowercase()),
                    Add | Sub | Mul | Div => format!(
                        "{} {} {}",
                        a[0],
                        match n.op {
                            Add => "+",
                            Sub => "-",
                            Mul => "*",
                            _ => "/",
                        },
                        a[1]
                    ),
                    Normalize => format!("{0} / max(length({0}), 1e-12)", a[0]),
                    Noise if filtered => format!("filtered_noise3({}, {name}Filter)", a[0]),
                    Fbm(k) if filtered => format!("filtered_fbm3({}, {name}Filter, {k})", a[0]),
                    Sin if filtered => format!("sin({}) * {name}Filter", a[0]),
                    Cos if filtered => format!("cos({}) * {name}Filter", a[0]),
                    Noise => format!("noise3({})", a[0]),
                    Fbm(k) => format!("fbm3({}, {k})", a[0]),
                    _ => format!(
                        "{}({})",
                        if n.op == Compose {
                            "vec3f".into()
                        } else {
                            format!("{:?}", n.op).to_lowercase()
                        },
                        a.join(", ")
                    ),
                };
                Ok(value)
            };
            let a: Vec<_> = n.args.iter().map(|&k| arg(k, "")).collect();
            let value = expression(&a)?;
            code += &format!("    let {name}: {ty} = {value};\n");
            if !needed[i] {
                continue;
            }
            // Propagate one-pixel differences directly through affine maps.
            // This avoids loss of precision on small features far from the
            // origin. Nonlinear warps use the same filtered function at the
            // displaced input, with no hardware dpdx/dpdy requirements.
            for axis in ["Dx", "Dy"] {
                let d: Vec<_> = n.args.iter().map(|&k| arg(k, axis)).collect();
                let delta = match n.op {
                    Position => format!("pt.local{axis}"),
                    World => format!("pt.world{axis}"),
                    UV => format!("vec3f(pt.uv{axis}, 0.0)"),
                    Add | Sub | Compose | X | Y | Z => expression(&d)?,
                    Mul => format!(
                        "{} * {} + {} * {} + {} * {}",
                        d[0], a[1], d[1], a[0], d[0], d[1]
                    ),
                    Div if !varying[n.args[1]] => format!("{} / {}", d[0], a[1]),
                    _ => {
                        let shifted: Vec<_> = a
                            .iter()
                            .zip(d)
                            .map(|(v, offset)| format!("({v} + {offset})"))
                            .collect();
                        format!("({}) - {name}", expression(&shifted)?)
                    }
                };
                code += &format!("    let {name}{axis}: {ty} = {delta};\n");
            }
        }
        Ok((code, format!("{prefix}{}", self.nodes.len() - 1)))
    }
}
fn domain(scene: &Scene, expr: &Value, vector: bool, name: &str) -> Result<String> {
    let prog = Program::compile(expr, &scene.fields)?;
    if prog.vector() != vector {
        return err(format!(
            "{name} requires {}",
            if vector { "a vector" } else { "a scalar" }
        ));
    }
    let (code, out) = prog.wgsl("fieldNode", true)?;
    Ok(format!(
        "fn {name}(p: vec3f, t: f32) -> {} {{\n{code}    return {out};\n}}",
        if vector { "vec3f" } else { "f32" }
    ))
}
pub fn radiance(scene: &Scene, expr: &Value) -> Result<String> {
    domain(scene, expr, true, "radiance")
}
pub fn density(scene: &Scene, expr: &Value) -> Result<String> {
    domain(scene, expr, false, "fog_density")
}
pub fn shader(scene: &Scene, m: &Material) -> Result<Option<String>> {
    if m.channels.contains_key("scatterAnisotropy") && !m.channels.contains_key("scattering") {
        return err("channels.scatterAnisotropy needs channels.scattering");
    }
    if m.channels.contains_key("scattering") {
        let (metallic, _, transmission) = super::preset(m.base.as_deref().unwrap_or("plastic"));
        let active = |v: &Option<super::Signal>, default: f64| {
            v.as_ref().map(|x| x.is_animated() || x.scalar(0.0) > 0.0).unwrap_or(default > 0.0)
        };
        if m.scatter.unwrap_or_default() > 0.0 || m.coat.is_some()
            || active(&m.metallic, metallic) || active(&m.transmission, transmission)
            || active(&m.translucency, 0.0)
            || ["metallic", "transmission", "translucency", "coat"].iter().any(|k|m.channels.contains_key(*k))
        {
            return err("channels.scattering needs an opaque dielectric without scatter, metallic, transmission, translucency or coat");
        }
    }
    if m.channels.is_empty() {
        return Ok(m.shader.clone());
    }
    if m.shader.is_some() {
        return err("use channels or a custom shader, not both");
    }
    let mut code = String::from("fn surface(pt: SurfacePoint, base: Surface) -> Surface {\n");
    code += if m.image.is_some() || m.textures.is_some() {
        "    var s = material_surface(pt, base);\n"
    } else {
        "    var s = base;\n"
    };
    code += &assign_channels(scene, m, "s")?;
    Ok(Some(code + "    return s;\n}"))
}

/// Use the same central difference in rasterization and in a ray hit. The latter
/// has no screen-space derivatives. This only changes the shading normal.
fn height_code(scene: &Scene, m: &Material, target: &str, expr: &Value) -> Result<String> {
    if m.channels.contains_key("normal") {
        return err("choose one of channels.height and channels.normal");
    }
    let p = Program::compile(expr, &scene.fields)?;
    if p.vector()
        || p.nodes
            .iter()
            .any(|n| matches!(n.op, World | View | Normal | UV))
    {
        return err("channels.height needs scalar meters as a function of local position and time");
    }
    if p.instructions() > 128 {
        return err("channels.height exceeds 128 instructions per sample");
    }
    let e = m.height_step.unwrap_or(0.0001) as f32;
    if !e.is_finite() || e <= 0.0 {
        return err("heightStep must be a positive finite distance in local meters");
    }
    let mut code = String::new();
    let mut components = vec![];
    for axis in 0..3 {
        let mut step = [0.0f32; 3];
        step[axis] = e;
        let delta = format!("vec3f({:?}, {:?}, {:?})", step[0], step[1], step[2]);
        let mut sides = vec![];
        for (side, sign) in ["+", "-"].iter().enumerate() {
            let at = format!("(pt.local {sign} {delta})");
            let (body, name) = p.wgsl_at(&format!("{target}h{axis}s{side}n"), false, &at)?;
            code += &body;
            sides.push(name);
        }
        components.push(format!("{} - {}", sides[0], sides[1]));
    }
    code+=&format!("    {target}.normal = bump({target}.normal, object_turn * (vec3f({}) / (2.0 * {e:?})), 1.0);\n",components.join(", "));
    Ok(code)
}

pub(super) fn assign_channels(scene: &Scene, m: &Material, target: &str) -> Result<String> {
    let mut code = String::new();
    if m.channels.contains_key("scattering") {
        code += &format!("    {target}.coefficientWalk = true;\n");
    }
    for (i, (k, v)) in m.channels.iter().enumerate() {
        if k == "height" {
            code += &height_code(scene, m, target, v)?;
            continue;
        }
        if v.get("spectrum").is_some() {
            code += &super::spectrum::channel(m, k, v, target)?;
            continue;
        }
        let vector = match k.as_str() {
            "color" | "emissive" | "normal" | "conductorEta" | "conductorK" | "absorption" | "scattering"
            | "tangent" => true,
            "metallic" | "roughness" | "transmission" | "ior" | "opacity" | "coat" | "coatIor"
            | "coatRoughness" | "anisotropy" | "scatterAnisotropy" | "abbe" | "filmNm" | "filmIor" => false,
            _ => return err(format!("unknown material channel {k:?}")),
        };
        let prog = Program::compile(v, &scene.fields)?;
        if prog.vector() != vector {
            return err(format!(
                "{k} needs a {} field",
                if vector { "vector" } else { "scalar" }
            ));
        }
        if m.channels.contains_key("scattering") {
            if let Const(values) = prog.nodes.last().unwrap().op {
                let valid = match k.as_str() {
                    "scattering" => values.iter().all(|v| (0.0..=1e6).contains(v)),
                    "absorption" => values.iter().all(|v| (0.0..=1e9).contains(v)),
                    "scatterAnisotropy" => (-0.999..=0.999).contains(&values[0]),
                    _ => true,
                };
                if !valid {
                    return err(format!("invalid channels.{k}. Use scattering in 0..1e6, absorption in 0..1e9 per meter and scatterAnisotropy in -0.999..0.999"));
                }
            }
        }
        let (src, out) = prog.wgsl(&format!("{target}ch{i}n"), false)?;
        code += &src;
        code += &format!("    {target}.{k} = {out};\n");
    }
    Ok(code)
}
