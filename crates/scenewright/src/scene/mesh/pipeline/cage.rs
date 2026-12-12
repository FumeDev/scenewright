//! Keep the authoring polygons, per-corner UVs, undirected crease edges and named
//! point attributes together until the last edit. The transient half-edge index
//! is rebuilt on edits so operations cannot accidentally follow stale handles.
use super::*;
mod editmesh;
use serde_json::Value;
use std::collections::{BTreeSet, VecDeque};

type Edge = (u32, u32);
type Id = u32;
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Cage {
    pub positions: Vec<V3>,
    pub faces: Vec<Vec<Id>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub corner_uvs: Option<Vec<Vec<V2>>>,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub weights: BTreeMap<String, Vec<f64>>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub creases: Vec<[Id; 2]>,
    #[serde(default)]
    pub flat: bool,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub ops: Vec<Edit>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(tag = "op", rename_all = "camelCase", deny_unknown_fields)]
pub enum Edit {
    /// Semantic names live across every step of this replayable control-cage edit.
    EditMesh { steps: Vec<Value> },
    DeleteFaces {
        faces: Vec<usize>,
    },
    Mirror {
        normal: V3,
        #[serde(default)]
        offset: f64,
        #[serde(default = "weld_distance")]
        weld: f64,
    },
    Solidify {
        thickness: f64,
        #[serde(default)]
        offset: f64,
        #[serde(default, rename = "rimCrease")]
        rim_crease: bool,
    },
    SelectFeatures {
        name: String,
        #[serde(default)]
        boundary: bool,
        #[serde(default)]
        creases: bool,
        #[serde(default, rename = "minAngle", skip_serializing_if = "Option::is_none")]
        min_angle: Option<f64>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        valence: Option<usize>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        from: Option<String>,
        #[serde(default)]
        radius: f64,
    },
    /// Sparse Bernstein free-form deformation controls.
    Lattice {
        grid: [usize; 3],
        moves: Vec<([usize; 3], V3)>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        bounds: Option<[V3; 2]>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        selection: Option<String>,
    },
    /// A hard edge persists through repeated subdivision.
    Crease {
        edges: Vec<[Id; 2]>,
        #[serde(default)]
        clear: bool,
    },
    CatmullClark {
        #[serde(default = "one_level")]
        levels: u32,
        #[serde(default)]
        linear: bool,
    },
    LoopCut {
        edge: [Id; 2],
        #[serde(default = "half")]
        at: f64,
    },
    Inset {
        faces: Vec<usize>,
        #[serde(default)]
        width: f64,
        #[serde(default)]
        depth: f64,
    },
    Bridge {
        from: Vec<Id>,
        to: Vec<Id>,
        #[serde(default = "one_level")]
        steps: u32,
    },
    Round {
        width: f64,
        #[serde(default = "four")]
        segments: u32,
    },
    Select {
        name: String,
        field: Value,
    },
    MapPoints {
        field: Value,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        selection: Option<String>,
    },
    Offset {
        by: V3,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        selection: Option<String>,
    },
    Relax {
        #[serde(default = "one_level")]
        iterations: u32,
        #[serde(default = "half")]
        amount: f64,
        #[serde(default, rename = "preserveVolume")]
        preserve_volume: bool,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        selection: Option<String>,
    },
}
fn weld_distance() -> f64 {
    1e-6
}
fn four() -> u32 {
    4
}
fn half() -> f64 {
    0.5
}

#[derive(Clone, Copy)]
struct Corner {
    id: Id,
    uv: V2,
}
type Face = Vec<Corner>;
struct Poly {
    p: Vec<V3>,
    f: Vec<Face>,
    sharp: BTreeSet<Edge>,
    weights: BTreeMap<String, Vec<f64>>,
    flat: bool,
}

// A strip that ends in a corner cap is trimmed along the source edge. Its
// control point belongs in the same cross-section as the two new rails.
fn cap_control(base:V3,axis:V3,left:V3,right:V3)->V3{
    let midpoint=mul(add(left,right),0.5);
    add(base,mul(axis,dot(sub(midpoint,base),axis)))
}
fn uv_mix(a: V2, b: V2, t: f64) -> V2 {
    [0, 1].map(|i| a[i] + (b[i] - a[i]) * t)
}
fn avg(v: impl Iterator<Item = V3>, n: usize) -> V3 {
    mul(v.fold([0.; 3], add), 1. / n as f64)
}
fn quad(a: Id, b: Id, c: Id, d: Id) -> Face {
    vec![
        Corner { id: a, uv: [0., 0.] },
        Corner { id: b, uv: [1., 0.] },
        Corner { id: c, uv: [1., 1.] },
        Corner { id: d, uv: [0., 1.] },
    ]
}
fn budget(points: usize, ntri: usize, attrs: usize) -> Result<(), String> {
    if points > LIMIT || ntri > LIMIT || points.saturating_mul(attrs) > 16 * LIMIT {
        return Err("cage exceeds the one-million point / triangle or 16-million weight budget".into());
    }
    Ok(())
}
#[derive(Clone, Copy, Debug)]
struct Half {
    face: usize,
    slot: usize,
    a: Id,
    b: Id,
}
struct Index {
    edges: BTreeMap<Edge, Vec<Half>>,
    around: Vec<Vec<Half>>,
}
impl Index {
    fn build(poly: &Poly) -> Result<Self, String> {
        let mut edges: BTreeMap<Edge, Vec<Half>> = BTreeMap::new();
        let mut around = vec![Vec::new(); poly.p.len()];
        for (i, f) in poly.f.iter().enumerate() {
            if !(3..=512).contains(&f.len()) {
                return Err(format!("face {i} needs 3–512 corners"));
            }
            let mut seen = BTreeSet::new();
            for k in 0..f.len() {
                let a = f[k].id;
                let b = f[(k + 1) % f.len()].id;
                if a as usize >= poly.p.len() {
                    return Err(format!("face {i} refers to missing point {a}"));
                }
                if !seen.insert(a) {
                    return Err(format!("face {i} repeats point {a}"));
                }
                let h = Half { face: i, slot: k, a, b };
                let pair = edges.entry(edge(a, b)).or_default();
                if pair.len() > 1 || pair.first().is_some_and(|other| other.a == a) {
                    return Err(format!(
                        "non-manifold or inconsistently wound edge [{a},{b}] at face {i}"
                    ));
                }
                pair.push(h);
                around[a as usize].push(h);
            }
            if length(poly.normal(f)) < 1e-16 {
                return Err(format!("face {i} has zero area"));
            }
        }
        for &(a, b) in &poly.sharp {
            if !edges.contains_key(&(a, b)) {
                return Err(format!("crease [{a},{b}] does not name a cage edge"));
            }
        }
        // A vertex may have one closed fan or a single open fan. Traverse the fan
        // through twins, rejecting bow-ties even when each edge has <= 2 faces.
        for (i, star) in around.iter().enumerate() {
            if star.is_empty() {
                continue;
            }
            let mut h = *star
                .iter()
                .find(|h| {
                    let f = &poly.f[h.face];
                    let prev = f[(h.slot + f.len() - 1) % f.len()].id;
                    edges[&edge(prev, h.a)].len() == 1
                })
                .unwrap_or(&star[0]);
            let start = h.face;
            let mut count = 0;
            loop {
                count += 1;
                let Some(twin) = edges[&edge(h.a, h.b)].iter().find(|q| q.face != h.face) else {
                    break;
                };
                if twin.face == start {
                    break;
                }
                let f = &poly.f[twin.face];
                let slot = (twin.slot + 1) % f.len();
                h = Half {
                    face: twin.face,
                    slot,
                    a: i as Id,
                    b: f[(slot + 1) % f.len()].id,
                };
                if count >= star.len() {
                    return Err(format!("invalid fan at point {i}"));
                }
            }
            if count != star.len() {
                return Err(format!("non-manifold fan at point {i}"));
            }
        }
        Ok(Self { edges, around })
    }
    fn neighbors(&self) -> Vec<Vec<usize>> {
        let mut n = vec![Vec::new(); self.around.len()];
        for &(a, b) in self.edges.keys() {
            n[a as usize].push(b as usize);
            n[b as usize].push(a as usize)
        }
        n
    }
}

impl Poly {
    fn normal(&self, f: &Face) -> V3 {
        let a = self.p[f[0].id as usize];
        f[1..]
            .windows(2)
            .map(|p| cross(sub(self.p[p[0].id as usize], a), sub(self.p[p[1].id as usize], a)))
            .fold([0.; 3], add)
    }
    fn triangles(&self) -> usize {
        self.f.iter().map(|f| f.len().saturating_sub(2)).sum()
    }
    fn fresh(&mut self, p: V3, parent: &[(Id, f64)]) -> Id {
        for xs in self.weights.values_mut() {
            xs.push(
                parent
                    .iter()
                    .map(|&(i, w)| xs[i as usize] * w)
                    .sum::<f64>()
                    .clamp(0., 1.),
            );
        }
        self.p.push(p);
        (self.p.len() - 1) as Id
    }
    fn check(&self) -> Result<Index, String> {
        if self.f.is_empty() {
            return Err("cage needs at least one face".into());
        }
        if self.p.iter().flatten().any(|p| !p.is_finite()) {
            return Err("nonfinite cage position".into());
        }
        if self.weights.len() > 32
            || self.weights.iter().any(|(name, w)| {
                name.trim().is_empty() || w.len() != self.p.len() || w.iter().any(|v| !(0.0..=1.).contains(v))
            })
        {
            return Err("cage needs up to 32 named weights in [0,1], one per point".into());
        }
        budget(self.p.len(), self.triangles(), self.weights.len())?;
        Index::build(self)
    }
    fn subdivide(&mut self, idx: &Index, linear: bool) -> Result<(), String> {
        let n = self.p.len();
        let nf = self.f.len();
        let ne = idx.edges.len();
        let corners: usize = self.f.iter().map(Vec::len).sum();
        budget(n + ne + nf, corners * 2, self.weights.len())?;
        let mut face_points = Vec::with_capacity(nf);
        for j in 0..nf {
            let f = &self.f[j];
            let p = avg(f.iter().map(|c| self.p[c.id as usize]), f.len());
            let ps = f.iter().map(|c| (c.id, 1. / f.len() as f64)).collect::<Vec<_>>();
            face_points.push(self.fresh(p, &ps));
        }
        let mut mids = BTreeMap::new();
        let mut sharp = BTreeSet::new();
        let mut crease = vec![vec![]; n];
        for (&(a, b), sides) in &idx.edges {
            let sum = add(self.p[a as usize], self.p[b as usize]);
            let hard = self.sharp.contains(&(a, b));
            let p = if !linear && sides.len() == 2 && !hard {
                mul(
                    add(
                        sum,
                        add(
                            self.p[face_points[sides[0].face] as usize],
                            self.p[face_points[sides[1].face] as usize],
                        ),
                    ),
                    0.25,
                )
            } else {
                crease[a as usize].push(b);
                crease[b as usize].push(a);
                mul(sum, 0.5)
            };
            let m = self.fresh(p, &[(a, 0.5), (b, 0.5)]);
            if hard {
                sharp.insert(edge(a, m));
                sharp.insert(edge(b, m));
            }
            mids.insert((a, b), m);
        }
        if !linear {
            let adj = idx.neighbors();
            let old = self.p[..n].to_vec();
            for (i, &p) in old.iter().enumerate() {
                let valence = adj[i].len();
                if valence == 0 {
                    continue;
                }
                self.p[i] = match crease[i].as_slice() {
                    [a, b] => add(mul(p, 0.75), mul(add(old[*a as usize], old[*b as usize]), 0.125)),
                    [_, _, _, ..] => p,
                    _ => {
                        let f = avg(
                            idx.around[i].iter().map(|h| self.p[face_points[h.face] as usize]),
                            idx.around[i].len(),
                        );
                        let adjacent = avg(adj[i].iter().map(|&j| old[j]), valence);
                        // (F + 2R + (n - 3)P)/n, 2R = P + average(adjacent)
                        mul(add(add(f, adjacent), mul(p, valence as f64 - 2.)), 1. / valence as f64)
                    }
                }
            }
        }
        self.sharp = sharp;
        let mut next = Vec::with_capacity(corners);
        for (j, f) in self.f.iter().enumerate() {
            let center = Corner {
                id: face_points[j],
                uv: [0, 1].map(|a| f.iter().map(|c| c.uv[a]).sum::<f64>() / f.len() as f64),
            };
            for (k, &a) in f.iter().enumerate() {
                let mid = |b: Corner| Corner {
                    id: mids[&edge(a.id, b.id)],
                    uv: midpoint(a.uv, b.uv),
                };
                next.push(vec![
                    a,
                    mid(f[(k + 1) % f.len()]),
                    center,
                    mid(f[(k + f.len() - 1) % f.len()]),
                ]);
            }
        }
        self.f = next;
        Ok(())
    }

    /// Follow the opposite edges of a quad strip, transporting the fractional
    /// coordinate in the original direction even around a closed strip.
    fn cut(&mut self, idx: &Index, [a, b]: [Id; 2], t: f64) -> Result<(BTreeMap<Edge,Id>, Vec<usize>), String> {
        if !idx.edges.contains_key(&edge(a, b)) || !(t > 0. && t < 1.) {
            return Err("loopCut needs an existing edge and 0 < at < 1".into());
        }
        let mut queue = VecDeque::from([(a, b)]);
        let mut touched = BTreeMap::new();
        let mut mids = BTreeMap::new();
        while let Some((a, b)) = queue.pop_front() {
            if mids.contains_key(&edge(a, b)) {
                continue;
            }
            let point = add(mul(self.p[a as usize], 1. - t), mul(self.p[b as usize], t));
            let id = self.fresh(point, &[(a, 1. - t), (b, t)]);
            mids.insert(edge(a, b), id);
            if self.sharp.remove(&edge(a, b)) {
                self.sharp.insert(edge(a, id));
                self.sharp.insert(edge(b, id));
            }
            for h in &idx.edges[&edge(a, b)] {
                let f = &self.f[h.face];
                if f.len() != 4 {
                    return Err(format!("loopCut reached non-quad face {}", h.face));
                }
                if let Some(&(k, _)) = touched.get(&h.face) {
                    if k != (h.slot + 2) % 4 {
                        return Err("loopCut strip crosses itself".into());
                    }
                    continue;
                }
                let (c, d) = (f[(h.slot + 2) % 4].id, f[(h.slot + 3) % 4].id);
                let same = h.a == a;
                queue.push_back(if same { (d, c) } else { (c, d) });
                touched.insert(h.face, (h.slot, if same { t } else { 1. - t }));
            }
        }
        let parents = touched.keys().copied().collect();
        for (i, (k, u)) in touched {
            let f = &self.f[i];
            let [a, b, c, d] = [0, 1, 2, 3].map(|j| f[(j + k) % 4]);
            let left = Corner {
                id: mids[&edge(a.id, b.id)],
                uv: uv_mix(a.uv, b.uv, u),
            };
            let right = Corner {
                id: mids[&edge(c.id, d.id)],
                uv: uv_mix(d.uv, c.uv, u),
            };
            self.f[i] = vec![a, left, right, d];
            self.f.push(vec![left, b, c, right]);
        }
        Ok((mids, parents))
    }

    // Intersect the two offset lines in a corner's tangent plane. Reject
    // offsets large enough to reverse an edge or invert the polygon.
    fn inner(&self, f: &Face, width: f64, depth: f64) -> Result<Vec<V3>, String> {
        let n = unit(self.normal(f));
        let point = |k: usize| self.p[f[k % f.len()].id as usize];
        let mut out = Vec::with_capacity(f.len());
        for k in 0..f.len() {
            let p = point(k);
            let a = unit(cross(n, sub(p, point(k + f.len() - 1))));
            let b = unit(cross(n, sub(point(k + 1), p)));
            let den = 1. + dot(a, b);
            if den < 1e-10 {
                return Err("inset encounters a folded corner".into());
            }
            out.push(add(add(p, mul(add(a, b), width / den)), mul(n, depth)));
        }
        for k in 0..f.len() {
            if dot(sub(out[(k + 1) % f.len()], out[k]), sub(point(k + 1), point(k))) <= 1e-18 {
                return Err("offset collapses an edge, decrease width".into());
            }
        }
        Ok(out)
    }

    fn inset(&mut self, faces: &[usize], width: f64, depth: f64) -> Result<(), String> {
        if width < 0. || width + depth.abs() < 1e-12 || faces.is_empty() {
            return Err("inset needs faces, a nonnegative width and a nonzero width or depth".into());
        }
        let mut seen = BTreeSet::new();
        for &i in faces {
            if i >= self.f.len() || !seen.insert(i) {
                return Err(format!("unknown or repeated face {i}"));
            }
        }
        let count: usize = faces.iter().map(|&i| self.f[i].len()).sum();
        budget(self.p.len() + count, self.triangles() + 2 * count, self.weights.len())?;
        for &i in faces {
            let f = self.f[i].clone();
            let points = self.inner(&f, width, depth)?;
            for (j, p) in points.into_iter().enumerate() {
                let id = self.fresh(p, &[(f[j].id, 1.)]);
                self.f[i][j].id = id;
            }
            for j in 0..f.len() {
                let k = (j + 1) % f.len();
                self.f.push(quad(f[j].id, f[k].id, self.f[i][k].id, self.f[i][j].id));
            }
        }
        Ok(())
    }

    fn bridge(&mut self, idx: &Index, from: &[Id], to: &[Id], steps: u32) -> Result<(), String> {
        let n = from.len();
        if n < 3
            || n != to.len()
            || !(1..=256).contains(&steps)
            || from.iter().chain(to).collect::<BTreeSet<_>>().len() != 2 * n
        {
            return Err("bridge needs two disjoint equal-length boundary loops and 1–256 steps".into());
        }
        budget(
            self.p.len() + n * (steps as usize - 1),
            self.triangles() + 2 * n * steps as usize,
            self.weights.len(),
        )?;
        for f in [from, to] {
            for i in 0..n {
                let (a, b) = (f[i], f[(i + 1) % n]);
                let Some([h]) = idx.edges.get(&edge(a, b)).map(Vec::as_slice) else {
                    return Err(format!("bridge edge [{a},{b}] must be a boundary"));
                };
                if (f == from) != (h.a == b) {
                    return Err("bridge 'from' must run opposite its boundary, 'to' along its boundary".into());
                }
            }
        }
        let mut last = from.to_vec();
        for j in 1..=steps {
            let t = j as f64 / steps as f64;
            let row = if j == steps {
                to.to_vec()
            } else {
                from.iter()
                    .zip(to)
                    .map(|(&a, &b)| {
                        self.fresh(
                            add(mul(self.p[a as usize], 1. - t), mul(self.p[b as usize], t)),
                            &[(a, 1. - t), (b, t)],
                        )
                    })
                    .collect()
            };
            for i in 0..n {
                let k = (i + 1) % n;
                let mut q = quad(last[i], last[k], row[k], row[i]);
                for c in &mut q {
                    c.uv = [
                        (i as f64 + c.uv[0]) / n as f64,
                        ((j - 1) as f64 + c.uv[1]) / steps as f64,
                    ];
                }
                self.f.push(q);
            }
            last = row;
        }
        Ok(())
    }

    /// Build a strip along each edge with a quadratic cross section tangent
    /// to the incident faces. Close each vertex cap by walking oriented edges.
    fn round(&mut self, idx: &Index, width: f64, segments: u32) -> Result<(), String> {
        if width <= 0. || !(1..=64).contains(&segments) || idx.edges.values().any(|s| s.len() != 2) {
            return Err("round needs a closed cage, positive width and 1–64 segments".into());
        }
        if idx.around.iter().any(|s| !s.is_empty() && s.len() < 3) {
            return Err("round needs a minimum valence of three".into());
        }
        let ne = idx.edges.len();
        budget(
            self.p.len() * 2 + ne * 2 * segments as usize,
            self.triangles() + 4 * ne * segments as usize,
            self.weights.len(),
        )?;
        let mut inner = Vec::with_capacity(self.f.len());
        for i in 0..self.f.len() {
            let mut f = self.f[i].clone();
            let inset = self.inner(&f, width, 0.)?;
            for (c, p) in f.iter_mut().zip(inset) {
                c.id = self.fresh(p, &[(c.id, 1.)]);
            }
            inner.push(f);
        }
        let mut rims = vec![BTreeMap::<Id, Id>::new(); idx.around.len()];
        for sides in idx.edges.values() {
            let [l, r] = [sides[0], sides[1]];
            let front = [
                inner[l.face][l.slot].id,
                inner[l.face][(l.slot + 1) % inner[l.face].len()].id,
            ];
            let back = [
                inner[r.face][(r.slot + 1) % inner[r.face].len()].id,
                inner[r.face][r.slot].id,
            ];
            let axis = unit(sub(self.p[l.a as usize],self.p[l.b as usize]));
            let controls=[0,1].map(|k|cap_control(self.p[[l.a,l.b][k] as usize],axis,
                        self.p[front[k] as usize],self.p[back[k] as usize]));
            let mut prev = front;
            for s in 1..=segments {
                let t = s as f64 / segments as f64;
                let mut next = back;
                for k in 0..2 {
                    let v = [l.a, l.b][k];
                    if s != segments {
                        let p = add(
                            add(
                                mul(self.p[front[k] as usize], (1. - t).powi(2)),
                                mul(self.p[back[k] as usize], t * t),
                            ),
                            mul(controls[k], 2. * t * (1. - t)),
                        );
                        next[k] = self.fresh(p, &[(v, 1.)]);
                    }
                    let (a, b) = if k == 0 { (next[k], prev[k]) } else { (prev[k], next[k]) };
                    rims[v as usize].insert(a, b);
                }
                let mut q = quad(prev[1], prev[0], next[0], next[1]);
                for c in &mut q {
                    c.uv[1] = ((s - 1) as f64 + c.uv[1]) / segments as f64
                }
                inner.push(q);
                prev = next;
            }
        }
        for (id, mut rim) in rims.into_iter().enumerate() {
            if rim.is_empty() {
                continue;
            }
            let centroid = avg(rim.keys().map(|&j| self.p[j as usize]), rim.len());
            let mid = self.fresh(add(mul(centroid, 0.75), mul(self.p[id], 0.25)), &[(id as Id, 1.)]);
            let first = *rim.keys().next().unwrap();
            let mut a = first;
            while let Some(b) = rim.remove(&a) {
                inner.push(vec![
                    Corner { id: a, uv: [0., 0.] },
                    Corner { id: b, uv: [1., 0.] },
                    Corner { id: mid, uv: [0.5, 1.] },
                ]);
                a = b;
            }
            if a != first || !rim.is_empty() {
                return Err("round cannot close vertex cap".into());
            }
        }
        self.f = inner;
        self.sharp.clear();
        Ok(())
    }

    fn volume(&self) -> f64 {
        self.f
            .iter()
            .map(|f| {
                let p = self.p[f[0].id as usize];
                f[1..]
                    .windows(2)
                    .map(|w| dot(p, cross(self.p[w[0].id as usize], self.p[w[1].id as usize])) / 6.)
                    .sum::<f64>()
            })
            .sum()
    }
    fn mask(&self, name: Option<&str>) -> Result<Vec<f64>, String> {
        match name {
            None => Ok(vec![1.; self.p.len()]),
            Some(k) => self
                .weights
                .get(k)
                .cloned()
                .ok_or_else(|| format!("unknown cage selection {k}")),
        }
    }
    fn relax(
        &mut self,
        idx: &Index,
        iterations: u32,
        amount: f64,
        volume: bool,
        selection: Option<&str>,
    ) -> Result<(), String> {
        if !(1..=100).contains(&iterations) || !(0.0..=1.).contains(&amount) {
            return Err("relax requires 1–100 iterations and amount in [0,1]".into());
        }
        if volume && (selection.is_some() || idx.edges.iter().any(|(_, hs)| hs.len() == 1) || !self.sharp.is_empty()) {
            return Err("preserveVolume needs a closed, unmasked cage without creases".into());
        }
        let mut mask = self.mask(selection)?;
        for (&(a, b), hs) in &idx.edges {
            if hs.len() == 1 || self.sharp.contains(&(a, b)) {
                mask[a as usize] = 0.;
                mask[b as usize] = 0.;
            }
        }
        let neighbors = idx.neighbors();
        let vol = self.volume();
        let active = neighbors.iter().filter(|s| !s.is_empty()).count();
        let centroid = |p: &[V3]| {
            avg(
                p.iter()
                    .enumerate()
                    .filter_map(|(i, &v)| (!neighbors[i].is_empty()).then_some(v)),
                active,
            )
        };
        let center = centroid(&self.p);
        for _ in 0..iterations {
            let old = self.p.clone();
            for (i, p) in self.p.iter_mut().enumerate() {
                let n = &neighbors[i];
                if n.is_empty() {
                    continue;
                }
                let target = avg(n.iter().map(|&j| old[j]), n.len());
                *p = add(*p, mul(sub(target, *p), amount * mask[i]));
            }
            if volume {
                let now = self.volume();
                if vol * now <= 0. || now.abs() < 1e-18 {
                    return Err("relax collapsed the cage; decrease amount".into());
                }
                let scale = (vol / now).cbrt();
                let c = centroid(&self.p);
                for p in &mut self.p {
                    *p = add(center, mul(sub(*p, c), scale))
                }
            }
        }
        Ok(())
    }
    fn values(&self, idx: &Index, field: &Value, vector: bool) -> Result<Vec<V3>, String> {
        let pg = crate::scene::field::Program::local(field).map_err(|e| e.to_string())?;
        if pg.vector() != vector {
            return Err(if vector {
                "mapPoints needs a vector field"
            } else {
                "select needs a scalar field"
            }
            .into());
        }
        let ns = self.f.iter().map(|f| self.normal(f)).collect::<Vec<_>>();
        self.p
            .iter()
            .enumerate()
            .map(|(i, &p)| {
                let star = &idx.around[i];
                let normal = unit(star.iter().map(|h| ns[h.face]).fold([0.; 3], add));
                let uv = star.first().map_or([0.; 2], |h| self.f[h.face][h.slot].uv);
                let value = pg.evaluate(p, normal, uv, 0.);
                if value.iter().any(|k| !k.is_finite()) {
                    return Err(format!("field is nonfinite at point {i}"));
                }
                Ok(value)
            })
            .collect()
    }
    fn edit(&mut self, idx: &Index, edit: &Edit) -> Result<(), String> {
        match edit {
            Edit::EditMesh { steps } => {
                editmesh::replay(self, idx, steps)?;
            }
            Edit::DeleteFaces { faces } => {
                let remove = faces.iter().copied().collect::<BTreeSet<_>>();
                if remove.is_empty() || remove.len() != faces.len() || remove.last().unwrap() >= &self.f.len() {
                    return Err("deleteFaces needs distinct, existing face indices".into());
                }
                self.sharp
                    .retain(|e| idx.edges[e].iter().any(|h| !remove.contains(&h.face)));
                self.f = std::mem::take(&mut self.f)
                    .into_iter()
                    .enumerate()
                    .filter_map(|(i, f)| (!remove.contains(&i)).then_some(f))
                    .collect();
            }
            Edit::Mirror { normal, offset, weld } => self.mirror(*normal, *offset, *weld)?,
            Edit::Solidify {
                thickness,
                offset,
                rim_crease,
            } => self.solidify(idx, *thickness, *offset, *rim_crease)?,
            Edit::SelectFeatures { name, .. } => {
                if name.is_empty() || self.weights.contains_key(name) {
                    return Err("selectFeatures needs a new, nonempty name".into());
                }
                self.weights.insert(name.clone(), self.features(idx, edit)?);
            }
            Edit::Lattice {
                grid,
                moves,
                bounds,
                selection,
            } => self.lattice(idx, *grid, moves, *bounds, selection.as_deref())?,
            Edit::Crease { edges, clear } => {
                for &[a, b] in edges {
                    if !idx.edges.contains_key(&edge(a, b)) {
                        return Err(format!("missing edge [{a},{b}]"));
                    }
                    if *clear {
                        self.sharp.remove(&edge(a, b));
                    } else {
                        self.sharp.insert(edge(a, b));
                    }
                }
            }
            Edit::CatmullClark { levels, linear } => {
                if !(1..=9).contains(levels) {
                    return Err("catmullClark requires levels 1–9".into());
                }
                self.subdivide(idx, *linear)?;
                for _ in 1..*levels {
                    let ix = Index::build(self)?;
                    self.subdivide(&ix, *linear)?;
                }
            }
            Edit::LoopCut { edge, at } => {self.cut(idx, *edge, *at)?;},
            Edit::Inset { faces, width, depth } => self.inset(faces, *width, *depth)?,
            Edit::Bridge { from, to, steps } => self.bridge(idx, from, to, *steps)?,
            Edit::Round { width, segments } => self.round(idx, *width, *segments)?,
            Edit::Relax {
                iterations,
                amount,
                preserve_volume,
                selection,
            } => self.relax(idx, *iterations, *amount, *preserve_volume, selection.as_deref())?,
            Edit::Offset { by, selection } => {
                let mask = self.mask(selection.as_deref())?;
                for (p, w) in self.p.iter_mut().zip(mask) {
                    *p = add(*p, mul(*by, w))
                }
            }
            Edit::Select { name, field } => {
                if name.is_empty() || self.weights.contains_key(name) {
                    return Err("select needs a new, nonempty name".into());
                }
                let xs = self.values(idx, field, false)?;
                self.weights
                    .insert(name.clone(), xs.iter().map(|p| p[0].clamp(0., 1.)).collect());
            }
            Edit::MapPoints { field, selection } => {
                let mask = self.mask(selection.as_deref())?;
                let xs = self.values(idx, field, true)?;
                for (i, p) in self.p.iter_mut().enumerate() {
                    *p = add(*p, mul(sub(xs[i], *p), mask[i]))
                }
            }
        }
        Ok(())
    }

    fn run(&mut self, ops: &[Edit]) -> Result<Index, String> {
        if ops.len() > 128 {
            return Err("at most 128 cage operations".into());
        }
        if ops.iter().filter(|o|matches!(o,Edit::EditMesh{..})).count()>1 {
            return Err("put all named steps in one editMesh block, or append with the editMesh scene operation".into());
        }
        let mut idx = self.check()?;
        for (i, operation) in ops.iter().enumerate() {
            idx = self
                .edit(&idx, operation)
                .and_then(|_| self.check())
                .map_err(|e| format!("ops[{i}]: {e}"))?;
        }
        Ok(idx)
    }

    fn corner_normals(&self, idx: &Index) -> Vec<Vec<V3>> {
        let normals = self.f.iter().map(|f| self.normal(f)).collect::<Vec<_>>();
        let mut out = self.f.iter().map(|f| vec![[0.; 3]; f.len()]).collect::<Vec<_>>();
        for star in &idx.around {
            if self.flat {
                for h in star {
                    out[h.face][h.slot] = unit(normals[h.face])
                }
            } else if self.sharp.is_empty() {
                let n = unit(star.iter().map(|h| normals[h.face]).fold([0.; 3], add));
                for h in star {
                    out[h.face][h.slot] = n
                }
            } else {
                // Connected fans are independent of the UV split and triangle diagonal.
                let mut remain = star.iter().map(|h| (h.face, h)).collect::<BTreeMap<_, _>>();
                while let Some((&first, _)) = remain.first_key_value() {
                    let mut region = Vec::new();
                    let mut queue = vec![first];
                    let mut sum = [0.; 3];
                    while let Some(j) = queue.pop() {
                        let Some(h) = remain.remove(&j) else { continue };
                        sum = add(sum, normals[j]);
                        region.push((j, h.slot));
                        let f = &self.f[j];
                        for other in [h.b, f[(h.slot + f.len() - 1) % f.len()].id] {
                            let e = edge(h.a, other);
                            if !self.sharp.contains(&e) {
                                queue.extend(idx.edges[&e].iter().map(|q| q.face))
                            }
                        }
                    }
                    let n = unit(sum);
                    for (j, k) in region {
                        out[j][k] = n
                    }
                }
            }
        }
        out
    }

    fn into_data(self, idx: &Index) -> Result<Data, String> {
        let mut d = Data::default();
        let shading = self.corner_normals(idx);
        let mut ns = Vec::new();
        for (j, f) in self.f.iter().enumerate() {
            let mut tri = |ids: [usize; 3]| {
                d.face(
                    ids.map(|i| f[i].id),
                    ids.map(|i| f[i].uv),
                    if self.flat { j } else { 0 },
                );
                ns.push(ids.map(|i| shading[j][i]));
            };
            if f.len() == 3 {
                tri([0, 1, 2]);
                continue;
            }
            // Project into the face's best fitting orientation and triangulate
            // concave n-gons with the same ear clipping as loft end caps.
            let normal = unit(self.normal(f));
            let origin = self.p[f[0].id as usize];
            let v = unit(cross(normal, sub(self.p[f[1].id as usize], origin)));
            let u = cross(v, normal);
            let coords = f
                .iter()
                .map(|c| {
                    let p = sub(self.p[c.id as usize], origin);
                    [dot(p, u), dot(p, v)]
                })
                .collect::<Vec<_>>();
            if f.len() == 4
                && area(coords[0], coords[1], coords[2]) > 1e-16
                && area(coords[0], coords[2], coords[3]) > 1e-16
            {
                tri([0, 1, 2]);
                tri([0, 2, 3]);
            } else {
                let (p, ts) = profile(coords, true).map_err(|e| format!("face {j}: {e}"))?;
                if p.len() != f.len() {
                    return Err(format!("face {j} has a repeated endpoint"));
                }
                for t in ts {
                    tri(t.map(|i| i as usize))
                }
            }
        }
        d.shading = Some(ns);
        d.points = self.p;
        d.weights = self.weights;
        Ok(d)
    }
}

impl Cage {
    fn poly(&self) -> Result<Poly, String> {
        if self.corner_uvs.as_ref().is_some_and(|u| {
            u.len() != self.faces.len()
                || u.iter().zip(&self.faces).any(|(a, b)| a.len() != b.len())
                || u.iter().flatten().flatten().any(|x| !x.is_finite())
        }) {
            return Err("cornerUvs needs one row per face and one finite UV pair per corner".into());
        }
        budget(
            self.positions.len(),
            self.faces.iter().map(|f| f.len().saturating_sub(2)).sum(),
            self.weights.len(),
        )?;
        let f = self
            .faces
            .iter()
            .enumerate()
            .map(|(i, f)| {
                f.iter()
                    .enumerate()
                    .map(|(j, &id)| {
                        let uv = if let Some(uv) = &self.corner_uvs {
                            uv[i][j]
                        } else if f.len() == 4 {
                            [[0., 0.], [1., 0.], [1., 1.], [0., 1.]][j]
                        } else {
                            let a = TAU * j as f64 / f.len() as f64;
                            [0.5 + 0.5 * a.cos(), 0.5 + 0.5 * a.sin()]
                        };
                        Corner { id, uv }
                    })
                    .collect()
            })
            .collect();
        Ok(Poly {
            p: self.positions.clone(),
            f,
            weights: self.weights.clone(),
            sharp: self.creases.iter().map(|&[a, b]| edge(a, b)).collect(),
            flat: self.flat,
        })
    }
    pub(super) fn compile(&self) -> Result<Data, String> {
        let mut p = self.poly()?;
        let idx = p.run(&self.ops)?;
        p.into_data(&idx)
    }
    /// Topology before triangulation, in local space.
    pub fn topology(&self) -> Result<Value, String> {
        let mut p = self.poly()?;
        let idx = p.run(&self.ops)?;
        let mut angle: f64 = 0.;
        let mut shortest = f64::INFINITY;
        let mut boundary = 0usize;
        let mut rim = BTreeMap::new();
        let mut perimeter = 0.;
        let ns = p.f.iter().map(|f| unit(p.normal(f))).collect::<Vec<_>>();
        for (&(a, b), sides) in &idx.edges {
            let len = length(sub(p.p[a as usize], p.p[b as usize]));
            shortest = shortest.min(len);
            if sides.len() == 2 {
                angle = angle.max(
                    dot(ns[sides[0].face], ns[sides[1].face])
                        .clamp(-1., 1.)
                        .acos()
                        .to_degrees(),
                );
            } else {
                boundary += 1;
                rim.insert(sides[0].a, sides[0].b);
                perimeter += len;
            }
        }
        let mut loops = 0;
        while let Some((_, mut v)) = rim.pop_first() {
            loops += 1;
            while let Some(next) = rim.remove(&v) {
                v = next
            }
        }
        let adj = idx.neighbors();
        let mut valences = BTreeMap::<usize, usize>::new();
        for n in adj.iter().filter(|n| !n.is_empty()) {
            *valences.entry(n.len()).or_default() += 1;
        }
        let mut components = 0;
        let mut points = BTreeSet::new();
        for i in 0..p.p.len() {
            if points.contains(&i) || adj[i].is_empty() {
                continue;
            }
            components += 1;
            let mut stack = vec![i];
            while let Some(id) = stack.pop() {
                if points.insert(id) {
                    stack.extend(adj[id].iter().copied())
                }
            }
        }
        let v = points.len();
        let e = idx.edges.len();
        let f = p.f.len();
        let quads = p.f.iter().filter(|face| face.len() == 4).count();
        Ok(serde_json::json!({
            "vertices":v,"edges":e,"faces":f,"quads":quads,"components":components,
            "boundaryEdges":boundary,"boundaryLoops":loops,"boundaryLength":perimeter,"closed":boundary==0,
            "valenceHistogram":valences,
            "eulerCharacteristic":v as i64-e as i64+f as i64,"shortestEdge":shortest,
            "creaseEdges":p.sharp.len(),"maxDihedralDegrees":angle,
            "signedVolume":(boundary==0).then(||p.volume()),
            "attributes":p.weights.keys().collect::<Vec<_>>()
        }))
    }
}

/// Promote an existing geometry source to polygons. Pairing is explicit and
/// requires consecutive triangles to have coincident diagonal UVs and winding.
pub(super) fn from_data(d: Data, ops: &[Edit], pairs: bool, flat: bool) -> Result<Data, String> {
    let mut f = Vec::new();
    if pairs && d.triangles.len() % 2 != 0 {
        return Err("pairQuads needs an even number of triangles".into());
    }
    for i in (0..d.triangles.len()).step_by(if pairs { 2 } else { 1 }) {
        let corner = |i: usize, k: usize| Corner {
            id: d.triangles[i][k],
            uv: d.uv[i][k],
        };
        if !pairs {
            f.push((0..3).map(|k| corner(i, k)).collect());
            continue;
        }
        let mut pair = None;
        for a in 0..3 {
            for b in 0..3 {
                let u = corner(i, a);
                let v = corner(i, (a + 2) % 3);
                let x = corner(i + 1, b);
                let y = corner(i + 1, (b + 1) % 3);
                if u.id == x.id && v.id == y.id && u.uv == x.uv && v.uv == y.uv {
                    pair = Some(vec![u, corner(i, (a + 1) % 3), v, corner(i + 1, (b + 2) % 3)]);
                }
            }
        }
        f.push(pair.ok_or_else(|| {
            format!(
                "pairQuads: triangles {i} and {} need an oppositely wound diagonal with matching UVs",
                i + 1
            )
        })?)
    }
    let mut p = Poly {
        p: d.points,
        f,
        weights: d.weights,
        sharp: BTreeSet::new(),
        flat,
    };
    let idx = p.run(ops)?;
    p.into_data(&idx)
}

// Symmetry and shell edits share positions across every incident polygon,
// including corners that have distinct UVs.
impl Poly {
    fn mirror(&mut self, normal: V3, offset: f64, weld: f64) -> Result<(), String> {
        if length(normal) < 1e-12 || weld < 0. || !weld.is_finite() || !offset.is_finite() {
            return Err("mirror needs a plane normal, distance and nonnegative weld tolerance".into());
        }
        let n = unit(normal);
        let d = self.p.iter().map(|&p| dot(n, p) - offset).collect::<Vec<_>>();
        let count = d.iter().filter(|v| v.abs() > weld).count();
        budget(self.p.len() + count, self.triangles() * 2, self.weights.len())?;
        if self.f.iter().any(|f| f.iter().all(|c| d[c.id as usize].abs() <= weld)) {
            return Err("mirror would double a face on its plane, delete that face first".into());
        }
        let mut ids = Vec::with_capacity(d.len());
        for (i, dist) in d.into_iter().enumerate() {
            let j = i as Id;
            if dist.abs() <= weld {
                self.p[i] = sub(self.p[i], mul(n, dist));
                ids.push(j);
            } else {
                ids.push(self.fresh(sub(self.p[i], mul(n, dist * 2.)), &[(j, 1.)]));
            }
        }
        for i in 0..self.f.len() {
            let face = self.f[i]
                .iter()
                .rev()
                .map(|c| Corner {
                    id: ids[c.id as usize],
                    uv: c.uv,
                })
                .collect();
            self.f.push(face);
        }
        for (a, b) in self.sharp.clone() {
            self.sharp.insert(edge(ids[a as usize], ids[b as usize]));
        }
        Ok(())
    }

    fn solidify(&mut self, idx: &Index, thickness: f64, offset: f64, rim_crease: bool) -> Result<(), String> {
        if thickness <= 0. || !(-1.0..=1.).contains(&offset) {
            return Err("solidify needs positive thickness and an offset in [-1,1]".into());
        }
        let rims = idx
            .edges
            .values()
            .filter(|s| s.len() == 1)
            .map(|s| s[0])
            .collect::<Vec<_>>();
        budget(
            self.p.len() * 2,
            self.triangles() * 2 + 2 * rims.len(),
            self.weights.len(),
        )?;
        let ns = self.f.iter().map(|f| self.normal(f)).collect::<Vec<_>>();
        let n = self.p.len() as Id;
        for (i, star) in idx.around.iter().enumerate() {
            let normal = star.iter().map(|h| ns[h.face]).fold([0.; 3], add);
            if !star.is_empty() && length(normal) < 1e-16 {
                return Err(format!("solidify cannot offset a folded fan at {i}"));
            }
            let delta = mul(unit(normal), thickness * 0.5);
            let p = self.p[i];
            self.p[i] = add(p, mul(delta, 1. + offset));
            self.fresh(add(p, mul(delta, offset - 1.)), &[(i as Id, 1.)]);
        }
        for i in 0..self.f.len() {
            let inner = self.f[i]
                .iter()
                .rev()
                .map(|c| Corner { id: c.id + n, uv: c.uv })
                .collect();
            self.f.push(inner);
        }
        for (a, b) in self.sharp.clone() {
            self.sharp.insert(edge(a + n, b + n));
        }
        for h in rims {
            self.f.push(quad(h.b, h.a, h.a + n, h.b + n));
            if rim_crease {
                self.sharp.insert(edge(h.a, h.b));
                self.sharp.insert(edge(h.a + n, h.b + n));
            }
        }
        Ok(())
    }

    fn features(&self, idx: &Index, op: &Edit) -> Result<Vec<f64>, String> {
        let Edit::SelectFeatures {
            boundary,
            creases,
            min_angle,
            valence,
            from,
            radius,
            ..
        } = op
        else {
            unreachable!()
        };
        if !*boundary && !*creases && min_angle.is_none() && valence.is_none() && from.is_none() {
            return Err("selectFeatures needs boundary, creases, minAngle, valence or from".into());
        }
        if min_angle.is_some_and(|a| !(0.0..=180.).contains(&a)) || *radius < 0. || !radius.is_finite() {
            return Err("selectFeatures needs a nonnegative radius and minAngle in [0,180]".into());
        }
        let neighbors = idx.neighbors();
        let mut values = if let Some(name) = from {
            self.mask(Some(name))?
        } else {
            vec![0.; self.p.len()]
        };
        if let Some(n) = valence {
            for (i, adj) in neighbors.iter().enumerate() {
                if !adj.is_empty() && adj.len() == *n {
                    values[i] = 1.;
                }
            }
        }
        let ns = self.f.iter().map(|f| unit(self.normal(f))).collect::<Vec<_>>();
        let threshold = min_angle.map(|a| a.to_radians().cos());
        for (&(a, b), hs) in &idx.edges {
            if *boundary && hs.len() == 1
                || *creases && self.sharp.contains(&(a, b))
                || hs.len() == 2 && threshold.is_some_and(|t| dot(ns[hs[0].face], ns[hs[1].face]) <= t + 1e-12)
            {
                values[a as usize] = 1.;
                values[b as usize] = 1.;
            }
        }
        if *radius > 0. {
            // Multi-source shortest path along actual mesh edges. Finite,
            // nonnegative floats are ordered by their bit representation.
            let mut heap = std::collections::BinaryHeap::new();
            for (i, &w) in values.iter().enumerate() {
                if w > 0. {
                    heap.push((w.to_bits(), i));
                }
            }
            while let Some((bits, i)) = heap.pop() {
                let w = f64::from_bits(bits);
                if w < values[i] {
                    continue;
                }
                for &j in &neighbors[i] {
                    let candidate = w - length(sub(self.p[i], self.p[j])) / radius;
                    if candidate > values[j] {
                        values[j] = candidate;
                        heap.push((candidate.to_bits(), j));
                    }
                }
            }
        }
        Ok(values)
    }

    fn lattice(
        &mut self,
        idx: &Index,
        grid: [usize; 3],
        moves: &[([usize; 3], V3)],
        bounds: Option<[V3; 2]>,
        selection: Option<&str>,
    ) -> Result<(), String> {
        if grid.iter().any(|k| !(2..=12).contains(k))
            || moves.is_empty()
            || moves.len().saturating_mul(self.p.len()) > 32 * LIMIT
            || moves
                .iter()
                .any(|(ix, by)| (0..3).any(|a| ix[a] >= grid[a] || !by[a].is_finite()))
        {
            return Err("lattice needs dimensions 2–12, in-range [index,offset] pairs and at most 32 million point/control products".into());
        }
        let auto = bounds.is_none();
        let [lo, hi] = bounds.unwrap_or_else(|| {
            let mut lo = [f64::INFINITY; 3];
            let mut hi = [f64::NEG_INFINITY; 3];
            for (i, p) in self.p.iter().enumerate() {
                if idx.around[i].is_empty() {
                    continue;
                }
                for a in 0..3 {
                    lo[a] = lo[a].min(p[a]);
                    hi[a] = hi[a].max(p[a]);
                }
            }
            [lo, hi]
        });
        if !auto && (0..3).any(|i| !(hi[i] - lo[i]).is_finite() || hi[i] <= lo[i]) {
            return Err("lattice bounds must have positive extent on each axis".into());
        }
        let mask = self.mask(selection)?;
        for (p, weight) in self.p.iter_mut().zip(mask) {
            if weight == 0. {
                continue;
            }
            let mut basis = [[0.; 12]; 3];
            for a in 0..3 {
                let t = if hi[a] > lo[a] {
                    ((p[a] - lo[a]) / (hi[a] - lo[a])).clamp(0., 1.)
                } else {
                    0.5
                };
                let b = &mut basis[a];
                b[0] = 1.;
                for k in 1..grid[a] {
                    for j in (1..=k).rev() {
                        b[j] = (1. - t) * b[j] + t * b[j - 1];
                    }
                    b[0] *= 1. - t;
                }
            }
            for &([i, j, k], offset) in moves {
                *p = add(*p, mul(offset, basis[0][i] * basis[1][j] * basis[2][k] * weight));
            }
        }
        Ok(())
    }
}
