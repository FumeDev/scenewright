//! Editable rigs compile to GPU palettes and signals. The scene only saves
//! their authoring inputs, so a small pose edit never rewrites a clip cache.
use super::{
    add, cross, dot, err, finite, len, mul, sub, Bone, Corrective, Method, Object, Result, Skin,
    MAX_ROWS, Q, V3,
};
use crate::graph::Signal;
use crate::scene::{check_signal, parent_of, Scene, SceneError};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::BTreeMap;

type Map<T> = BTreeMap<String, T>;
type Pose = Map<Channel>;
type Weights = Vec<Map<f64>>;

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum Rotation {
    Euler(V3),
    Quaternion([f64; 4]),
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Hinge {
    axis: V3,
    min: f64,
    max: f64,
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Joint {
    name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    parent: Option<String>,
    offset: V3,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    rotation: Option<Rotation>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    hinge: Option<Hinge>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    tail: Option<V3>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    radius: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    influence: Option<bool>,
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Channel {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    rotation: Option<Rotation>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    translation: Option<V3>,
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Control {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    rotation: Option<Signal>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    translation: Option<Signal>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    weight: Option<Signal>,
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Reach {
    chain: Vec<String>,
    target: Signal,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pole: Option<Signal>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    weight: Option<Signal>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    iterations: Option<usize>,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Ease {
    #[default]
    Linear,
    Smooth,
    Step,
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Key(f64, Pose, #[serde(default)] Ease);
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Blend {
    Add,
    Replace,
}
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Loop {
    Repeat,
    Pingpong,
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Layer {
    clip: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    start: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    end: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    speed: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    offset: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    r#loop: Option<Loop>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    mode: Option<Blend>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    weight: Option<Signal>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    mask: Option<Map<f64>>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Rig {
    joints: Vec<Joint>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    rate: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    method: Option<Method>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    weights: Option<Weights>,
    #[serde(default, skip_serializing_if = "Map::is_empty")]
    pose: Pose,
    #[serde(default, skip_serializing_if = "Map::is_empty")]
    clips: Map<Vec<Key>>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    layers: Vec<Layer>,
    #[serde(default, skip_serializing_if = "Map::is_empty")]
    controls: Map<Control>,
    #[serde(default, skip_serializing_if = "Map::is_empty")]
    ik: Map<Reach>,
    #[serde(default, skip_serializing_if = "Map::is_empty")]
    correctives: Map<Correction>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Binding {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    method: Option<Method>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    weights: Option<Weights>,
    #[serde(default, skip_serializing_if = "Map::is_empty")]
    correctives: Map<Correction>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Correction {
    shape: Delta,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    driver: Option<Driver>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    weight: Option<Signal>,
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(untagged, deny_unknown_fields)]
pub enum Delta {
    Dense { offsets: Vec<V3> },
    Radial { center: V3, radius: f64, delta: V3 },
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct Driver {
    rotations: Map<Rotation>,
    width_degrees: f64,
}

impl Correction {
    fn validate(&self, name: &str, solver: &Solver) -> Result<()> {
        if name.trim().is_empty() {
            return err("a corrective needs a name");
        }
        track(&format!("correctives.{name}.weight"), &self.weight, 1)?;
        if let Some(driver) = &self.driver {
            if driver.rotations.is_empty()
                || driver.width_degrees <= 0.
                || !finite(driver.width_degrees)
            {
                return err(format!(
                    "corrective {name:?} needs rotations and positive widthDegrees"
                ));
            }
            for (bone, q) in &driver.rotations {
                if !solver.ids.contains_key(bone) {
                    return err(format!("corrective {name:?}: unknown joint {bone:?}"));
                }
                check_rotation(name, &Some(q.clone()))?;
            }
        }
        Ok(())
    }
    fn prepare(&self, count: usize) -> Corrective {
        let weights = Vec::with_capacity(count);
        match &self.shape {
            Delta::Dense { offsets } => Corrective::Dense {
                offsets: offsets.clone(),
                weights,
            },
            Delta::Radial {
                center,
                radius,
                delta,
            } => Corrective::Radial {
                center: *center,
                radius: *radius,
                delta: *delta,
                weights,
            },
        }
    }
    fn amount(&self, solver: &Solver, frames: &[Frame], time: f64) -> f64 {
        let w = self.weight.as_ref().map_or(1., |s| s.scalar(time));
        let Some(driver) = &self.driver else { return w };
        let mut squared = 0.;
        for (name, rotation_target) in &driver.rotations {
            let i = solver.ids[name];
            let parent = solver.parents[i].map_or(ID, |p| frames[p].q);
            let bind = rotation(&solver.rig.joints[i].rotation);
            let local = parent.product(bind).inv().product(frames[i].q);
            let target = rotation(&Some(rotation_target.clone()));
            let degrees = 2. * local.dot(target).abs().min(1.).acos().to_degrees();
            squared += degrees * degrees;
        }
        let u = (1. - squared.sqrt() / driver.width_degrees).clamp(0., 1.);
        w * u * u * (3. - 2. * u)
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Mount {
    name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    offset: Option<Signal>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    rotation: Option<Signal>,
}

const ID: Q = Q([0.; 3], 1.);
const ZERO: V3 = [0.; 3];

fn normalized(v: V3, fallback: V3) -> V3 {
    let l = len(v);
    if l > 1e-10 {
        mul(v, 1. / l)
    } else {
        fallback
    }
}
fn ortho(v: V3) -> V3 {
    normalized(
        cross(
            v,
            if v[1].abs() < 0.9 {
                [0., 1., 0.]
            } else {
                [0., 0., 1.]
            },
        ),
        [1., 0., 0.],
    )
}
fn signal(s: &Signal, time: f64) -> V3 {
    let v = s.eval(time);
    [v[0], v[1], v[2]]
}
fn weight(s: &Option<Signal>, time: f64) -> f64 {
    s.as_ref().map_or(1., |x| x.scalar(time).clamp(0., 1.))
}
fn lerp(a: V3, b: V3, t: f64) -> V3 {
    add(a, mul(sub(b, a), t))
}
fn angle(v: V3, deg: f64) -> Q {
    let (s, c) = (deg.to_radians() / 2.).sin_cos();
    Q(mul(v, s), c)
}
fn euler([x, y, z]: V3) -> Q {
    angle([0., 1., 0.], y)
        .product(angle([1., 0., 0.], x))
        .product(angle([0., 0., 1.], z))
}
fn rotation(r: &Option<Rotation>) -> Q {
    match r {
        None => ID,
        Some(Rotation::Euler(v)) => euler(*v),
        Some(Rotation::Quaternion([x, y, z, w])) => Q([*x, *y, *z], *w).unit(),
    }
}
impl Q {
    fn inv(self) -> Self {
        Q(mul(self.0, -1.), self.1)
    }
    fn from_to(from: V3, to: V3) -> Self {
        let u = normalized(from, [1., 0., 0.]);
        let v = normalized(to, u);
        if dot(u, v) < -0.99999999 {
            return Q(ortho(u), 0.);
        }
        Q(cross(u, v), 1. + dot(u, v)).unit()
    }
    fn slerp(self, mut to: Self, t: f64) -> Self {
        let dot = self.dot(to);
        if dot < 0. {
            to = to.scaled(-1.)
        }
        let a = dot.abs().min(1.).acos();
        let (u, v) = if a.sin() < 1e-5 {
            (1. - t, t)
        } else {
            (((1. - t) * a).sin() / a.sin(), (t * a).sin() / a.sin())
        };
        self.scaled(u).plus(to.scaled(v)).unit()
    }
    fn unwrap(self, prev: Option<V3>) -> V3 {
        let x = self.rotate([1., 0., 0.]);
        let y = self.rotate([0., 1., 0.]);
        let z = self.rotate([0., 0., 1.]);
        let pitch = (-z[1]).clamp(-1., 1.).asin().to_degrees();
        let singular = z[1].abs() > 1. - 1e-9;
        let roll = if singular {
            prev.map_or(0., |p| p[2])
        } else {
            x[1].atan2(y[1]).to_degrees()
        };
        let yaw = if singular {
            (-x[2]).atan2(x[0]).to_degrees() + pitch.signum() * roll
        } else {
            z[0].atan2(z[2]).to_degrees()
        };
        let a = [pitch, yaw, roll];
        let Some(last) = prev else { return a };
        let wrap = |r: V3| [0, 1, 2].map(|k| r[k] + 360. * ((last[k] - r[k]) / 360.).round());
        let a = wrap(a);
        let b = wrap([180. - pitch, yaw + 180., roll + 180.]);
        if len(sub(a, last)) <= len(sub(b, last)) {
            a
        } else {
            b
        }
    }
}
impl Joint {
    fn limit(&self, q: Q) -> Q {
        if let Some(h) = &self.hinge {
            let axis = normalized(h.axis, [1., 0., 0.]);
            let degrees = 2. * dot(q.0, axis).atan2(q.1).to_degrees();
            angle(
                axis,
                ((degrees + 180.).rem_euclid(360.) - 180.).clamp(h.min, h.max),
            )
        } else {
            q
        }
    }
}

#[derive(Clone, Copy)]
struct Frame {
    p: V3,
    q: Q,
}
const REST: Frame = Frame { p: ZERO, q: ID };
impl Frame {
    fn mix(self, b: Self, t: f64) -> Self {
        Self {
            p: lerp(self.p, b.p, t),
            q: self.q.slerp(b.q, t),
        }
    }
    fn accumulate(self, b: Self, t: f64) -> Self {
        Self {
            p: add(self.p, mul(b.p, t)),
            q: self.q.product(ID.slerp(b.q, t)).unit(),
        }
    }
}

fn change(c: Option<&Channel>) -> Frame {
    c.map_or(REST, |x| Frame {
        p: x.translation.unwrap_or(ZERO),
        q: rotation(&x.rotation),
    })
}

struct Solver<'a> {
    rig: &'a Rig,
    ids: Map<usize>,
    parents: Vec<Option<usize>>,
    reach: Map<Vec<usize>>,
}
fn check_rotation(name: &str, r: &Option<Rotation>) -> Result<()> {
    if let Some(r) = r {
        let ok = match r {
            Rotation::Quaternion(q) => {
                q.iter().copied().all(finite) && q.iter().map(|v| v * v).sum::<f64>() > 1e-16
            }
            Rotation::Euler(v) => v.iter().copied().all(finite),
        };
        if !ok {
            return err(format!(
                "{name}: expected Euler degrees or a nonzero [x,y,z,w] quaternion"
            ));
        }
    }
    Ok(())
}
fn track(name: &str, v: &Option<Signal>, arity: usize) -> Result<()> {
    if let Some(s) = v {
        if let Signal::Sampled {
            sampled,
            dims,
            rate,
            ..
        } = s
        {
            if *dims != arity
                || *rate <= 0.
                || sampled.is_empty()
                || sampled.len() % arity != 0
                || sampled.iter().any(|x| !x.is_finite())
            {
                return err(format!("{name}: invalid sampled track"));
            }
        }
        check_signal(name, s, &[arity])?
    }
    Ok(())
}

impl<'a> Solver<'a> {
    fn new(rig: &'a Rig) -> Result<Self> {
        if rig.joints.is_empty() || rig.joints.len() > 2048 {
            return err("a rig needs 1–2048 joints");
        }
        let mut ids = Map::new();
        let mut parents = Vec::with_capacity(rig.joints.len());
        for (i, j) in rig.joints.iter().enumerate() {
            if j.name.is_empty() || j.name.contains('/') || ids.contains_key(&j.name) {
                return err(format!("invalid or repeated joint name {:?}", j.name));
            }
            if !j
                .offset
                .into_iter()
                .chain(j.tail.unwrap_or(ZERO))
                .all(finite)
                || j.radius.is_some_and(|r| r <= 0. || !finite(r))
            {
                return err(format!(
                    "{}: expected finite offsets and a positive radius",
                    j.name
                ));
            }
            check_rotation(&j.name, &j.rotation)?;
            if j.hinge.as_ref().is_some_and(|h| {
                !h.axis.into_iter().all(finite)
                    || len(h.axis) < 1e-10
                    || !(-180. ..=0.).contains(&h.min)
                    || !(0. ..=180.).contains(&h.max)
            }) {
                return err(format!("{}: hinge needs a nonzero axis and limits between -180 and 180 containing zero",j.name));
            }
            let parent = match &j.parent {
                None => None,
                Some(name) => Some(*ids.get(name).ok_or_else(|| {
                    SceneError(format!(
                        "{}: parent {:?} must precede its child",
                        j.name, name
                    ))
                })?),
            };
            parents.push(parent);
            ids.insert(j.name.clone(), i);
        }
        let known = |k: &str| {
            ids.get(k)
                .copied()
                .ok_or_else(|| SceneError(format!("unknown joint {k:?}")))
        };
        let validate_pose = |p: &Pose| -> Result<()> {
            for (k, c) in p {
                known(k)?;
                check_rotation(k, &c.rotation)?;
                if c.translation.is_some_and(|v| !v.into_iter().all(finite)) {
                    return err(format!("{k}: non-finite translation"));
                }
            }
            Ok(())
        };
        validate_pose(&rig.pose)?;
        for (name, keys) in &rig.clips {
            if name.is_empty()
                || keys.is_empty()
                || keys[0].0 != 0.
                || keys.windows(2).any(|w| w[0].0 >= w[1].0)
            {
                return err(format!(
                    "clip {name:?} needs increasing pose keys starting at zero"
                ));
            }
            for key in keys {
                validate_pose(&key.1)?
            }
        }
        for l in &rig.layers {
            if !rig.clips.contains_key(&l.clip) {
                return err(format!("unknown clip {:?}", l.clip));
            }
            if l.end.is_some_and(|end| end < l.start.unwrap_or(0.))
                || !finite(l.speed.unwrap_or(1.))
                || !finite(l.offset.unwrap_or(0.))
            {
                return err(format!(
                    "layer {:?}: invalid start, end, speed or offset",
                    l.clip
                ));
            }
            track("layer weight", &l.weight, 1)?;
            for (bone, &w) in l.mask.iter().flatten() {
                known(bone)?;
                if !(0. ..=1.).contains(&w) {
                    return err("mask weights must be in [0,1]");
                }
            }
        }
        for (name, c) in &rig.controls {
            known(name)?;
            track(&format!("{name}.rotation"), &c.rotation, 3)?;
            track(&format!("{name}.translation"), &c.translation, 3)?;
            track(&format!("{name}.weight"), &c.weight, 1)?;
        }
        let mut reach = Map::new();
        for (name, c) in &rig.ik {
            let chain = c
                .chain
                .iter()
                .map(|n| known(n))
                .collect::<Result<Vec<_>>>()?;
            if name.is_empty()
                || chain.len() < 2
                || chain.windows(2).any(|w| parents[w[1]] != Some(w[0]))
            {
                return err(format!(
                    "IK {name:?} needs a consecutive chain from root to tip"
                ));
            }
            if !(1..=128).contains(&c.iterations.unwrap_or(24)) {
                return err(format!("IK {name:?}: iterations must be 1 to 128"));
            }
            track(&format!("{name}.target"), &Some(c.target.clone()), 3)?;
            track(&format!("{name}.pole"), &c.pole, 3)?;
            track(&format!("{name}.weight"), &c.weight, 1)?;
            reach.insert(name.clone(), chain);
        }
        Ok(Solver {
            rig,
            ids,
            parents,
            reach,
        })
    }
    fn locals(&self, t: f64) -> Vec<Frame> {
        let mut values = self
            .rig
            .joints
            .iter()
            .map(|j| change(self.rig.pose.get(&j.name)))
            .collect::<Vec<_>>();
        for layer in &self.rig.layers {
            let start = layer.start.unwrap_or(0.);
            if t < start || layer.end.is_some_and(|end| t > end) {
                continue;
            }
            let keys = &self.rig.clips[&layer.clip];
            let duration = keys.last().unwrap().0;
            let raw = (t - start) * layer.speed.unwrap_or(1.) + layer.offset.unwrap_or(0.);
            let time = if duration == 0. {
                0.
            } else {
                match layer.r#loop {
                    Some(Loop::Repeat) => raw.rem_euclid(duration),
                    Some(Loop::Pingpong) => {
                        duration - (raw.rem_euclid(2. * duration) - duration).abs()
                    }
                    None => raw.clamp(0., duration),
                }
            };
            let k = keys.partition_point(|key| key.0 <= time).saturating_sub(1);
            let a = &keys[k];
            let b = &keys[(k + 1).min(keys.len() - 1)];
            let u = if a.0 == b.0 {
                0.
            } else {
                (time - a.0) / (b.0 - a.0)
            };
            let u = match b.2 {
                Ease::Linear => u,
                Ease::Smooth => u * u * (3. - 2. * u),
                Ease::Step => 0.,
            };
            let amount = weight(&layer.weight, t);
            for (j, f) in self.rig.joints.iter().zip(&mut values) {
                let w = amount
                    * layer
                        .mask
                        .as_ref()
                        .map_or(1., |m| m.get(&j.name).copied().unwrap_or(0.));
                if w <= 0. {
                    continue;
                }
                let target = change(a.1.get(&j.name)).mix(change(b.1.get(&j.name)), u);
                *f = if layer.mode == Some(Blend::Add) {
                    f.accumulate(target, w)
                } else {
                    f.mix(target, w)
                };
            }
        }
        for (joint, c) in &self.rig.controls {
            let f = &mut values[self.ids[joint]];
            let target = Frame {
                p: c.translation.as_ref().map_or(ZERO, |s| signal(s, t)),
                q: c.rotation.as_ref().map_or(ID, |s| euler(signal(s, t))),
            };
            *f = f.accumulate(target, weight(&c.weight, t));
        }
        values
    }
    fn fk(&self, locals: &[Frame]) -> Vec<Frame> {
        let mut out = Vec::<Frame>::with_capacity(locals.len());
        for (i, (j, f)) in self.rig.joints.iter().zip(locals).enumerate() {
            let a = self.parents[i].map_or(REST, |index| out[index]);
            let p = add(j.offset, f.p);
            let q = rotation(&j.rotation).product(j.limit(f.q));
            out.push(Frame {
                p: add(a.p, a.q.rotate(p)),
                q: a.q.product(q).unit(),
            });
        }
        out
    }

    fn evaluate(&self, time: f64) -> Result<Vec<Frame>> {
        let mut locals = self.locals(time);
        let mut frames = self.fk(&locals);
        for (name, c) in &self.rig.ik {
            let w = weight(&c.weight, time);
            if w <= 0. {
                continue;
            }
            let chain = &self.reach[name];
            let target = signal(&c.target, time);
            let mut p = chain.iter().map(|&i| frames[i].p).collect::<Vec<_>>();
            let lengths = p
                .windows(2)
                .map(|w| len(sub(w[1], w[0])))
                .collect::<Vec<_>>();
            if lengths.iter().any(|&l| l < 1e-9 || !finite(l)) {
                return err(format!("IK {name:?} at {time}s: degenerate segment"));
            }
            let root = p[0];
            let n = lengths.len();
            let reach = lengths.iter().sum::<f64>();
            let distance = len(sub(target, root));
            let axis = normalized(sub(target, root), normalized(sub(p[1], root), [1., 0., 0.]));
            let pole = sub(c.pole.as_ref().map_or(p[1], |s| signal(s, time)), root);
            let side = normalized(sub(pole, mul(axis, dot(pole, axis))), ortho(axis));
            if n == 1 || distance >= reach {
                for i in 0..n {
                    p[i + 1] = add(p[i], mul(axis, lengths[i]))
                }
            } else if n == 2 {
                let a = lengths[0];
                let b = lengths[1];
                let d = distance.max((a - b).abs()).max(1e-10);
                let x = (a * a - b * b + d * d) / (2. * d);
                let y = (a * a - x * x).max(0.).sqrt();
                p[1] = add(add(root, mul(axis, x)), mul(side, y));
                p[2] = add(root, mul(axis, d));
            } else {
                // FABRIK needs a bend direction when the starting chain is straight.
                for (i, v) in p.iter_mut().enumerate().take(n).skip(1) {
                    if c.pole.is_some() || len(cross(axis, sub(*v, root))) < 1e-8 {
                        *v = add(
                            *v,
                            mul(
                                side,
                                0.125 * reach * (std::f64::consts::PI * i as f64 / n as f64).sin(),
                            ),
                        );
                    }
                }
                for _ in 0..c.iterations.unwrap_or(24) {
                    p[n] = target;
                    for i in (0..n).rev() {
                        p[i] = add(
                            p[i + 1],
                            mul(normalized(sub(p[i], p[i + 1]), mul(axis, -1.)), lengths[i]),
                        );
                    }
                    p[0] = root;
                    for i in 0..n {
                        p[i + 1] =
                            add(p[i], mul(normalized(sub(p[i + 1], p[i]), axis), lengths[i]));
                    }
                    if len(sub(p[n], target)) < 1e-6 {
                        break;
                    }
                }
            }
            let mut parent = self.parents[chain[0]].map_or(ID, |i| frames[i].q);
            for i in 0..n {
                let k = chain[i];
                let j = &self.rig.joints[k];
                let before = parent.product(rotation(&j.rotation));
                let original = before.product(j.limit(locals[k].q));
                let next = chain[i + 1];
                let bone = add(self.rig.joints[next].offset, locals[next].p);
                let correction = Q::from_to(original.rotate(bone), sub(p[i + 1], p[i]));
                let result = j.limit(before.inv().product(correction.product(original)).unit());
                locals[k].q = locals[k].q.slerp(result, w);
                parent = before.product(result).unit();
            }
            frames = self.fk(&locals);
        }
        if frames
            .iter()
            .any(|f| !f.p.into_iter().chain(f.q.0).chain([f.q.1]).all(finite))
        {
            return err(format!("non-finite pose at {time}s"));
        }
        Ok(frames)
    }
}

struct MountTrack {
    path: String,
    joint: usize,
    spec: Mount,
    positions: Vec<f32>,
    rotations: Vec<f32>,
    previous: Option<V3>,
}
fn sample(values: Vec<f32>, rate: f64) -> Signal {
    if values.chunks_exact(3).all(|p| p == &values[..3]) {
        Signal::Const(crate::graph::Value::Vec(
            values[..3].iter().map(|&x| x as f64).collect(),
        ))
    } else {
        Signal::Sampled {
            sampled: values,
            rate,
            start: 0.,
            dims: 3,
        }
    }
}
struct Output {
    info: Value,
    skins: Vec<(String, Skin)>,
    mounts: Vec<MountTrack>,
    rate: f64,
}
fn compile_rig(
    scene: &Scene,
    path: &str,
    rig: &Rig,
    connections: &[String],
    budget: &mut usize,
    steps: &mut usize,
) -> Result<Output> {
    let solver = Solver::new(rig)?;
    let duration = scene.render.duration();
    let rate = rig.rate.unwrap_or_else(|| {
        (scene.render.fps() * scene.render.motion_substeps.unwrap_or(4) as f64).min(240.)
    });
    if !(0. ..=3600.).contains(&duration)
        || !(rate > 0. && rate <= 1000.)
        || !(duration * rate <= 1_000_000.)
    {
        return err("expected a duration up to 3600s, a rate over 0 and up to 1000 Hz, and at most one million samples");
    }
    let intervals = (duration * rate).ceil() as usize;
    let rate = if duration > 0. {
        intervals as f64 / duration
    } else {
        rate
    };
    let count = intervals + 1;
    let mut work = rig.joints.len().saturating_mul(1 + rig.layers.len());
    for ik in rig.ik.values() {
        let sweeps = if ik.chain.len() <= 3 {
            1
        } else {
            ik.iterations.unwrap_or(24)
        };
        work = work.saturating_add(rig.joints.len() + sweeps * ik.chain.len());
    }
    *steps=steps.checked_sub(work.saturating_mul(count)).ok_or_else(||SceneError("rig solve exceeds 64 million joint steps; lower the rig rate, layers or IK iterations".into()))?;
    let mut mounts = vec![];
    let mut bindings = vec![];
    let owner = &scene.objects[path];
    if owner.shape.is_some() {
        bindings.push((
            path.to_owned(),
            ZERO,
            rig.method.as_ref(),
            rig.weights.as_ref(),
            &rig.correctives,
        ));
    } else if rig.weights.is_some() || !rig.correctives.is_empty() {
        return err(
            "a group has no vertices. Put weights and correctives in rigBind on a child mesh",
        );
    }
    for name in connections {
        let o = &scene.objects[name];
        if let Some(m) = &o.joint {
            let joint = *solver
                .ids
                .get(&m.name)
                .ok_or_else(|| SceneError(format!("{name}.joint: unknown joint {:?}", m.name)))?;
            track(&format!("{name}.joint.offset"), &m.offset, 3)?;
            track(&format!("{name}.joint.rotation"), &m.rotation, 3)?;
            mounts.push(MountTrack {
                path: name.clone(),
                joint,
                spec: m.as_ref().clone(),
                positions: vec![],
                rotations: vec![],
                previous: None,
            });
        }
        if let Some(b) = &o.rig_bind {
            if o.shape.is_none()
                || o.place.is_some()
                || o.rotation.is_some()
                || o.scale.is_some()
                || !o.constraints.is_empty()
                || o.position.as_ref().is_some_and(|s| s.is_animated())
            {
                return err(format!("{name}.rigBind: use a shape with only a static local position. Rotate, constrain or scale the rig instead"));
            }
            track(&format!("{name}.position"), &o.position, 3)?;
            let pivot = o.position.as_ref().map_or(ZERO, |s| signal(s, 0.));
            bindings.push((
                name.clone(),
                pivot,
                b.method.as_ref().or(rig.method.as_ref()),
                b.weights.as_ref(),
                &b.correctives,
            ));
        }
    }
    let rest = solver.fk(&vec![REST; rig.joints.len()]);
    let bones = rig
        .joints
        .iter()
        .enumerate()
        .filter(|(_, j)| j.influence != Some(false))
        .map(|(i, j)| {
            let tail = j
                .tail
                .or_else(|| {
                    solver
                        .parents
                        .iter()
                        .position(|p| *p == Some(i))
                        .map(|id| rig.joints[id].offset)
                })
                .unwrap_or(ZERO);
            let radius = j.radius.unwrap_or_else(|| (len(tail) * 0.18).max(0.001));
            let head = rest[i].p;
            (
                i,
                Bone {
                    name: j.name.clone(),
                    head,
                    tail: add(head, rest[i].q.rotate(tail)),
                    radius,
                },
            )
        })
        .collect::<Vec<_>>();
    if bones.is_empty() && !bindings.is_empty() {
        return err("a skinned rig needs an influencing joint");
    }
    let total = bones
        .len()
        .saturating_mul(bindings.len())
        .saturating_add(mounts.len());
    for (_, _, _, _, corrections) in &bindings {
        for (key, c) in *corrections {
            c.validate(key, &solver)?;
            let amount = c.driver.as_ref().map_or(1, |d| d.rotations.len());
            *steps = steps
                .checked_sub(count.saturating_mul(amount))
                .ok_or_else(|| SceneError("pose correctives exceed the rig step budget".into()))?;
        }
        *budget = budget
            .checked_sub(count.saturating_mul(corrections.len()))
            .ok_or_else(|| SceneError("pose correctives exceed the palette budget".into()))?;
    }
    *budget = budget
        .checked_sub(count.saturating_mul(total))
        .ok_or_else(|| {
            SceneError(format!(
                "rig palettes and attachments exceed {MAX_ROWS} rows. Lower the rig sampling rate"
            ))
        })?;
    let mut skins = bindings
        .into_iter()
        .map(|(path, pivot, method, weights, corrections)| {
            let bones = bones
                .iter()
                .map(|(_, b)| Bone {
                    name: b.name.clone(),
                    head: sub(b.head, pivot),
                    tail: sub(b.tail, pivot),
                    radius: b.radius,
                })
                .collect();
            let skin = Skin {
                method: method.cloned().unwrap_or(Method::DualQuaternion),
                bones,
                weights: weights.cloned(),
                rate,
                frames: Vec::with_capacity(count),
                correctives: corrections.values().map(|c| c.prepare(count)).collect(),
            };
            (path, pivot, skin, corrections)
        })
        .collect::<Vec<_>>();
    let mut residual = Map::<(f64, f64)>::new();
    for index in 0..count {
        let t = if index == intervals {
            duration
        } else {
            index as f64 / rate
        };
        let frames = solver.evaluate(t)?;
        for (label, reach) in &rig.ik {
            if weight(&reach.weight, t) <= 0. {
                continue;
            }
            let tip = *solver.reach[label].last().unwrap();
            let d = len(sub(frames[tip].p, signal(&reach.target, t)));
            let e = residual.entry(label.clone()).or_insert((d, t));
            if d > e.0 {
                *e = (d, t)
            }
        }
        for track in &mut mounts {
            let f = frames[track.joint];
            let p = track.spec.offset.as_ref().map_or(ZERO, |s| signal(s, t));
            let q = track
                .spec
                .rotation
                .as_ref()
                .map_or(ID, |s| euler(signal(s, t)));
            let rot = f.q.product(q).unwrap(track.previous);
            track.previous = Some(rot);
            track
                .positions
                .extend(add(f.p, f.q.rotate(p)).map(|v| v as f32));
            track.rotations.extend(rot.map(|v| v as f32));
        }
        for (_, pivot, skin, corrections) in &mut skins {
            for (dst, c) in skin.correctives.iter_mut().zip(corrections.values()) {
                let samples = match dst {
                    Corrective::Dense { weights, .. } | Corrective::Radial { weights, .. } => {
                        weights
                    }
                };
                samples.push(c.amount(&solver, &frames, t));
            }
            let rows = bones
                .iter()
                .map(|(i, _)| {
                    let f = frames[*i];
                    let q = f.q.product(rest[*i].q.inv()).unit();
                    let p = sub(sub(f.p, *pivot), q.rotate(sub(rest[*i].p, *pivot)));
                    [p[0], p[1], p[2], q.0[0], q.0[1], q.0[2], q.1]
                })
                .collect();
            skin.frames.push(rows);
        }
    }
    let ik = residual
        .into_iter()
        .map(|(k, (d, t))| (k, json!({"maxResidual":d,"at":t})))
        .collect::<Map<_>>();
    let info = json!({"joints":rig.joints.iter().map(|j|&j.name).collect::<Vec<_>>(),
        "clips":rig.clips.keys().collect::<Vec<_>>(),"layers":rig.layers.len(),"controls":rig.controls.keys().collect::<Vec<_>>(),
        "ik":ik,"rate":rate,"samples":count,"skins":skins.len(),"mounts":mounts.len()});
    Ok(Output {
        info,
        skins: skins.into_iter().map(|(p, _, s, _)| (p, s)).collect(),
        mounts,
        rate,
    })
}

pub(in crate::scene) fn compile(scene: &mut Scene) -> Result<()> {
    let mut roots = Map::<Vec<String>>::new();
    for (path, o) in &scene.objects {
        if o.rig.is_some() {
            if o.skin.is_some() || o.rig_bind.is_some() {
                return err(format!("{path}: a rig generates its own skin"));
            }
            roots.entry(path.clone()).or_default();
        }
        if o.rig_bind.is_some() || o.joint.is_some() {
            let parent = parent_of(path).unwrap_or("");
            if !scene.objects.get(parent).is_some_and(|x| x.rig.is_some()) {
                return err(format!(
                    "{path}: joint and rigBind need a direct parent with a rig"
                ));
            }
            if o.rig_bind.is_some() && (o.skin.is_some() || o.joint.is_some()) {
                return err(format!(
                    "{path}: rigBind cannot be combined with a joint or baked skin"
                ));
            }
            if o.joint.is_some()
                && (o.position.is_some() || o.rotation.is_some() || o.place.is_some())
            {
                return err(format!(
                    "{path}: use joint.offset and joint.rotation for a joint-mounted object"
                ));
            }
            roots
                .entry(parent.to_owned())
                .or_default()
                .push(path.clone());
        }
    }
    let mut budget = MAX_ROWS;
    let mut steps = 64_000_000usize;
    for (path, bindings) in roots {
        let rig = scene.objects[&path].rig.as_ref().unwrap();
        let output = compile_rig(scene, &path, rig, &bindings, &mut budget, &mut steps)
            .map_err(|e| SceneError(format!("{path}.rig: {e}")))?;
        scene.objects.get_mut(&path).unwrap().rig_summary = Some(output.info);
        for (name, skin) in output.skins {
            let o = scene.objects.get_mut(&name).unwrap();
            o.skin = Some(skin);
            o.rig_sampled = true;
        }
        for m in output.mounts {
            let o = scene.objects.get_mut(&m.path).unwrap();
            o.position = Some(sample(m.positions, output.rate));
            o.rotation = Some(sample(m.rotations, output.rate));
            o.rig_sampled = true;
        }
    }
    Ok(())
}

impl Object {
    pub(in crate::scene) fn clear_rig(&mut self) {
        self.rig_summary = None;
        if !self.rig_sampled {
            return;
        }
        if self.rig_bind.is_some() || self.rig.is_some() {
            self.skin = None;
        }
        if self.joint.is_some() {
            self.position = None;
            self.rotation = None;
        }
        self.rig_sampled = false;
    }
}

/// Named edits: preserve sibling controls and channels without merging signal
/// objects such as key arrays. Null clears a named entry or one channel.
pub(in crate::scene) fn patch(original: &Rig, patch: &mut serde_json::Map<String, Value>) {
    let mut old = serde_json::to_value(original).expect("rig is serializable");
    let object = old.as_object_mut().unwrap();
    for (key, value) in std::mem::take(patch) {
        if matches!(
            key.as_str(),
            "pose" | "controls" | "ik" | "clips" | "correctives"
        ) && value.is_object()
        {
            let dst = object
                .entry(&key)
                .or_insert_with(|| json!({}))
                .as_object_mut()
                .unwrap();
            for (name, item) in value.as_object().unwrap() {
                if item.is_null() {
                    dst.remove(name);
                    continue;
                }
                if let (Some(current), Some(updates)) = (
                    dst.get_mut(name).and_then(Value::as_object_mut),
                    item.as_object(),
                ) {
                    for (field, v) in updates {
                        if v.is_null() {
                            current.remove(field);
                        } else {
                            current.insert(field.clone(), v.clone());
                        }
                    }
                } else {
                    dst.insert(name.clone(), item.clone());
                }
            }
        } else if value.is_null() {
            object.remove(&key);
        } else {
            object.insert(key, value);
        }
    }
    *patch = std::mem::take(object);
}
