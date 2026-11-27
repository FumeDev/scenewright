//! Letting things come to rest: drop an object under gravity, once, and keep where it ends up.
//!
//! "On" and "beside" put boxes against boxes. An orange in a bowl, a knife across a board's edge,
//! a cut half leaning on its neighbour rest where their shapes meet, and that takes a little
//! mechanics: the object is a rigid body sampled as points on its surface, everything else is a
//! distance field it may not enter, and it falls, slides with friction and turns until it is still.
//! It runs when the scene is edited, not when it is drawn: the result is a plain position and
//! rotation in the document, the same every time.

use std::collections::HashMap;
use std::sync::Arc;

use super::eval::{Aabb, Affine, Resolved};
use super::{err, within, Result, Scene, SceneError, Shape, V3};
use crate::solid::Surface;

pub(super) fn add(a: V3, b: V3) -> V3 {
    [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
}
pub(super) fn sub(a: V3, b: V3) -> V3 {
    [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}
pub(super) fn mul(a: V3, k: f64) -> V3 {
    [a[0] * k, a[1] * k, a[2] * k]
}
pub(super) fn dot(a: V3, b: V3) -> f64 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}
pub(super) fn cross(a: V3, b: V3) -> V3 {
    [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
}
pub(super) fn len(a: V3) -> f64 {
    dot(a, a).sqrt()
}
pub(super) type M3 = [[f64; 3]; 3];
pub(super) const ID: M3 = [[1.0, 0.0, 0.0], [0.0, 1.0, 0.0], [0.0, 0.0, 1.0]];
pub(super) fn mv(m: &M3, v: V3) -> V3 {
    [dot(m[0], v), dot(m[1], v), dot(m[2], v)]
}
pub(super) fn mm(a: &M3, b: &M3) -> M3 {
    let mut out = [[0.0; 3]; 3];
    for i in 0..3 {
        for j in 0..3 {
            out[i][j] = (0..3).map(|k| a[i][k] * b[k][j]).sum();
        }
    }
    out
}
pub(super) fn transpose(m: &M3) -> M3 {
    [[m[0][0], m[1][0], m[2][0]], [m[0][1], m[1][1], m[2][1]], [m[0][2], m[1][2], m[2][2]]]
}
/// The rotation by |w| radians about w.
pub(super) fn turn(w: V3) -> M3 {
    let a = len(w);
    if a < 1e-12 {
        return ID;
    }
    let k = mul(w, 1.0 / a);
    let (s, c) = a.sin_cos();
    let v = 1.0 - c;
    [
        [c + k[0] * k[0] * v, k[0] * k[1] * v - k[2] * s, k[0] * k[2] * v + k[1] * s],
        [k[1] * k[0] * v + k[2] * s, c + k[1] * k[1] * v, k[1] * k[2] * v - k[0] * s],
        [k[2] * k[0] * v - k[1] * s, k[2] * k[1] * v + k[0] * s, c + k[2] * k[2] * v],
    ]
}
/// The axis-times-angle of a rotation.
pub(super) fn spin(m: &M3) -> V3 {
    let c = ((m[0][0] + m[1][1] + m[2][2] - 1.0) / 2.0).clamp(-1.0, 1.0);
    let a = c.acos();
    let axis = [m[2][1] - m[1][2], m[0][2] - m[2][0], m[1][0] - m[0][1]];
    let l = len(axis);
    if l < 1e-12 { [0.0; 3] } else { mul(axis, a / l) }
}

/// How far a point is from a shape's surface, in the shape's own space (negative inside).
pub enum Field {
    Box(V3, f64),
    Sphere(f64),
    /// Bottom radius, top radius, half height.
    Cone(f64, f64, f64),
    Torus(f64, f64),
    /// A profile turned about the axis: [radius, height] points with the height measured from the middle.
    Lathe(Vec<[f64; 2]>),
    /// Triangles: closed ones have an inside; open ones (a sheet) are a skin this thick.
    Mesh(Arc<Surface>, Option<f64>),
}

impl Field {
    pub(super) fn at(&self, p: V3) -> f64 {
        match self {
            Field::Box(half, r) => {
                let q = [p[0].abs() - (half[0] - r), p[1].abs() - (half[1] - r), p[2].abs() - (half[2] - r)];
                len([q[0].max(0.0), q[1].max(0.0), q[2].max(0.0)]) + q[0].max(q[1]).max(q[2]).min(0.0) - r
            }
            Field::Sphere(r) => len(p) - r,
            Field::Cone(r1, r2, h) => {
                // A capped cone standing on its axis (Quilez).
                let q = [(p[0] * p[0] + p[2] * p[2]).sqrt(), p[1]];
                let k1 = [*r2, *h];
                let k2 = [r2 - r1, 2.0 * h];
                let ca = [q[0] - q[0].min(if q[1] < 0.0 { *r1 } else { *r2 }), q[1].abs() - h];
                let t = (((k1[0] - q[0]) * k2[0] + (k1[1] - q[1]) * k2[1]) / (k2[0] * k2[0] + k2[1] * k2[1])).clamp(0.0, 1.0);
                let cb = [q[0] - k1[0] + k2[0] * t, q[1] - k1[1] + k2[1] * t];
                let s = if cb[0] < 0.0 && ca[1] < 0.0 { -1.0 } else { 1.0 };
                s * (ca[0] * ca[0] + ca[1] * ca[1]).min(cb[0] * cb[0] + cb[1] * cb[1]).sqrt()
            }
            Field::Torus(big, small) => {
                let q = (p[0] * p[0] + p[2] * p[2]).sqrt() - big;
                (q * q + p[1] * p[1]).sqrt() - small
            }
            Field::Lathe(profile) => {
                let q = [(p[0] * p[0] + p[2] * p[2]).sqrt(), p[1]];
                let (mut best, mut inside) = (f64::INFINITY, false);
                let n = profile.len();
                for k in 0..n {
                    // Closed along the axis: the last point joins the first.
                    let (a, b) = (profile[k], profile[(k + 1) % n]);
                    let (e, w) = ([b[0] - a[0], b[1] - a[1]], [q[0] - a[0], q[1] - a[1]]);
                    let t = ((w[0] * e[0] + w[1] * e[1]) / (e[0] * e[0] + e[1] * e[1]).max(1e-18)).clamp(0.0, 1.0);
                    let d = [w[0] - e[0] * t, w[1] - e[1] * t];
                    best = best.min(d[0] * d[0] + d[1] * d[1]);
                    if (a[1] > q[1]) != (b[1] > q[1]) && q[0] < a[0] + (b[0] - a[0]) * (q[1] - a[1]) / (b[1] - a[1]) {
                        inside = !inside;
                    }
                }
                if inside { -best.sqrt() } else { best.sqrt() }
            }
            Field::Mesh(surface, skin) => {
                let q = [p[0] as f32, p[1] as f32, p[2] as f32];
                match skin {
                    Some(t) => surface.closest(q, 1.0).map(|h| h.distance as f64).unwrap_or(1.0) - t,
                    None => surface.signed(q, 0.25) as f64,
                }
            }
        }
    }
}

/// A shape as a field and as points on its surface, both in its own space.
pub(super) fn describe(scene: &Scene, path: &str, shape: &Shape, size: V3, cache: &mut HashMap<String, (Arc<Surface>, bool, Vec<V3>)>) -> Result<(Field, Vec<V3>)> {
    let ring = |r: f64, y: f64, n: usize, out: &mut Vec<V3>| {
        for i in 0..n {
            let a = i as f64 / n as f64 * std::f64::consts::TAU;
            out.push([r * a.cos(), y, r * a.sin()]);
        }
    };
    let mut points = Vec::new();
    let field = match shape {
        Shape::Box { size, radius, .. } => {
            let h = [size[0] / 2.0, size[1] / 2.0, size[2] / 2.0];
            // The eight corners (drawn in by the rounding), and a grid on each face.
            for axis in 0..3 {
                for side in [-1.0, 1.0] {
                    for i in 0..5 {
                        for j in 0..5 {
                            let (u, v) = (i as f64 / 2.0 - 1.0, j as f64 / 2.0 - 1.0);
                            let mut p = [0.0; 3];
                            p[axis] = side * h[axis];
                            p[(axis + 1) % 3] = u * (h[(axis + 1) % 3] - radius * 0.3 * u.abs());
                            p[(axis + 2) % 3] = v * (h[(axis + 2) % 3] - radius * 0.3 * v.abs());
                            points.push(p);
                        }
                    }
                }
            }
            let field = Field::Box(h, radius.min(h[0]).min(h[1]).min(h[2]));
            // Rounded edges: the points are brought onto the rounded surface, so that where the
            // points say the box ends and where the field says it ends are the same place.
            if *radius > 0.0 {
                let e = 1e-6_f64.max(radius * 1e-3);
                for p in points.iter_mut() {
                    for _ in 0..3 {
                        let d = field.at(*p);
                        let g = [field.at(add(*p, [e, 0.0, 0.0])) - d, field.at(add(*p, [0.0, e, 0.0])) - d, field.at(add(*p, [0.0, 0.0, e])) - d];
                        let l = len(g);
                        if l < 1e-15 || d.abs() < 1e-9 {
                            break;
                        }
                        *p = sub(*p, mul(g, d / l));
                    }
                }
            }
            field
        }
        Shape::Sphere { radius } => {
            for k in 0..120 {
                let y = 1.0 - 2.0 * (k as f64 + 0.5) / 120.0;
                let (r, a) = ((1.0 - y * y).sqrt(), k as f64 * 2.399963);
                points.push([radius * r * a.cos(), radius * y, radius * r * a.sin()]);
            }
            Field::Sphere(*radius)
        }
        Shape::Cylinder { .. } | Shape::Cone { .. } => {
            let (r1, r2, h) = match shape {
                Shape::Cylinder { radius, height, top_radius } => (*radius, top_radius.unwrap_or(*radius), height / 2.0),
                Shape::Cone { radius, height } => (*radius, 0.0, height / 2.0),
                _ => unreachable!(),
            };
            for (k, y) in [-1.0, -0.5, 0.0, 0.5, 1.0].iter().enumerate() {
                let r = r1 + (r2 - r1) * k as f64 / 4.0;
                ring(r, y * h, 20, &mut points);
            }
            for (r, y) in [(r1, -h), (r2, h)] {
                ring(r * 0.5, y, 8, &mut points);
                points.push([0.0, y, 0.0]);
            }
            Field::Cone(r1, r2, h)
        }
        Shape::Torus { radius, tube } => {
            for i in 0..20 {
                let a = i as f64 / 20.0 * std::f64::consts::TAU;
                for j in 0..8 {
                    let b = j as f64 / 8.0 * std::f64::consts::TAU;
                    let r = radius + tube * b.cos();
                    points.push([r * a.cos(), tube * b.sin(), r * a.sin()]);
                }
            }
            Field::Torus(*radius, *tube)
        }
        Shape::Plane { size } => {
            for i in 0..5 {
                for j in 0..5 {
                    points.push([(i as f64 / 4.0 - 0.5) * size[0], 0.0, (j as f64 / 4.0 - 0.5) * size[1]]);
                }
            }
            Field::Box([size[0] / 2.0, 0.0, size[1] / 2.0], 0.0)
        }
        Shape::Lathe { profile } => {
            let lo = profile.iter().map(|p| p[1]).fold(f64::INFINITY, f64::min);
            let mid = lo + size[1] / 2.0;
            let centered: Vec<[f64; 2]> = profile.iter().map(|p| [p[0], p[1] - mid]).collect();
            for w in centered.windows(2) {
                for t in [0.0, 0.5] {
                    let (r, y) = (w[0][0] + (w[1][0] - w[0][0]) * t, w[0][1] + (w[1][1] - w[0][1]) * t);
                    if r > 1e-9 {
                        ring(r, y, 16, &mut points);
                    } else {
                        points.push([0.0, y, 0.0]);
                    }
                }
            }
            if let Some(last) = centered.last() {
                ring(last[0].max(1e-6), last[1], 16, &mut points);
            }
            Field::Lathe(centered)
        }
        _ => {
            // Shapes that exist as triangles: the triangles are the field, their corners the points.
            let key = serde_json::to_string(shape).unwrap_or_default();
            if !cache.contains_key(&key) {
                let (positions, indices): (Vec<[f32; 3]>, Vec<u32>) = match shape {
                    Shape::Solid { tree, cell } => {
                        let (_, cell) = super::eval::solid_size(&tree.to_string(), *cell).map_err(SceneError)?;
                        let m = crate::solid::mesh_solid_cached(&tree.to_string(), cell as f32, None).map_err(SceneError)?;
                        let mut p: Vec<[f32; 3]> = m.positions.chunks_exact(3).map(|c| [c[0], c[1], c[2]]).collect();
                        // (A solid's origin is the middle of its meshed box.)
                        let (mut lo, mut hi) = ([f32::MAX; 3], [f32::MIN; 3]);
                        for v in &p {
                            for a in 0..3 {
                                lo[a] = lo[a].min(v[a]);
                                hi[a] = hi[a].max(v[a]);
                            }
                        }
                        for v in p.iter_mut() {
                            for a in 0..3 {
                                v[a] -= (lo[a] + hi[a]) / 2.0;
                            }
                        }
                        (p, m.indices)
                    }
                    Shape::Model { src, height } => {
                        let model = crate::model::load_model(&scene.dir.join(src)).map_err(|e| SceneError(format!("\"{path}\": {e:#}")))?;
                        let (lo, hi) = (model.bounds[0], model.bounds[1]);
                        let k = height.map(|h| h as f32 / (hi[1] - lo[1]).max(1e-9)).unwrap_or(1.0);
                        let (mut p, mut idx) = (Vec::new(), Vec::new());
                        for part in &model.parts {
                            let base = p.len() as u32;
                            p.extend(part.vertices.chunks_exact(8).map(|v| [(v[0] - (lo[0] + hi[0]) / 2.0) * k, (v[1] - (lo[1] + hi[1]) / 2.0) * k, (v[2] - (lo[2] + hi[2]) / 2.0) * k]));
                            idx.extend(part.indices.iter().map(|i| i + base));
                        }
                        (p, idx)
                    }
                    other => {
                        let built = super::mesh::build(other).map_err(SceneError)?.ok_or_else(|| SceneError(format!("\"{path}\": a {} cannot be settled yet", other.kind())))?;
                        (built.vertices.chunks_exact(8).map(|v| [v[0], v[1], v[2]]).collect(), built.indices.clone())
                    }
                };
                let surface = Surface::from_positions(&positions, &indices);
                let closed = surface.open_edges.is_empty();
                let step = (positions.len() / 400).max(1);
                let sample: Vec<V3> = positions.iter().step_by(step).map(|p| [p[0] as f64, p[1] as f64, p[2] as f64]).collect();
                cache.insert(key.clone(), (Arc::new(surface), closed, sample));
            }
            let (surface, closed, sample) = &cache[&key];
            points = sample.clone();
            Field::Mesh(surface.clone(), if *closed { None } else { Some(0.0005) })
        }
    };
    Ok((field, points))
}

/// The real shapes of a scene's objects, made when first asked for: for measuring how far one
/// is into another by their surfaces rather than their boxes.
pub struct Shapes<'a> {
    scene: &'a Scene,
    resolved: &'a Resolved,
    cache: HashMap<String, (Arc<Surface>, bool, Vec<V3>)>,
    made: HashMap<String, Option<(Field, Vec<V3>, Affine, f64)>>,
}

impl<'a> Shapes<'a> {
    pub fn new(scene: &'a Scene, resolved: &'a Resolved) -> Self {
        Shapes { scene, resolved, cache: HashMap::new(), made: HashMap::new() }
    }

    fn make(&mut self, path: &str) {
        if self.made.contains_key(path) {
            return;
        }
        let node = &self.resolved.nodes[path];
        let made = match (&self.scene.objects[path].shape, node.shape_size, node.world.inverse()) {
            (Some(shape), Some(size), Some(back)) => describe(self.scene, path, shape, size, &mut self.cache).ok().map(|(field, points)| {
                let stretch = (0..3).map(|j| (node.world.m[0][j].powi(2) + node.world.m[1][j].powi(2) + node.world.m[2][j].powi(2)).sqrt()).fold(f64::INFINITY, f64::min);
                (field, points.into_iter().map(|p| node.world.apply(p)).collect(), back, stretch)
            }),
            _ => None,
        };
        self.made.insert(path.to_string(), made);
    }

    /// How deep the surface of one reaches inside the other, meters (0 if neither does). `None`
    /// when a shape cannot be measured this way.
    pub fn depth(&mut self, a: &str, b: &str) -> Option<f64> {
        self.make(a);
        self.make(b);
        let (ma, mb) = (self.made[a].as_ref()?, self.made[b].as_ref()?);
        let into = |points: &[V3], other: &(Field, Vec<V3>, Affine, f64)| points.iter().map(|p| -other.0.at(other.2.apply(*p)) * other.3).fold(0.0, f64::max);
        Some(into(&ma.1, mb).max(into(&mb.1, ma)))
    }
}

struct Collider {
    name: String,
    /// From the world into the shape's own space, and how much smaller a length is there.
    back: Affine,
    scale: f64,
    field: Field,
    bounds: Aabb,
}

/// What settling did to one object.
pub struct Settled {
    /// Its new space in the world.
    pub world: Affine,
    pub fell: f64,
    pub turned: f64,
    pub rests_on: Vec<String>,
    /// False when it was still moving after the time allowed (it is left where it got to).
    pub still: bool,
}

/// Drop `path` (with everything below it) from where it is and return where it comes to rest.
pub fn settle(scene: &Scene, resolved: &Resolved, path: &str) -> Result<Settled> {
    let mut cache = HashMap::new();
    let ground = scene.world.ground.as_ref().map(|g| g.as_bool() != Some(false)).unwrap_or(true);
    let (mut colliders, mut body): (Vec<Collider>, Vec<V3>) = (Vec::new(), Vec::new());
    for (name, obj) in &scene.objects {
        let (Some(shape), Some(size)) = (&obj.shape, resolved.nodes[name].shape_size) else { continue };
        if obj.visible.as_ref().is_some_and(|v| v.scalar(0.0) <= 0.0) {
            continue;
        }
        let world = resolved.nodes[name].world;
        let (field, points) = describe(scene, name, shape, size, &mut cache)?;
        if within(name, path) {
            body.extend(points.into_iter().map(|p| world.apply(p)));
        } else if let (Some(back), Some(bounds)) = (world.inverse(), resolved.nodes[name].own) {
            // A length in the shape's space, per meter of the world: by its smallest stretch, so distances are never overstated.
            let stretch = (0..3).map(|j| (world.m[0][j].powi(2) + world.m[1][j].powi(2) + world.m[2][j].powi(2)).sqrt()).fold(f64::INFINITY, f64::min);
            colliders.push(Collider { name: name.clone(), back, scale: stretch, field, bounds });
        }
    }
    if body.is_empty() {
        return err(format!("settle: \"{path}\" has no shape, and neither has anything below it"));
    }
    let start_box = resolved.nodes[path].tree.ok_or_else(|| SceneError(format!("settle: \"{path}\" has no size")))?;
    let com = start_box.center();
    let local: Vec<V3> = body.iter().map(|p| sub(*p, com)).collect();
    let reach = local.iter().map(|p| len(*p)).fold(0.0, f64::max);
    let s = start_box.size();
    // A box's resistance to turning about each axis, per unit of mass (kept from vanishing for flat things).
    let floor = (reach * reach * 0.05).max(1e-10);
    let inertia = [((s[1] * s[1] + s[2] * s[2]) / 12.0).max(floor), ((s[0] * s[0] + s[2] * s[2]) / 12.0).max(floor), ((s[0] * s[0] + s[1] * s[1]) / 12.0).max(floor)];

    // The nearest surface to a world point among the colliders near the body: distance and whose.
    let nearest = |p: V3, near: &[usize]| -> (f64, usize) {
        let mut best = (if ground { p[1] } else { f64::INFINITY }, usize::MAX);
        for &k in near {
            let c = &colliders[k];
            let d = c.field.at(c.back.apply(p)) * c.scale;
            if d < best.0 {
                best = (d, k);
            }
        }
        best
    };

    let (mut x, mut r) = (com, ID);
    let (mut v, mut w) = ([0.0f64; 3], [0.0f64; 3]);
    // Small steps and a speed limit: it never moves more than a millimeter between looks, so it
    // cannot pass through a wall two millimeters thick or more.
    let dt = 1.0 / 1000.0;
    let friction = 0.5;
    let (mut quiet, mut still, mut touching) = (0, false, Vec::<usize>::new());
    for step in 0..(1000 * 8) {
        let near: Vec<usize> = (0..colliders.len())
            .filter(|k| {
                let b = &colliders[*k].bounds;
                (0..3).all(|a| x[a] + reach + 0.05 >= b.min[a] && x[a] - reach - 0.05 <= b.max[a])
            })
            .collect();
        v[1] -= 9.81 * dt;
        let speed = len(v);
        if speed > 1.0 {
            v = mul(v, 1.0 / speed);
        }
        let (x0, r0) = (x, r);
        x = add(x, mul(v, dt));
        r = mm(&turn(mul(w, dt)), &r);
        touching.clear();
        for _ in 0..2 {
            for q in &local {
                let arm = mv(&r, *q);
                let p = add(x, arm);
                let (d, who) = nearest(p, &near);
                if d >= 0.0 {
                    continue;
                }
                if !touching.contains(&who) {
                    touching.push(who);
                }
                // Which way is out: the direction the distance grows.
                let e = 1e-5_f64.max(reach * 1e-4);
                let g = [nearest(add(p, [e, 0.0, 0.0]), &near).0 - d, nearest(add(p, [0.0, e, 0.0]), &near).0 - d, nearest(add(p, [0.0, 0.0, e]), &near).0 - d];
                let gl = len(g);
                if gl < 1e-12 {
                    continue;
                }
                let n = mul(g, 1.0 / gl);
                // Push the body out along n, sharing the push between moving and turning.
                let inv = |r: &M3, t: V3| -> V3 {
                    let b = mv(&transpose(r), t);
                    mv(r, [b[0] / inertia[0], b[1] / inertia[1], b[2] / inertia[2]])
                };
                let rn = cross(arm, n);
                let push = -d / (1.0 + dot(rn, inv(&r, rn)));
                x = add(x, mul(n, push));
                r = mm(&turn(mul(inv(&r, rn), push)), &r);
                // Friction: what the contact point slid along the surface this step is taken back, as far as the push allows.
                let arm = mv(&r, *q);
                let slid = sub(add(x, arm), add(x0, mv(&r0, *q)));
                let along = sub(slid, mul(n, dot(slid, n)));
                let al = len(along);
                if al > 1e-12 {
                    let t = mul(along, -1.0 / al);
                    let rt = cross(arm, t);
                    let back = al.min(friction * push) / (1.0 + dot(rt, inv(&r, rt)));
                    x = add(x, mul(t, back));
                    r = mm(&turn(mul(inv(&r, rt), back)), &r);
                }
            }
        }
        // Air and, where it touches, the give of real surfaces take the motion away: without the
        // second a ball in a bowl would roll back and forth for ever.
        let held = !touching.is_empty();
        // Nearly still on something: the last creep is stopped, as rolling resistance stops a real ball.
        let creeping = held && len(v) < 0.02 && len(w) * reach < 0.02;
        v = mul(sub(x, x0), (1.0 - if creeping { 60.0 } else if held { 4.0 } else { 0.5 } * dt) / dt);
        w = mul(spin(&mm(&r, &transpose(&r0))), (1.0 - if creeping { 80.0 } else if held { 10.0 } else { 0.5 } * dt) / dt);
        if x[1] < com[1] - 50.0 {
            return err(format!("settle: \"{path}\" fell without meeting anything (the scene has no ground under it)"));
        }
        // Still: slow, and touching something, for a third of a second.
        quiet = if held && len(v) < 0.003 && len(w) * reach < 0.003 { quiet + 1 } else { 0 };
        if quiet > 300 {
            still = true;
            break;
        }
        let _ = step;
    }
    // Its new space: turned about its middle, then carried to where the middle went.
    let old = resolved.nodes[path].world;
    let about = Affine { m: r, t: sub(x, mv(&r, com)) };
    let mut rests_on: Vec<String> = touching.iter().map(|k| if *k == usize::MAX { "ground".to_string() } else { colliders[*k].name.clone() }).collect();
    rests_on.sort();
    rests_on.dedup();
    Ok(Settled { world: about.then(&old), fell: com[1] - x[1], turned: len(spin(&r)).to_degrees(), rests_on, still })
}
