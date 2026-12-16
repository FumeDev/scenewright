//! Cloth constraint projection for the embedded scripting host.
//! JS keeps the art-directed controls, integration, adaptive sampling,
//! cache and report. This is the high-frequency part of cloth.ts, kept
//! in the same iteration order as its portable fallback.
use anyhow::{ensure, Result};
use rquickjs::{Ctx, Exception, Function, Object};
use serde::Deserialize;
use std::cell::RefCell;

type V = [f64; 3];
type Face = [usize; 3];
fn sub(a: V, b: V) -> V {
    [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}
fn dot(a: V, b: V) -> f64 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}
fn cross(a: V, b: V) -> V {
    [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    ]
}
fn length(a: V) -> f64 {
    dot(a, a).sqrt()
}
fn read(p: &[f64]) -> V {
    [p[0], p[1], p[2]]
}
fn clamp(f: f64) -> f64 {
    f.clamp(0., 1.)
}

#[derive(Deserialize, Copy, Clone)]
struct Edge {
    a: usize,
    b: usize,
    length: f64,
    stiffness: f64,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Weave {
    width: usize,
    height: usize,
    skin: f64,
    floor: Option<f64>,
    iterations: usize,
    folds: bool,
    faces: Vec<Face>,
    warp: Vec<Edge>,
    bias: Vec<Edge>,
    flex: Vec<Edge>,
    strands: Vec<Vec<f64>>,
}
impl Weave {
    fn validate(&self) -> Result<usize> {
        let n = self
            .height
            .checked_add(1)
            .and_then(|r| r.checked_mul(self.width))
            .unwrap_or(0);
        ensure!(
            self.width >= 2 && self.height > 0 && (4..=1_000_000).contains(&n),
            "invalid cloth resolution"
        );
        ensure!(
            self.skin > 0.
                && self.skin.is_finite()
                && self.floor.is_none_or(f64::is_finite)
                && (1..=1024).contains(&self.iterations),
            "invalid cloth projection options"
        );
        ensure!(
            self.faces.len() <= 2 * n && self.faces.iter().flatten().all(|&i| i < n),
            "invalid cloth faces"
        );
        for edges in [&self.warp, &self.bias, &self.flex] {
            ensure!(
                edges.len() <= 2 * n
                    && edges.iter().all(|e| e.a < n
                        && e.b < n
                        && e.a != e.b
                        && (0.0..=1.).contains(&e.stiffness)
                        && e.length.is_finite()
                        && e.length > 0.),
                "invalid cloth edges"
            );
        }
        ensure!(
            self.strands.len() == self.width
                && self
                    .strands
                    .iter()
                    .all(|s| s.len() == self.height && s.iter().all(|&l| l.is_finite() && l > 0.)),
            "invalid strand lengths"
        );
        Ok(n)
    }
}

#[derive(Clone, Copy, Default)]
struct Bounds {
    lo: V,
    hi: V,
}
impl Bounds {
    fn new(a: V, b: V, c: V, r: f64) -> Self {
        Self {
            lo: std::array::from_fn(|k| a[k].min(b[k]).min(c[k]) - r),
            hi: std::array::from_fn(|k| a[k].max(b[k]).max(c[k]) + r),
        }
    }
    fn overlaps(self, b: Self) -> bool {
        (0..3).all(|k| self.lo[k] <= b.hi[k] && self.hi[k] >= b.lo[k])
    }
}
#[derive(Clone, Copy)]
struct Guard {
    a: V,
    b: V,
    old_a: V,
    old_b: V,
    r: f64,
    bounds: Bounds,
}
#[derive(Clone, Copy, Default)]
struct Touch {
    body: i32,
    s: f64,
    n: V,
}
#[derive(Default, Copy, Clone)]
struct Closest {
    square: f64,
    s: f64,
    l: f64,
    m: f64,
}
impl Closest {
    #[inline]
    fn record(&mut self, square: f64, s: f64, l: f64, m: f64) {
        if square < self.square {
            *self = Self { square, s, l, m };
        }
    }
}
// For a capsule we need the parameter on the axis and barycentrics on
// the triangle as well as distance. A strict piercing has distance zero.
fn closest(a: V, b: V, c: V, d: V, e: V) -> Closest {
    let u = sub(d, c);
    let v = sub(e, c);
    let axis = sub(b, a);
    let ab = dot(axis, axis);
    let n = cross(u, v);
    let nn = dot(n, n);
    let mut q = Closest {
        square: f64::INFINITY,
        ..Default::default()
    };
    if nn > 1e-26 {
        let da = dot(n, sub(a, c));
        let db = dot(n, sub(b, c));
        let mut interior = |p: V, h: f64, height: f64| {
            let w = sub(p, c);
            let l = dot(n, cross(w, v)) / nn;
            let m = dot(n, cross(u, w)) / nn;
            if l >= 0. && m >= 0. && l + m <= 1. {
                q.record(height * height / nn, h, l, m);
            }
        };
        interior(a, 0., da);
        if ab > 0. {
            interior(b, 1., db);
        }
        if da * db < 0. {
            let h = da / (da - db);
            interior(std::array::from_fn(|k| a[k] + axis[k] * h), h, 0.);
        }
    }
    let tri = [c, d, e, c];
    for k in 0..3 {
        let edge = sub(tri[k + 1], tri[k]);
        let w = sub(a, tri[k]);
        let b = dot(axis, edge);
        let c = dot(edge, edge);
        let d = dot(axis, w);
        let e = dot(edge, w);
        let det = ab * c - b * b;
        let mut h = if det > 1e-14 * ab * c {
            clamp((b * e - c * d) / det)
        } else {
            0.
        };
        let t = if c > 0. { clamp((b * h + e) / c) } else { 0. };
        h = if ab > 0. { clamp((b * t - d) / ab) } else { 0. };
        let delta = std::array::from_fn(|i| w[i] + h * axis[i] - t * edge[i]);
        q.record(dot(delta, delta), h, [t, 1. - t, 0.][k], [0., t, 1. - t][k]);
    }
    q
}

fn relax(p: &mut [V], mass: &[f64], edges: &[Edge], reverse: bool) {
    for k in 0..edges.len() {
        let Edge {
            a,
            b,
            length: target,
            stiffness,
        } = edges[if reverse { edges.len() - k - 1 } else { k }];
        let sum = mass[a] + mass[b];
        if sum == 0. {
            continue;
        }
        let delta = sub(p[b], p[a]);
        let d = length(delta);
        if d < 1e-12 {
            continue;
        }
        let q = stiffness * (1. - target / d) / sum;
        for i in 0..3 {
            p[a][i] += delta[i] * (q * mass[a]);
            p[b][i] -= delta[i] * (q * mass[b]);
        }
    }
}
#[derive(Default, Clone, Copy)]
struct Row {
    axis: V,
    diag: f64,
    off: f64,
    lambda: f64,
}
fn tension(w: &Weave, p: &mut [V], mass: &[f64], rows: &mut [Row]) {
    let y = w.height;
    for i in 0..w.width {
        for j in 0..y {
            let id = j * w.width + i;
            let v = sub(p[id + w.width], p[id]);
            let d = length(v).max(1e-10);
            let mut row = Row {
                axis: v.map(|x| x / d),
                diag: mass[id] + mass[id + w.width] + 1e-5,
                off: 0.,
                lambda: w.strands[i][j] - d,
            };
            if j > 0 {
                let prev = rows[j - 1];
                row.off = -mass[id] * dot(row.axis, prev.axis);
                let m = row.off / prev.diag;
                row.diag -= m * row.off;
                row.lambda -= m * prev.lambda;
            }
            rows[j] = row;
        }
        for j in (0..y).rev() {
            rows[j].lambda = (rows[j].lambda - rows[j + 1].off * rows[j + 1].lambda) / rows[j].diag;
        }
        for j in 0..=y {
            let id = j * w.width + i;
            let a = if j > 0 { rows[j - 1] } else { Row::default() };
            let b = rows[j];
            let v = std::array::from_fn(|k| a.lambda * a.axis[k] - b.lambda * b.axis[k]);
            let f = mass[id].min(0.2 * w.strands[i][j.min(y - 1)] / length(v));
            for k in 0..3 {
                p[id][k] += v[k] * f;
            }
        }
    }
}

#[derive(Default)]
struct ErrorPeaks {
    body: f64,
    cloth: f64,
    // Face, body or -1 for self, edge identifiers. -2 means a floor witness.
    witness: [i32; 4],
}
struct Solver {
    weave: Weave,
    p: Vec<V>,
    previous: Vec<V>,
    mass: Vec<f64>,
    touch: Vec<Touch>,
    guards: Vec<Guard>,
    bins: Vec<Bounds>,
    order: Vec<usize>,
    rows: Vec<Row>,
    peak: ErrorPeaks,
}
impl Solver {
    fn new(w: Weave) -> Result<Self> {
        let n = w.validate()?;
        let count = w.faces.len();
        Ok(Self {
            p: vec![[0.; 3]; n],
            previous: vec![[0.; 3]; n],
            mass: vec![0.; n],
            touch: vec![Touch::default(); n],
            guards: vec![],
            bins: vec![Bounds::default(); count],
            order: (0..count).collect(),
            rows: vec![Row::default(); w.height + 1],
            weave: w,
            peak: ErrorPeaks::default(),
        })
    }
    fn hit(&mut self, face: usize, body: Option<usize>, i: usize, j: usize, apply: bool) {
        let [a, b, c] = self.weave.faces[face];
        let (x, z, old_x, old_z, radius) = match body {
            Some(g) => {
                let q = self.guards[g];
                (q.a, q.b, q.old_a, q.old_b, self.weave.skin + q.r)
            }
            None => (
                self.p[i],
                self.p[j],
                self.previous[i],
                self.previous[j],
                2. * self.weave.skin,
            ),
        };
        let p = &mut self.p;
        let Closest { square, s, l, m } = closest(x, z, p[a], p[b], p[c]);
        let distance = square.sqrt();
        if distance >= radius {
            return;
        }
        let gap = radius - distance;
        let weights = [1. - l - m, l, m, s - 1., -s];
        let ids = [a, b, c, i, j];
        if gap > self.peak.body.max(self.peak.cloth) {
            self.peak.witness = [
                face as i32,
                body.map_or(-1, |b| b as i32),
                i as i32,
                j as i32,
            ];
        }
        let peak = if body.is_some() {
            &mut self.peak.body
        } else {
            &mut self.peak.cloth
        };
        *peak = gap.max(*peak);
        if !apply {
            return;
        }
        let len = if body.is_some() { 3 } else { 5 };
        let sum: f64 = (0..len)
            .map(|k| self.mass[ids[k]] * weights[k] * weights[k])
            .sum();
        if sum < 1e-10 {
            return;
        }
        let diff = |p: &[V], x: V, z: V| -> V {
            std::array::from_fn(|k| {
                p[a][k] * weights[0] + p[b][k] * l + p[c][k] * m - (1. - s) * x[k] - s * z[k]
            })
        };
        let rel = diff(p, x, z);
        let before = diff(&self.previous, old_x, old_z);
        let mut axis = if distance < 1e-9 || dot(rel, before) < 0. {
            before
        } else {
            rel
        };
        if length(axis) < 1e-10 {
            axis = cross(sub(p[b], p[a]), sub(p[c], p[a]));
        }
        let size = length(axis);
        if size < 1e-12 {
            return;
        }
        let scale = ((radius - dot(axis, rel) / size) / sum).min(radius * 2.) / size;
        for k in 0..len {
            let id = ids[k];
            let amount = self.mass[id] * scale * weights[k];
            for m in 0..3 {
                p[id][m] += amount * axis[m];
            }
            if let Some(g) = body.filter(|_| weights[k] > 0.01) {
                self.touch[id] = Touch {
                    body: g as i32 + 1,
                    s,
                    n: axis.map(|v| v / size),
                };
            }
        }
    }
    fn contacts(&mut self, apply: bool, folds: bool) {
        self.peak = ErrorPeaks::default();
        let skin = self.weave.skin;
        if let Some(floor) = self.weave.floor {
            for (i, p) in self.p.iter_mut().enumerate() {
                let gap = floor + skin - p[1];
                if gap > self.peak.body {
                    self.peak.body = gap;
                    self.peak.witness = [i as i32, -2, 0, 0];
                }
                if apply && gap > 0. && self.mass[i] > 0. {
                    p[1] += gap;
                    self.touch[i] = Touch {
                        body: -1,
                        s: 0.,
                        n: [0., 1., 0.],
                    };
                }
            }
        }
        if !folds && self.guards.is_empty() {
            return;
        }
        for i in 0..self.weave.faces.len() {
            let [a, b, c] = self.weave.faces[i];
            let bounds = Bounds::new(self.p[a], self.p[b], self.p[c], skin);
            self.bins[i] = bounds;
            for g in 0..self.guards.len() {
                if bounds.overlaps(self.guards[g].bounds) {
                    self.hit(i, Some(g), 0, 0, apply);
                }
            }
        }
        if !folds {
            return;
        }
        // Stable and adaptive, preserving the previous sweep order for ties.
        self.order
            .sort_by(|&a, &b| self.bins[a].lo[1].total_cmp(&self.bins[b].lo[1]));
        for k in 0..self.order.len() {
            let ia = self.order[k];
            let bounds = self.bins[ia];
            let aa = self.weave.faces[ia];
            for j in k + 1..self.order.len() {
                let ib = self.order[j];
                let q = self.bins[ib];
                if q.lo[1] > bounds.hi[1] {
                    break;
                }
                if !bounds.overlaps(q) {
                    continue;
                }
                let bb = self.weave.faces[ib];
                if bb.iter().any(|u| aa.contains(u)) {
                    continue;
                }
                let [a, b, c] = aa.map(|id| self.p[id]);
                let [d, e, f] = bb.map(|id| self.p[id]);
                let axis = std::array::from_fn(|i| d[i] + e[i] + f[i] - a[i] - b[i] - c[i]);
                let low = dot(axis, d).min(dot(axis, e)).min(dot(axis, f));
                let high = dot(axis, a).max(dot(axis, b)).max(dot(axis, c));
                if low > high && (low - high) * (low - high) > 4. * skin * skin * dot(axis, axis) {
                    continue;
                }
                for r in 0..3 {
                    self.hit(ia, None, bb[r], bb[(r + 1) % 3], apply);
                    self.hit(ib, None, aa[r], aa[(r + 1) % 3], apply);
                }
            }
        }
    }

    // A packed step carries XYZ, previous XYZ and inverse mass per node,
    // followed by current/previous capsule endpoints and current radii.
    // No JS values or raw pointers are held between calls.
    fn project(&mut self, input: &[f64]) -> Result<Vec<f64>> {
        let n = self.p.len();
        let offset = n * 7;
        ensure!(
            input.len() >= offset
                && (input.len() - offset).is_multiple_of(13)
                && input.iter().all(|v| v.is_finite()),
            "invalid cloth step. Check moving guides and obstacles"
        );
        for (i, v) in input[..offset].chunks_exact(7).enumerate() {
            self.p[i] = read(v);
            self.previous[i] = read(&v[3..]);
            self.mass[i] = v[6];
            ensure!((0.0..=1.0).contains(&v[6]), "invalid inverse mass");
        }
        self.touch.fill(Touch::default());
        self.guards.clear();
        for g in input[offset..].chunks_exact(13) {
            let a = read(g);
            let b = read(&g[3..]);
            let r = g[12];
            ensure!(r > 0., "expected positive guard radius");
            self.guards.push(Guard {
                a,
                b,
                old_a: read(&g[6..]),
                old_b: read(&g[9..]),
                r,
                bounds: Bounds::new(a, b, b, r),
            });
        }
        let iterations = self.weave.iterations;
        for pass in 0..iterations {
            for edges in [&self.weave.flex, &self.weave.bias, &self.weave.warp] {
                relax(&mut self.p, &self.mass, edges, pass % 2 != 0);
            }
            if pass == 0 || pass + 1 == iterations {
                tension(&self.weave, &mut self.p, &self.mass, &mut self.rows);
            }
            self.contacts(
                true,
                self.weave.folds && (pass % 3 == 2 || pass + 1 == iterations),
            );
        }
        self.contacts(false, self.weave.folds);
        let mut strain = 0.;
        let mut edge = -1.;
        for (i, e) in self.weave.warp.iter().enumerate() {
            let err = (length(sub(self.p[e.a], self.p[e.b])) / e.length - 1.).abs();
            ensure!(err.is_finite(), "unstable cloth. Increase substeps");
            if err > strain {
                strain = err;
                edge = i as f64;
            }
        }
        let mut out = Vec::with_capacity(8 + 3 * n);
        out.extend([self.peak.body, self.peak.cloth, strain, edge]);
        out.extend(self.peak.witness.map(f64::from));
        out.extend(self.p.iter().flatten().copied());
        for (i, touch) in self.touch.iter().enumerate() {
            if touch.body != 0 {
                out.extend([i as f64, f64::from(touch.body), touch.s]);
                out.extend(touch.n);
            }
        }
        ensure!(
            out.iter().all(|v| v.is_finite()),
            "unstable cloth projection"
        );
        Ok(out)
    }
}
fn projector<'js>(ctx: Ctx<'js>, text: String) -> rquickjs::Result<Function<'js>> {
    let create = || -> Result<Solver> { Solver::new(serde_json::from_str(&text)?) };
    let solver = RefCell::new(
        create().map_err(|e| Exception::throw_message(&ctx, &format!("cloth: {e:#}")))?,
    );
    Function::new(ctx, move |ctx: Ctx<'_>, samples: Vec<f64>| {
        solver
            .borrow_mut()
            .project(&samples)
            .map_err(|e| Exception::throw_message(&ctx, &format!("cloth: {e:#}")))
    })
}
pub(crate) fn install<'js>(ctx: &Ctx<'js>, host: &Object<'js>) -> rquickjs::Result<()> {
    host.set("clothProjector", Function::new(ctx.clone(), projector)?)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn axis_and_face_weights() {
        let hit = closest(
            [0.25, 0.25, 1.],
            [0.25, 0.25, -1.],
            [0.; 3],
            [1., 0., 0.],
            [0., 1., 0.],
        );
        assert_eq!([hit.square, hit.s, hit.l, hit.m], [0., 0.5, 0.25, 0.25]);
        let hit = closest(
            [0.75, -1., 0.],
            [0.75, -1., 0.],
            [0.; 3],
            [1., 0., 0.],
            [0., 1., 0.],
        );
        assert_eq!([hit.square, hit.l, hit.m], [1., 0.75, 0.]);
    }
    #[test]
    fn projection_reports_even_an_unmovable_contact() {
        let tri = Weave {
            width: 2,
            height: 1,
            skin: 0.01,
            floor: Some(0.),
            iterations: 1,
            folds: true,
            faces: vec![[0, 1, 3], [0, 3, 2]],
            warp: vec![],
            bias: vec![],
            flex: vec![],
            strands: vec![vec![1.], vec![1.]],
        };
        let mut s = Solver::new(tri).unwrap();
        assert!(s.project(&[]).is_err());
        let p: Vec<_> = [[0., 0., 0.], [1., 0., 0.], [0., 1., 0.], [1., 1., 0.]]
            .into_iter()
            .flat_map(|v| [v[0], v[1], v[2], v[0], v[1], v[2], 0.])
            .collect();
        let out = s.project(&p).unwrap();
        assert_eq!(out[0], 0.01);
        assert_eq!(out[5], -2.);
        assert_eq!(out[9], 0.);
        let mut free = p;
        free[6] = 1.;
        let moved = s.project(&free).unwrap();
        assert_eq!(moved[9], 0.01);
        assert_eq!(moved[5], -2.);
        assert_eq!(moved[4], 1.);
    }
}
