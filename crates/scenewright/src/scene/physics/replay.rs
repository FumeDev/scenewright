//! Restart at a 120 Hz pose boundary, retaining the solver history that a pose
//! alone does not contain (warm impulses, unwrapped angles, sleeping, etc.).
use super::*;
use crate::graph::{Loop, Signal};
use std::hash::{Hash, Hasher};

#[derive(Clone, Debug, Serialize, Deserialize)]
struct BodyState {
    v: V3,
    w: V3,
    started: bool,
    asleep: bool,
    quiet: f64,
    lost: bool,
    touching: Vec<usize>,
    held: bool,
    penetration: f64,
    impulse: f64,
    splits: usize,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub(super) struct Checkpoint {
    pub(super) k: usize,
    pub(super) steps: usize,
    pub(super) drives: u64,
    states: Vec<BodyState>,
    contacts: Vec<(usize, usize, usize, f64, V3)>,
    moving: Vec<(usize, M3, V3)>,
    joints: Vec<JointFact>,
    pub(super) facts: Vec<Fact>,
    last_h: f64,
}

impl Checkpoint {
    pub(super) fn save(k: usize, steps: usize, drives: u64, s: &Sim, facts: &[Fact]) -> Self {
        let states = s
            .bodies
            .iter()
            .map(|b| BodyState {
                v: b.v,
                w: b.w,
                started: b.started,
                asleep: b.asleep,
                quiet: b.quiet,
                lost: b.lost,
                touching: b.touching.clone(),
                held: b.held,
                penetration: b.penetration,
                impulse: b.impulse,
                splits: b.splits,
            })
            .collect();
        let moving = s
            .solids
            .iter()
            .enumerate()
            .filter(|(_, s)| matches!(s.kind, Kind::Moving(..)))
            .map(|(i, s)| (i, s.now.m, s.now.t))
            .collect();
        Self {
            k,
            steps,
            drives,
            states,
            contacts: s.last.clone(),
            moving,
            joints: s.joint_facts.clone(),
            facts: facts.to_vec(),
            last_h: s.last_h,
        }
    }

    pub(super) fn restore(&self, s: &mut Sim, poses: &[[f64; 12]]) -> bool {
        if self.states.len() != s.bodies.len()
            || poses.len() != s.bodies.len()
            || self.facts.len() != s.bodies.len()
            || self.joints.len() != s.joints.len()
            || self.moving.iter().any(|(i, _, _)| *i >= s.solids.len())
        {
            return false;
        }
        for ((b, c), p) in s.bodies.iter_mut().zip(&self.states).zip(poses) {
            b.x = [p[0], p[1], p[2]];
            b.r = [[p[3], p[4], p[5]], [p[6], p[7], p[8]], [p[9], p[10], p[11]]];
            b.v = c.v;
            b.w = c.w;
            b.started = c.started;
            b.asleep = c.asleep;
            b.quiet = c.quiet;
            b.lost = c.lost;
            b.touching.clone_from(&c.touching);
            b.held = c.held;
            b.penetration = c.penetration;
            b.impulse = c.impulse;
            b.splits = c.splits;
        }
        for &(i, m, t) in &self.moving {
            let solid = &mut s.solids[i];
            solid.now = Affine { m, t };
            solid.back = solid.now.inverse().unwrap_or(Affine::IDENTITY);
        }
        s.joint_facts.clone_from(&self.joints);
        s.refresh_links();
        s.last.clone_from(&self.contacts);
        s.last_h = self.last_h;
        true
    }
}

/// Inputs whose prior segments can be retained across curve edits.
pub(super) struct Inputs<'a>(Vec<&'a Signal>);

impl<'a> Inputs<'a> {
    pub(super) fn new(scene: &'a Scene) -> Self {
        let mut signals = Vec::new();
        for p in scene.objects.values().filter_map(|o| o.physics.as_ref()) {
            signals.extend(p.force.iter());
            signals.extend(p.torque.iter());
        }
        for j in scene.world.physics.iter().flat_map(|p| p.joints.iter()) {
            if let Some(m) = &j.motor {
                signals.extend(m.speed.iter());
                signals.extend(m.position.iter());
            }
        }
        Self(signals)
    }

    /// The first key at or past t is needed too, as the end of a segment.
    /// Repeating signals can wrap to the start, so compare the entire curve.
    pub(super) fn prefix(&self, t: f64) -> u64 {
        let mut h = std::collections::hash_map::DefaultHasher::new();
        for sig in &self.0 {
            match sig {
                Signal::Keys { keys, r#loop: Loop::None } => {
                    1.hash(&mut h);
                    let count = (keys.partition_point(|k| k.0 < t) + 1).min(keys.len());
                    serde_json::to_vec(&keys[..count]).unwrap_or_default().hash(&mut h);
                }
                Signal::Sampled { sampled, rate, start, dims } => {
                    2.hash(&mut h);
                    (rate.to_bits(), start.to_bits(), dims).hash(&mut h);
                    let n = (((t - start) * rate).max(0.).ceil() as usize).saturating_add(1);
                    let count = n.saturating_mul(*dims).min(sampled.len());
                    count.hash(&mut h);
                    for x in &sampled[..count] {
                        x.to_bits().hash(&mut h);
                    }
                }
                _ => {
                    3.hash(&mut h);
                    serde_json::to_vec(sig).unwrap_or_default().hash(&mut h);
                }
            }
        }
        h.finish()
    }
}

/// Hash the structural inputs including the presence of drives, separately
/// from their time-varying values. Never reuse an on-disk run for a model
/// with external buffers which may change without any document edit.
pub(super) fn identity(scene: &Scene) -> Option<u64> {
    // Pure rigid snapshots omit the particle positions, velocities and pin state
    // required to resume a two-way solve. Recompute its history from the start.
    if scene.objects.values().any(|o|o.cloth.as_ref().is_some_and(|c|c.two_way)){return None}
    let mut h = std::collections::hash_map::DefaultHasher::new();
    (VERSION, &scene.dir).hash(&mut h);
    for (path, obj) in &scene.objects {
        if matches!(obj.shape, Some(crate::scene::Shape::Model { .. })) {
            return None;
        }
        path.hash(&mut h);
        let mut copy;
        let shape = if obj.physics.as_ref().is_some_and(|p| p.force.is_some() || p.torque.is_some()) {
            copy = obj.clone();
            if let Some(p) = &mut copy.physics {
                for sig in p.force.iter_mut().chain(p.torque.iter_mut()) {
                    *sig = Signal::constant(0.);
                }
            }
            &copy
        } else {
            obj
        };
        serde_json::to_vec(shape).ok()?.hash(&mut h);
    }
    let mut world = scene.world.physics.clone();
    if let Some(p) = &mut world {
        for m in p.joints.iter_mut().filter_map(|j| j.motor.as_mut()) {
            for sig in m.speed.iter_mut().chain(m.position.iter_mut()) {
                *sig = Signal::constant(0.);
            }
        }
    }
    serde_json::to_vec(&(&scene.fields, &scene.definitions, &scene.world.ground, world)).ok()?.hash(&mut h);
    Some(h.finish())
}
