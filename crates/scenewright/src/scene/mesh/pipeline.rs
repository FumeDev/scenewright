//! Geometry programs operate on shared points. Texture coordinates live on triangle corners,
//! so subdivision, smoothing and normal displacement never open a crack at a UV seam.
mod cage;
mod curve;
mod patch;
mod relief;
mod repeat;
mod spatial;
mod topology;
use super::{add, build, cross, dot, finish, mul, sub, unit, Built, Shape, V3};
pub use cage::{Cage, Edit as CageEdit};
pub use curve::Curve;
pub(crate) use curve::{CurveExpr, CurveQuery, MeasuredCurve};
pub use patch::{Continuation, Patch};
pub(in crate::scene) use relief::primitive_for_relief;
pub use repeat::{Repeat, RepeatMode, Transform};
pub use spatial::{Project, SurfaceTarget};
pub(crate) use spatial::{Lookup, LookupExpr, Prepared};
use serde::{Deserialize, Serialize};
use std::{
    collections::{BTreeMap, HashMap},
    f64::consts::{PI, TAU},
};

type V2 = [f64; 2];
type Tri = [u32; 3];
const LIMIT: usize = 1_000_000;

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Section {
    pub z: f64,
    pub width: f64,
    pub height: f64,
    #[serde(default)]
    pub x: f64,
    #[serde(default)]
    pub y: f64,
    #[serde(default)]
    pub twist: f64,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub enum Interpolation {
    #[default]
    Linear,
    Cubic,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(tag = "op", rename_all = "camelCase", deny_unknown_fields)]
pub enum Modifier {
    Repeat(Box<Repeat>),
    Branch {
        paths: Vec<Vec<Modifier>>,
    },
    Choose {
        condition: serde_json::Value,
        then: Vec<Modifier>,
        #[serde(default, skip_serializing_if = "Vec::is_empty")]
        otherwise: Vec<Modifier>,
    },
    Transform(Box<Transform>),
    Project(Box<Project>),
    Topology {
        ops: Vec<CageEdit>,
        #[serde(default, rename = "pairQuads")]
        pair_quads: bool,
        #[serde(default)]
        flat: bool,
    },
    Subdivide {
        #[serde(default = "one_level")]
        levels: u32,
        #[serde(default)]
        smooth: bool,
        #[serde(rename = "pixelSize", default, skip_serializing_if = "Option::is_none")]
        pixel_size: Option<f64>,
    },
    SelectEdges {
        name: String,
        #[serde(default)]
        boundary: bool,
        #[serde(rename = "minAngle", default, skip_serializing_if = "Option::is_none")]
        min_angle: Option<f64>,
    },
    Extrude {
        #[serde(default = "full_field")]
        field: serde_json::Value,
        by: V3,
        #[serde(default)]
        cap: bool,
    },
    Bevel {
        width: f64,
        #[serde(rename = "minAngle", default = "min_angle")]
        min_angle: f64,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        selection: Option<String>,
    },
    Select {
        name: String,
        field: serde_json::Value,
    },
    Displace {
        field: serde_json::Value,
        #[serde(default = "one")]
        amount: f64,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        direction: Option<V3>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        selection: Option<String>,
    },
    Smooth {
        #[serde(default = "one_level")]
        iterations: u32,
        amount: f64,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        selection: Option<String>,
    },
    Translate {
        by: V3,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        selection: Option<String>,
    },
}
fn full_field() -> serde_json::Value {
    serde_json::json!(1.)
}
fn min_angle() -> f64 {
    30.
}
fn one_level() -> u32 {
    1
}
fn one() -> f64 {
    1.
}

#[derive(Default, Clone)]
struct Data {
    points: Vec<V3>,
    triangles: Vec<Tri>,
    uv: Vec<[V2; 3]>,
    // Triangles in different groups keep a crease in the shading normals even at shared corners.
    groups: Vec<usize>,
    weights: BTreeMap<String, Vec<f64>>,
    // Analytic patch or crease normals. Invalidate if a subsequent triangle
    // modifier changes connectivity or positions.
    shading: Option<Vec<[V3; 3]>>,
}

fn area(a: V2, b: V2, c: V2) -> f64 {
    (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
}
fn length(v: V3) -> f64 {
    dot(v, v).sqrt()
}

/// Ear clipping supports concave profiles. Always traverse CCW from the positive end.
fn profile(mut p: Vec<V2>, caps: bool) -> Result<(Vec<V2>, Vec<Tri>), String> {
    if p.first() == p.last() {
        p.pop();
    }
    let n = p.len();
    if !(3..=512).contains(&n) || p.iter().flatten().any(|v| !v.is_finite()) {
        return Err("profile needs 3 to 512 distinct finite points".into());
    }
    let signed = (0..n).map(|i| area([0., 0.], p[i], p[(i + 1) % n])).sum::<f64>();
    if signed.abs() < 1e-16 {
        return Err("profile needs nonzero area".into());
    }
    if signed < 0. {
        p.reverse();
    }
    let mut tris = Vec::new();
    let mut ring: Vec<u32> = (0..n as u32).collect();
    for i in 0..n {
        let a = p[i];
        let b = p[(i + 1) % n];
        if a == b {
            return Err("profile contains a zero length edge".into());
        }
        for j in i + 2..n {
            if i == 0 && j == n - 1 {
                continue;
            }
            let c = p[j];
            let d = p[(j + 1) % n];
            let crosses = |a: V2, b: V2, c: V2, d: V2| {
                area(a, b, c) * area(a, b, d) <= 0. && (0..2).all(|k| a[k].min(b[k]) <= c[k].max(d[k]))
            };
            if crosses(a, b, c, d) && crosses(c, d, a, b) {
                return Err("profile crosses or touches itself".into());
            }
        }
    }
    while caps && ring.len() >= 3 {
        let n = ring.len();
        let mut clipped = false;
        for i in 0..n {
            let t = [ring[(i + n - 1) % n], ring[i], ring[(i + 1) % n]];
            let [a, b, c] = t.map(|k| p[k as usize]);
            if area(a, b, c) <= 1e-16 {
                continue;
            }
            if ring.iter().any(|k| {
                let v = p[*k as usize];
                !t.contains(k) && area(a, b, v) >= 0. && area(b, c, v) >= 0. && area(c, a, v) >= 0.
            }) {
                continue;
            }
            tris.push(t);
            ring.remove(i);
            clipped = true;
            break;
        }
        if !clipped {
            return Err("cannot triangulate profile, check duplicate or collinear points".into());
        }
    }
    Ok((p, tris))
}

struct Frame {
    origin: V3,
    u: V3,
    v: V3,
}
fn rings(frames: Vec<Frame>, p: Vec<V2>, caps: bool, faceted: bool) -> Result<Data, String> {
    let (p, end) = profile(p, caps)?;
    let cols = p.len();
    let rows = frames.len();
    if rows > LIMIT / 2 / cols {
        return Err("too many sections or profile points".into());
    }
    let mut mesh = Data::default();
    let mut along = vec![0.];
    for f in frames.windows(2) {
        along.push(along.last().unwrap() + length(sub(f[1].origin, f[0].origin)))
    }
    let total = along[rows - 1];
    for (r, f) in frames.iter().enumerate() {
        for &[a, b] in &p {
            mesh.points.push(add(f.origin, add(mul(f.u, a), mul(f.v, b))))
        }
        if r == 0 {
            continue;
        }
        for i in 0..cols {
            let a = ((r - 1) * cols + i) as u32;
            let b = ((r - 1) * cols + (i + 1) % cols) as u32;
            let c = a + cols as u32;
            let d = b + cols as u32;
            let (x, y) = (i as f64 / cols as f64, (i + 1) as f64 / cols as f64);
            let (s, t) = (along[r - 1] / total, along[r] / total);
            mesh.face([a, b, d], [[x, s], [y, s], [y, t]], if faceted { i + 1 } else { 0 });
            mesh.face([a, d, c], [[x, s], [y, t], [x, t]], if faceted { i + 1 } else { 0 });
        }
    }
    let uv: Vec<_> = {
        let extent = [0, 1].map(|k| {
            p.iter()
                .fold([f64::INFINITY, f64::NEG_INFINITY], |[lo, hi], q| [lo.min(q[k]), hi.max(q[k])])
        });
        p.iter()
            .map(|q| [0, 1].map(|k| (q[k] - extent[k][0]) / (extent[k][1] - extent[k][0])))
            .collect()
    };
    for [a, b, c] in end {
        let tri = [c, b, a];
        mesh.face(tri, tri.map(|i| uv[i as usize]), cols + 1);
        let tri = [a, b, c];
        mesh.face(
            tri.map(|i| i + ((rows - 1) * cols) as u32),
            tri.map(|i| uv[i as usize]),
            cols + 2,
        );
    }
    Ok(mesh)
}

fn loft(
    sections: &[Section],
    p: Option<&[V2]>,
    sides: Option<u32>,
    kind: Interpolation,
    steps: Option<u32>,
    caps: bool,
) -> Result<Data, String> {
    if sections.len() < 2
        || sections.windows(2).any(|s| s[0].z >= s[1].z)
        || sections.iter().any(|s| s.width <= 0. || s.height <= 0.)
    {
        return Err("loft needs at least two sections with increasing z, positive width and height".into());
    }
    if p.is_some() && sides.is_some() {
        return Err("give either profile or sides".into());
    }
    let sides = sides.unwrap_or(48);
    let steps = steps.unwrap_or(if kind == Interpolation::Cubic { 8 } else { 1 });
    if !(3..=512).contains(&sides) || !(1..=256).contains(&steps) {
        return Err("sides must be 3–512 and steps 1–256".into());
    }
    let polygon = p.is_some();
    let profile = p.map(|v| v.to_vec()).unwrap_or_else(|| {
        (0..sides)
            .map(|i| {
                let a = TAU * i as f64 / sides as f64;
                [a.cos() * 0.5, a.sin() * 0.5]
            })
            .collect()
    });
    let n = (sections.len() - 1) * steps as usize;
    if n >= LIMIT / 2 / profile.len().max(3) {
        return Err("too many loft sections or steps".into());
    }
    let frames = (0..=n)
        .map(|i| {
            let k = (i / steps as usize).min(sections.len() - 2);
            let t = (i - k * steps as usize) as f64 / steps as f64;
            let dz = sections[k + 1].z - sections[k].z;
            // Cubic Hermite in z with monotone slopes. Narrow sections stay positive.
            let value = |get: fn(&Section) -> f64| {
                let a = get(&sections[k]);
                let b = get(&sections[k + 1]);
                if kind == Interpolation::Linear {
                    return a + (b - a) * t;
                }
                let slope = |j: usize| (get(&sections[j + 1]) - get(&sections[j])) / (sections[j + 1].z - sections[j].z);
                let tangent = |j: usize| {
                    if j == 0 || j + 1 == sections.len() {
                        return slope(k);
                    }
                    let l = slope(j - 1);
                    let r = slope(j);
                    if l * r <= 0. {
                        0.
                    } else {
                        2. * l * r / (l + r)
                    }
                };
                a + (b - a) * t * t * (3. - 2. * t) + dz * t * (1. - t) * ((1. - t) * tangent(k) - t * tangent(k + 1))
            };
            let (s, c) = value(|p| p.twist).to_radians().sin_cos();
            Frame {
                origin: [value(|p| p.x), value(|p| p.y), sections[k].z + dz * t],
                u: mul([c, s, 0.], value(|p| p.width)),
                v: mul([-s, c, 0.], value(|p| p.height)),
            }
        })
        .collect();
    rings(frames, profile, caps, polygon)
}

fn sweep(path: &[V3], profile: &[V2], up: Option<V3>, caps: bool) -> Result<Data, String> {
    if path.len() < 2 || path.windows(2).any(|w| length(sub(w[1], w[0])) < 1e-10) {
        return Err("sweep needs at least two points and no zero length runs".into());
    }
    if path.len() > LIMIT / 2 / profile.len().max(3) {
        return Err("too many sweep points".into());
    }
    let segments: Vec<_> = path.windows(2).map(|w| unit(sub(w[1], w[0]))).collect();
    let mut prev = segments[0];
    let up = up.unwrap_or(if prev[1].abs() < 0.99 { [0., 1., 0.] } else { [0., 0., 1.] });
    let mut right = cross(up, prev);
    if length(right) < 1e-10 {
        return Err("sweep up must not be parallel to the initial tangent".into());
    }
    right = unit(right);
    let mut frames = Vec::new();
    for (i, &origin) in path.iter().enumerate() {
        let t = add(segments[i.saturating_sub(1)], segments[i.min(segments.len() - 1)]);
        if length(t) < 1e-8 {
            return Err("sweep path doubles back".into());
        }
        let t = unit(t);
        // Rotate by the shortest arc between consecutive section normals.
        let v = cross(prev, t);
        let c = dot(prev, t);
        if c < -0.99999999 {
            return Err("sweep path doubles back".into());
        }
        right = unit(add(
            right,
            add(cross(v, right), mul(cross(v, cross(v, right)), 1. / (1. + c))),
        ));
        frames.push(Frame {
            origin,
            u: right,
            v: unit(cross(t, right)),
        });
        prev = t;
    }
    rings(frames, profile.to_vec(), caps, true)
}

fn midpoint(a: V2, b: V2) -> V2 {
    [0, 1].map(|i| (a[i] + b[i]) * 0.5)
}
fn edge(a: u32, b: u32) -> (u32, u32) {
    (a.min(b), a.max(b))
}
type Edges = BTreeMap<(u32, u32), Vec<u32>>;
impl Data {
    fn face(&mut self, t: Tri, uv: [V2; 3], group: usize) {
        self.triangles.push(t);
        self.uv.push(uv);
        self.groups.push(group);
    }
    fn from_built(b: &Built) -> Self {
        let mut mesh = Self::default();
        let mut uv = Vec::new();
        for v in b.vertices.chunks_exact(8) {
            mesh.points.push([v[0] as f64, v[1] as f64, v[2] as f64]);
            uv.push([v[3] as f64, v[7] as f64]);
        }
        for t in b.indices.chunks_exact(3) {
            let t = [t[0], t[1], t[2]];
            mesh.face(t, t.map(|i| uv[i as usize]), 0);
        }
        mesh
    }
    fn surface(&self, t: Tri) -> V3 {
        let [a, b, c] = t.map(|j| self.points[j as usize]);
        cross(sub(b, a), sub(c, a))
    }
    fn edges(&self) -> Edges {
        let mut neighbors = Edges::new();
        for &[a, b, c] in &self.triangles {
            for (x, y, z) in [(a, b, c), (b, c, a), (c, a, b)] {
                neighbors.entry(edge(x, y)).or_default().push(z);
            }
        }
        neighbors
    }
    fn relax(&mut self, edges: &Edges, amount: f64, selection: Option<&str>, loop_weights: bool) -> Result<(), String> {
        let mut neighbors = vec![Vec::<usize>::new(); self.points.len()];
        let mut boundary = vec![Vec::<usize>::new(); self.points.len()];
        for (&(a, b), other) in edges {
            for (i, j) in [(a as usize, b as usize), (b as usize, a as usize)] {
                neighbors[i].push(j);
                if other.len() == 1 {
                    boundary[i].push(j)
                }
            }
        }
        let weights = self.mask(selection)?;
        self.points = self
            .points
            .iter()
            .enumerate()
            .map(|(i, &p)| {
                let mut adj = &neighbors[i];
                if !boundary[i].is_empty() {
                    if !loop_weights || boundary[i].len() != 2 {
                        return p;
                    }
                    adj = &boundary[i];
                }
                if adj.is_empty() {
                    return p;
                }
                let n = adj.len() as f64;
                let beta = if !loop_weights {
                    1. / n
                } else if !boundary[i].is_empty() {
                    0.125
                } else if adj.len() == 3 {
                    3. / 16.
                } else {
                    3. / (8. * n)
                };
                let delta = adj.iter().fold([0.; 3], |q, &j| add(q, sub(self.points[j], p)));
                add(p, mul(delta, amount * beta * weights[i]))
            })
            .collect();
        Ok(())
    }
    fn subdivide(&mut self, smooth: bool) -> Result<(), String> {
        if self.triangles.len() > LIMIT / 4 {
            return Err(format!("subdivision exceeds the {LIMIT} triangle limit"));
        }
        let edges = self.edges();
        let mut mid = HashMap::new();
        let mut next = Self::default();
        next.points = self.points.clone();
        next.weights = self.weights.clone();
        if smooth {
            if edges.values().any(|n| n.len() > 2) {
                return Err("smooth subdivision requires manifold edges".into());
            }
            next.relax(&edges, 1., None, true)?;
        }
        for (&(a, b), other) in &edges {
            let (u, v) = (a as usize, b as usize);
            let sum = add(self.points[u], self.points[v]);
            let p = if smooth && other.len() == 2 {
                add(
                    mul(sum, 0.375),
                    mul(add(self.points[other[0] as usize], self.points[other[1] as usize]), 0.125),
                )
            } else {
                mul(sum, 0.5)
            };
            mid.insert((a, b), next.points.len() as u32);
            next.points.push(p);
            for w in next.weights.values_mut() {
                w.push((w[u] + w[v]) * 0.5)
            }
        }
        for (i, &[a, b, c]) in self.triangles.iter().enumerate() {
            let [x, y, z] = self.uv[i];
            let (u, v, w) = (midpoint(x, y), midpoint(y, z), midpoint(z, x));
            let (d, e, f) = (mid[&edge(a, b)], mid[&edge(b, c)], mid[&edge(c, a)]);
            let g = if smooth { 0 } else { self.groups[i] };
            next.face([a, d, f], [x, u, w], g);
            next.face([b, e, d], [y, v, u], g);
            next.face([c, f, e], [z, w, v], g);
            next.face([d, e, f], [u, v, w], g);
        }
        *self = next;
        Ok(())
    }
    fn mask(&self, name: Option<&str>) -> Result<Vec<f64>, String> {
        match name {
            Some(key) => self
                .weights
                .get(key)
                .cloned()
                .ok_or_else(|| format!("unknown selection {key:?}")),
            None => Ok(vec![1.; self.points.len()]),
        }
    }
    fn evaluate(&self, field: &serde_json::Value, ns: &[V3]) -> Result<Vec<f64>, String> {
        let program = crate::scene::field::Program::scalar(field).map_err(|e| e.to_string())?;
        let mut uv = vec![[0., 0.]; self.points.len()];
        for (t, u) in self.triangles.iter().zip(&self.uv).rev() {
            for i in 0..3 {
                uv[t[i] as usize] = u[i]
            }
        }
        self.points
            .iter()
            .enumerate()
            .map(|(i, &p)| {
                let v = program.sample(p, ns[i], uv[i], 0.);
                if v.is_finite() {
                    Ok(v)
                } else {
                    Err(format!("field is not finite at vertex {i}"))
                }
            })
            .collect()
    }
    fn apply(&mut self, m: &Modifier, run: &mut repeat::Run) -> Result<(), String> {
        if let Modifier::Select { name, .. } | Modifier::SelectEdges { name, .. } = m {
            if name.trim().is_empty() || self.weights.contains_key(name) {
                return Err("give this selection a new, nonempty name".into());
            }
            if self.weights.len() >= 32 {
                return Err("at most 32 selections per mesh".into());
            }
        }
        if !matches!(m, Modifier::Select { .. } | Modifier::SelectEdges { .. } | Modifier::Project(_)
            | Modifier::Repeat(_) | Modifier::Branch { .. } | Modifier::Choose { .. } | Modifier::Transform(_)) {
            self.shading = None;
        }
        match m {
            Modifier::Repeat(spec) => run.repeat(self, spec)?,
            Modifier::Branch { paths } => run.branch(self, paths)?,
            Modifier::Choose { condition, then, otherwise } => run.choose(self, condition, then, otherwise)?,
            Modifier::Transform(spec) => self.transform(spec)?,
            Modifier::Project(spec) => self.project(spec)?,
            Modifier::Topology { ops, pair_quads, flat } => {
                *self = cage::from_data(std::mem::take(self), ops, *pair_quads, *flat)?;
            }
            Modifier::SelectEdges {
                name,
                boundary,
                min_angle,
            } => self.select_edges(name, *boundary, *min_angle)?,
            Modifier::Extrude { field, by, cap } => self.extrude(field, *by, *cap)?,
            Modifier::Bevel {
                width,
                min_angle,
                selection,
            } => self.bevel(*width, *min_angle, selection.as_deref())?,
            Modifier::Select { name, field } => {
                let mut w = self.evaluate(field, &super::normals(&self.points, &self.triangles))?;
                for v in &mut w {
                    *v = v.clamp(0., 1.)
                }
                self.weights.insert(name.clone(), w);
            }
            Modifier::Translate { by, selection } => {
                let weights = self.mask(selection.as_deref())?;
                for (p, w) in self.points.iter_mut().zip(weights) {
                    *p = add(*p, mul(*by, w))
                }
            }
            Modifier::Displace {
                field,
                amount,
                direction,
                selection,
            } => {
                if direction.is_some_and(|v| length(v) < 1e-10) {
                    return Err("direction must be nonzero".into());
                }
                let ns = super::normals(&self.points, &self.triangles);
                let field = self.evaluate(field, &ns)?;
                let mask = self.mask(selection.as_deref())?;
                for (i, p) in self.points.iter_mut().enumerate() {
                    *p = add(*p, mul(direction.map(unit).unwrap_or(ns[i]), field[i] * amount * mask[i]))
                }
            }
            Modifier::Subdivide {
                levels,
                smooth,
                pixel_size,
            } => {
                if pixel_size.is_some_and(|v| !v.is_finite() || v <= 0.) {
                    return Err("pixelSize must be positive".into());
                }
                if !(1..=9).contains(levels) {
                    return Err("levels must be 1–9".into());
                }
                for _ in 0..*levels {
                    self.subdivide(*smooth)?
                }
            }
            Modifier::Smooth {
                iterations,
                amount,
                selection,
            } => {
                if !(1..=100).contains(iterations) || !(0.0..=1.0).contains(amount) {
                    return Err("iterations must be 1–100, amount 0–1".into());
                }
                let edges = self.edges();
                for _ in 0..*iterations {
                    self.relax(&edges, *amount, selection.as_deref(), false)?
                }
            }
        }
        Ok(())
    }
    fn normal_sums(&self) -> HashMap<(usize, u32), V3> {
        let mut sums = HashMap::new();
        if self.shading.is_none() {
            for (&t, &g) in self.triangles.iter().zip(&self.groups) {
                let n = self.surface(t);
                for k in t {
                    let sum = sums.entry((g, k)).or_insert([0.; 3]);
                    *sum = add(*sum, n);
                }
            }
        }
        sums
    }
    fn pack(self, key: String) -> Result<Built, String> {
        let sums = self.normal_sums();
        let mut vertices = Vec::new();
        let mut uv = Vec::new();
        let mut ns = Vec::new();
        let mut indices = Vec::new();
        let mut map = HashMap::new();
        for ((t, g), u) in self.triangles.into_iter().zip(self.groups).zip(self.uv) {
            let mut face = [0; 3];
            for i in 0..3 {
                let n = self.shading.as_ref().map(|ns| ns[indices.len()][i]);
                let id = (g, t[i], u[i].map(f64::to_bits), n.map(|v| v.map(f64::to_bits)));
                face[i] = *map.entry(id).or_insert_with(|| {
                    vertices.push(self.points[t[i] as usize]);
                    uv.push(u[i]);
                    ns.push(n.unwrap_or_else(|| unit(sums[&(g, t[i])])));
                    vertices.len() as u32 - 1
                });
            }
            indices.push(face)
        }
        let result = finish(vertices, ns, uv, indices, key)?;
        if !result.vertices.iter().all(|x| x.is_finite()) || !result.size.iter().all(|x| x.is_finite()) {
            return Err("geometry produces non-finite vertices".into());
        }
        Ok(result)
    }
}

/// Repeated axes share points at the UV seam and poles. Each profile segment can carry
/// its own normal crease without changing topology.
fn revolve(p: &[V2]) -> Result<Data, String> {
    let mut data = Data::default();
    let mut profile = p.to_vec();
    let closed = profile[0] == profile[p.len() - 1];
    if (closed || p[0][0] == 0. && p[p.len() - 1][0] == 0.) && p.windows(2).map(|w| area([0., 0.], w[0], w[1])).sum::<f64>() < 0.
    {
        profile.reverse()
    }
    const N: usize = 64;
    if p.len() > LIMIT / (N * 2) {
        return Err("lathe profile is too long".into());
    }
    let mut rings: Vec<[u32; N]> = Vec::new();
    for (j, &[r, h]) in profile.iter().enumerate() {
        if j > 0 && closed && j == p.len() - 1 {
            rings.push(rings[0]);
            continue;
        }
        if r == 0. {
            rings.push([data.points.len() as u32; N]);
            data.points.push([0., h, 0.]);
            continue;
        }
        rings.push(std::array::from_fn(|i| {
            let a = i as f64 * TAU / N as f64;
            data.points.push([r * a.sin(), h, r * a.cos()]);
            data.points.len() as u32 - 1
        }));
    }
    let mut group = 0;
    for j in 0..p.len() - 1 {
        let tangent = |i: usize| unit([profile[i + 1][0] - profile[i][0], profile[i + 1][1] - profile[i][1], 0.]);
        if j > 0 && dot(tangent(j - 1), tangent(j)) < 0.82 {
            group += 1
        }
        let (s, t) = (
            1. - j as f64 / (p.len() - 1) as f64,
            1. - (j + 1) as f64 / (p.len() - 1) as f64,
        );
        for i in 0..N {
            let k = (i + 1) % N;
            let (a, b, c, d) = (rings[j][i], rings[j][k], rings[j + 1][i], rings[j + 1][k]);
            let (u, v) = (i as f64 / N as f64, (i + 1) as f64 / N as f64);
            if a != b {
                data.face([a, b, d], [[u, s], [v, s], [v, t]], group)
            }
            if c != d {
                data.face([a, d, c], [[u, s], [v, t], [u, t]], group)
            }
        }
    }
    Ok(data)
}

fn cuboid(size: V3, r: f64, soft: f64, render_primitive: bool) -> Data {
    let h = mul(size, 0.5);
    let r = h.into_iter().fold(r, f64::min);
    let grid = h.map(|a| {
        let f = a - r;
        let steps = if soft > 0. {
            (16. * f / h.into_iter().fold(0., f64::max)).round().max(2.) as usize
        } else {
            1
        };
        let mut values = Vec::new();
        let arc = |i| f + r * (i as f64 * PI / 32.).tan();
        if r > 0. {
            for i in (1..=8).rev() {
                values.push(-arc(i))
            }
        }
        for i in 0..=steps {
            values.push(-f + 2. * f * i as f64 / steps as f64)
        }
        if r > 0. {
            for i in 1..=8 {
                values.push(arc(i))
            }
        }
        values.dedup_by(|x, y| x == y);
        values
    });
    let mut data = Data::default();
    let mut shared = HashMap::new();
    for k in 0..6 {
        let axis = k / 2;
        let sign = if k % 2 == 0 { 1. } else { -1. };
        let u = (axis + 1 + k % 2) % 3;
        let v = (axis + 2 - k % 2) % 3;
        let index = |i, j| {
            let mut ijk = [0; 3];
            ijk[axis] = if sign > 0. { grid[axis].len() - 1 } else { 0 };
            ijk[u] = i;
            ijk[v] = j;
            ijk
        };
        let at = |a: f64, b: f64| {
            let mut p = [0.; 3];
            p[axis] = h[axis] * sign;
            p[u] = a;
            p[v] = b;
            if r > 0. {
                let inner = [0, 1, 2].map(|c| p[c].clamp(-h[c] + r, h[c] - r));
                p = add(inner, mul(unit(sub(p, inner)), r))
            }
            let bump = |x: f64| (1. - x * x).max(0.).powi(2);
            p[axis] += sign * soft * 0.5 * h[u].min(h[v]) * bump(a / h[u]) * bump(b / h[v]);
            p
        };
        let mut normals = Vec::new();
        for (j, &b) in grid[v].iter().enumerate() {
            for (i, &a) in grid[u].iter().enumerate() {
                shared.entry(index(i, j)).or_insert_with(|| {
                    data.points.push(at(a, b));
                    data.points.len() as u32 - 1
                });
                if render_primitive {
                    // Match the finite differences in stage.ts boxMesh, including
                    // the two grid directions on rounded edges and soft panels.
                    let e = 1e-5 * h.into_iter().fold(0., f64::max);
                    let du = sub(at(a + e, b), at(a - e, b));
                    let dv = sub(at(a, b + e), at(a, b - e));
                    normals.push(unit(cross(du, dv)));
                }
                if i == 0 || j == 0 {
                    continue;
                }
                let [a, b, c, d] = [(i - 1, j - 1), (i, j - 1), (i, j), (i - 1, j)].map(|(i, j)| shared[&index(i, j)]);
                let [x, y] = [i - 1, i].map(|s| 0.5 + 0.5 * grid[u][s] / h[u]);
                let [s, t] = [j - 1, j].map(|s| 0.5 - 0.5 * grid[v][s] / h[v]);
                let group = if r > 0. { 0 } else { k };
                if render_primitive {
                    // The Stage primitive orders the two face axes oppositely
                    // and mirrors its horizontal axis on negative faces.
                    let width = grid[u].len();
                    let last = normals.len() - 1;
                    let corners = [a, b, c, d];
                    let ns = [last - width - 1, last - width, last, last - 1].map(|k| normals[k]);
                    let coords = [[x, s], [y, s], [y, t], [x, t]]
                        .map(|[a, b]| [if sign > 0. { 1. - b } else { b }, 1. - a]);
                    let tris = if sign > 0. { [[0, 1, 2], [0, 2, 3]] } else { [[0, 1, 3], [1, 2, 3]] };
                    for face in tris {
                        data.face(face.map(|k| corners[k]), face.map(|k| coords[k]), group);
                        data.shading.get_or_insert_default().push(face.map(|k| ns[k]));
                    }
                    continue;
                }
                data.face([a, b, c], [[x, s], [y, s], [y, t]], group);
                data.face([a, c, d], [[x, s], [y, t], [x, t]], group);
            }
        }
    }
    if soft > 0. {
        for i in 0..3 {
            let m = data.points.iter().map(|p| p[i].abs()).fold(0., f64::max);
            for p in &mut data.points {
                p[i] *= h[i] / m
            }
            if let Some(ns) = &mut data.shading {
                for n in ns.iter_mut().flatten() {
                    n[i] *= m / h[i];
                }
            }
        }
        if let Some(ns) = &mut data.shading {
            for n in ns.iter_mut().flatten() {
                *n = unit(*n);
            }
        }
    }
    data
}

fn source_data(shape: &Shape) -> Result<Data, String> {
    let mut data = Data::default();
    if !matches!(
        shape,
        Shape::Geometry { .. }
            | Shape::Isosurface { .. }
            | Shape::Loft { .. }
            | Shape::Cage(_)
            | Shape::Patch(_)
            | Shape::Sweep { .. }
    ) {
        crate::scene::validate_shape("source", shape).map_err(|e| e.to_string())?;
    }
    match shape {
        Shape::Cage(c) => data = c.compile()?,
        Shape::Patch(p) => data = p.compile()?,
        Shape::Isosurface {
            field,
            size,
            cells,
            level,
        } => data = isosurface(*size, *cells, *level, field)?,
        Shape::Geometry { source, modifiers } => {
            data = source_data(source)?;
            repeat::Run::default().sequence(&mut data, modifiers)?;
        }
        Shape::Loft {
            sections,
            profile,
            sides,
            interpolation,
            steps,
            caps,
        } => {
            data = loft(
                sections,
                profile.as_deref(),
                *sides,
                *interpolation,
                *steps,
                caps.unwrap_or(true),
            )?
        }
        Shape::Sweep { path, profile, up, caps } => data = sweep(path, profile, *up, caps.unwrap_or(true))?,
        Shape::Box { size, radius, soft } => data = cuboid(*size, *radius, *soft, false),
        Shape::Plane { size: [w, d] } => {
            data.points = vec![
                [-w / 2., 0., -d / 2.],
                [-w / 2., 0., d / 2.],
                [w / 2., 0., d / 2.],
                [w / 2., 0., -d / 2.],
            ];
            data.face([0, 1, 2], [[0., 0.], [0., 1.], [1., 1.]], 0);
            data.face([0, 2, 3], [[0., 0.], [1., 1.], [1., 0.]], 0);
        }
        Shape::Mesh {
            positions,
            triangles,
            uvs,
            flat,
        } => {
            data.points = positions.clone();
            for (i, &t) in triangles.iter().enumerate() {
                data.face(
                    t,
                    t.map(|k| uvs.as_ref().map(|a| a[k as usize]).unwrap_or([0.; 2])),
                    if *flat { i } else { 0 },
                )
            }
        }
        Shape::Tube { .. } | Shape::Sheet { .. } => data = Data::from_built(&build(shape)?.unwrap()),
        Shape::Lathe { profile } => data = revolve(profile)?,
        Shape::Cylinder { radius, height, .. } | Shape::Cone { radius, height } => {
            let top = match shape {
                Shape::Cylinder { top_radius, .. } => top_radius.unwrap_or(*radius),
                _ => 0.,
            };
            let h = height / 2.;
            let mut profile = vec![[0., -h], [*radius, -h], [top, h]];
            if top != 0. {
                profile.push([0., h])
            }
            data = revolve(&profile)?;
        }
        Shape::Sphere { radius } => {
            let mut profile = vec![[0., -*radius]];
            for i in 1..32 {
                let a = i as f64 * PI / 32.;
                profile.push([radius * a.sin(), -radius * a.cos()]);
            }
            profile.push([0., *radius]);
            data = revolve(&profile)?;
        }
        Shape::Torus { radius, tube } => {
            let mut profile: Vec<_> = (0..24)
                .map(|i| {
                    let a = i as f64 * TAU / 24.;
                    [radius + tube * a.cos(), tube * a.sin()]
                })
                .collect();
            profile.push(profile[0]);
            data = revolve(&profile)?;
        }
        Shape::Solid { tree, cell } => {
            let json = tree.to_string();
            let (_, cell) = crate::scene::eval::solid_size(&json, *cell)?;
            let m = crate::solid::mesh_solid_cached(&json, cell as f32, None)?;
            data.points = m
                .positions
                .chunks_exact(3)
                .map(|v| [v[0] as f64, v[1] as f64, v[2] as f64])
                .collect();
            for t in m.indices.chunks_exact(3) {
                data.face([t[0], t[1], t[2]], [[0.; 2]; 3], 0)
            }
        }
        Shape::Model { .. } => return Err("model sources require an explicit mesh".into()),
    }
    if data.triangles.len() > LIMIT {
        return Err(format!("geometry exceeds {LIMIT} triangles"));
    }
    Ok(data)
}

pub(super) fn compile(shape: &Shape, key: String) -> Result<Built, String> {
    source_data(shape)?.pack(key)
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct SurfaceSample {
    pub position: V3,
    pub normal: V3,
    pub uv: V2,
}

/// Seeded area sampling, independent of the number of points requested. Samples use the
/// shape's centered local space and interpolate vertex normals and texture coordinates.
pub fn sample_shape(shape: &Shape, count: usize, seed: u64) -> Result<Vec<SurfaceSample>, String> {
    if count > LIMIT {
        return Err(format!("sample count exceeds {LIMIT}"));
    }
    let built = match build(shape)? {
        Some(m) => m,
        None => std::sync::Arc::new(compile(shape, String::new())?),
    };
    let v = |idx: u32| &built.vertices[idx as usize * 8..idx as usize * 8 + 8];
    let point = |idx| [0, 1, 2].map(|k| v(idx)[k] as f64);
    let mut sum = 0.;
    let cdf: Vec<f64> = built
        .indices
        .chunks_exact(3)
        .map(|t| {
            let a = point(t[0]);
            let b = point(t[1]);
            let c = point(t[2]);
            sum += length(cross(sub(b, a), sub(c, a)));
            sum
        })
        .collect();
    if !sum.is_finite() || sum <= 0. {
        return Err("cannot sample a surface with zero or nonfinite area".into());
    }
    let mut state = seed;
    // SplitMix64, fixed conversion to an exact 53-bit fraction, no global RNG.
    let mut rand = || {
        state = state.wrapping_add(0x9e3779b97f4a7c15);
        let mut z = state;
        z = (z ^ (z >> 30)).wrapping_mul(0xbf58476d1ce4e5b9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94d049bb133111eb);
        ((z ^ (z >> 31)) >> 11) as f64 * (1. / 9007199254740992.)
    };
    Ok((0..count)
        .map(|_| {
            let r = rand() * sum;
            let i = cdf.partition_point(|a| *a <= r).min(cdf.len() - 1);
            let t = &built.indices[i * 3..i * 3 + 3];
            let (a, b, c) = (v(t[0]), v(t[1]), v(t[2]));
            let x = rand().sqrt();
            let y = rand();
            let interp = |i: usize| (1. - x) * a[i] as f64 + x * ((1. - y) * b[i] as f64 + y * c[i] as f64);
            SurfaceSample {
                position: [0, 1, 2].map(interp),
                normal: unit([4, 5, 6].map(interp)),
                uv: [interp(3), interp(7)],
            }
        })
        .collect())
}

/// March tetrahedra split consistently along each cell's low-to-high diagonal.
/// A cache keyed by grid *edges* shares output vertices across adjacent cells.
fn isosurface(size: V3, cells: u32, level: f64, field: &serde_json::Value) -> Result<Data, String> {
    if !(2..=128).contains(&cells) || !size.iter().all(|n| *n > 0. && n.is_finite()) {
        return Err("isosurface needs positive size and 2 to 128 cells along each axis".into());
    }
    let program = crate::scene::field::Program::scalar(field).map_err(|e| e.to_string())?;
    let n = cells + 1;
    let at = |id: u32| {
        let coords = [id % n, (id / n) % n, id / (n * n)];
        [0, 1, 2].map(|k| size[k] * (coords[k] as f64 / cells as f64 - 0.5))
    };
    let values: Vec<f64> = (0..n * n * n)
        .map(|id| program.sample(at(id), [0.; 3], [0.; 2], 0.) - level)
        .collect();
    if let Some(k) = values.iter().position(|x| !x.is_finite()) {
        return Err(format!("non-finite scalar at grid point {:?}", at(k as u32)));
    }
    let mut indices = HashMap::<(u32, u32), u32>::new();
    let mut data = Data::default();
    for z in 0..cells {
        for y in 0..cells {
            for x in 0..cells {
                let base = x + y * n + z * n * n;
                let corner = [0, 1, n, n + 1, n * n, n * n + 1, n * n + n, n * n + n + 1].map(|offset| base + offset);
                let sign = |id: u32| values[id as usize] < 0.;
                if corner.iter().all(|&id| sign(id) == sign(base)) {
                    continue;
                }
                for (u, v) in [(1, 3), (3, 2), (2, 6), (6, 4), (4, 5), (5, 1)] {
                    let tetra = [base, corner[u], corner[v], corner[7]];
                    let mut inn = [0; 4];
                    let mut out = [0; 4];
                    let mut i = 0;
                    let mut j = 0;
                    for id in tetra {
                        if sign(id) {
                            inn[i] = id;
                            i += 1
                        } else {
                            out[j] = id;
                            j += 1
                        }
                    }
                    if i == 0 || j == 0 {
                        continue;
                    }
                    let mut crossing = |a: u32, b: u32| {
                        let (fa, fb) = (values[a as usize], values[b as usize]);
                        let key = if fb == 0. { (b, b) } else { edge(a, b) };
                        *indices.entry(key).or_insert_with(|| {
                            let p = if fb == 0. {
                                at(b)
                            } else {
                                add(at(a), mul(sub(at(b), at(a)), fa / (fa - fb)))
                            };
                            data.points.push(p);
                            data.points.len() as u32 - 1
                        })
                    };
                    let a = crossing(inn[0], out[0]);
                    let b = if i >= 2 {
                        crossing(inn[1], out[0])
                    } else {
                        crossing(inn[0], out[1])
                    };
                    let c = if j >= 2 {
                        crossing(inn[0], out[j - 1])
                    } else {
                        crossing(inn[2], out[0])
                    };
                    let d = if i == 2 { Some(crossing(inn[1], out[1])) } else { None };
                    let exterior = sub(at(out[0]), at(inn[0]));
                    let mut emit = |mut t: Tri| {
                        if t[0] == t[1] || t[1] == t[2] || t[2] == t[0] {
                            return;
                        }
                        if dot(data.surface(t), exterior) < 0. {
                            t.swap(1, 2)
                        }
                        data.face(t, t.map(|id| [0, 2].map(|k| data.points[id as usize][k] / size[k] + 0.5)), 0);
                    };
                    emit([a, b, c]);
                    if let Some(d) = d {
                        emit([b, d, c])
                    }
                }
                if data.triangles.len() > LIMIT {
                    return Err("isosurface exceeds triangle budget, reduce cells".into());
                }
            }
        }
    }
    if data.triangles.is_empty() {
        return Err("no isosurface crosses the sampled grid, check size, cells and level".into());
    }
    Ok(data)
}
