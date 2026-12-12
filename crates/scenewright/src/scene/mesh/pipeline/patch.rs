//! Rational tensor-product B-splines with analytic tangents. The clamped
//! single-span case is a Bézier patch. Continuations enforce C0–C3 at the
//! control net, independent of render tessellation.
use super::*;
use serde_json::{json, Value};

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Patch {
    pub control: Vec<Vec<V3>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub weights: Option<Vec<Vec<f64>>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub degree: Option<[usize; 2]>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub knots_u: Option<Vec<f64>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub knots_v: Option<Vec<f64>>,
    #[serde(default = "grid_size")]
    pub steps: [usize; 2],
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub chord_error: Option<f64>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub continue_u: Vec<Continuation>,
    #[serde(default)]
    pub flip: bool,
}
fn grid_size() -> [usize; 2] {
    [24, 24]
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Continuation {
    pub continuity: usize,
    pub control: Vec<Vec<V3>>,
}

const MAX_DEGREE: usize = 8;
type Coefficients = [f64; MAX_DEGREE + 1];
struct Basis {
    start: usize,
    value: Coefficients,
    slope: Coefficients,
}
struct Axis {
    degree: usize,
    n: usize,
    knots: Vec<f64>,
}

impl Axis {
    fn new(n: usize, degree: usize, knots: Option<&Vec<f64>>) -> Result<Self, String> {
        if !(1..=MAX_DEGREE).contains(&degree) || degree >= n {
            return Err("patch degree must be 1–8 and smaller than the corresponding number of controls".into());
        }
        let knots = if let Some(k) = knots {
            if k.len() != n + degree + 1
                || k.iter().any(|x| !x.is_finite())
                || k.windows(2).any(|s| s[1] < s[0])
                || k[degree] >= k[n]
                || k[0] != k[degree]
                || k[n] != k[n + degree]
                || (1..n).any(|i| k[i] >= k[i + degree])
            {
                return Err("patch knots need n+degree+1 nondecreasing values, clamped endpoints, internal multiplicity at most degree".into());
            }
            k.iter().map(|x| (x - k[degree]) / (k[n] - k[degree])).collect()
        } else {
            (0..n + degree + 1)
                .map(|j| j.saturating_sub(degree).min(n - degree) as f64 / (n - degree) as f64)
                .collect()
        };
        Ok(Self { degree, n, knots })
    }
    fn grid(&self, steps: usize) -> Vec<f64> {
        let mut u = (0..=steps).map(|k| k as f64 / steps as f64).collect::<Vec<_>>();
        u.extend_from_slice(&self.knots[self.degree + 1..self.n]);
        u.sort_by(f64::total_cmp);
        u.dedup_by(|a, b| (*a - *b).abs() < 1e-13);
        u
    }
    /// Cox–de Boor recurrence on the nonzero basis functions of one span.
    /// At a multiple knot, select the span of the incident cell, so a C0
    /// join can have two shading normals but one point.
    fn basis(&self, t: f64, left: bool) -> Basis {
        let p = self.degree;
        let k = self
            .knots
            .partition_point(|&x| if left { x < t } else { x <= t })
            .saturating_sub(1)
            .clamp(p, self.n - 1);
        let start = k - p;
        let mut value = [0.; MAX_DEGREE + 1];
        let mut slope = [0.; MAX_DEGREE + 1];
        value[p] = 1.;
        for d in 1..=p {
            for j in p - d..=p {
                let i = start + j;
                let l = self.knots[i + d] - self.knots[i];
                let r = self.knots[i + d + 1] - self.knots[i + 1];
                let a = if l > 0. { value[j] / l } else { 0. };
                let b = if j < p && r > 0. { value[j + 1] / r } else { 0. };
                value[j] = (t - self.knots[i]) * a + (self.knots[i + d + 1] - t) * b;
                if d == p {
                    slope[j] = p as f64 * (a - b)
                }
            }
        }
        Basis { start, value, slope }
    }
}

struct Net {
    points: Vec<Vec<V3>>,
    weights: Option<Vec<Vec<f64>>>,
    u: Axis,
    v: Axis,
    spans: usize,
    seams: Vec<Value>,
}

fn difference(v: &[V3]) -> V3 {
    let mut a = v.to_vec();
    for n in (1..a.len()).rev() {
        for j in 0..n {
            a[j] = sub(a[j + 1], a[j])
        }
    }
    a[0]
}

impl Patch {
    fn net(&self) -> Result<Net, String> {
        let nv = self.control.len();
        let nu = self.control.first().map_or(0, Vec::len);
        if !(2..=512).contains(&nv)
            || !(2..=512).contains(&nu)
            || self.control.iter().any(|row| row.len() != nu)
            || self.control.iter().flatten().flatten().any(|v| !v.is_finite())
        {
            return Err("patch control needs a rectangular 2–512 by 2–512 grid of finite [x,y,z] points".into());
        }
        if self.steps.iter().any(|v| !(1..=4096).contains(v))
            || self.chord_error.is_some_and(|e| !e.is_finite() || e <= 0.)
        {
            return Err("patch steps must be 1–4096 and chordError must be positive".into());
        }
        if let Some(w) = &self.weights {
            if w.len() != nv
                || w.iter().any(|r| r.len() != nu)
                || w.iter().flatten().any(|w| !w.is_finite() || *w <= 0.)
            {
                return Err("patch weights need one finite positive number per control point".into());
            }
        }
        let [du, dv] = self.degree.unwrap_or([(nu - 1).min(3), (nv - 1).min(3)]);
        let v = Axis::new(nv, dv, self.knots_v.as_ref())?;
        if self.continue_u.is_empty() {
            return Ok(Net {
                points: self.control.clone(),
                weights: self.weights.clone(),
                u: Axis::new(nu, du, self.knots_u.as_ref())?,
                v,
                spans: 1,
                seams: vec![],
            });
        }
        if du > MAX_DEGREE
            || du + 1 != nu
            || self.knots_u.is_some()
            || self.weights.is_some()
            || self.continue_u.len() > 63
        {
            return Err(
                "continueU requires a non-rational single Bézier span in U and at most 63 continuations".into(),
            );
        }
        let mut points = self.control.clone();
        let mut seams = vec![];
        for (j, p) in self.continue_u.iter().enumerate() {
            let k = p.continuity;
            if k > 3 || k >= du || p.control.len() != nv || p.control.iter().any(|r| r.len() != du - k) {
                return Err(format!("continueU[{j}] needs continuity 0–3 below the U degree and one row of (degreeU - continuity) free points per V row"));
            }
            let mut error = vec![0.0f64; k + 1];
            for (row, free) in points.iter_mut().zip(&p.control) {
                let start = row.len() - 1;
                let mut fac = 1.;
                for i in 1..=k {
                    // Match the ith one-sided derivative. Its final coefficient
                    // is one in the finite difference polynomial.
                    let target = difference(&row[start - i..=start]);
                    row.push([0.; 3]);
                    let delta = sub(target, difference(&row[start..]));
                    row[start + i] = delta;
                    fac *= (du + 1 - i) as f64;
                    error[i] = error[i].max(fac * length(sub(target, difference(&row[start..]))));
                }
                row.extend(free);
            }
            seams.push(json!({"atSpan":j+1,"continuity":k,"maxDerivativeResiduals":error}));
        }
        let spans = self.continue_u.len() + 1;
        let n = spans * du + 1;
        let knots = (0..n + du + 1)
            .map(|j| (j.saturating_sub(1) / du).min(spans))
            .map(|i| i as f64 / spans as f64)
            .collect::<Vec<_>>();
        Ok(Net {
            points,
            weights: None,
            u: Axis::new(n, du, Some(&knots))?,
            v,
            spans,
            seams,
        })
    }

    pub fn continuity(&self) -> Result<Value, String> {
        let net = self.net()?;
        Ok(json!({"degree":[net.u.degree,net.v.degree],"rational":self.weights.is_some(),"seams":net.seams}))
    }
    pub(super) fn compile(&self) -> Result<Data, String> {
        let net = self.net()?;
        let mut grid = [self.steps[0] * net.spans, self.steps[1]];
        loop {
            let u = net.u.grid(grid[0]);
            let v = net.v.grid(grid[1]);
            if (u.len() - 1) * (v.len() - 1) > LIMIT / 2 {
                return Err("patch exceeds one million triangles, relax chordError or lower steps".into());
            }
            let mut d = Data::default();
            let bx = u.iter().map(|&x| net.u.basis(x, false)).collect::<Vec<_>>();
            let by = v.iter().map(|&y| net.v.basis(y, false)).collect::<Vec<_>>();
            let left = u.iter().map(|&x| net.u.basis(x, true)).collect::<Vec<_>>();
            let down = v.iter().map(|&y| net.v.basis(y, true)).collect::<Vec<_>>();
            let mut normals = vec![];
            for y in &by {
                for x in &bx {
                    let (p, n) = net.sample(x, y)?;
                    d.points.push(p);
                    normals.push(n);
                }
            }
            let mut err = 0.0f64;
            let mut shading = Vec::new();
            for j in 0..v.len() - 1 {
                for i in 0..u.len() - 1 {
                    let a = (j * u.len() + i) as u32;
                    let b = a + 1;
                    let c = b + u.len() as u32;
                    let e = c - 1;
                    let points = [a, b, c, e];
                    let [x, y, z, w] = points.map(|id| d.points[id as usize]);
                    if self.chord_error.is_some() {
                        let mx = net.u.basis(0.5 * (u[i] + u[i + 1]), false);
                        let my = net.v.basis(0.5 * (v[j] + v[j + 1]), false);
                        for (su, sv, lo, hi) in [
                            (&mx, &my, x, z),
                            (&mx, &by[j], x, y),
                            (&mx, &by[j + 1], w, z),
                            (&bx[i], &my, x, w),
                            (&bx[i + 1], &my, y, z),
                        ] {
                            let p = net.sample(su, sv)?.0;
                            err = err.max(length(sub(p, mul(add(lo, hi), 0.5))));
                        }
                    }
                    let uv = [[u[i], v[j]], [u[i + 1], v[j]], [u[i + 1], v[j + 1]], [u[i], v[j + 1]]];
                    let ns = [
                        normals[a as usize],
                        net.sample(&left[i + 1], &by[j])?.1,
                        net.sample(&left[i + 1], &down[j + 1])?.1,
                        net.sample(&bx[i], &down[j + 1])?.1,
                    ];
                    for mut tri in [[0usize, 1, 2], [0, 2, 3]] {
                        if self.flip {
                            tri.swap(1, 2)
                        }
                        let ids = tri.map(|k| points[k]);
                        let area = d.surface(ids);
                        if length(area) < 1e-16 {
                            continue;
                        }
                        d.face(ids, tri.map(|k| uv[k]), 0);
                        shading.push(tri.map(|k| {
                            if length(ns[k]) < 1e-10 {
                                unit(area)
                            } else if self.flip {
                                mul(ns[k], -1.)
                            } else {
                                ns[k]
                            }
                        }));
                    }
                }
            }
            if self.chord_error.is_some_and(|t| err > t) {
                grid = grid.map(|n| n * 2);
                if grid[0] * grid[1] > LIMIT / 2 {
                    return Err("chordError not met within patch budget".into());
                }
                continue;
            }
            d.shading = Some(shading);
            return Ok(d);
        }
    }
}
impl Net {
    fn sample(&self, x: &Basis, y: &Basis) -> Result<(V3, V3), String> {
        let mut q = [[0.; 3]; 3];
        let mut w = [0.; 3];
        for j in 0..=self.v.degree {
            for i in 0..=self.u.degree {
                let p = self.points[y.start + j][x.start + i];
                let weight = self.weights.as_ref().map_or(1., |rows| rows[y.start + j][x.start + i]);
                for (k, s) in [
                    x.value[i] * y.value[j],
                    x.slope[i] * y.value[j],
                    x.value[i] * y.slope[j],
                ]
                .into_iter()
                .enumerate()
                {
                    w[k] += weight * s;
                    q[k] = add(q[k], mul(p, weight * s));
                }
            }
        }
        if w[0] <= 0. {
            return Err("zero homogeneous patch weight".into());
        }
        let p = mul(q[0], 1. / w[0]);
        let tangent = |i: usize| mul(sub(q[i], mul(p, w[i])), 1. / w[0]);
        let n = cross(tangent(1), tangent(2));
        if p.iter().chain(&n).any(|x| !x.is_finite()) {
            return Err("nonfinite patch evaluation".into());
        }
        Ok((p, if length(n) > 1e-16 { unit(n) } else { [0.; 3] }))
    }
}
