//! XPBD scalar constraints with a multiplier accumulated during a substep.
//! Gradients are evaluated on the current, corrected configuration.
use super::*;
use std::collections::BTreeMap;

fn solve<const N: usize>(x: &mut [V3], w: &[f64], ids: [usize; N], g: [V3; N], c: f64, alpha: f64, lambda: &mut f64) {
    let mut inverse = alpha;
    for (&i, &d) in ids.iter().zip(&g) {
        inverse += w[i] * dot(d, d);
    }
    if inverse < 1e-18 {
        return;
    }
    let change = (-c - alpha * (*lambda)) / inverse;
    *lambda += change;
    for (&i, &d) in ids.iter().zip(&g) {
        x[i] = add(x[i], mul(d, w[i] * change));
    }
}

/// Signed dihedral and analytic gradient. Triangles (i,j,k) and (j,i,l)
/// share an edge. The sign remains continuous as a flat panel folds.
fn hinge(x: &[V3], [i, j, k, l]: [usize; 4]) -> Option<(f64, [V3; 4])> {
    let edge = sub(x[j], x[i]);
    let (u, v) = (sub(x[k], x[i]), sub(x[l], x[i]));
    let (a, b) = (cross(edge, u), cross(v, edge));
    let (ee, aa, bb) = (dot(edge, edge), dot(a, a), dot(b, b));
    if ee < 1e-16 || aa < 1e-22 || bb < 1e-22 {
        return None;
    }
    let s = ee.sqrt();
    let theta = (dot(edge, cross(a, b)) / s).atan2(dot(a, b));
    let gk = mul(a, -s / aa);
    let gl = mul(b, -s / bb);
    let gj = mul(add(mul(gk, dot(u, edge)), mul(gl, dot(v, edge))), -1. / ee);
    let gi = mul(add(add(gj, gk), gl), -1.);
    Some((theta, [gi, gj, gk, gl]))
}

fn volume(x: &[V3], triangles: &[[usize; 3]]) -> f64 {
    let origin = x[0];
    triangles.iter().map(|&[i, j, k]| dot(sub(x[i], origin), cross(sub(x[j], origin), sub(x[k], origin)))).sum::<f64>()
        / 6.
}

pub(super) struct Topology {
    pub(super) map: Vec<u32>,
    pub(super) points: Vec<V3>,
    pub(super) triangles: Vec<[usize; 3]>,
    pub(super) masses: Vec<f64>,
    pub(super) edges: Vec<([usize; 2], f64, f64)>,
    pub(super) adjacent: std::collections::HashSet<(usize, usize)>,
    pub(super) hinges: Vec<([usize; 4], f64, f64)>,
    area: Vec<(f64, f64)>,
    pub(super) rest_volume: f64,
    gradient: Vec<V3>,
    volume_lambda: f64,
}

impl Topology {
    pub(super) fn make(path: &str, c: &Cloth, mesh: &mesh::Built, world: &Affine) -> Result<Self> {
        // Weld exact coincidences from UV seams and flat-shaded faces while
        // preserving the renderer's independent vertex normals and UVs.
        let mut lookup = std::collections::HashMap::new();
        let mut points = vec![];
        let mut map = vec![];
        for p in mesh.vertices.chunks_exact(8) {
            let key = [p[0], p[1], p[2]].map(|v| if v == 0. { 0 } else { v.to_bits() });
            let id = lookup.entry(key).or_insert_with(|| {
                points.push(world.apply([p[0] as f64, p[1] as f64, p[2] as f64]));
                (points.len() - 1) as u32
            });
            map.push(*id);
        }
        if points.len() > 65_536 || mesh.indices.len() > 1_200_000 {
            return err(format!("{path}.cloth: use a surface of at most 65536 distinct points and 400000 triangles"));
        }
        let mut masses = vec![0.; points.len()];
        let mut edge_map = BTreeMap::<(usize, usize), Vec<(usize, usize, usize)>>::new();
        let mut triangles = vec![];
        let mut area = vec![];
        for t in mesh.indices.chunks_exact(3) {
            let [i, j, k] = [t[0], t[1], t[2]].map(|i| map[i as usize] as usize);
            let surface = 0.5 * len(cross(sub(points[j], points[i]), sub(points[k], points[i])));
            if surface < 1e-12 {
                continue;
            }
            for (a, b, o) in [(i, j, k), (j, k, i), (k, i, j)] {
                masses[a] += surface * c.density.unwrap_or(0.25) / 3.;
                edge_map.entry((a.min(b), a.max(b))).or_default().push((a, b, o));
            }
            triangles.push([i, j, k]);
            area.push((surface, 0.));
        }
        if triangles.is_empty() || masses.contains(&0.) {
            return err(format!("{path}.cloth requires a surface with no isolated points"));
        }
        let mut edges = vec![];
        let mut adjacent = std::collections::HashSet::new();
        let mut hinges = vec![];
        let solid = c.volume_compliance.is_some() || c.pressure.is_some();
        for ((i, j), sides) in edge_map {
            if sides.len() > 2 {
                return err(format!("{path}.cloth: edge {i}–{j} belongs to more than two triangles"));
            }
            if solid && (sides.len() != 2 || sides[0].0 != sides[1].1) {
                return err(format!("{path}.cloth: pressure and volume require a closed consistently wound surface"));
            }
            edges.push(([i, j], len(sub(points[j], points[i])), 0.));
            adjacent.insert((i, j));
            if sides.len() == 2 {
                let ids = [i, j, sides[0].2, sides[1].2];
                if let Some((angle, _)) = hinge(&points, ids) {
                    hinges.push((ids, angle, 0.));
                }
            }
        }
        let rest_volume = volume(&points, &triangles);
        if solid && rest_volume.abs() < 1e-12 {
            return err(format!("{path}.cloth: volume is zero"));
        }
        let gradient = vec![[0.; 3]; points.len()];
        Ok(Self {
            map,
            points,
            triangles,
            masses,
            edges,
            adjacent,
            hinges,
            area,
            rest_volume,
            gradient,
            volume_lambda: 0.,
        })
    }

    pub(super) fn reset(&mut self) {
        for e in &mut self.edges {
            e.2 = 0.;
        }
        for h in &mut self.hinges {
            h.2 = 0.;
        }
        for a in &mut self.area {
            a.1 = 0.;
        }
        self.volume_lambda = 0.;
    }

    pub(super) fn project(&mut self, c: &Cloth, x: &mut [V3], w: &[f64], h: f64) {
        let scale = 1. / (h * h);
        let alpha = c.stretch_compliance.unwrap_or(1e-7) * scale;
        for (ids, rest, lambda) in &mut self.edges {
            let v = sub(x[ids[0]], x[ids[1]]);
            let length = len(v);
            if length < 1e-12 {
                continue;
            }
            let n = mul(v, 1. / length);
            solve(x, w, *ids, [n, mul(n, -1.)], length - *rest, alpha, lambda);
        }
        if let Some(compliance) = c.area_compliance {
            for (&ids, (rest, lambda)) in self.triangles.iter().zip(&mut self.area) {
                let [a, b, d] = ids.map(|k| x[k]);
                let v = cross(sub(b, a), sub(d, a));
                let magnitude = len(v);
                if magnitude < 1e-12 {
                    continue;
                }
                let n = mul(v, 0.5 / magnitude);
                let g = [cross(sub(b, d), n), cross(sub(d, a), n), cross(sub(a, b), n)];
                solve(x, w, ids, g, magnitude * 0.5 - *rest, compliance * scale, lambda);
            }
        }
        let alpha = c.bend_compliance.unwrap_or(500.) * scale;
        for (ids, rest, lambda) in &mut self.hinges {
            if let Some((angle, g)) = hinge(x, *ids) {
                use std::f64::consts::{PI, TAU};
                let delta = (angle - *rest + PI).rem_euclid(TAU) - PI;
                solve(x, w, *ids, g, delta, alpha, lambda);
            }
        }
        if let Some(compliance) = c.volume_compliance {
            self.gradient.fill([0.; 3]);
            for &ids in &self.triangles {
                let [a, b, d] = ids.map(|k| x[k]);
                let normal = mul(cross(sub(b, a), sub(d, a)), 1. / 6.);
                for k in ids {
                    self.gradient[k] = add(self.gradient[k], normal);
                }
            }
            let error = volume(x, &self.triangles) - self.rest_volume;
            let alpha = compliance * scale;
            let inv = alpha + self.gradient.iter().zip(w).map(|(&g, m)| m * dot(g, g)).sum::<f64>();
            if inv > 1e-18 {
                let change = (-error - alpha * self.volume_lambda) / inv;
                self.volume_lambda += change;
                for i in 0..x.len() {
                    x[i] = add(x[i], mul(self.gradient[i], w[i] * change));
                }
            }
        }
    }

    pub(super) fn facts(&self, x: &[V3], stats: &mut ClothFact) {
        for &([i, j], rest, _) in &self.edges {
            stats.peak_strain = stats.peak_strain.max((len(sub(x[i], x[j])) / rest - 1.).abs());
        }
        if stats.start_volume.is_some() {
            stats.end_volume = Some(volume(x, &self.triangles).abs());
        }
    }
}

#[test]
fn hinge_gradient_matches_finite_differences() {
    let ids = [0, 1, 2, 3];
    let x = [[0.2, -0.3, 0.1], [0.7, 0.2, 0.3], [0.1, 1., 0.2], [-0.4, -1., 0.2]];
    let g = hinge(&x, ids).unwrap().1;
    for i in ids {
        for k in 0..3 {
            let mut y = x;
            y[i][k] += 1e-6;
            let plus = hinge(&y, ids).unwrap().0;
            y[i][k] -= 2e-6;
            let minus = hinge(&y, ids).unwrap().0;
            assert!(((plus - minus) / 2e-6 - g[i][k]).abs() < 1e-6);
        }
    }
}
