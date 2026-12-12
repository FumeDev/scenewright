//! Kinematic world transforms, shared by the rest solver and every shutter sample.
//! All references are resolved at rest, even when an influence is currently zero.
use super::settle::{add, cross, dot, len, mul, sub};
use super::{check_signal, err, eval::Affine, physics, Object, Result, Scene, V3};
use crate::graph::Signal;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct Constraint {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub weight: Option<Signal>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub during: Option<[f64; 2]>,
    #[serde(flatten)]
    pub rule: Rule,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase", deny_unknown_fields)]
pub enum Rule {
    Follow {
        target: String,
        #[serde(default)]
        offset: V3,
    },
    Distance {
        target: String,
        meters: Signal,
    },
    Aim {
        target: String,
        #[serde(default)]
        offset: V3,
        #[serde(default)]
        roll: f64,
    },
    CopyRotation {
        target: String,
        #[serde(default)]
        offset: V3,
    },
    Limit {
        min: V3,
        max: V3,
    },
    LimitRotation {
        min: V3,
        max: V3,
    },
    // Pole is a point in world coordinates defining the bend plane.
    TwoBone {
        target: String,
        pole: V3,
        lengths: [f64; 2],
    },
    // A distance parameter lets different objects on the same path keep physical spacing.
    Path {
        points: Vec<V3>,
        meters: Signal,
        #[serde(default)]
        orient: bool,
    },
    Roll {
        meters: Signal,
        radius: f64,
        #[serde(default)]
        reverse: bool,
    },
}
use Rule::*;
fn unit(v: V3, fallback: V3) -> V3 {
    let l = len(v);
    if l < 1e-10 {
        fallback
    } else {
        mul(v, 1.0 / l)
    }
}
fn orthogonal(n: V3) -> V3 {
    let a = if n[1].abs() < 0.999 {
        [0., 1., 0.]
    } else {
        [1., 0., 0.]
    };
    unit(sub(a, mul(n, dot(a, n))), [0., 0., 1.])
}
fn look(mut a: Affine, dir: V3, roll: f64) -> Affine {
    if len(dir) < 1e-10 {
        return a;
    }
    let z = unit(dir, [0., 0., 1.]);
    let y = orthogonal(z);
    let x = cross(y, z);
    let (_, scale, _) = a.decompose();
    let (s, c) = roll.to_radians().sin_cos();
    a.m = [0, 1, 2].map(|i| {
        [
            (x[i] * c + y[i] * s) * scale[0],
            (y[i] * c - x[i] * s) * scale[1],
            z[i] * scale[2],
        ]
    });
    a
}
// Interpolate an orientation on the shortest unit-quaternion arc. Independent
// interpolation of three Euler angles can flip a nearly vertical effector.
fn orientation([x, y, z]: V3) -> [f64; 4] {
    let (a, b) = (x.to_radians() * 0.5).sin_cos();
    let (c, d) = (y.to_radians() * 0.5).sin_cos();
    let (e, f) = (z.to_radians() * 0.5).sin_cos();
    [
        a * d * f + b * c * e,
        b * c * f - a * d * e,
        b * d * e - a * c * f,
        b * d * f + a * c * e,
    ]
}
fn slerp(from: V3, to: V3, scale: V3, at: V3, w: f64) -> Affine {
    let a = orientation(from);
    let b = orientation(to);
    let dot = a.iter().zip(b).map(|(a, b)| a * b).sum::<f64>();
    let t = dot.abs().clamp(0., 1.).acos();
    let (u, v) = if t < 1e-7 {
        (1. - w, w)
    } else {
        (((1. - w) * t).sin() / t.sin(), (w * t).sin() / t.sin())
    };
    let [x, y, z, r] = [0, 1, 2, 3].map(|i| a[i] * u + b[i] * v.copysign(dot));
    let rotation = [
        [
            1. - 2. * (y * y + z * z),
            2. * (x * y - z * r),
            2. * (x * z + y * r),
        ],
        [
            2. * (x * y + z * r),
            1. - 2. * (x * x + z * z),
            2. * (y * z - x * r),
        ],
        [
            2. * (x * z - y * r),
            2. * (y * z + x * r),
            1. - 2. * (x * x + y * y),
        ],
    ];
    Affine {
        t: at,
        m: rotation.map(|row| [0, 1, 2].map(|i| row[i] * scale[i])),
    }
}
fn path_sample(points: &[V3], u: f64) -> (V3, V3) {
    let mut d = u.max(0.);
    for edge in points.windows(2) {
        let dir = sub(edge[1], edge[0]);
        let l = len(dir);
        if d <= l {
            return (add(edge[0], mul(dir, d / l)), dir);
        }
        d -= l;
    }
    let last = points.len() - 1;
    (points[last], sub(points[last], points[last - 1]))
}
impl Constraint {
    pub fn target(&self) -> Option<&str> {
        match &self.rule {
            Follow { target, .. }
            | Distance { target, .. }
            | Aim { target, .. }
            | CopyRotation { target, .. }
            | TwoBone { target, .. } => Some(target),
            _ => None,
        }
    }
    pub(super) fn rewrite(&mut self, f: impl Fn(&mut String)) {
        match &mut self.rule {
            Follow { target, .. }
            | Distance { target, .. }
            | Aim { target, .. }
            | CopyRotation { target, .. }
            | TwoBone { target, .. } => f(target),
            _ => {}
        }
    }
    pub fn influence(&self, t: f64) -> f64 {
        if self.during.is_some_and(|[start, end]| t < start || t > end) {
            return 0.;
        }
        self.weight
            .as_ref()
            .map_or(1., |s| s.scalar(t).clamp(0., 1.))
    }
    pub fn apply(&self, a: Affine, target: Option<Affine>, t: f64) -> Affine {
        let w = self.influence(t);
        if w == 0. {
            return a;
        }
        let b = target.unwrap_or(Affine::IDENTITY);
        let mut result = a;
        let mut turning = true;
        match &self.rule {
            Follow { offset, .. } => {
                result.t = b.apply(*offset);
                turning = false;
            }
            Distance { meters, .. } => {
                result.t = add(
                    b.t,
                    mul(unit(sub(a.t, b.t), [1., 0., 0.]), meters.scalar(t).max(0.)),
                );
                turning = false;
            }
            Aim { offset, roll, .. } => result = look(a, sub(b.apply(*offset), a.t), *roll),
            CopyRotation { offset, .. } => {
                let (r, _, _) = b.decompose();
                let (_, s, _) = a.decompose();
                result = Affine::trs(a.t, r, [1.; 3]).then(&Affine::trs([0.; 3], *offset, s));
            }
            Limit { min, max } => {
                result.t = [0, 1, 2].map(|i| a.t[i].clamp(min[i], max[i]));
                turning = false;
            }
            LimitRotation { min, max } => {
                let (r, s, _) = a.decompose();
                result = Affine::trs(a.t, [0, 1, 2].map(|i| r[i].clamp(min[i], max[i])), s);
            }
            TwoBone {
                pole,
                lengths: [l1, l2],
                ..
            } => {
                let line = sub(b.t, a.t);
                let z = unit(line, [0., 0., 1.]);
                let d = len(line).max((l1 - l2).abs()).min(l1 + l2).max(1e-10);
                let x = (d * d + l1 * l1 - l2 * l2) / (2. * d);
                let h = (l1 * l1 - x * x).max(0.).sqrt();
                let up = sub(*pole, a.t);
                let y = unit(sub(up, mul(z, dot(up, z))), orthogonal(z));
                result = look(a, add(mul(z, x), mul(y, h)), 0.);
            }
            Path {
                points,
                meters,
                orient,
            } => {
                let (p, dir) = path_sample(points, meters.scalar(t));
                result.t = p;
                if *orient {
                    result = look(result, dir, 0.);
                } else {
                    turning = false;
                }
            }
            Roll {
                meters,
                radius,
                reverse,
            } => {
                let angle =
                    (meters.scalar(t) / radius).to_degrees() * if *reverse { -w } else { w };
                return a.then(&Affine::trs([0.; 3], [angle, 0., 0.], [1.; 3]));
            }
        }
        if w >= 1. {
            return result;
        }
        result.t = add(a.t, mul(sub(result.t, a.t), w));
        if turning {
            let (r, s, _) = a.decompose();
            let (to, _, _) = result.decompose();
            result = slerp(r, to, s, result.t, w);
        }
        result
    }
}
pub(super) fn validate(scene: &Scene, path: &str, obj: &Object) -> Result<()> {
    if obj.constraints.is_empty() {
        return Ok(());
    }
    if physics::body_of(scene, path).is_some() {
        return err(format!(
            "{path}: a dynamic body owns this transform; constrain a kinematic target instead"
        ));
    }
    if obj.constraints.len() > 64 {
        return err(format!("{path}: at most 64 constraints"));
    }
    for (i, c) in obj.constraints.iter().enumerate() {
        let label = format!("{path}.constraints[{i}]");
        if let Some(name) = c.target() {
            scene.object(name)?;
            if physics::body_of(scene, name).is_some() {
                return err(format!(
                    "{label}: cannot solve from dynamic body {name} before simulation"
                ));
            }
        }
        if c.during.is_some_and(|[a, b]| a < 0. || b < a) {
            return err(format!("{label}: invalid during interval"));
        }
        if let Some(s) = &c.weight {
            check_signal(&label, s, &[1])?;
        }
        match &c.rule {
            TwoBone { lengths, .. } if lengths.iter().any(|v| *v <= 1e-8) => {
                return err(format!("{label}: positive bone lengths required"))
            }
            Limit { min, max } | LimitRotation { min, max } if (0..3).any(|k| min[k] > max[k]) => {
                return err(format!("{label}: min exceeds max"))
            }
            Path { points, .. }
                if points.len() < 2 || points.windows(2).any(|p| len(sub(p[0], p[1])) < 1e-9) =>
            {
                return err(format!(
                    "{label}: path needs at least two points, no consecutive duplicates"
                ))
            }
            Roll { radius, .. } if *radius <= 0. => {
                return err(format!("{label}: positive radius required"))
            }
            Roll { meters, .. } | Distance { meters, .. } | Path { meters, .. } => {
                check_signal(&label, meters, &[1])?
            }
            _ => {}
        }
    }
    Ok(())
}
