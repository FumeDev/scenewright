//! Post-compute measurements of buffers used by a film. Nothing is opened for
//! CPU-only studies. Keep one executor per verification and one copy per buffer
//! per frame, including stateful simulations, and never read an orphan buffer.
use crate::exec::{Engine, Program};
use crate::wgsl::{FieldInfo, Scalar};
use anyhow::{bail, ensure, Context, Result};
use rquickjs::{Ctx, Exception, Function, Object};
use serde::Deserialize;
use serde_json::{json, Value};
use std::{cell::RefCell, collections::HashMap, path::PathBuf, rc::Rc};

type P = [f64; 3];
type Face = [usize; 3];

struct Rows {
    bytes: Vec<u8>,
    stride: usize,
    fields: Vec<FieldInfo>,
}

impl Rows {
    fn field(&self, name: &str) -> Result<&FieldInfo> {
        let field = self
            .fields
            .iter()
            .find(|f| f.name == name)
            .with_context(|| {
                format!(
                    "no field {name:?}, fields are {:?}",
                    self.fields
                        .iter()
                        .map(|f| f.name.as_str())
                        .collect::<Vec<_>>()
                )
            })?;
        ensure!(
            field.components > 0
                && field.components <= 4
                && field.offset as usize + (field.components as usize) * 4 <= self.stride,
            "expected a scalar or vector field"
        );
        Ok(field)
    }
    fn get(&self, f: &FieldInfo, row: usize, k: usize) -> Result<f64> {
        ensure!(
            row < self.bytes.len() / self.stride && k < f.components as usize,
            "row {row} or component {k} outside {} rows of {} components",
            self.bytes.len() / self.stride,
            f.components
        );
        let i = row * self.stride + f.offset as usize + k * 4;
        let v: [u8; 4] = self.bytes[i..i + 4].try_into().unwrap();
        let value = match f.scalar {
            Scalar::F32 => f32::from_le_bytes(v) as f64,
            Scalar::U32 => u32::from_le_bytes(v) as f64,
            Scalar::I32 => i32::from_le_bytes(v) as f64,
        };
        ensure!(
            value.is_finite(),
            "nonfinite {} at row {row} component {k}",
            f.name
        );
        Ok(value)
    }
    fn positions(&self, s: &Surface) -> Result<Vec<Triangle>> {
        let f = self.field(&s.field)?;
        ensure!(f.components >= 3, "expected a world-space XYZ field");
        let vertex =
            |i| -> Result<P> { Ok([self.get(f, i, 0)?, self.get(f, i, 1)?, self.get(f, i, 2)?]) };
        let mut triangles = vec![];
        let mut push = |ids: Face| -> Result<()> {
            ensure!(
                triangles.len() < 1_000_000,
                "use a smaller surface (up to one million triangles)"
            );
            let [a, b, c] = ids;
            triangles.push(Triangle::new(ids, [vertex(a)?, vertex(b)?, vertex(c)?]));
            Ok(())
        };
        if let Some(faces) = &s.faces {
            for &face in faces {
                push(face)?;
            }
        }
        for grid in &s.grids {
            let [nx, ny] = grid.cells;
            let stride = grid.stride.unwrap_or(nx.saturating_add(1));
            ensure!(
                nx > 0
                    && ny > 0
                    && stride > nx
                    && ny
                        .checked_mul(stride)
                        .and_then(|v| v.checked_add(grid.start))
                        .and_then(|v| v.checked_add(nx))
                        .is_some_and(|last| last < self.bytes.len() / self.stride),
                "grid must fit buffer, use cell counts, stride in rows and zero-based start"
            );
            for j in 0..ny {
                for i in 0..nx {
                    let a = grid.start + j * stride + i;
                    let b = a + 1;
                    let c = a + stride;
                    let d = c + 1;
                    if grid.flip {
                        push([a, b, c])?;
                        push([b, d, c])?;
                    } else {
                        push([a, b, d])?;
                        push([a, d, c])?;
                    }
                }
            }
        }
        ensure!(!triangles.is_empty(), "declare at least one grid or face");
        Ok(triangles)
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Grid {
    #[serde(default)]
    start: usize,
    cells: [usize; 2],
    stride: Option<usize>,
    #[serde(default)]
    flip: bool,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Surface {
    id: String,
    field: String,
    faces: Option<Vec<Face>>,
    #[serde(default)]
    grids: Vec<Grid>,
}
#[derive(Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase", deny_unknown_fields)]
enum Request {
    Read {
        id: String,
        field: String,
        rows: Vec<usize>,
    },
    Intersections {
        a: Surface,
        b: Option<Surface>,
    },
    Nearest {
        surface: Surface,
        point: P,
    },
    Clearance {
        surface: Surface,
        guard: Capsule,
    },
}

#[derive(Clone)]
struct Triangle {
    ids: Face,
    p: [P; 3],
    min: P,
    max: P,
}
fn sub(a: P, b: P) -> P {
    [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}
fn dot(a: P, b: P) -> f64 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}
fn cross(a: P, b: P) -> P {
    [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    ]
}
impl Triangle {
    fn closest(&self, p: P) -> P {
        let [a, b, c] = self.p;
        let u = sub(b, a);
        let v = sub(c, a);
        let w = sub(p, a);
        let n = cross(u, v);
        let den = dot(n, n);
        let x = dot(cross(w, v), n) / den;
        let y = dot(cross(u, w), n) / den;
        if x >= 0. && y >= 0. && x + y <= 1. {
            return std::array::from_fn(|k| a[k] + x * u[k] + y * v[k]);
        }
        let mut best = f64::INFINITY;
        let mut q = a;
        for (x, y) in [(a, b), (b, c), (c, a)] {
            let d = sub(y, x);
            let t = (dot(sub(p, x), d) / dot(d, d)).clamp(0., 1.);
            let hit = std::array::from_fn(|k| x[k] + d[k] * t);
            let delta = sub(hit, p);
            let value = dot(delta, delta);
            if value < best {
                q = hit;
                best = value;
            }
        }
        q
    }
    fn new(ids: Face, p: [P; 3]) -> Self {
        let min = std::array::from_fn(|k| p[0][k].min(p[1][k]).min(p[2][k]));
        let max = std::array::from_fn(|k| p[0][k].max(p[1][k]).max(p[2][k]));
        Self { ids, p, min, max }
    }
    fn degenerate(&self) -> bool {
        let u = sub(self.p[1], self.p[0]);
        let v = sub(self.p[2], self.p[0]);
        let n = cross(u, v);
        dot(n, n) <= 1e-24 * dot(u, u) * dot(v, v)
    }
    // Strict interior segment/triangle hit. A shared edge, a fingertip resting
    // on a surface or a coplanar fold is not a penetration witness.
    fn hit(&self, a: P, b: P) -> Option<P> {
        let [o, x, y] = self.p;
        let u = sub(x, o);
        let v = sub(y, o);
        let d = sub(b, a);
        let h = cross(d, v);
        let denom = dot(u, h);
        let n = cross(u, v);
        if denom * denom <= 1e-24 * dot(d, d) * dot(n, n) {
            return None;
        }
        let s = sub(a, o);
        let m = cross(s, u);
        let x = dot(s, h) / denom;
        let y = dot(d, m) / denom;
        let t = dot(v, m) / denom;
        let inside = |v: f64| v > 1e-7 && v < 1. - 1e-7;
        if inside(x) && inside(y) && inside(1. - x - y) && inside(t) {
            Some(std::array::from_fn(|k| a[k] + d[k] * t))
        } else {
            None
        }
    }
}

fn intersections(
    mut lhs: Vec<Triangle>,
    rhs: Option<Vec<Triangle>>,
    shared: bool,
) -> Result<Value> {
    let initial = lhs.len() + rhs.as_ref().map_or(0, Vec::len);
    lhs.retain(|t| !t.degenerate());
    let self_test = rhs.is_none();
    let mut rhs = rhs.unwrap_or_default();
    rhs.retain(|t| !t.degenerate());
    ensure!(
        !lhs.is_empty()
            && (if self_test {
                lhs.len() >= 2
            } else {
                !rhs.is_empty()
            }),
        "insufficient nondegenerate triangles"
    );
    let skipped = initial - lhs.len() - rhs.len();
    // Sweep the widest world-space axis. Store only boxes open at this cut.
    let span = |k: usize| {
        let (lo, hi) = lhs
            .iter()
            .chain(&rhs)
            .fold((f64::INFINITY, f64::NEG_INFINITY), |(lo, hi), t| {
                (lo.min(t.min[k]), hi.max(t.max[k]))
            });
        hi - lo
    };
    let axis = (0..3).max_by(|&a, &b| span(a).total_cmp(&span(b))).unwrap();
    let mut sorted: Vec<_> = lhs
        .iter()
        .map(|v| (0, v))
        .chain(rhs.iter().map(|v| (1, v)))
        .collect();
    sorted.sort_by(|a, b| a.1.min[axis].total_cmp(&b.1.min[axis]));
    let mut open: [Vec<&Triangle>; 2] = [Vec::new(), Vec::new()];
    let mut pairs = 0u64;
    let mut candidates = 0u64;
    let mut visits = 0u64;
    let mut first = None;
    if shared {
        // A one-ring fan alone is not a self-collision test.
        let other = if self_test { &lhs } else { &rhs };
        let mut possible = false;
        'outer: for x in &lhs {
            for y in other {
                visits += 1;
                ensure!(
                    visits <= 50_000_000,
                    "narrow the patch or use disjoint grids"
                );
                if !x.ids.iter().any(|i| y.ids.contains(i)) {
                    possible = true;
                    break 'outer;
                }
            }
        }
        ensure!(possible, "no disjoint triangle pairs");
    }
    for (side, x) in sorted {
        let set = &mut open[if self_test { 0 } else { 1 - side }];
        visits += set.len() as u64;
        ensure!(
            visits <= 200_000_000,
            "too many overlapping boxes, narrow the patch"
        );
        set.retain(|y| y.max[axis] >= x.min[axis]);
        for &y in set.iter() {
            if (0..3).any(|i| y.min[i] > x.max[i] || x.min[i] > y.max[i]) {
                continue;
            }
            if shared && x.ids.iter().any(|i| y.ids.contains(i)) {
                continue;
            }
            candidates += 1;
            'pair: for (edge, face) in [(x, y), (y, x)] {
                for j in 0..3 {
                    let k = (j + 1) % 3;
                    if let Some(point) = face.hit(edge.p[j], edge.p[k]) {
                        pairs += 1;
                        first.get_or_insert_with(||json!({"faces":if side==0 {[x.ids,y.ids]}else{[y.ids,x.ids]},"edge":[edge.ids[j],edge.ids[k]],"point":point}));
                        break 'pair;
                    }
                }
            }
        }
        open[side].push(x);
    }
    Ok(
        json!({"error":pairs,"count":pairs,"first":first,"candidates":candidates,"skippedDegenerate":skipped,"testedTriangles":initial-skipped}),
    )
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Capsule {
    a: P,
    b: Option<P>,
    radius: f64,
}

fn along(p: P, d: P, t: f64) -> P {
    std::array::from_fn(|i| p[i] + t * d[i])
}

/// Minimum distance between the centre segment of a round guard and triangles.
/// The closest pair is a face crossing, a projected endpoint, or an edge pair.
/// A parallel projection onto the interior also attains its minimum at one
/// of these candidates. Tangency and contact along edges are included.
fn clearance(tris: &[Triangle], guard: Capsule) -> Result<Value> {
    let a = guard.a;
    let b = guard.b.unwrap_or(a);
    let r = guard.radius;
    ensure!(r >= 0.0 && r.is_finite(), "expected a nonnegative radius");
    let v = sub(b, a);
    let vv = dot(v, v);
    let mut best = f64::INFINITY;
    let mut answer = None;
    for tri in tris.iter().filter(|t| !t.degenerate()) {
        let mut offer = |point: P, axis: P| {
            let d = sub(point, axis);
            let d2 = dot(d, d);
            if d2 < best {
                best = d2;
                answer = Some((point, axis, tri.ids));
            }
        };
        offer(tri.closest(a), a);
        if vv <= 1e-30 {
            continue;
        }
        offer(tri.closest(b), b);
        let n = cross(sub(tri.p[1], tri.p[0]), sub(tri.p[2], tri.p[0]));
        let denom = dot(v, n);
        if denom != 0. {
            let s = dot(sub(tri.p[0], a), n) / denom;
            if (0.0..=1.0).contains(&s) {
                let h = along(a, v, s);
                offer(tri.closest(h), h);
            }
        }
        for j in 0..3 {
            let p = tri.p[j];
            let d = sub(tri.p[(j + 1) % 3], p);
            let x = sub(p, a);
            // Project both endpoints of the edge into the normal plane.
            let dp = along(d, v, -dot(v, d) / vv);
            let u = if dot(dp, dp) < 1e-30 {
                0.
            } else {
                (-dot(dp, x) / dot(dp, dp)).clamp(0., 1.)
            };
            for t in [0., u] {
                let hit = along(p, d, t);
                let s = (dot(sub(hit, a), v) / vv).clamp(0., 1.);
                offer(hit, along(a, v, s));
            }
        }
    }
    let (point, axis, face) = answer.context("no nondegenerate triangles")?;
    let gap = best.sqrt() - r;
    Ok(json!({"point":point,"axis":axis,"face":face,"gap":gap,"error":(-gap).max(0.)}))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct CpuMesh {
    positions: Vec<P>,
    indices: Vec<usize>,
}
impl CpuMesh {
    fn triangles(self) -> Result<Vec<Triangle>> {
        ensure!(
            self.indices.len() % 3 == 0 && !self.indices.is_empty(),
            "expected triangle indices"
        );
        self.indices
            .chunks_exact(3)
            .map(|t| {
                ensure!(
                    t.iter().all(|&i| i < self.positions.len()),
                    "triangle index outside positions"
                );
                let ids = [t[0], t[1], t[2]];
                Ok(Triangle::new(ids, ids.map(|i| self.positions[i])))
            })
            .collect()
    }
}

pub(crate) fn install_geometry<'js>(ctx: &Ctx<'js>, host: &Object<'js>) -> rquickjs::Result<()> {
    #[derive(Deserialize)]
    #[serde(deny_unknown_fields)]
    struct Query {
        mesh: CpuMesh,
        other: Option<CpuMesh>,
        guard: Option<Capsule>,
    }
    host.set(
        "meshContact",
        Function::new(ctx.clone(), |ctx: Ctx<'_>, description: String| {
            let run = || -> Result<String> {
                let Query { mesh, other, guard } = serde_json::from_str(&description)?;
                let first = mesh.triangles()?;
                Ok(match guard {
                    Some(g) => {
                        ensure!(other.is_none(), "choose either a guard or another mesh");
                        clearance(&first, g)?
                    }
                    None => {
                        let shared = other.is_none();
                        intersections(first, other.map(CpuMesh::triangles).transpose()?, shared)?
                    }
                }
                .to_string())
            };
            run().map_err(|e| Exception::throw_message(&ctx, &format!("meshContact: {e:#}")))
        })?,
    )
}

struct Playback {
    engine: Engine,
    program: Program,
    frame: Option<u32>,
    buffers: HashMap<String, Rows>,
}
impl Playback {
    fn new(path: &std::path::Path) -> Result<Self> {
        let mut engine = Engine::new()?;
        let rays = &crate::script::HARDWARE_RAYS;
        let prior = rays.swap(engine.gpu.ray_query, std::sync::atomic::Ordering::Relaxed);
        // Re-evaluate the file exactly as a normal full-size render, without
        // verification bindings. The checked script cannot supply a mock graph.
        let out = crate::script::run_uncached_film(path, &mut engine.fonts);
        rays.store(prior, std::sync::atomic::Ordering::Relaxed);
        let program = Program::compile(&mut engine, out?.graph, 1.)?;
        Ok(Self {
            engine,
            program,
            frame: None,
            buffers: HashMap::new(),
        })
    }
    fn load(&mut self, id: &str) -> Result<()> {
        if self.buffers.contains_key(id) {
            return Ok(());
        }
        let ids = self.program.buffer_nodes();
        ensure!(
            ids.contains(&id),
            "no live output buffer {id:?}. Available buffers: {ids:?}"
        );
        let (bytes, stride) = self
            .program
            .read_buffer(&self.engine, id)
            .context("no such buffer")??;
        let fields = self.program.buffer_fields(id).unwrap_or_default().to_vec();
        ensure!(
            stride > 0 && !fields.is_empty(),
            "use a buffer of WGSL scalar/vector fields"
        );
        self.buffers.insert(
            id.to_owned(),
            Rows {
                bytes,
                stride: stride as usize,
                fields,
            },
        );
        Ok(())
    }
    fn evaluate(&mut self, frame: u32, req: Request) -> Result<Value> {
        ensure!(
            frame < self.program.graph.frame_count(),
            "frame {frame} past end of film"
        );
        if self.frame != Some(frame) {
            self.buffers.clear();
            self.program.render_frame(&mut self.engine, frame)?;
            self.frame = Some(frame);
        }
        match req {
            Request::Clearance { surface, guard } => {
                self.load(&surface.id)?;
                clearance(&self.buffers[&surface.id].positions(&surface)?, guard)
            }
            Request::Nearest { surface, point } => {
                self.load(&surface.id)?;
                let triangles = self.buffers[&surface.id].positions(&surface)?;
                let mut best = f64::INFINITY;
                let mut answer = None;
                for tri in triangles.iter().filter(|t| !t.degenerate()) {
                    let q = tri.closest(point);
                    let d = sub(q, point);
                    let dist2 = dot(d, d);
                    if dist2 < best {
                        best = dist2;
                        answer = Some((q, tri.ids));
                    }
                }
                let (hit, face) = answer.context("no nondegenerate triangles")?;
                Ok(json!({"point":hit,"face":face,"error":best.sqrt()}))
            }
            Request::Read { id, field, rows } => {
                ensure!(
                    !rows.is_empty() && rows.len() <= 262_144,
                    "read 1 to 262144 rows at a time"
                );
                self.load(&id)?;
                let table = &self.buffers[&id];
                let f = table.field(&field)?;
                let values = rows
                    .into_iter()
                    .map(|i| {
                        (0..f.components as usize)
                            .map(|k| table.get(f, i, k))
                            .collect::<Result<Vec<_>>>()
                    })
                    .collect::<Result<Vec<_>>>()?;
                Ok(json!(values))
            }
            Request::Intersections { a, b } => {
                self.load(&a.id)?;
                let left = self.buffers[&a.id].positions(&a)?;
                let Some(b) = b else {
                    return intersections(left, None, true);
                };
                self.load(&b.id)?;
                let right = self.buffers[&b.id].positions(&b)?;
                intersections(left, Some(right), a.id == b.id && a.field == b.field)
            }
        }
    }
}

pub(crate) fn install<'js>(
    ctx: &Ctx<'js>,
    host: &Object<'js>,
    path: PathBuf,
) -> rquickjs::Result<()> {
    let playback = Rc::new(RefCell::new(None));
    let mut_error = Rc::new(RefCell::new(None::<String>));
    host.set(
        "motionRead",
        Function::new(
            ctx.clone(),
            move |ctx: Ctx<'_>, frame: u32, description: String| {
                let read = || -> Result<String> {
                    let req = serde_json::from_str(&description)?;
                    let mut s = playback.borrow_mut();
                    if let Some(msg) = mut_error.borrow().as_ref() {
                        bail!("{msg}");
                    }
                    if s.is_none() {
                        match Playback::new(&path) {
                            Ok(v) => *s = Some(v),
                            Err(e) => {
                                *mut_error.borrow_mut() = Some(format!("{e:#}"));
                                return Err(e);
                            }
                        }
                    }
                    Ok(s.as_mut().unwrap().evaluate(frame, req)?.to_string())
                };
                read().map_err(|e| Exception::throw_message(&ctx, &format!("gpuAt: {e:#}")))
            },
        )?,
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn capsule_checks_interior_edge_parallel_and_endpoints() {
        let t = [Triangle::new(
            [0, 1, 2],
            [[0., 0., 0.], [1., 0., 0.], [0., 1., 0.]],
        )];
        let test = |a, b, gap: f64| {
            let found = clearance(&t, Capsule { a, b, radius: 0.1 }).unwrap();
            assert!(
                (found["gap"].as_f64().unwrap() - gap).abs() < 1e-9,
                "{found}"
            );
        };
        test([0.4, 0.2, -1.], Some([0.4, 0.2, 1.]), -0.1);
        test([-0.05, 0.3, -1.], Some([-0.05, 0.3, 1.]), -0.05);
        test([-1., 0.3, 0.1], Some([2., 0.3, 0.1]), 0.);
        test([0.25, 0.25, 0.4], None, 0.3);
        test([0.2, 0.1, 1.], Some([0.2, 0.1, 0.2]), 0.1);
        test([1.3, -0.4, 0.], None, 0.4);
    }
    #[test]
    fn crossing_and_touch_are_distinct() {
        let a = Triangle::new([0, 1, 2], [[0., 0., 0.], [1., 0., 0.], [0., 1., 0.]]);
        let b = Triangle::new([0, 1, 2], [[0.2, 0.2, -1.], [0.2, 0.2, 1.], [0.5, 0.3, 1.]]);
        let mut c = b.clone();
        c.p[0][2] = 0.;
        assert_eq!(
            intersections(vec![a.clone()], Some(vec![b.clone()]), false).unwrap()["count"],
            1
        );
        assert_eq!(
            intersections(vec![a.clone()], Some(vec![c]), false).unwrap()["count"],
            0
        );
        assert!(intersections(vec![a], Some(vec![b]), true).is_err());
    }
    #[test]
    fn closest_hits_face_edge_vertex() {
        let a = Triangle::new([0, 1, 2], [[0., 0., 0.], [1., 0., 0.], [0., 1., 0.]]);
        assert_eq!(a.closest([0.2, 0.25, 3.]), [0.2, 0.25, 0.]);
        assert_eq!(a.closest([1., 1., 3.]), [0.5, 0.5, 0.]);
        assert_eq!(a.closest([-1., -2., -3.]), [0., 0., 0.]);
    }
}
