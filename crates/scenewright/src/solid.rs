//! Solid shapes for modelling: shapes described by signed distance (negative inside), combined
//! with smooth blends, and turned into closed meshes. Also what a script needs to work with
//! surfaces it has built: the closest point and ray hits on a mesh, checks of a mesh's shape
//! (holes, faceting, parts sunk inside others), and per-vertex shading bakes (how sheltered a
//! point is, how curved).
//!
//! Everything runs on the CPU, in parallel over all cores, at script time; the results are
//! ordinary meshes.
//!
//! Meshing is surface nets on a sparse grid: the field is sampled only in blocks the surface can
//! pass through (a block whose centre is farther from the surface than its half-diagonal is
//! skipped, which is sound because every field here grows at most one meter per meter). One
//! vertex per cell the surface crosses, placed at the average of the crossings on the cell's
//! edges and then pulled onto the surface; one quad per crossed edge. The result is closed and
//! smooth-shaded (normals from the field's gradient).

use serde::Deserialize;
use std::collections::{BinaryHeap, HashMap};

/// Numbers as a script sends them: a JSON list, or (for big meshes) base64 of little-endian 32-bit values.
#[derive(Deserialize, Clone)]
#[serde(untagged)]
pub enum Packed<T> {
    List(Vec<T>),
    B64(String),
}

impl<T: bytemuck::Pod + Clone> Packed<T> {
    pub fn get(&self) -> Result<Vec<T>, String> {
        match self {
            Packed::List(v) => Ok(v.clone()),
            Packed::B64(s) => {
                use base64::Engine as _;
                let bytes = base64::engine::general_purpose::STANDARD.decode(s).map_err(|e| format!("bad base64: {e}"))?;
                if bytes.len() % 4 != 0 {
                    return Err("base64 numbers must be 4 bytes each".into());
                }
                Ok(bytemuck::pod_collect_to_vec(&bytes))
            }
        }
    }
}

type V3 = [f32; 3];

fn sub(a: V3, b: V3) -> V3 {
    [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}
fn add(a: V3, b: V3) -> V3 {
    [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
}
fn mul(a: V3, k: f32) -> V3 {
    [a[0] * k, a[1] * k, a[2] * k]
}
fn dot(a: V3, b: V3) -> f32 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}
fn cross(a: V3, b: V3) -> V3 {
    [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
}
fn len(a: V3) -> f32 {
    dot(a, a).sqrt()
}
fn norm(a: V3) -> V3 {
    let l = len(a);
    if l > 1e-20 { mul(a, 1.0 / l) } else { [0.0, 0.0, 0.0] }
}

// ---------------------------------------------------------------- meshes as queryable surfaces

#[derive(Clone, Copy)]
struct Bounds {
    lo: V3,
    hi: V3,
}

impl Bounds {
    const EMPTY: Bounds = Bounds { lo: [f32::MAX; 3], hi: [f32::MIN; 3] };
    fn grow(&mut self, p: V3) {
        for a in 0..3 {
            self.lo[a] = self.lo[a].min(p[a]);
            self.hi[a] = self.hi[a].max(p[a]);
        }
    }
    fn join(&mut self, o: &Bounds) {
        self.grow(o.lo);
        self.grow(o.hi);
    }
    fn pad(&self, r: f32) -> Bounds {
        Bounds { lo: sub(self.lo, [r; 3]), hi: add(self.hi, [r; 3]) }
    }
    /// Distance from p to the box (0 inside).
    fn dist(&self, p: V3) -> f32 {
        let mut s = 0.0;
        for a in 0..3 {
            let d = (self.lo[a] - p[a]).max(p[a] - self.hi[a]).max(0.0);
            s += d * d;
        }
        s.sqrt()
    }
    fn contains(&self, p: V3) -> bool {
        (0..3).all(|a| p[a] >= self.lo[a] && p[a] <= self.hi[a])
    }
    /// Where a ray enters the box (None if it misses it before `far`).
    fn ray(&self, o: V3, inv: V3, far: f32) -> Option<f32> {
        let (mut t0, mut t1) = (0.0f32, far);
        for a in 0..3 {
            let (mut ta, mut tb) = ((self.lo[a] - o[a]) * inv[a], (self.hi[a] - o[a]) * inv[a]);
            if ta > tb {
                std::mem::swap(&mut ta, &mut tb);
            }
            t0 = t0.max(ta);
            t1 = t1.min(tb);
            if t0 > t1 {
                return None;
            }
        }
        Some(t0)
    }
}

struct TreeNode {
    b: Bounds,
    /// Leaf: first triangle and count. Inner: left child index (right = left + 1), count 0.
    first: u32,
    count: u32,
}

/// Which part of a triangle a closest point lies on (for choosing the normal that decides inside/outside).
#[derive(Clone, Copy)]
enum Feature {
    Face,
    Edge(usize),
    Vertex(usize),
}

/// A triangle mesh prepared for queries: welded (so its edges know both their faces), with the
/// pseudo-normals that decide which side of the surface a point is on, and a box hierarchy.
pub struct Surface {
    pos: Vec<V3>,
    tris: Vec<[u32; 3]>,
    face_n: Vec<V3>,
    /// Per triangle, per edge (v0v1, v1v2, v2v0): the edge's pseudo-normal.
    edge_n: Vec<[V3; 3]>,
    vert_n: Vec<V3>,
    nodes: Vec<TreeNode>,
    bounds: Bounds,
    /// Edges with one face only (holes), and with more than two (non-manifold).
    pub open_edges: Vec<(V3, V3)>,
    pub nonmanifold_edges: usize,
}

pub struct Hit {
    pub point: V3,
    pub normal: V3,
    pub distance: f32,
    pub tri: usize,
}

impl Surface {
    /// From the engine's mesh layout (8 floats per vertex: x, y, z, u, nx, ny, nz, v).
    pub fn from_mesh(vertices: &[f32], indices: &[u32]) -> Surface {
        let n = vertices.len() / 8;
        let raw: Vec<V3> = (0..n).map(|i| [vertices[i * 8], vertices[i * 8 + 1], vertices[i * 8 + 2]]).collect();
        Self::from_positions(&raw, indices)
    }

    pub fn from_positions(raw: &[V3], indices: &[u32]) -> Surface {
        Self::from_indexed(raw, indices, None)
    }

    /// Optionally retain the input triangle for each BVH triangle. Degenerate faces are
    /// culled and building the tree permutes the remainder, so UV lookup needs this map.
    pub(crate) fn from_indexed(raw: &[V3], indices: &[u32], mut source: Option<&mut Vec<usize>>) -> Surface {
        if let Some(ids) = &mut source { ids.clear(); }
        // Weld vertices closer than 10 µm (seams, duplicated rings, separately built pieces).
        let q = 1e5f32;
        let mut ids: HashMap<[i64; 3], u32> = HashMap::new();
        let mut pos: Vec<V3> = Vec::new();
        let remap: Vec<u32> = raw
            .iter()
            .map(|p| {
                let key = [(p[0] * q).round() as i64, (p[1] * q).round() as i64, (p[2] * q).round() as i64];
                *ids.entry(key).or_insert_with(|| {
                    pos.push(*p);
                    (pos.len() - 1) as u32
                })
            })
            .collect();
        let mut tris = Vec::new();
        for (id, t) in indices.chunks_exact(3).enumerate() {
            let (a, b, c) = (remap[t[0] as usize], remap[t[1] as usize], remap[t[2] as usize]);
            if a == b || b == c || c == a {
                continue;
            }
            let n = cross(sub(pos[b as usize], pos[a as usize]), sub(pos[c as usize], pos[a as usize]));
            if len(n) < 1e-14 {
                continue;
            }
            tris.push([a, b, c]);
            if let Some(ids) = &mut source { ids.push(id); }
        }
        let face_n: Vec<V3> = tris.iter().map(|t| norm(cross(sub(pos[t[1] as usize], pos[t[0] as usize]), sub(pos[t[2] as usize], pos[t[0] as usize])))).collect();
        // Edge pseudo-normals: the sum of the faces' normals on each edge.
        let mut edges: HashMap<(u32, u32), (V3, u32)> = HashMap::new();
        for (k, t) in tris.iter().enumerate() {
            for e in 0..3 {
                let (a, b) = (t[e], t[(e + 1) % 3]);
                let key = (a.min(b), a.max(b));
                let entry = edges.entry(key).or_insert(([0.0; 3], 0));
                entry.0 = add(entry.0, face_n[k]);
                entry.1 += 1;
            }
        }
        let edge_n: Vec<[V3; 3]> = tris
            .iter()
            .map(|t| {
                let f = |e: usize| {
                    let (a, b) = (t[e], t[(e + 1) % 3]);
                    norm(edges[&(a.min(b), a.max(b))].0)
                };
                [f(0), f(1), f(2)]
            })
            .collect();
        let mut open_edges = Vec::new();
        let mut nonmanifold_edges = 0;
        for (&(a, b), &(_, count)) in &edges {
            if count == 1 {
                open_edges.push((pos[a as usize], pos[b as usize]));
            } else if count > 2 {
                nonmanifold_edges += 1;
            }
        }
        // Vertex pseudo-normals: faces weighted by their angle at the vertex.
        let mut vert_n = vec![[0.0f32; 3]; pos.len()];
        for (k, t) in tris.iter().enumerate() {
            for c in 0..3 {
                let p = pos[t[c] as usize];
                let u = norm(sub(pos[t[(c + 1) % 3] as usize], p));
                let w = norm(sub(pos[t[(c + 2) % 3] as usize], p));
                let angle = dot(u, w).clamp(-1.0, 1.0).acos();
                vert_n[t[c] as usize] = add(vert_n[t[c] as usize], mul(face_n[k], angle));
            }
        }
        for n in vert_n.iter_mut() {
            *n = norm(*n);
        }
        let mut s = Surface { pos, tris, face_n, edge_n, vert_n, nodes: Vec::new(), bounds: Bounds::EMPTY, open_edges, nonmanifold_edges };
        let order = s.build_tree();
        if let Some(ids) = source { *ids = order.iter().map(|i| ids[*i]).collect(); }
        s
    }

    fn tri_bounds(&self, k: usize) -> Bounds {
        let mut b = Bounds::EMPTY;
        for &v in &self.tris[k] {
            b.grow(self.pos[v as usize]);
        }
        b
    }

    fn build_tree(&mut self) -> Vec<usize> {
        let mut order: Vec<usize> = (0..self.tris.len()).collect();
        let boxes: Vec<Bounds> = (0..self.tris.len()).map(|k| self.tri_bounds(k)).collect();
        let centers: Vec<V3> = boxes.iter().map(|b| mul(add(b.lo, b.hi), 0.5)).collect();
        let mut nodes = vec![TreeNode { b: Bounds::EMPTY, first: 0, count: 0 }];
        let mut stack = vec![(0usize, 0usize, order.len())];
        while let Some((node, lo, hi)) = stack.pop() {
            let mut b = Bounds::EMPTY;
            let mut cb = Bounds::EMPTY;
            for &k in &order[lo..hi] {
                b.join(&boxes[k]);
                cb.grow(centers[k]);
            }
            nodes[node].b = b;
            if hi - lo <= 4 {
                nodes[node].first = lo as u32;
                nodes[node].count = (hi - lo) as u32;
                continue;
            }
            let ext = sub(cb.hi, cb.lo);
            let axis = if ext[0] >= ext[1] && ext[0] >= ext[2] { 0 } else if ext[1] >= ext[2] { 1 } else { 2 };
            let mid = (lo + hi) / 2;
            order[lo..hi].select_nth_unstable_by(mid - lo, |a, b| centers[*a][axis].total_cmp(&centers[*b][axis]));
            let left = nodes.len();
            nodes.push(TreeNode { b: Bounds::EMPTY, first: 0, count: 0 });
            nodes.push(TreeNode { b: Bounds::EMPTY, first: 0, count: 0 });
            nodes[node].first = left as u32;
            stack.push((left, lo, mid));
            stack.push((left + 1, mid, hi));
        }
        self.tris = order.iter().map(|&k| self.tris[k]).collect();
        self.face_n = order.iter().map(|&k| self.face_n[k]).collect();
        self.edge_n = order.iter().map(|&k| self.edge_n[k]).collect();
        self.bounds = nodes[0].b;
        self.nodes = nodes;
        order
    }

    pub fn is_empty(&self) -> bool {
        self.tris.is_empty()
    }

    /// The closest point on a triangle to p, and which part of the triangle it is on (Ericson).
    fn closest_on(&self, k: usize, p: V3) -> (V3, Feature) {
        let t = self.tris[k];
        let (a, b, c) = (self.pos[t[0] as usize], self.pos[t[1] as usize], self.pos[t[2] as usize]);
        let (ab, ac, ap) = (sub(b, a), sub(c, a), sub(p, a));
        let (d1, d2) = (dot(ab, ap), dot(ac, ap));
        if d1 <= 0.0 && d2 <= 0.0 {
            return (a, Feature::Vertex(0));
        }
        let bp = sub(p, b);
        let (d3, d4) = (dot(ab, bp), dot(ac, bp));
        if d3 >= 0.0 && d4 <= d3 {
            return (b, Feature::Vertex(1));
        }
        let vc = d1 * d4 - d3 * d2;
        if vc <= 0.0 && d1 >= 0.0 && d3 <= 0.0 {
            let v = d1 / (d1 - d3);
            return (add(a, mul(ab, v)), Feature::Edge(0));
        }
        let cp = sub(p, c);
        let (d5, d6) = (dot(ab, cp), dot(ac, cp));
        if d6 >= 0.0 && d5 <= d6 {
            return (c, Feature::Vertex(2));
        }
        let vb = d5 * d2 - d1 * d6;
        if vb <= 0.0 && d2 >= 0.0 && d6 <= 0.0 {
            let w = d2 / (d2 - d6);
            return (add(a, mul(ac, w)), Feature::Edge(2));
        }
        let va = d3 * d6 - d5 * d4;
        if va <= 0.0 && (d4 - d3) >= 0.0 && (d5 - d6) >= 0.0 {
            let w = (d4 - d3) / ((d4 - d3) + (d5 - d6));
            return (add(b, mul(sub(c, b), w)), Feature::Edge(1));
        }
        let denom = 1.0 / (va + vb + vc);
        let (v, w) = (vb * denom, vc * denom);
        (add(a, add(mul(ab, v), mul(ac, w))), Feature::Face)
    }

    /// The closest point on the surface within `limit` meters (None if there is none that close).
    pub fn closest(&self, p: V3, limit: f32) -> Option<Hit> {
        if self.nodes.is_empty() || self.tris.is_empty() {
            return None;
        }
        let mut best = limit * limit;
        let mut found: Option<(usize, V3, Feature)> = None;
        let mut stack = vec![0usize];
        while let Some(i) = stack.pop() {
            let node = &self.nodes[i];
            let d = node.b.dist(p);
            if d * d >= best {
                continue;
            }
            if node.count > 0 {
                for k in node.first as usize..(node.first + node.count) as usize {
                    let (c, f) = self.closest_on(k, p);
                    let d2 = dot(sub(p, c), sub(p, c));
                    if d2 < best {
                        best = d2;
                        found = Some((k, c, f));
                    }
                }
            } else {
                let (l, r) = (node.first as usize, node.first as usize + 1);
                // Nearer child first.
                let (dl, dr) = (self.nodes[l].b.dist(p), self.nodes[r].b.dist(p));
                if dl < dr {
                    stack.push(r);
                    stack.push(l);
                } else {
                    stack.push(l);
                    stack.push(r);
                }
            }
        }
        found.map(|(k, c, f)| {
            let n = match f {
                Feature::Face => self.face_n[k],
                Feature::Edge(e) => self.edge_n[k][e],
                Feature::Vertex(v) => self.vert_n[self.tris[k][v] as usize],
            };
            Hit { point: c, normal: n, distance: best.sqrt(), tri: k }
        })
    }

    /// The first hit of a ray (origin o, unit direction d) within `far` meters.
    pub fn raycast(&self, o: V3, d: V3, far: f32) -> Option<Hit> {
        if self.nodes.is_empty() || self.tris.is_empty() {
            return None;
        }
        let inv = [1.0 / d[0], 1.0 / d[1], 1.0 / d[2]];
        let mut best = far;
        let mut found = None;
        let mut stack = vec![0usize];
        while let Some(i) = stack.pop() {
            let node = &self.nodes[i];
            if node.b.ray(o, inv, best).is_none() {
                continue;
            }
            if node.count > 0 {
                for k in node.first as usize..(node.first + node.count) as usize {
                    let t = self.tris[k];
                    let (a, b, c) = (self.pos[t[0] as usize], self.pos[t[1] as usize], self.pos[t[2] as usize]);
                    // Möller–Trumbore, both sides.
                    let (e1, e2) = (sub(b, a), sub(c, a));
                    let pv = cross(d, e2);
                    let det = dot(e1, pv);
                    if det.abs() < 1e-12 {
                        continue;
                    }
                    let inv_det = 1.0 / det;
                    let tv = sub(o, a);
                    let u = dot(tv, pv) * inv_det;
                    if !(0.0..=1.0).contains(&u) {
                        continue;
                    }
                    let qv = cross(tv, e1);
                    let v = dot(d, qv) * inv_det;
                    if v < 0.0 || u + v > 1.0 {
                        continue;
                    }
                    let dist = dot(e2, qv) * inv_det;
                    if dist > 1e-6 && dist < best {
                        best = dist;
                        found = Some(k);
                    }
                }
            } else {
                stack.push(node.first as usize);
                stack.push(node.first as usize + 1);
            }
        }
        found.map(|k| Hit { point: add(o, mul(d, best)), normal: self.face_n[k], distance: best, tri: k })
    }

    /// Whether p is inside: rays along three directions, the majority of their crossing counts
    /// (robust where a mesh has a small hole or a doubled face).
    pub fn inside(&self, p: V3) -> bool {
        if !self.bounds.contains(p) {
            return false;
        }
        let dirs = [norm([1.0, 0.0137, 0.0071]), norm([-0.0093, 1.0, 0.0121]), norm([0.0113, -0.0057, 1.0])];
        let mut votes = 0;
        for d in dirs {
            let mut count = 0;
            let mut o = p;
            let mut guard = 0;
            while let Some(h) = self.raycast(o, d, 1e4) {
                count += 1;
                o = add(h.point, mul(d, 1e-5));
                guard += 1;
                if guard > 256 {
                    break;
                }
            }
            if count % 2 == 1 {
                votes += 1;
            }
        }
        votes >= 2
    }

    /// Signed distance (negative inside). Exact within `limit`; beyond it, ±limit with the right sign.
    pub fn signed(&self, p: V3, limit: f32) -> f32 {
        let outside = self.bounds.dist(p);
        if outside >= limit {
            return outside;
        }
        match self.closest(p, limit) {
            Some(h) => {
                let s = dot(sub(p, h.point), h.normal);
                if s >= 0.0 { h.distance } else { -h.distance }
            }
            None => {
                if self.inside(p) { -limit } else { limit }
            }
        }
    }
}

// ---------------------------------------------------------------- solids

/// A solid as scripts describe it (JSON, `op` names the kind).
#[derive(Deserialize)]
#[serde(tag = "op", rename_all = "camelCase")]
pub enum SolidIn {
    /// A closed mesh as a solid (the engine's layout: 8 floats per vertex).
    Mesh { vertices: Packed<f32>, indices: Packed<u32> },
    Sphere { center: V3, radius: f32 },
    /// A box, `half` its half sizes, its edges rounded by `radius`.
    Box {
        center: V3,
        half: V3,
        #[serde(default)]
        radius: f32,
    },
    Capsule { a: V3, b: V3, radius: f32 },
    Ellipsoid { center: V3, radii: V3 },
    Union {
        items: Vec<SolidIn>,
        #[serde(default)]
        blend: f32,
    },
    Intersect {
        items: Vec<SolidIn>,
        #[serde(default)]
        blend: f32,
    },
    Subtract {
        from: Box<SolidIn>,
        items: Vec<SolidIn>,
        #[serde(default)]
        blend: f32,
    },
    /// Grow (positive) or shrink (negative) by `by` meters, rounding as it grows.
    Offset { item: Box<SolidIn>, by: f32 },
    /// Only a skin `thickness` thick around the surface.
    Shell { item: Box<SolidIn>, thickness: f32 },
    /// A solid turned (degrees about X, Y, Z, applied as Y·X·Z, about `about`) and then moved by `shift`.
    Turn {
        item: Box<SolidIn>,
        #[serde(default)]
        rotate: V3,
        #[serde(default)]
        about: V3,
        #[serde(default)]
        shift: V3,
    },
}

enum Solid {
    Mesh(Surface),
    Sphere(V3, f32),
    Box(V3, V3, f32),
    Capsule(V3, V3, f32),
    Ellipsoid(V3, V3),
    Union(Vec<(Solid, Bounds)>, f32),
    Intersect(Vec<Solid>, f32),
    Subtract(Box<Solid>, Vec<(Solid, Bounds)>, f32),
    Offset(Box<Solid>, f32),
    Shell(Box<Solid>, f32),
    /// The solid, the rotation (rows), the point it turns about, the move after.
    Turned(Box<Solid>, [V3; 3], V3, V3),
}

/// Polynomial smooth minimum: like min(a, b), with the corner between them rounded over `k`.
fn smin(a: f32, b: f32, k: f32) -> f32 {
    if k <= 0.0 {
        return a.min(b);
    }
    let h = (k - (a - b).abs()).max(0.0) / k;
    a.min(b) - h * h * k * 0.25
}
fn smax(a: f32, b: f32, k: f32) -> f32 {
    -smin(-a, -b, k)
}

impl Solid {
    fn build(s: SolidIn) -> Result<Solid, String> {
        Ok(match s {
            SolidIn::Mesh { vertices, indices } => {
                let (vertices, indices) = (vertices.get()?, indices.get()?);
                if vertices.len() % 8 != 0 {
                    return Err("a mesh solid's vertices must be 8 numbers each".into());
                }
                let surf = Surface::from_mesh(&vertices, &indices);
                if surf.is_empty() {
                    return Err("a mesh solid has no triangles".into());
                }
                Solid::Mesh(surf)
            }
            SolidIn::Sphere { center, radius } => Solid::Sphere(center, radius),
            SolidIn::Box { center, half, radius } => Solid::Box(center, half, radius),
            SolidIn::Capsule { a, b, radius } => Solid::Capsule(a, b, radius),
            SolidIn::Ellipsoid { center, radii } => Solid::Ellipsoid(center, radii),
            SolidIn::Union { items, blend } => {
                let list = items.into_iter().map(Solid::build).collect::<Result<Vec<_>, _>>()?;
                Solid::Union(list.into_iter().map(|s| { let b = s.bounds(); (s, b) }).collect(), blend)
            }
            SolidIn::Intersect { items, blend } => Solid::Intersect(items.into_iter().map(Solid::build).collect::<Result<_, _>>()?, blend),
            SolidIn::Subtract { from, items, blend } => {
                let list = items.into_iter().map(Solid::build).collect::<Result<Vec<_>, _>>()?;
                Solid::Subtract(Box::new(Solid::build(*from)?), list.into_iter().map(|s| { let b = s.bounds(); (s, b) }).collect(), blend)
            }
            SolidIn::Offset { item, by } => Solid::Offset(Box::new(Solid::build(*item)?), by),
            SolidIn::Shell { item, thickness } => Solid::Shell(Box::new(Solid::build(*item)?), thickness),
            SolidIn::Turn { item, rotate, about, shift } => {
                let (sx, cx) = rotate[0].to_radians().sin_cos();
                let (sy, cy) = rotate[1].to_radians().sin_cos();
                let (sz, cz) = rotate[2].to_radians().sin_cos();
                let r = [[cy * cz + sy * sx * sz, -cy * sz + sy * sx * cz, sy * cx], [cx * sz, cx * cz, -sx], [-sy * cz + cy * sx * sz, sy * sz + cy * sx * cz, cy * cx]];
                Solid::Turned(Box::new(Solid::build(*item)?), r, about, shift)
            }
        })
    }

    /// Where the solid can be (its surface lies inside this box).
    fn bounds(&self) -> Bounds {
        match self {
            Solid::Mesh(s) => s.bounds,
            Solid::Sphere(c, r) => Bounds { lo: sub(*c, [*r; 3]), hi: add(*c, [*r; 3]) },
            Solid::Box(c, h, _) => Bounds { lo: sub(*c, *h), hi: add(*c, *h) },
            Solid::Capsule(a, b, r) => {
                let mut x = Bounds::EMPTY;
                x.grow(*a);
                x.grow(*b);
                x.pad(*r)
            }
            Solid::Ellipsoid(c, r) => Bounds { lo: sub(*c, *r), hi: add(*c, *r) },
            Solid::Union(items, k) => {
                let mut x = Bounds::EMPTY;
                for (_, b) in items {
                    x.join(b);
                }
                x.pad(*k * 0.25)
            }
            Solid::Intersect(items, _) => {
                let mut x = items.first().map(|s| s.bounds()).unwrap_or(Bounds::EMPTY);
                for s in items.iter().skip(1) {
                    let b = s.bounds();
                    for a in 0..3 {
                        x.lo[a] = x.lo[a].max(b.lo[a]);
                        x.hi[a] = x.hi[a].min(b.hi[a]);
                    }
                }
                x
            }
            Solid::Subtract(from, _, k) => from.bounds().pad(*k * 0.25),
            Solid::Offset(s, by) => s.bounds().pad(by.max(0.0)),
            Solid::Shell(s, t) => s.bounds().pad(*t * 0.5),
            Solid::Turned(s, r, about, shift) => {
                let b = s.bounds();
                let mut x = Bounds::EMPTY;
                for c in 0..8 {
                    let q = sub([if c & 1 == 0 { b.lo[0] } else { b.hi[0] }, if c & 2 == 0 { b.lo[1] } else { b.hi[1] }, if c & 4 == 0 { b.lo[2] } else { b.hi[2] }], *about);
                    x.grow(add(add([dot(r[0], q), dot(r[1], q), dot(r[2], q)], *about), *shift));
                }
                x
            }
        }
    }

    /// Signed distance at p (negative inside). Exact (or a close underestimate) where |d| < limit;
    /// beyond that only its sign and that |d| ≥ limit (minus blends) are promised.
    fn eval(&self, p: V3, limit: f32) -> f32 {
        match self {
            Solid::Mesh(s) => s.signed(p, limit),
            Solid::Sphere(c, r) => len(sub(p, *c)) - r,
            Solid::Box(c, h, r) => {
                let q = sub(p, *c);
                let d = [q[0].abs() - (h[0] - r), q[1].abs() - (h[1] - r), q[2].abs() - (h[2] - r)];
                let o = len([d[0].max(0.0), d[1].max(0.0), d[2].max(0.0)]);
                o + d[0].max(d[1]).max(d[2]).min(0.0) - r
            }
            Solid::Capsule(a, b, r) => {
                let (pa, ba) = (sub(p, *a), sub(*b, *a));
                let h = (dot(pa, ba) / dot(ba, ba).max(1e-20)).clamp(0.0, 1.0);
                len(sub(pa, mul(ba, h))) - r
            }
            Solid::Ellipsoid(c, r) => {
                // A close bound (Quilez): exact on the surface, good near it.
                let q = sub(p, *c);
                let k0 = len([q[0] / r[0], q[1] / r[1], q[2] / r[2]]);
                let k1 = len([q[0] / (r[0] * r[0]), q[1] / (r[1] * r[1]), q[2] / (r[2] * r[2])]);
                if k1 < 1e-12 { -r[0].min(r[1]).min(r[2]) } else { k0 * (k0 - 1.0) / k1 }
            }
            Solid::Union(items, k) => {
                let mut d = f32::MAX;
                for (s, b) in items {
                    // A part whose box is farther than the current answer (plus the blend) cannot change it.
                    let bd = b.dist(p);
                    if bd > d + k && bd > 0.0 {
                        continue;
                    }
                    d = smin(d, s.eval(p, limit), *k);
                }
                d
            }
            Solid::Intersect(items, k) => items.iter().fold(f32::MIN, |d, s| smax(d, s.eval(p, limit), *k)),
            Solid::Subtract(from, items, k) => {
                let mut d = from.eval(p, limit);
                for (s, b) in items {
                    // (A cutter farther away than the answer, plus the blend, cannot change it.)
                    if b.dist(p) > k + d.abs() {
                        continue;
                    }
                    d = smax(d, -s.eval(p, limit), *k);
                }
                d
            }
            Solid::Offset(s, by) => s.eval(p, limit + by.abs()) - by,
            Solid::Shell(s, t) => s.eval(p, limit + t).abs() - t * 0.5,
            Solid::Turned(s, r, about, shift) => {
                // Back into the solid's own space: undo the move, then the turn (its transpose).
                let q = sub(sub(p, *shift), *about);
                let back = [r[0][0] * q[0] + r[1][0] * q[1] + r[2][0] * q[2], r[0][1] * q[0] + r[1][1] * q[1] + r[2][1] * q[2], r[0][2] * q[0] + r[1][2] * q[1] + r[2][2] * q[2]];
                s.eval(add(back, *about), limit)
            }
        }
    }
}

/// A meshed solid: positions, normals (from the field's gradient) and triangles.
pub struct Meshed {
    pub positions: Vec<f32>,
    pub normals: Vec<f32>,
    pub indices: Vec<u32>,
    pub cells: usize,
    pub seconds: f32,
}

const B: i64 = 8;

/// Mesh a solid: `cell` is the grid spacing in meters (the smallest detail it keeps is about
/// two cells; surfaces come out smooth).
pub fn mesh_solid(json: &str, cell: f32, tolerance: Option<f32>) -> Result<Meshed, String> {
    let start = std::time::Instant::now();
    let tree: SolidIn = serde_json::from_str(json).map_err(|e| format!("solid: {e}"))?;
    let solid = Solid::build(tree)?;
    if !(cell > 1e-5) {
        return Err("solid: `cell` must be a positive size in meters".into());
    }
    let bounds = solid.bounds().pad(cell * 3.0);
    let ext = sub(bounds.hi, bounds.lo);
    let dims = [(ext[0] / cell).ceil() as i64 + 1, (ext[1] / cell).ceil() as i64 + 1, (ext[2] / cell).ceil() as i64 + 1];
    if dims.iter().product::<i64>() > 40_000_000_000 {
        return Err(format!("solid: a {:.2} × {:.2} × {:.2} m solid at {} mm cells is too fine; use a larger `cell`", ext[0], ext[1], ext[2], cell * 1000.0));
    }
    let blocks = [(dims[0] + B - 1) / B, (dims[1] + B - 1) / B, (dims[2] + B - 1) / B];
    let corner = |i: i64, j: i64, k: i64| -> V3 { [bounds.lo[0] + i as f32 * cell, bounds.lo[1] + j as f32 * cell, bounds.lo[2] + k as f32 * cell] };
    let limit = cell * B as f32 * 2.0;
    let half_diag = cell * B as f32 * 0.5 * 3f32.sqrt() + cell;

    // Pass 1: in each block the surface can reach, sample the field at its corners and place a
    // vertex in every cell the surface crosses.
    let all: Vec<[i64; 3]> = (0..blocks[2]).flat_map(|z| (0..blocks[1]).flat_map(move |y| (0..blocks[0]).map(move |x| [x, y, z]))).collect();
    let threads = std::thread::available_parallelism().map(|n| n.get()).unwrap_or(4).max(1);
    let chunk = all.len().div_ceil(threads).max(1);
    struct BlockOut {
        verts: Vec<(i64, V3)>,
        edges: Vec<(i64, u8, bool)>,
    }
    let key = |i: i64, j: i64, k: i64| i + dims[0] * (j + dims[1] * k);
    let outs: Vec<BlockOut> = std::thread::scope(|scope| {
        let handles: Vec<_> = all
            .chunks(chunk)
            .map(|part| {
                let solid = &solid;
                scope.spawn(move || {
                    let mut out = BlockOut { verts: Vec::new(), edges: Vec::new() };
                    let n = (B + 1) as usize;
                    let mut vals = vec![0.0f32; n * n * n];
                    for b in part {
                        let (bi, bj, bk) = (b[0] * B, b[1] * B, b[2] * B);
                        let center = corner(bi, bj, bk);
                        let center = add(center, [cell * B as f32 * 0.5; 3]);
                        let dc = solid.eval(center, limit);
                        if dc.abs() > half_diag {
                            continue;
                        }
                        for z in 0..n {
                            for y in 0..n {
                                for x in 0..n {
                                    vals[x + n * (y + n * z)] = solid.eval(corner(bi + x as i64, bj + y as i64, bk + z as i64), limit);
                                }
                            }
                        }
                        let v = |x: usize, y: usize, z: usize| vals[x + n * (y + n * z)];
                        for z in 0..B as usize {
                            for y in 0..B as usize {
                                for x in 0..B as usize {
                                    let (gi, gj, gk) = (bi + x as i64, bj + y as i64, bk + z as i64);
                                    if gi + 1 >= dims[0] || gj + 1 >= dims[1] || gk + 1 >= dims[2] {
                                        continue;
                                    }
                                    // Edges this cell owns (from its low corner along +x, +y, +z).
                                    let v0 = v(x, y, z);
                                    for (axis, w) in [(0u8, v(x + 1, y, z)), (1, v(x, y + 1, z)), (2, v(x, y, z + 1))] {
                                        if (v0 < 0.0) != (w < 0.0) {
                                            out.edges.push((key(gi, gj, gk), axis, v0 < 0.0));
                                        }
                                    }
                                    // The cell's vertex: the mean of the crossings on its 12 edges.
                                    let c = [v(x, y, z), v(x + 1, y, z), v(x, y + 1, z), v(x + 1, y + 1, z), v(x, y, z + 1), v(x + 1, y, z + 1), v(x, y + 1, z + 1), v(x + 1, y + 1, z + 1)];
                                    let inside = c.iter().filter(|&&d| d < 0.0).count();
                                    if inside == 0 || inside == 8 {
                                        continue;
                                    }
                                    const E: [(usize, usize); 12] = [(0, 1), (2, 3), (4, 5), (6, 7), (0, 2), (1, 3), (4, 6), (5, 7), (0, 4), (1, 5), (2, 6), (3, 7)];
                                    let off = |i: usize| -> V3 { [(i & 1) as f32, ((i >> 1) & 1) as f32, ((i >> 2) & 1) as f32] };
                                    let mut sum = [0.0f32; 3];
                                    let mut count = 0.0;
                                    for (a, b) in E {
                                        if (c[a] < 0.0) != (c[b] < 0.0) {
                                            let t = c[a] / (c[a] - c[b]);
                                            sum = add(sum, add(off(a), mul(sub(off(b), off(a)), t)));
                                            count += 1.0;
                                        }
                                    }
                                    let local = mul(sum, 1.0 / count);
                                    let p = add(corner(gi, gj, gk), mul(local, cell));
                                    out.verts.push((key(gi, gj, gk), p));
                                }
                            }
                        }
                    }
                    out
                })
            })
            .collect();
        handles.into_iter().map(|h| h.join().expect("solid meshing thread")).collect()
    });

    let mut index: HashMap<i64, u32> = HashMap::new();
    let mut points: Vec<V3> = Vec::new();
    for o in &outs {
        for (k, p) in &o.verts {
            index.insert(*k, points.len() as u32);
            points.push(*p);
        }
    }
    // Pull each vertex onto the surface (two Newton steps along the gradient) and take its normal.
    let eps = cell * 0.25;
    let grad = |p: V3| -> V3 {
        let g = [
            solid.eval(add(p, [eps, 0.0, 0.0]), limit) - solid.eval(sub(p, [eps, 0.0, 0.0]), limit),
            solid.eval(add(p, [0.0, eps, 0.0]), limit) - solid.eval(sub(p, [0.0, eps, 0.0]), limit),
            solid.eval(add(p, [0.0, 0.0, eps]), limit) - solid.eval(sub(p, [0.0, 0.0, eps]), limit),
        ];
        norm(g)
    };
    let chunk = points.len().div_ceil(threads).max(1);
    let (points, normals): (Vec<V3>, Vec<V3>) = std::thread::scope(|scope| {
        let handles: Vec<_> = points
            .chunks(chunk)
            .map(|part| {
                let solid = &solid;
                let grad = &grad;
                scope.spawn(move || {
                    part.iter()
                        .map(|&p0| {
                            let mut p = p0;
                            for _ in 0..2 {
                                let d = solid.eval(p, limit);
                                let g = grad(p);
                                let moved = add(p, mul(g, -d));
                                // (Never farther than a cell from where the grid put it.)
                                if len(sub(moved, p0)) < cell {
                                    p = moved;
                                }
                            }
                            (p, grad(p))
                        })
                        .collect::<Vec<_>>()
                })
            })
            .collect();
        handles.into_iter().flat_map(|h| h.join().expect("solid normal thread")).unzip()
    });

    // Pass 2: a quad across every crossed edge, between the four cells around it.
    let mut indices: Vec<u32> = Vec::new();
    let unkey = |k: i64| -> [i64; 3] { [k % dims[0], (k / dims[0]) % dims[1], k / (dims[0] * dims[1])] };
    for o in &outs {
        for &(k, axis, inside_low) in &o.edges {
            let [i, j, kk] = unkey(k);
            let around: [[i64; 3]; 4] = match axis {
                0 => [[i, j - 1, kk - 1], [i, j, kk - 1], [i, j, kk], [i, j - 1, kk]],
                1 => [[i - 1, j, kk - 1], [i - 1, j, kk], [i, j, kk], [i, j, kk - 1]],
                _ => [[i - 1, j - 1, kk], [i, j - 1, kk], [i, j, kk], [i - 1, j, kk]],
            };
            let mut q = [0u32; 4];
            let mut ok = true;
            for (n, c) in around.iter().enumerate() {
                match index.get(&key(c[0], c[1], c[2])) {
                    Some(&v) => q[n] = v,
                    None => ok = false,
                }
            }
            if !ok {
                continue;
            }
            // Wind so the face looks out of the solid (from the inside end of the edge to the outside).
            let mut q = q;
            // (Each list above runs counter-clockwise about +axis, so as listed the face looks along +axis.)
            if !inside_low {
                q.reverse();
            }
            // Split along the shorter diagonal.
            let (a, b, c, d) = (points[q[0] as usize], points[q[1] as usize], points[q[2] as usize], points[q[3] as usize]);
            if len(sub(a, c)) <= len(sub(b, d)) {
                indices.extend_from_slice(&[q[0], q[1], q[2], q[0], q[2], q[3]]);
            } else {
                indices.extend_from_slice(&[q[0], q[1], q[3], q[1], q[2], q[3]]);
            }
        }
    }
    // Fewer triangles where the surface is flat or gently curved: collapse edges while the
    // surface moves less than `tolerance` (a tenth of a cell by default), then normals from the field.
    let timing = std::env::var_os("SW_SOLID_TIMING").is_some();
    if timing {
        eprintln!("solid: grid {:.1} s, {} vertices", start.elapsed().as_secs_f32(), points.len());
    }
    let tol = tolerance.unwrap_or(cell * 0.1);
    let dist = |p: V3| solid.eval(p, limit);
    let (points, mut indices) = if tol > 0.0 { simplify(&points, &indices, tol, Some((&dist, &grad, &normals))) } else { (points, indices) };
    let normals: Vec<V3> = std::thread::scope(|scope| {
        let chunk = points.len().div_ceil(threads).max(1);
        let handles: Vec<_> = points.chunks(chunk).map(|part| { let grad = &grad; scope.spawn(move || part.iter().map(|&p| grad(p)).collect::<Vec<_>>()) }).collect();
        handles.into_iter().flat_map(|h| h.join().expect("solid normal thread")).collect()
    });
    if timing {
        eprintln!("solid: simplified {:.1} s, {} vertices", start.elapsed().as_secs_f32(), points.len());
    }
    // Any triangle facing against its normals (a winding slip) is turned round.
    for t in indices.chunks_exact_mut(3) {
        let (a, b, c) = (points[t[0] as usize], points[t[1] as usize], points[t[2] as usize]);
        let f = cross(sub(b, a), sub(c, a));
        let n = add(add(normals[t[0] as usize], normals[t[1] as usize]), normals[t[2] as usize]);
        if dot(f, n) < 0.0 {
            t.swap(1, 2);
        }
    }
    Ok(Meshed {
        positions: points.iter().flatten().copied().collect(),
        normals: normals.iter().flatten().copied().collect(),
        indices,
        cells: points.len(),
        seconds: start.elapsed().as_secs_f32(),
    })
}

// ---------------------------------------------------------------- simplification

/// A plane's error quadric: the sum of squared distances to planes, as a symmetric 4×4 matrix.
#[derive(Clone, Copy, Default)]
struct Quadric([f64; 10], f64);

impl Quadric {
    fn plane(n: V3, p: V3, w: f64) -> Quadric {
        let (a, b, c) = (n[0] as f64, n[1] as f64, n[2] as f64);
        let d = -(a * p[0] as f64 + b * p[1] as f64 + c * p[2] as f64);
        Quadric([a * a * w, a * b * w, a * c * w, a * d * w, b * b * w, b * c * w, b * d * w, c * c * w, c * d * w, d * d * w], w)
    }
    fn add(&self, o: &Quadric) -> Quadric {
        let mut q = self.0;
        for (k, v) in q.iter_mut().enumerate() {
            *v += o.0[k];
        }
        Quadric(q, self.1 + o.1)
    }
    /// The mean squared distance from p to the planes (weighted by their faces' areas).
    fn error(&self, p: [f64; 3]) -> f64 {
        let q = &self.0;
        let (x, y, z) = (p[0], p[1], p[2]);
        (1.0 / self.1.max(1e-30)) * (q[0] * x * x + 2.0 * q[1] * x * y + 2.0 * q[2] * x * z + 2.0 * q[3] * x + q[4] * y * y + 2.0 * q[5] * y * z + 2.0 * q[6] * y + q[7] * z * z + 2.0 * q[8] * z + q[9])
    }
    /// The point of least error, if the quadric pins one down.
    fn best(&self) -> Option<[f64; 3]> {
        let q = &self.0;
        let m = [[q[0], q[1], q[2]], [q[1], q[4], q[5]], [q[2], q[5], q[7]]];
        let det = m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
        if det.abs() < 1e-14 {
            return None;
        }
        let b = [-q[3], -q[6], -q[8]];
        let solve = |col: usize| {
            let mut a = m;
            for r in 0..3 {
                a[r][col] = b[r];
            }
            (a[0][0] * (a[1][1] * a[2][2] - a[1][2] * a[2][1]) - a[0][1] * (a[1][0] * a[2][2] - a[1][2] * a[2][0]) + a[0][2] * (a[1][0] * a[2][1] - a[1][1] * a[2][0])) / det
        };
        Some([solve(0), solve(1), solve(2)])
    }
}

/// Simplify a closed triangle mesh by collapsing edges (Garland–Heckbert quadrics) while no
/// collapse moves the surface more than `tolerance` meters, flips a face, or tears the mesh.
///
/// With `field` (the solid's signed distance and its unit gradient), every collapse is checked
/// against the true surface as well: the moved vertex and the centres of the faces around it
/// must stay within `tolerance` of it, and those faces must face within 7° of its normal at every corner
/// (so smooth shading never shows a facet).
pub fn simplify(points: &[V3], indices: &[u32], tolerance: f32, field: Option<(&(dyn Fn(V3) -> f32 + Sync), &(dyn Fn(V3) -> V3 + Sync), &[V3])>) -> (Vec<V3>, Vec<u32>) {
    let n = points.len();
    // The surface normal at each vertex (from the field, kept up to date as vertices move).
    let mut vnormal: Vec<V3> = field.map(|f| f.2.to_vec()).unwrap_or_default();
    let mut pos: Vec<[f64; 3]> = points.iter().map(|p| [p[0] as f64, p[1] as f64, p[2] as f64]).collect();
    let mut tris: Vec<[u32; 3]> = indices.chunks_exact(3).map(|t| [t[0], t[1], t[2]]).collect();
    let mut alive = vec![true; tris.len()];
    let mut faces: Vec<Vec<u32>> = vec![Vec::new(); n];
    for (f, t) in tris.iter().enumerate() {
        for &v in t {
            faces[v as usize].push(f as u32);
        }
    }
    let p3 = |p: [f64; 3]| -> V3 { [p[0] as f32, p[1] as f32, p[2] as f32] };
    let face_normal = |pos: &[[f64; 3]], t: [u32; 3]| -> V3 { cross(sub(p3(pos[t[1] as usize]), p3(pos[t[0] as usize])), sub(p3(pos[t[2] as usize]), p3(pos[t[0] as usize]))) };
    let mut quad = vec![Quadric::default(); n];
    for t in &tris {
        let nn = face_normal(&pos, *t);
        let area = len(nn) as f64 * 0.5;
        let q = Quadric::plane(norm(nn), p3(pos[t[0] as usize]), area);
        for &v in t {
            quad[v as usize] = quad[v as usize].add(&q);
        }
    }
    let tol2 = (tolerance as f64) * (tolerance as f64);
    let mut version = vec![0u32; n];
    let mut gone = vec![false; n];
    #[derive(PartialEq)]
    struct Item(f64, u32, u32, u32, u32);
    impl Eq for Item {}
    impl PartialOrd for Item {
        fn partial_cmp(&self, o: &Self) -> Option<std::cmp::Ordering> {
            Some(self.cmp(o))
        }
    }
    impl Ord for Item {
        fn cmp(&self, o: &Self) -> std::cmp::Ordering {
            o.0.total_cmp(&self.0) // a min-heap on cost
        }
    }
    let target = |quad: &[Quadric], pos: &[[f64; 3]], a: u32, b: u32| -> ([f64; 3], f64) {
        let q = quad[a as usize].add(&quad[b as usize]);
        let (pa, pb) = (pos[a as usize], pos[b as usize]);
        let mid = [(pa[0] + pb[0]) / 2.0, (pa[1] + pb[1]) / 2.0, (pa[2] + pb[2]) / 2.0];
        let mut best = (mid, q.error(mid));
        for c in [pa, pb] {
            let e = q.error(c);
            if e < best.1 {
                best = (c, e);
            }
        }
        if let Some(p) = q.best() {
            // (Only near the edge: a far-off optimum on a nearly flat patch would pull the vertex away.)
            let d = ((p[0] - mid[0]).powi(2) + (p[1] - mid[1]).powi(2) + (p[2] - mid[2]).powi(2)).sqrt();
            let l = ((pa[0] - pb[0]).powi(2) + (pa[1] - pb[1]).powi(2) + (pa[2] - pb[2]).powi(2)).sqrt();
            let e = q.error(p);
            if d < l && e < best.1 {
                best = (p, e);
            }
        }
        (best.0, best.1.max(0.0))
    };
    let mut heap = BinaryHeap::new();
    for t in &tris {
        for e in 0..3 {
            let (a, b) = (t[e], t[(e + 1) % 3]);
            if a < b {
                let (_, c) = target(&quad, &pos, a, b);
                if c <= tol2 {
                    heap.push(Item(c, a, b, 0, 0));
                }
            }
        }
    }
    let neighbours = |faces: &[Vec<u32>], tris: &[[u32; 3]], alive: &[bool], v: u32| -> Vec<u32> {
        let mut out: Vec<u32> = faces[v as usize].iter().filter(|&&f| alive[f as usize]).flat_map(|&f| tris[f as usize]).filter(|&w| w != v).collect();
        out.sort_unstable();
        out.dedup();
        out
    };
    while let Some(Item(cost, a, b, va, vb)) = heap.pop() {
        if gone[a as usize] || gone[b as usize] || version[a as usize] != va || version[b as usize] != vb || cost > tol2 {
            continue;
        }
        // Manifold: the edge's two ends may share exactly the two vertices across its faces.
        let (na, nb) = (neighbours(&faces, &tris, &alive, a), neighbours(&faces, &tris, &alive, b));
        let common = na.iter().filter(|v| nb.binary_search(v).is_ok()).count();
        if common != 2 {
            continue;
        }
        let (p, _) = target(&quad, &pos, a, b);
        let mut pn = [0.0f32; 3];
        if let Some((dist, grad, _)) = field {
            let pf = [p[0] as f32, p[1] as f32, p[2] as f32];
            if dist(pf).abs() > tolerance {
                continue;
            }
            pn = grad(pf);
        }
        // No face around either end may flip or collapse to a sliver.
        let mut ok = true;
        for &v in &[a, b] {
            for &f in &faces[v as usize] {
                if !alive[f as usize] {
                    continue;
                }
                let t = tris[f as usize];
                if t.contains(&a) && t.contains(&b) {
                    continue;
                }
                let before = face_normal(&pos, t);
                let moved = pos.with_corner(t, v, p);
                let after = cross(sub(moved[1], moved[0]), sub(moved[2], moved[0]));
                if dot(norm(before), norm(after)) < 0.5 || len(after) < len(before) * 0.02 {
                    ok = false;
                    break;
                }
                if field.is_some() {
                    // (The face may not tilt more than 7° from the surface at any corner: then the
                    // silhouette stays round and smooth shading cannot show the facet.)
                    let f = norm(after);
                    if t.iter().any(|&w| dot(f, if w == v { pn } else { vnormal[w as usize] }) < 0.9925) {
                        ok = false;
                        break;
                    }
                }
            }
            if !ok {
                break;
            }
        }
        if !ok {
            continue;
        }
        // Collapse b into a.
        pos[a as usize] = p;
        if field.is_some() {
            vnormal[a as usize] = pn;
        }
        quad[a as usize] = quad[a as usize].add(&quad[b as usize]);
        gone[b as usize] = true;
        let moved: Vec<u32> = faces[b as usize].clone();
        for f in moved {
            if !alive[f as usize] {
                continue;
            }
            let t = &mut tris[f as usize];
            if t.contains(&a) {
                alive[f as usize] = false;
                continue;
            }
            for v in t.iter_mut() {
                if *v == b {
                    *v = a;
                }
            }
            faces[a as usize].push(f);
        }
        faces[a as usize].retain(|&f| alive[f as usize]);
        version[a as usize] += 1;
        for w in neighbours(&faces, &tris, &alive, a) {
            let (x, y) = if a < w { (a, w) } else { (w, a) };
            let (_, c) = target(&quad, &pos, x, y);
            if c <= tol2 {
                heap.push(Item(c, x, y, version[x as usize], version[y as usize]));
            }
        }
    }
    // Compact.
    let mut remap = vec![u32::MAX; n];
    let mut out_pos = Vec::new();
    let mut out_idx = Vec::new();
    for (f, t) in tris.iter().enumerate() {
        if !alive[f] {
            continue;
        }
        for &v in t {
            if remap[v as usize] == u32::MAX {
                remap[v as usize] = out_pos.len() as u32;
                out_pos.push(p3(pos[v as usize]));
            }
            out_idx.push(remap[v as usize]);
        }
    }
    (out_pos, out_idx)
}

/// (The three corners of triangle t with vertex v moved to p.)
trait WithCorner {
    fn with_corner(&self, t: [u32; 3], v: u32, p: [f64; 3]) -> Vec<V3>;
}
impl WithCorner for Vec<[f64; 3]> {
    fn with_corner(&self, t: [u32; 3], v: u32, p: [f64; 3]) -> Vec<V3> {
        t.iter().map(|&w| { let q = if w == v { p } else { self[w as usize] }; [q[0] as f32, q[1] as f32, q[2] as f32] }).collect()
    }
}

// ---------------------------------------------------------------- checks and bakes

/// What is wrong with a set of parts' shapes, as a viewer would notice it.
pub struct PartReport {
    pub name: String,
    pub triangles: usize,
    pub open_edges: usize,
    /// Where the holes are: the middle of up to 5 open edges, spread along them.
    pub hole_at: Vec<V3>,
    pub nonmanifold: usize,
    /// On a closed part whose vertex normals point inward: its triangle count (it shades inside out). 0 otherwise.
    pub inverted: usize,
    /// Adjacent smooth-shaded faces bending more than `facet_angle`: visible faceting.
    pub faceted: usize,
    pub worst_facet: f32,
    pub facet_at: Option<V3>,
    /// Share of this part's vertices that lie inside another part (sunk, hidden).
    pub sunk: f32,
    pub sunk_in: Option<String>,
}

/// Check parts: holes, non-manifold edges, inside-out faces, faceting, and parts sunk inside others.
pub fn check_parts(parts: &[(String, Vec<f32>, Vec<u32>)], facet_angle: f32) -> Vec<PartReport> {
    let surfaces: Vec<Surface> = parts.iter().map(|(_, v, i)| Surface::from_mesh(v, i)).collect();
    let closed: Vec<bool> = surfaces.iter().map(|s| s.open_edges.is_empty() && !s.is_empty()).collect();
    let mut out = Vec::new();
    for (pi, (name, verts, idx)) in parts.iter().enumerate() {
        let s = &surfaces[pi];
        // Inside-out: the face's winding against the mesh's own vertex normals.
        let mut inverted = 0;
        let mut faceted = 0;
        let mut worst = 0.0f32;
        let mut facet_at = None;
        let vn = |i: u32| -> V3 { [verts[i as usize * 8 + 4], verts[i as usize * 8 + 5], verts[i as usize * 8 + 6]] };
        let vp = |i: u32| -> V3 { [verts[i as usize * 8], verts[i as usize * 8 + 1], verts[i as usize * 8 + 2]] };
        // Faceting: across each edge shared by two triangles that share the vertices (one smooth
        // normal), the angle between the two faces. A big angle under one smooth normal shows as a
        // crease in the shading where the geometry was meant to be round.
        let mut shared: HashMap<(u32, u32), Vec<V3>> = HashMap::new();
        // Which way the vertex normals say "out" (the renderers go by them, not by winding): the
        // volume enclosed with every face turned to agree with its normals. Negative on a
        // closed part means its normals point inward — it shades as if lit from inside.
        let mut volume = 0.0f64;
        for t in idx.chunks_exact(3) {
            let f = cross(sub(vp(t[1]), vp(t[0])), sub(vp(t[2]), vp(t[0])));
            let n = add(add(vn(t[0]), vn(t[1])), vn(t[2]));
            if len(f) < 1e-14 {
                continue;
            }
            let sign = if dot(f, n) < 0.0 { -1.0 } else { 1.0 };
            volume += sign * dot(vp(t[0]), cross(vp(t[1]), vp(t[2]))) as f64 / 6.0;
            for e in 0..3 {
                let (a, b) = (t[e], t[(e + 1) % 3]);
                shared.entry((a.min(b), a.max(b))).or_default().push(norm(f));
            }
        }
        for (&(a, b), faces) in &shared {
            if faces.len() == 2 {
                let angle = dot(faces[0], faces[1]).clamp(-1.0, 1.0).acos().to_degrees();
                if angle > facet_angle && angle < 150.0 {
                    faceted += 1;
                    if angle > worst {
                        worst = angle;
                        facet_at = Some(mul(add(vp(a), vp(b)), 0.5));
                    }
                }
            }
        }
        if s.open_edges.is_empty() && volume < 0.0 {
            inverted = idx.len() / 3;
        }
        let step = (s.open_edges.len() / 5).max(1);
        let hole_at = s.open_edges.iter().step_by(step).take(5).map(|(a, b)| mul(add(*a, *b), 0.5)).collect();
        // Sunk: the share of this part's vertices inside another closed part.
        let mut sunk = 0.0f32;
        let mut sunk_in = None;
        let n = verts.len() / 8;
        if n > 0 {
            let stride = (n / 400).max(1);
            let samples: Vec<V3> = (0..n).step_by(stride).map(|i| vp(i as u32)).collect();
            for (oi, other) in surfaces.iter().enumerate() {
                if oi == pi || !closed[oi] {
                    continue;
                }
                let inside = samples.iter().filter(|p| other.bounds.contains(**p) && other.signed(**p, 0.05) < -0.0005).count();
                let share = inside as f32 / samples.len() as f32;
                if share > sunk {
                    sunk = share;
                    sunk_in = Some(parts[oi].0.clone());
                }
            }
        }
        out.push(PartReport {
            name: name.clone(),
            triangles: idx.len() / 3,
            open_edges: s.open_edges.len(),
            hole_at,
            nonmanifold: s.nonmanifold_edges,
            inverted,
            faceted,
            worst_facet: worst,
            facet_at,
            sunk,
            sunk_in,
        });
    }
    out
}

/// Per-vertex shading facts for a mesh: how open each vertex is to the sky around it (1 open,
/// 0 fully enclosed, by `rays` rays over the hemisphere up to `reach` meters, against the mesh
/// itself and the `occluders`), and how curved the surface is there (1/m, convex positive).
pub fn bake(vertices: &[f32], indices: &[u32], occluders: &[(Vec<f32>, Vec<u32>)], rays: usize, reach: f32) -> (Vec<f32>, Vec<f32>) {
    let n = vertices.len() / 8;
    let pos: Vec<V3> = (0..n).map(|i| [vertices[i * 8], vertices[i * 8 + 1], vertices[i * 8 + 2]]).collect();
    let nrm: Vec<V3> = (0..n).map(|i| norm([vertices[i * 8 + 4], vertices[i * 8 + 5], vertices[i * 8 + 6]])).collect();
    let mut blockers = vec![Surface::from_mesh(vertices, indices)];
    for (v, i) in occluders {
        blockers.push(Surface::from_mesh(v, i));
    }
    // Curvature: over each vertex's neighbours, how fast the normal turns along the edge.
    let mut ksum = vec![0.0f32; n];
    let mut kcount = vec![0.0f32; n];
    for t in indices.chunks_exact(3) {
        for e in 0..3 {
            let (a, b) = (t[e] as usize, t[(e + 1) % 3] as usize);
            let d = sub(pos[b], pos[a]);
            let l2 = dot(d, d);
            if l2 < 1e-14 {
                continue;
            }
            let k = dot(sub(nrm[b], nrm[a]), d) / l2;
            ksum[a] += k;
            kcount[a] += 1.0;
            ksum[b] += k;
            kcount[b] += 1.0;
        }
    }
    let curvature: Vec<f32> = (0..n).map(|i| if kcount[i] > 0.0 { ksum[i] / kcount[i] } else { 0.0 }).collect();
    // Openness: cosine-weighted rays from just above the surface (a fixed pattern, so it is the same every run).
    let rays = rays.max(4);
    let threads = std::thread::available_parallelism().map(|n| n.get()).unwrap_or(4).max(1);
    let chunk = n.div_ceil(threads).max(1);
    let ids: Vec<usize> = (0..n).collect();
    let open: Vec<f32> = std::thread::scope(|scope| {
        let handles: Vec<_> = ids
            .chunks(chunk)
            .map(|part| {
                let (pos, nrm, blockers) = (&pos, &nrm, &blockers);
                scope.spawn(move || {
                    part.iter()
                        .map(|&i| {
                            let nn = nrm[i];
                            let t = norm(if nn[0].abs() < 0.9 { cross(nn, [1.0, 0.0, 0.0]) } else { cross(nn, [0.0, 1.0, 0.0]) });
                            let b = cross(nn, t);
                            let o = add(pos[i], mul(nn, 0.002));
                            let mut free = 0;
                            for r in 0..rays {
                                // A Fibonacci spiral over the hemisphere, cosine weighted, turned per vertex.
                                let u = (r as f32 + 0.5) / rays as f32;
                                let phi = r as f32 * 2.399_963 + (i as f32 * 0.618_034).fract() * 6.283_185;
                                let (s, c) = (u.sqrt(), (1.0 - u).sqrt());
                                let d = norm(add(add(mul(t, s * phi.cos()), mul(b, s * phi.sin())), mul(nn, c)));
                                if blockers.iter().all(|bl| bl.raycast(o, d, reach).is_none()) {
                                    free += 1;
                                }
                            }
                            free as f32 / rays as f32
                        })
                        .collect::<Vec<_>>()
                })
            })
            .collect();
        handles.into_iter().flat_map(|h| h.join().expect("bake thread")).collect()
    });
    (open, curvature)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_smooth_union_meshes_closed_and_blended() {
        let json = r#"{ "op": "union", "blend": 0.1, "items": [
            { "op": "sphere", "center": [0, 0, 0], "radius": 0.3 },
            { "op": "sphere", "center": [0.45, 0, 0], "radius": 0.3 } ] }"#;
        let m = mesh_solid(json, 0.01, None).unwrap();
        assert!(m.indices.len() > 1000);
        let s = Surface::from_positions(&m.positions.chunks_exact(3).map(|c| [c[0], c[1], c[2]]).collect::<Vec<_>>(), &m.indices);
        assert_eq!(s.open_edges.len(), 0, "a meshed solid is closed");
        // The blend fills the waist: at x = 0.225 the surface is above where two plain spheres meet.
        let plain = (0.3f32 * 0.3 - 0.225f32 * 0.225).sqrt();
        let h = s.raycast([0.225, 1.0, 0.0], [0.0, -1.0, 0.0], 5.0).unwrap();
        assert!(h.point[1] > plain + 0.01, "blended waist {} vs plain {}", h.point[1], plain);
        assert!(s.inside([0.225, 0.0, 0.0]) && !s.inside([0.225, 0.4, 0.0]));
    }

    #[test]
    fn a_mesh_is_a_solid_and_can_be_cut() {
        // A unit cube as a mesh, with a hole bored through it.
        let p = |x: f32, y: f32, z: f32| [x, y, z, 0.0, 0.0, 0.0, 0.0, 0.0];
        let corners = [p(-0.5, -0.5, -0.5), p(0.5, -0.5, -0.5), p(0.5, 0.5, -0.5), p(-0.5, 0.5, -0.5), p(-0.5, -0.5, 0.5), p(0.5, -0.5, 0.5), p(0.5, 0.5, 0.5), p(-0.5, 0.5, 0.5)];
        let vertices: Vec<f32> = corners.iter().flatten().copied().collect();
        let indices: Vec<u32> = vec![0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 2, 3, 7, 2, 7, 6, 1, 2, 6, 1, 6, 5, 0, 4, 7, 0, 7, 3];
        let cube = serde_json::json!({ "op": "mesh", "vertices": vertices, "indices": indices });
        let json = serde_json::json!({ "op": "subtract", "blend": 0.05, "from": cube, "items": [{ "op": "capsule", "a": [0, 0, -1], "b": [0, 0, 1], "radius": 0.2 }] });
        let m = mesh_solid(&json.to_string(), 0.02, None).unwrap();
        let s = Surface::from_positions(&m.positions.chunks_exact(3).map(|c| [c[0], c[1], c[2]]).collect::<Vec<_>>(), &m.indices);
        assert_eq!(s.open_edges.len(), 0);
        assert!(!s.inside([0.0, 0.0, 0.0]), "the bore is empty");
        assert!(s.inside([0.35, 0.35, 0.0]), "the rest is solid");
        // Down the bore a ray passes right through.
        assert!(s.raycast([0.0, 0.0, -2.0], [0.0, 0.0, 1.0], 5.0).is_none());
    }

    #[test]
    fn checks_find_holes_faceting_and_sunk_parts() {
        let ball = mesh_solid(r#"{ "op": "sphere", "center": [0, 0, 0], "radius": 0.5 }"#, 0.02, None).unwrap();
        let to8 = |m: &Meshed| -> Vec<f32> {
            (0..m.positions.len() / 3).flat_map(|i| [m.positions[i * 3], m.positions[i * 3 + 1], m.positions[i * 3 + 2], 0.0, m.normals[i * 3], m.normals[i * 3 + 1], m.normals[i * 3 + 2], 0.0]).collect()
        };
        let small = mesh_solid(r#"{ "op": "sphere", "center": [0.1, 0, 0], "radius": 0.1 }"#, 0.01, None).unwrap();
        // A ball with a cap of triangles removed: a hole.
        let mut holed = ball.indices.clone();
        holed.truncate(holed.len() - 60);
        let parts = vec![("ball".to_string(), to8(&ball), ball.indices.clone()), ("pea".to_string(), to8(&small), small.indices.clone()), ("holed".to_string(), to8(&ball), holed)];
        let r = check_parts(&parts, 20.0);
        assert_eq!(r[0].open_edges, 0);
        assert!(r[2].open_edges > 0);
        assert!(r[1].sunk > 0.95 && r[1].sunk_in.as_deref() == Some("ball"), "the pea is inside the ball");
        assert_eq!(r[0].faceted, 0, "a finely meshed ball is smooth");
    }

    #[test]
    fn bake_finds_crevices_and_curvature() {
        let m = mesh_solid(r#"{ "op": "union", "blend": 0.0, "items": [
            { "op": "box", "center": [0, 0.25, 0], "half": [1, 0.25, 1] },
            { "op": "box", "center": [0, 0.75, 0], "half": [0.25, 0.25, 0.25] } ] }"#, 0.02, Some(0.0)).unwrap();
        let v: Vec<f32> = (0..m.positions.len() / 3).flat_map(|i| [m.positions[i * 3], m.positions[i * 3 + 1], m.positions[i * 3 + 2], 0.0, m.normals[i * 3], m.normals[i * 3 + 1], m.normals[i * 3 + 2], 0.0]).collect();
        let (open, _curv) = bake(&v, &m.indices, &[], 32, 1.0);
        // A vertex on the big box's top right at the foot of the small box is sheltered; one far out is open.
        let find = |p: V3| (0..open.len()).min_by(|a, b| len(sub([v[a * 8], v[a * 8 + 1], v[a * 8 + 2]], p)).total_cmp(&len(sub([v[b * 8], v[b * 8 + 1], v[b * 8 + 2]], p)))).unwrap();
        assert!(open[find([0.27, 0.5, 0.0])] < 0.8, "foot {}", open[find([0.27, 0.5, 0.0])]);
        assert!(open[find([0.85, 0.5, 0.0])] > 0.9);
    }
}

/// The box a solid lies in, [min, max], without meshing it. Also checks that the description is a solid.
pub fn solid_bounds(json: &str) -> Result<[[f32; 3]; 2], String> {
    let tree: SolidIn = serde_json::from_str(json).map_err(|e| format!("not a solid: {e}. Solids and their fields: sphere{{center,radius}} · box{{center,half,radius}} (half = half sizes) · capsule{{a,b,radius}} · ellipsoid{{center,radii}} · union{{items,blend}} · intersect{{items,blend}} · subtract{{from,items,blend}} · offset{{item,by}} · shell{{item,thickness}} · turn{{item,rotate,about,shift}}; each written {{\"op\":\"sphere\",…}}"))?;
    let b = Solid::build(tree)?.bounds();
    if !(0..3).all(|a| b.hi[a] > b.lo[a]) {
        return Err("the solid is empty: nothing is left of it".into());
    }
    Ok([b.lo, b.hi])
}

/// `mesh_solid`, remembered on disk by what the solid says: a detailed solid takes seconds to mesh,
/// and the same description is asked for again by every command that reads its scene.
pub fn mesh_solid_cached(json: &str, cell: f32, tolerance: Option<f32>) -> Result<Meshed, String> {
    use std::hash::{Hash, Hasher};
    let mut h = std::collections::hash_map::DefaultHasher::new();
    ("solid-mesh-1", json, cell.to_bits(), tolerance.map(f32::to_bits)).hash(&mut h);
    let dir = std::env::var_os("XDG_CACHE_HOME")
        .map(std::path::PathBuf::from)
        .or_else(|| std::env::var_os("HOME").map(|h| std::path::PathBuf::from(h).join(if cfg!(target_os = "macos") { "Library/Caches" } else { ".cache" })))
        .map(|d| d.join("scenewright").join("meshes"));
    let file = dir.as_ref().map(|d| d.join(format!("{:016x}.bin", h.finish())));
    if let Some(bytes) = file.as_ref().and_then(|f| std::fs::read(f).ok()) {
        let n = |k: usize| bytes.get(k * 8..k * 8 + 8).map(|b| u64::from_le_bytes(b.try_into().expect("8 bytes")) as usize);
        if let (Some(np), Some(nn), Some(ni), Some(cells)) = (n(0), n(1), n(2), n(3)) {
            if bytes.len() == 32 + (np + nn + ni) * 4 {
                let f32s = |from: usize, count: usize| bytes[from..from + count * 4].chunks_exact(4).map(|c| f32::from_le_bytes([c[0], c[1], c[2], c[3]])).collect::<Vec<f32>>();
                let indices = bytes[32 + (np + nn) * 4..].chunks_exact(4).map(|c| u32::from_le_bytes([c[0], c[1], c[2], c[3]])).collect();
                return Ok(Meshed { positions: f32s(32, np), normals: f32s(32 + np * 4, nn), indices, cells, seconds: 0.0 });
            }
        }
    }
    let mesh = mesh_solid(json, cell, tolerance)?;
    if mesh.seconds > 1.5 {
        eprintln!("note: meshed a solid on a {:.2} mm grid in {:.1} s ({} triangles); it is kept, so this happens once. A coarser `cell` is faster", cell * 1000.0, mesh.seconds, mesh.indices.len() / 3);
    }
    if let (Some(dir), Some(file)) = (&dir, &file) {
        let _ = std::fs::create_dir_all(dir);
        let mut bytes = Vec::with_capacity(32 + (mesh.positions.len() + mesh.normals.len() + mesh.indices.len()) * 4);
        for n in [mesh.positions.len(), mesh.normals.len(), mesh.indices.len(), mesh.cells] {
            bytes.extend_from_slice(&(n as u64).to_le_bytes());
        }
        mesh.positions.iter().chain(mesh.normals.iter()).for_each(|v| bytes.extend_from_slice(&v.to_le_bytes()));
        mesh.indices.iter().for_each(|v| bytes.extend_from_slice(&v.to_le_bytes()));
        let _ = std::fs::write(file, bytes);
        // Keep the folder bounded: the oldest go when there are more than 600.
        if let Ok(rd) = std::fs::read_dir(dir) {
            let mut all: Vec<(std::time::SystemTime, std::path::PathBuf)> = rd.filter_map(|e| e.ok()).filter_map(|e| Some((e.metadata().ok()?.modified().ok()?, e.path()))).collect();
            if all.len() > 600 {
                all.sort();
                for (_, old) in all.iter().take(all.len() - 600) {
                    let _ = std::fs::remove_file(old);
                }
            }
        }
    }
    Ok(mesh)
}
