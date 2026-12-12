//! Constraint rows in the same sequential impulse solve as contact and friction.
//!
//! A compliant distance uses the velocity form of XPBD. With a fixed Jacobian
//! for a substep, predicted error = C + h Jv, and the position multiplier is
//! h times the accumulated impulse. This lets contacts affect a chain within
//! each solver iteration, instead of a projection pulling through a collider.
use super::*;
use crate::graph::Signal;
use crate::scene::{check_signal, err, Physics, Result, WorldPhysics};

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum JointKind {
    Distance,
    Rope,
    Spring,
    Ball,
    Hinge,
    Slider,
    Weld,
}

/// All points and axes use the initial world frame. Omit b for the immovable world.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Joint {
    pub kind: JointKind,
    pub a: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub b: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub anchor: Option<V3>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub anchor_b: Option<V3>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub axis: Option<V3>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub length: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub compliance: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub stiffness: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub damping: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub limits: Option<[f64; 2]>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub motor: Option<Motor>,
    #[serde(default)]
    pub collide: bool,
    /// Scheduled detachment, or load at which the connection breaks.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub release: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub break_force: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub break_torque: Option<f64>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Motor {
    /// Relative speed. Degrees/s for a hinge, m/s for a slider.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub speed: Option<Signal>,
    /// A position servo instead of a speed drive, with response rate in inverse seconds.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub position: Option<Signal>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub gain: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub max_speed: Option<f64>,
    /// Effort cap in N·m (hinge) or N (slider).
    pub max_effort: f64,
}

impl Joint {
    fn is_length(&self) -> bool {
        matches!(self.kind, JointKind::Distance | JointKind::Spring | JointKind::Rope)
    }
}

pub(super) fn check_input(name: &str, signal: &Signal, dim: usize, max: f64) -> Result<()> {
    if let Signal::Sampled { sampled, dims, rate, start } = signal {
        if *dims != dim
            || sampled.is_empty()
            || sampled.len() % dim != 0
            || !rate.is_finite()
            || *rate <= 0.0
            || !start.is_finite()
            || sampled.iter().any(|v| !v.is_finite() || f64::from(*v).abs() > max)
        {
            return err(format!("{name}: need complete finite {dim}-component samples and positive rate"));
        }
    }
    check_signal(name, signal, &[dim])?;
    let invalid = |v: &crate::graph::Value| (0..v.len()).any(|i| !v.get(i).is_finite() || v.get(i).abs() > max);
    if match signal {
        Signal::Keys { keys, .. } => keys.iter().any(|k| invalid(&k.1)),
        Signal::Const(v) => invalid(v),
        _ => false,
    } {
        return err(format!("{name} needs finite values within ±{max}"));
    }
    Ok(())
}

pub(in crate::scene) fn validate_body(path: &str, p: &Physics) -> Result<()> {
    if p.layer.is_some_and(|layer| layer >= 32) {
        return err(format!("{path}.physics.layer must be from 0 to 31"));
    }
    if p.body.as_deref() == Some("none") && (p.layer.is_some() || p.mask.is_some()) {
        return err(format!("{path}: a collision layer or mask requires an active fixed or dynamic body"));
    }
    for (name, sig) in [("force", &p.force), ("torque", &p.torque)] {
        if let Some(s) = sig {
            check_input(&format!("{path}.physics.{name}"), s, 3, 1e9)?;
        }
    }
    for (name, d) in [("linearDamping", p.linear_damping), ("angularDamping", p.angular_damping)] {
        if d.is_some_and(|v| !(0.0..=1e5).contains(&v)) {
            return err(format!("{path}.physics.{name} must be 0 to 100000 per second"));
        }
    }
    if !p.is_body()
        && (p.force.is_some()
            || p.torque.is_some()
            || p.ccd.is_some()
            || p.linear_damping.is_some()
            || p.angular_damping.is_some())
    {
        return err(format!("{path}: force, torque, damping and ccd require a dynamic body"));
    }
    Ok(())
}

pub(in crate::scene) fn validate_world(scene: &Scene, world: &WorldPhysics) -> Result<()> {
    for (name, count) in [("substeps", world.substeps), ("iterations", world.iterations)] {
        if count.is_some_and(|v| !(1..=256).contains(&v)) {
            return err(format!("world.physics.{name} must be an integer from 1 through 256"));
        }
    }
    if world.max_travel.is_some_and(|d| !(1e-6..=10.0).contains(&d)) {
        return err("world.physics.maxTravel must be between 0.000001 and 10 meters");
    }
    if world.checkpoint_seconds.is_some_and(|d| !(0.1..=600.0).contains(&d)) {
        return err("world.physics.checkpointSeconds must be between 0.1 and 600 seconds");
    }
    for (ix, j) in world.joints.iter().enumerate() {
        let at = format!("world.physics.joints[{ix}]");
        if !scene.object(&j.a)?.physics.as_ref().is_some_and(Physics::is_body) {
            return err(format!("{at}.a must name a dynamic body"));
        }
        if let Some(b) = &j.b {
            scene.object(b)?;
            if *b == j.a || body_of(scene, b).is_some_and(|p| p != b) {
                return err(format!("{at}.b must be a different body root or a nonphysical target"));
            }
        }
        for p in [&j.anchor, &j.anchor_b, &j.axis].into_iter().flatten() {
            if p.iter().any(|v| !v.is_finite() || v.abs() > 1e7) {
                return err(format!("{at} needs finite anchor and axis components within ±10000000"));
            }
        }
        let driven = matches!(j.kind, JointKind::Hinge | JointKind::Slider);
        if driven && !j.axis.is_some_and(|a| len(a) > 1e-9) {
            return err(format!("{at}.axis must be a nonzero world direction"));
        }
        if !driven && (j.axis.is_some() || j.limits.is_some() || j.motor.is_some()) {
            return err(format!("{at}: only a hinge or slider has an axis, limits or a motor"));
        }
        if let Some([lo, hi]) = j.limits {
            if !lo.is_finite() || !hi.is_finite() || lo > 0.0 || hi < 0.0 {
                return err(format!("{at}.limits must include the initial position [min ≤ 0, max ≥ 0]"));
            }
        }
        if j.release.is_some_and(|s| !(0.0..=3600.).contains(&s)) {
            return err(format!("{at}.release is a time in seconds from 0 to 3600"));
        }
        if [j.break_force, j.break_torque].into_iter().flatten().any(|v| !(1e-12..=1e15).contains(&v)) {
            return err(format!("{at}: breakForce and breakTorque must be positive and at most 1e15"));
        }
        if j.break_torque.is_some() && !(driven || j.kind == JointKind::Weld) {
            return err(format!("{at}.breakTorque requires a weld, hinge or slider"));
        }
        if let Some(m) = &j.motor {
            let limit = if j.kind == JointKind::Hinge { 36000.0 } else { 100.0 };
            match (&m.speed, &m.position) {
                (Some(speed), None) if m.gain.is_none() && m.max_speed.is_none() => {
                    check_input(&format!("{at}.motor.speed"), speed, 1, limit)?;
                }
                (None, Some(position)) => {
                    check_input(&format!("{at}.motor.position"), position, 1, 1e7)?;
                    if m.gain.is_some_and(|v| !(1e-6..=1e5).contains(&v))
                        || m.max_speed.is_some_and(|v| !(1e-9..=limit).contains(&v))
                    {
                        return err(format!(
                            "{at}.motor needs positive gain up to 100000 and positive maxSpeed up to {limit}"
                        ));
                    }
                }
                _ => {
                    return err(format!(
                        "{at}.motor requires either speed, or position with optional gain and maxSpeed"
                    ))
                }
            }
            if !(1e-12..=1e12).contains(&m.max_effort) {
                return err(format!("{at}.motor.maxEffort must be positive and at most 1e12"));
            }
        }
        if !j.is_length()
            && (j.anchor_b.is_some()
                || j.length.is_some()
                || j.compliance.is_some()
                || j.stiffness.is_some()
                || j.damping.is_some())
        {
            return err(format!(
                "{at}: only distance, spring and rope support anchorB, length, stiffness, compliance and damping"
            ));
        }
        if j.is_length() && j.b.is_none() && j.anchor_b.is_none() {
            return err(format!("{at}: set anchorB for the fixed end in world meters, or specify b"));
        }
        if j.length.is_some_and(|v| !(0.0..=1e7).contains(&v))
            || j.compliance.is_some_and(|v| !(0.0..=1e12).contains(&v))
            || j.stiffness.is_some_and(|v| !(1e-12..=1e12).contains(&v))
            || j.damping.is_some_and(|v| !(0.0..=1e9).contains(&v))
        {
            return err(format!(
                "{at}: length, damping and compliance must be nonnegative and stiffness positive, in SI units"
            ));
        }
        if j.compliance.is_some() && j.stiffness.is_some() {
            return err(format!("{at}: specify either compliance or stiffness"));
        }
        if (j.kind == JointKind::Spring || j.damping.is_some())
            && j.compliance.unwrap_or(0.0) == 0.0
            && j.stiffness.is_none()
        {
            return err(format!("{at}: a spring or damper needs positive compliance or stiffness"));
        }
    }
    Ok(())
}

#[derive(Clone, Debug, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct JointFact {
    pub index: usize,
    /// Distance or slide in meters, hinge in degrees; zero if no free coordinate.
    pub coordinate: f64,
    pub peak_error: f64,
    pub peak_angle_error: f64,
    pub peak_force: f64,
    pub peak_torque: f64,
    pub peak_motor_effort: f64,
    pub detached_at: Option<f64>,
    pub detached_by: Option<String>,
}

impl Sim<'_> {
    /// Derived state rebuilt after restoring a checkpoint, a scheduled
    /// release or a load failure. Multiple joints can suppress the same pair.
    pub(super) fn refresh_links(&mut self) {
        self.next_release = f64::INFINITY;
        self.skip_pairs.clear();
        for b in &mut self.bodies {
            b.attached = false;
        }
        for (j, f) in self.joints.iter().zip(&self.joint_facts) {
            if f.detached_at.is_some() {
                continue;
            }
            if let Some(end) = j.release {
                self.next_release = self.next_release.min(end);
            }
            for path in std::iter::once(&j.a).chain(j.b.iter()) {
                if let Some(&i) = self.names.get(path) {
                    self.bodies[i].attached = true;
                }
            }
            if let Some(b) = j.b.as_deref().filter(|_| !j.collide) {
                if let Some(&i) = self.names.get(&j.a) {
                    let a = self.bodies[i].solid;
                    for (k, _) in self.solids.iter().enumerate().filter(|(_, s)| within(&s.name, b)) {
                        self.skip_pairs.insert((a, k));
                        self.skip_pairs.insert((k, a));
                    }
                }
            }
        }
    }

    pub(super) fn release_due(&mut self, t: f64) {
        if t + 1e-10 < self.next_release {
            return;
        }
        for (j, f) in self.joints.iter().zip(&mut self.joint_facts) {
            if f.detached_at.is_none() && j.release.is_some_and(|end| end <= t + 1e-10) {
                f.detached_at = Some(t);
                f.detached_by = Some("release".into());
            }
        }
        self.refresh_links();
    }
}

struct End {
    anchor: V3,
    rotation: M3,
    angular: V3,
    speed: V3,
}

impl End {
    fn body(b: &Body, anchor: V3) -> Self {
        Self { anchor: add(b.x, mv(&b.r, sub(anchor, b.com0))), rotation: b.r, angular: [0.; 3], speed: [0.; 3] }
    }
    fn fixed(anchor: V3) -> Self {
        Self { anchor, rotation: ID, angular: [0.; 3], speed: [0.; 3] }
    }
    fn moving(sim: &Sim, path: &str, anchor: V3, t: f64, h: f64) -> Self {
        let Some(inv) = sim.resolved.nodes[path].world.inverse() else { return Self::fixed(anchor) };
        let at = |time| super::super::eval::world_at(sim.scene, sim.resolved, path, time).then(&inv);
        let (now, next) = (at(t), at(t + h));
        let x = now.apply(anchor);
        Self {
            anchor: x,
            rotation: now.m,
            angular: mul(spin(&mm(&next.m, &transpose(&now.m))), 1. / h),
            speed: mul(sub(next.apply(anchor), x), 1. / h),
        }
    }
}

/// J·v = n·(v_a - v_b) + ra·ω_a - rb·ω_b. Angular rows have n = 0.
struct Row {
    a: usize,
    b: Option<usize>,
    n: V3,
    ra: V3,
    rb: V3,
    inverse: f64,
    target: f64,
    softness: f64,
    lo: f64,
    hi: f64,
    impulse: f64,
    index: usize,
    motor: bool,
    angular: bool,
}

#[derive(Default)]
pub(super) struct Rows(Vec<Row>);

fn vel(b: &Body, n: V3, torque: V3) -> f64 {
    if b.frozen() {
        0.0
    } else {
        dot(b.v, n) + dot(b.w, torque)
    }
}
fn apply(b: &mut Body, n: V3, torque: V3, impulse: f64) {
    if !b.frozen() {
        b.v = add(b.v, mul(n, impulse * b.inv_mass));
        b.w = add(b.w, b.iinv(mul(torque, impulse)));
    }
}

impl Rows {
    pub(super) fn solve(&mut self, bodies: &mut [Body]) {
        for row in &mut self.0 {
            let relative = vel(&bodies[row.a], row.n, row.ra) - row.b.map_or(0., |b| vel(&bodies[b], row.n, row.rb));
            let delta = (row.target - relative - row.impulse * row.softness) * row.inverse;
            let next = (row.impulse + delta).clamp(row.lo, row.hi);
            let change = next - row.impulse;
            row.impulse = next;
            apply(&mut bodies[row.a], row.n, row.ra, change);
            if let Some(b) = row.b {
                apply(&mut bodies[b], row.n, row.rb, -change);
            }
        }
    }

    pub(super) fn record(&self, sim: &mut Sim, t: f64, h: f64) {
        let mut changed = false;
        for rows in self.0.chunk_by(|a, b| a.index == b.index) {
            let index = rows[0].index;
            let j = &sim.joints[index];
            let f = &mut sim.joint_facts[index];
            let (mut force, mut torque) = ([0.; 3], [0.; 3]);
            for r in rows {
                let effort = r.impulse / h;
                if r.angular {
                    torque = add(torque, mul(r.ra, effort));
                } else {
                    force = add(force, mul(r.n, effort));
                }
                if r.motor {
                    f.peak_motor_effort = f.peak_motor_effort.max(effort.abs());
                }
            }
            let (force, torque) = (len(force), len(torque));
            f.peak_force = f.peak_force.max(force);
            f.peak_torque = f.peak_torque.max(torque);
            let failed = if j.break_force.is_some_and(|cap| force > cap) {
                Some("force")
            } else if j.break_torque.is_some_and(|cap| torque > cap) {
                Some("torque")
            } else {
                None
            };
            if let Some(mode) = failed {
                f.detached_at = Some(t + h);
                f.detached_by = Some(mode.into());
                changed = true;
            }
        }
        if changed {
            sim.refresh_links();
        }
    }
}

fn unit(v: V3) -> V3 {
    mul(v, 1. / len(v).max(1e-12))
}

/// Choose the signed angle nearest the previous unwrapped twist.
fn unwrap(previous: f64, angle: f64) -> f64 {
    angle + std::f64::consts::TAU * ((previous - angle) / std::f64::consts::TAU).round()
}

pub(super) fn compile(sim: &mut Sim, t: f64, h: f64) -> Rows {
    let mut rows = Rows::default();
    for (index, j) in sim.joints.iter().enumerate() {
        if sim.joint_facts[index].detached_at.is_some() {
            continue;
        }
        let Some(a) = sim.names.get(&j.a).copied() else { continue };
        let b = j.b.as_ref().and_then(|name| sim.names.get(name).copied());
        if sim.bodies[a].lost || b.is_some_and(|b| sim.bodies[b].lost) {
            continue;
        }
        let p = j.anchor.unwrap_or(sim.bodies[a].com0);
        let q = if j.is_length() {
            j.anchor_b.unwrap_or_else(|| {
                j.b.as_ref().map_or(p, |path| {
                    let node = &sim.resolved.nodes[path];
                    node.tree.map_or(node.world.t, |bounds| bounds.center())
                })
            })
        } else {
            p
        };
        let from = End::body(&sim.bodies[a], p);
        let to = if let Some(b) = b {
            End::body(&sim.bodies[b], q)
        } else if let Some(path) = &j.b {
            if sim.scene.objects[path].physics.as_ref().is_some_and(Physics::is_body) {
                continue;
            }
            if sim.resolved.nodes[path].moves {
                End::moving(sim, path, q, t, h)
            } else {
                End::fixed(q)
            }
        } else {
            End::fixed(q)
        };
        let gap = sub(from.anchor, to.anchor);
        let f = &mut sim.joint_facts[index];
        let unlimited = [f64::NEG_INFINITY, f64::INFINITY];
        let mut push = |axis: V3, angular: bool, v: f64, softness: f64, limits: [f64; 2], motor: bool| {
            let n = if angular { [0.; 3] } else { axis };
            let lever = |i: usize, pt| if angular { axis } else { cross(sub(pt, sim.bodies[i].x), n) };
            let ra = lever(a, from.anchor);
            // A slider's transverse directions rotate with B so its force acts
            // on B at the projection of A, not at the slider's rest origin.
            let moving = j.kind == JointKind::Slider;
            let at_b = if moving { from.anchor } else { to.anchor };
            let rb = b.map_or([0.; 3], |i| lever(i, at_b));
            let k = |i: usize, r: V3| {
                let u = &sim.bodies[i];
                if u.frozen() {
                    0.
                } else {
                    dot(n, n) * u.inv_mass + dot(r, u.iinv(r))
                }
            };
            let eff = k(a, ra) + b.map_or(0., |i| k(i, rb));
            if eff <= 0. {
                return;
            }
            let fixed_speed = if angular {
                to.angular
            } else if moving {
                add(to.speed, cross(to.angular, gap))
            } else {
                to.speed
            };
            rows.0.push(Row {
                a,
                b,
                n,
                ra,
                rb,
                inverse: 1. / (eff + softness),
                target: v + dot(axis, fixed_speed),
                softness,
                lo: limits[0],
                hi: limits[1],
                impulse: 0.,
                index,
                motor,
                angular,
            });
        };
        let stabilize = |error: f64| (-0.35 * error / h).clamp(-50., 50.);
        if j.is_length() {
            let length = len(gap);
            let error = length - j.length.unwrap_or_else(|| len(sub(p, q)));
            let rope = j.kind == JointKind::Rope;
            f.coordinate = length;
            f.peak_error = f.peak_error.max(if rope { error.max(0.) } else { error.abs() });
            let compliance = j.stiffness.map_or(j.compliance.unwrap_or(0.), |v| 1. / v);
            let divisor = 1. + compliance * j.damping.unwrap_or(0.) / h;
            let bias = if compliance > 0. || (rope && error < 0.) { -error / (h * divisor) } else { stabilize(error) };
            let axis = if length > 1e-10 {
                unit(gap)
            } else if len(sub(p, q)) > 1e-10 {
                unit(sub(p, q))
            } else {
                ID[0]
            };
            push(
                axis,
                false,
                bias,
                compliance / (h * h * divisor),
                if rope { [f64::NEG_INFINITY, 0.] } else { unlimited },
                false,
            );
            continue;
        }
        let axis = unit(j.axis.unwrap_or(ID[0]));
        let n = unit(mv(&to.rotation, axis));
        let refdir = unit(cross(axis, if axis[0].abs() < 0.7 { ID[0] } else { ID[1] }));
        let u = unit(mv(&to.rotation, refdir));
        let v = unit(cross(n, u));
        if j.kind == JointKind::Slider {
            for d in [u, v] {
                push(d, false, stabilize(dot(gap, d)), 0., unlimited, false);
            }
            f.peak_error = f.peak_error.max(len(cross(gap, n)));
        } else {
            for d in ID {
                push(d, false, stabilize(dot(gap, d)), 0., unlimited, false);
            }
            f.peak_error = f.peak_error.max(len(gap));
        }
        if j.kind == JointKind::Ball {
            continue;
        }
        let hinge = j.kind == JointKind::Hinge;
        if hinge {
            let err = cross(n, unit(mv(&from.rotation, axis)));
            for d in [u, v] {
                push(d, true, stabilize(dot(err, d)), 0., unlimited, false);
            }
            f.peak_angle_error = f.peak_angle_error.max(len(err).clamp(0., 1.).asin().to_degrees());
        } else {
            let err = spin(&mm(&from.rotation, &transpose(&to.rotation)));
            for d in ID {
                push(d, true, stabilize(dot(err, d)), 0., unlimited, false);
            }
            f.peak_angle_error = f.peak_angle_error.max(len(err).to_degrees());
        }
        if j.kind == JointKind::Weld {
            continue;
        }
        let scale = if hinge { 1f64.to_radians() } else { 1. };
        let x = if hinge {
            let dir = mv(&from.rotation, refdir);
            unwrap(f.coordinate * scale, dot(v, dir).atan2(dot(u, dir)))
        } else {
            dot(gap, n)
        };
        f.coordinate = x / scale;
        if let Some(m) = &j.motor {
            let cap = m.max_effort * h;
            let speed = if let Some(target) = &m.position {
                let limit = m.max_speed.unwrap_or(if hinge { 720. } else { 10. }) * scale;
                let response = -(-m.gain.unwrap_or(16.) * h).exp_m1() / h;
                ((target.scalar(t) * scale - x) * response).clamp(-limit, limit)
            } else {
                m.speed.as_ref().map_or(0., |s| s.scalar(t)) * scale
            };
            push(n, hinge, speed, 0., [-cap, cap], true);
        }
        if let Some([lo, hi]) = j.limits {
            let (lo, hi) = (lo * scale, hi * scale);
            let error = x - x.clamp(lo, hi);
            if hinge {
                f.peak_angle_error = f.peak_angle_error.max(error.abs() / scale);
            } else {
                f.peak_error = f.peak_error.max(error.abs());
            }
            // Predictive stops limit the travel in this step too.
            push(n, hinge, if x > lo { (lo - x) / h } else { stabilize(x - lo) }, 0., [0., f64::INFINITY], false);
            push(n, hinge, if x < hi { (hi - x) / h } else { stabilize(x - hi) }, 0., [f64::NEG_INFINITY, 0.], false);
        }
    }
    rows
}
