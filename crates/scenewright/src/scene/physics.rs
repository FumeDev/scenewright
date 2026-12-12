//! Physics: objects that fall, collide, slide, bounce and come to rest over the scene's time.
//!
//! An object with a `physics` field is a rigid body (with everything below it). Every other
//! shape in the scene is something it can hit: still ones stand, keyframed ones push. The motion
//! is not stored in the document — the document says what the bodies are and how they start, and
//! the same arithmetic gives the same motion every time, so it is worked out when asked for
//! (and kept on disk until the scene changes).
//!
//! The method is position-based rigid body dynamics in small steps (Müller et al. 2020): bodies
//! are points on their surfaces, everything is also a distance field, a point found inside a field
//! is pushed out along the field's slope with the push shared by mass and turning, friction takes
//! back what the contact slid, and velocities are read from where things ended up.

use std::sync::Arc;

use serde::{Deserialize, Serialize};

use super::eval::{Aabb, Affine, Resolved};
use super::settle::{add, cross, describe, dot, len, mm, mul, mv, spin, sub, transpose, turn, Field, ID, M3};
use super::{within, Scene, V3};

mod joints;
pub use joints::{Joint, JointFact, JointKind, Motor};
pub(super) use joints::{validate_body, validate_world};
mod sweep;
mod replay;
mod deform;
pub use deform::deformation;
mod cloth;
pub use cloth::{Cloth, ClothBake, ClothFact, Pin, cloth_track};

/// Poses are kept this many times a second and read between.
pub const RATE: f64 = 120.0;
const VERSION: &str = "physics-32";

/// What happened to one body, as facts.
#[derive(Clone, Debug, Default, Serialize, Deserialize)]
pub struct Fact {
    pub path: String,
    pub mass: f64,
    /// When it first touched something, and what.
    pub first_hit: Option<(f64, String)>,
    /// When it came to rest for the last time (`None`: still moving at the end).
    pub rest_at: Option<f64>,
    pub rests_on: Vec<String>,
    /// Its middle at the start and at the end.
    pub from: V3,
    pub to: V3,
    pub turned: f64,
    pub top_speed: f64,
    pub end_speed: f64,
    /// When it fell out of the world, if it did.
    pub lost: Option<f64>,
    /// Shaking: the most it went back and forth within half a second while staying in place
    /// (within 5 mm), as meters travelled at its edge in frames that undid the frame before (0
    /// when it never reversed three times in fifteen frames), and when that half second began.
    #[serde(default)]
    pub shake: f64,
    #[serde(default)]
    pub shake_at: f64,
    /// How many half seconds it shook in.
    #[serde(default)]
    pub shake_for: f64,
    /// Translational plus rotational kinetic energy in joules.
    pub peak_kinetic_j: f64,
    pub end_kinetic_j: f64,
    pub peak_penetration_m: f64,
    /// Largest normal impulse at any individual contact, in N s.
    pub peak_impulse_ns: f64,
    pub end_velocity: V3,
    pub end_spin_deg: V3,
    pub ccd_splits: usize,
}

/// Motion as it is seen: thirty looks a second.
pub const LOOKS: usize = 4;

/// How much a body shakes: frame-to-frame steps that go back on the step before, which is what
/// reads as flicker (a bounce reverses once; a thing that cannot make up its mind reverses all the time).
fn shaking(samples: &[Vec<[f64; 12]>], i: usize, reach: f64) -> (f64, f64, f64) {
    let pose = |s: &[f64; 12]| -> (V3, M3) { ([s[0], s[1], s[2]], [[s[3], s[4], s[5]], [s[6], s[7], s[8]], [s[9], s[10], s[11]]]) };
    let looks: Vec<(V3, M3)> = samples.iter().step_by(LOOKS).map(|s| pose(&s[i])).collect();
    // Each step as a move and a turn; a step undoes the last when either points the other way.
    let steps: Vec<(V3, V3)> = looks.windows(2).map(|w| (sub(w[1].0, w[0].0), mul(spin(&mm(&w[1].1, &transpose(&w[0].1))), reach))).collect();
    let back: Vec<f64> = (0..steps.len())
        .map(|k| {
            if k == 0 {
                return 0.0;
            }
            let (a, b) = (steps[k - 1], steps[k]);
            let m = if dot(a.0, b.0) < 0.0 { len(b.0).min(len(a.0)) } else { 0.0 };
            let t = if dot(a.1, b.1) < 0.0 { len(b.1).min(len(a.1)) } else { 0.0 };
            m + t
        })
        .collect();
    let (mut worst, mut at, mut windows) = (0.0, 0.0, 0.0);
    let span = (RATE as usize / LOOKS) / 2;
    let mut k = 0;
    while k + span <= back.len() {
        let w = &back[k..k + span];
        let total: f64 = w.iter().sum();
        // (Only while it stays where it is: a thing tumbling across the floor is not flickering.)
        let (first, last) = (looks[k], looks[k + span]);
        let net = len(sub(last.0, first.0)) + len(spin(&mm(&last.1, &transpose(&first.1)))) * reach;
        if w.iter().filter(|b| **b > 2e-5).count() >= 3 && total > 2e-4 && net < 0.005 {
            windows += 1.0;
            if total > worst {
                (worst, at) = (total, k as f64 * LOOKS as f64 / RATE);
            }
        }
        k += span;
    }
    (worst, at, windows * 0.5)
}

/// A simulation, done: where every body is at every moment up to `until`.
#[derive(Clone, Debug, Default, Serialize, Deserialize)]
pub struct Baked {
    pub until: f64,
    pub bodies: Vec<String>,
    com: Vec<V3>,
    /// [sample][body]: the middle (3) and the turn (9, rows).
    samples: Vec<Vec<[f64; 12]>>,
    pub facts: Vec<Fact>,
    pub joints: Vec<JointFact>,
    pub steps: usize,
    /// Checkpoint time at which this solve resumed. Zero for a cold start.
    pub resumed_at: f64,
    checkpoints: Vec<replay::Checkpoint>,
    identity: Option<u64>,
    /// Jointly integrated surfaces live in the in-memory sample cache.
    #[serde(skip)]
    surfaces: cloth::Tracks,
    /// Things that could not take part, and why.
    pub notes: Vec<String>,
    pub seconds: f64,
}

impl Baked {
    pub fn checkpoint_times(&self) -> Vec<f64> {
        self.checkpoints.iter().map(|p| p.k as f64 / RATE).collect()
    }

    /// Extend a solve, or redo its affected tail after a drive edit. A
    /// structural or unsupported change falls back to the initial state.
    pub fn resume(&self, scene: &Scene, resolved: &Resolved, until: f64) -> Self {
        simulate(scene, resolved, until, replay::identity(scene), Some(self))
    }

    fn valid_for(&self, identity: Option<u64>, until: f64, scene: &Scene) -> bool {
        identity.is_some() && self.identity == identity && (self.until - (until * RATE).ceil() / RATE).abs() < 1e-6
            && !self.samples.is_empty() && self.com.len() == self.bodies.len()
            && self.samples.iter().all(|s| s.len() == self.bodies.len())
            && self.checkpoints.last().is_some_and(|p| p.k.checked_add(1) == Some(self.samples.len())
                && p.drives == replay::Inputs::new(scene).prefix(self.until))
    }

    /// How `body` has moved from where it started, at time `t`: applied after its place at rest.
    pub fn about(&self, body: &str, t: f64) -> Option<Affine> {
        let i = self.bodies.iter().position(|b| b == body)?;
        if self.samples.is_empty() {
            return None;
        }
        let f = (t.max(0.0) * RATE).min((self.samples.len() - 1) as f64);
        let k = (f.floor() as usize).min(self.samples.len() - 1);
        let (a, b) = (&self.samples[k][i], &self.samples[(k + 1).min(self.samples.len() - 1)][i]);
        let u = f - k as f64;
        let pose = |s: &[f64; 12]| -> (V3, M3) { ([s[0], s[1], s[2]], [[s[3], s[4], s[5]], [s[6], s[7], s[8]], [s[9], s[10], s[11]]]) };
        let ((xa, ra), (xb, rb)) = (pose(a), pose(b));
        let x = add(xa, mul(sub(xb, xa), u));
        let r = mm(&turn(mul(spin(&mm(&rb, &transpose(&ra))), u)), &ra);
        Some(Affine { m: r, t: sub(x, mv(&r, self.com[i])) })
    }
}

struct Part {
    field: Field,
    back: Affine,
    scale: f64,
    /// If it is a box: the box itself, as it stands at rest.
    brick: Option<Brick>,
}

/// A box in the world: its middle, its three directions, and how far it reaches along each.
#[derive(Clone, Copy)]
struct Brick {
    c: V3,
    u: [V3; 3],
    h: V3,
}

fn brick_of(shape: &super::Shape, world: &Affine) -> Option<Brick> {
    let super::Shape::Box { size, .. } = shape else { return None };
    let mut u = [[0.0; 3]; 3];
    let mut h = [0.0; 3];
    for j in 0..3 {
        let col = [world.m[0][j], world.m[1][j], world.m[2][j]];
        let l = len(col);
        if l < 1e-12 {
            return None;
        }
        u[j] = mul(col, 1.0 / l);
        h[j] = size[j] / 2.0 * l;
    }
    // (A box sheared by an uneven scale under a turn is not a box.)
    if dot(u[0], u[1]).abs() > 1e-6 || dot(u[0], u[2]).abs() > 1e-6 || dot(u[1], u[2]).abs() > 1e-6 {
        return None;
    }
    Some(Brick { c: world.t, u, h })
}

/// For physics a box is a box: rounded edges and cushioned faces are for the eye.
fn sharp(shape: &super::Shape) -> std::borrow::Cow<'_, super::Shape> {
    match shape {
        super::Shape::Box { size, radius, soft } if *radius != 0.0 || *soft != 0.0 => std::borrow::Cow::Owned(super::Shape::Box { size: *size, radius: 0.0, soft: 0.0 }),
        other => std::borrow::Cow::Borrowed(other),
    }
}

/// Where two boxes meet, the textbook way: the direction along which they overlap least (a
/// face of one, or an edge of each crossed), and on a face, the other's nearest face cut to it.
/// Each place is (where, the way `a` must go, how deep, a name that stays the same while the
/// two rest). Nothing is found when they are more than `skin` apart.
fn bricks_meet(a: &Brick, b: &Brick, skin: f64, out: &mut Vec<(V3, V3, f64, usize)>) {
    let d = sub(a.c, b.c);
    let reach = |k: &Brick, l: V3| (0..3).map(|i| k.h[i] * dot(k.u[i], l).abs()).sum::<f64>();
    // (which box, which of its directions, how far apart along it)
    let mut face: (usize, usize, f64) = (0, 0, f64::NEG_INFINITY);
    for (who, k) in [(0, a), (1, b)] {
        for i in 0..3 {
            let apart = dot(d, k.u[i]).abs() - reach(a, k.u[i]) - reach(b, k.u[i]);
            if apart > skin {
                return;
            }
            if apart > face.2 {
                face = (who, i, apart);
            }
        }
    }
    let mut edge: (usize, usize, f64, V3) = (0, 0, f64::NEG_INFINITY, [0.0; 3]);
    for i in 0..3 {
        for j in 0..3 {
            let l = cross(a.u[i], b.u[j]);
            let ll = len(l);
            if ll < 1e-4 {
                continue;
            }
            let l = mul(l, 1.0 / ll);
            let apart = dot(d, l).abs() - reach(a, l) - reach(b, l);
            if apart > skin {
                return;
            }
            if apart > edge.2 {
                edge = (i, j, apart, l);
            }
        }
    }
    let small = a.h.iter().chain(b.h.iter()).cloned().fold(f64::INFINITY, f64::min);
    if edge.2 > face.2 + 0.02 * small + 1e-5 {
        // Edge against edge: one place, between the nearest points of the two edges.
        let (i, j, apart, l) = edge;
        let n = if dot(l, d) < 0.0 { mul(l, -1.0) } else { l };
        let mut pa = a.c;
        let mut pb = b.c;
        for m in 0..3 {
            if m != i {
                pa = sub(pa, mul(a.u[m], a.h[m] * dot(a.u[m], n).signum()));
            }
            if m != j {
                pb = add(pb, mul(b.u[m], b.h[m] * dot(b.u[m], n).signum()));
            }
        }
        let (ua, ub, w) = (a.u[i], b.u[j], sub(pa, pb));
        let (bb, dd, ee) = (dot(ua, ub), dot(ua, w), dot(ub, w));
        let den = 1.0 - bb * bb;
        let sa = if den > 1e-9 { ((bb * ee - dd) / den).clamp(-a.h[i], a.h[i]) } else { 0.0 };
        let sb = (ee + bb * sa).clamp(-b.h[j], b.h[j]);
        let p = mul(add(add(pa, mul(ua, sa)), add(pb, mul(ub, sb))), 0.5);
        out.push((p, n, -apart, 5_000_000 + i * 3 + j));
        return;
    }
    // Face against something: the box whose face it is, and the other's face that looks at it.
    let (who, k, _) = face;
    let (r, o) = if who == 0 { (a, b) } else { (b, a) };
    let toward = sub(o.c, r.c);
    let n_ref = mul(r.u[k], if dot(toward, r.u[k]) < 0.0 { -1.0 } else { 1.0 });
    let m = (0..3).max_by(|x, y| dot(o.u[*x], n_ref).abs().total_cmp(&dot(o.u[*y], n_ref).abs())).expect("three");
    let o_n = mul(o.u[m], if dot(o.u[m], n_ref) > 0.0 { -1.0 } else { 1.0 });
    let (m1, m2) = ((m + 1) % 3, (m + 2) % 3);
    let center = add(o.c, mul(o_n, o.h[m]));
    let mut poly: Vec<V3> = [(1.0, 1.0), (-1.0, 1.0), (-1.0, -1.0), (1.0, -1.0)].iter().map(|(x, y)| add(center, add(mul(o.u[m1], x * o.h[m1]), mul(o.u[m2], y * o.h[m2])))).collect();
    for axis in [(k + 1) % 3, (k + 2) % 3] {
        for side in [1.0, -1.0] {
            // Keep what is on the inner side of this edge of the face.
            let inside = |p: V3| r.h[axis] - side * dot(sub(p, r.c), r.u[axis]);
            let mut next = Vec::with_capacity(poly.len() + 2);
            for q in 0..poly.len() {
                let (p0, p1) = (poly[q], poly[(q + 1) % poly.len()]);
                let (d0, d1) = (inside(p0), inside(p1));
                if d0 >= 0.0 {
                    next.push(p0);
                }
                if (d0 >= 0.0) != (d1 >= 0.0) {
                    next.push(add(p0, mul(sub(p1, p0), d0 / (d0 - d1))));
                }
            }
            poly = next;
            if poly.is_empty() {
                return;
            }
        }
    }
    let n = if who == 0 { mul(n_ref, -1.0) } else { n_ref };
    for p in poly {
        let depth = r.h[k] - dot(sub(p, r.c), n_ref);
        if depth > -skin {
            // Named by where it is on the other box, to half a millimeter.
            let q = sub(p, o.c);
            let name = [0, 1, 2].map(|j| (dot(q, o.u[j]) / 0.0005).round() as i64);
            let id = (name[0].wrapping_mul(73_856_093) ^ name[1].wrapping_mul(19_349_663) ^ name[2].wrapping_mul(83_492_791)).rem_euclid(900_000_000) as usize;
            out.push((p, n, depth, 6_000_000 + who * 1_000_000_000 + id));
        }
    }
}

enum Kind {
    Fixed,
    /// Keyframed: its path, and its place at rest undone.
    Moving(String, Affine),
    Body(usize),
}

#[derive(Clone, Copy)]
struct Filter { bit: u32, mask: u32 }

impl Filter {
    const DEFAULT: Filter = Filter { bit: 1, mask: u32::MAX };
    fn accepts(self, other: Filter) -> bool {
        (self.bit & other.mask) != 0 && (other.bit & self.mask) != 0
    }
}

/// Something that takes up room: its shapes as fields and as points, as they stand at t = 0.
struct Solid {
    name: String,
    filter: Filter,
    parts: Vec<Part>,
    points: Vec<V3>,
    /// Round parts of a body, exactly: a middle and a radius. (Points on a ball make it a
    /// polyhedron, which rolls like one.)
    balls: Vec<(V3, f64)>,
    bounds: Aabb,
    friction: f64,
    bounce: f64,
    kind: Kind,
    /// For a moving one: from rest to now, back, and from rest to the step before.
    now: Affine,
    back: Affine,
    prev: Affine,
}

struct Body {
    solid: usize,
    com0: V3,
    local: Vec<V3>,
    x: V3,
    r: M3,
    v: V3,
    w: V3,
    /// Speeds that only undo overlap: used for one step and forgotten, so pushing things apart adds no motion.
    pv: V3,
    pw: V3,
    inv_mass: f64,
    /// Resistance to turning about each of its axes, per unit of mass.
    inertia: V3,
    reach: f64,
    start: f64,
    kick: (V3, V3),
    started: bool,
    asleep: bool,
    quiet: f64,
    lost: bool,
    /// What it touched in the last step it touched anything (solid indices; MAX is the ground).
    touching: Vec<usize>,
    held: bool,
    external: super::Physics,
    attached: bool,
    penetration: f64,
    impulse: f64,
    splits: usize,
}

impl Body {
    fn kinetic(&self) -> f64 {
        if self.frozen() {
            return 0.;
        }
        let w = mv(&transpose(&self.r), self.w);
        0.5 / self.inv_mass * (dot(self.v, self.v) + dot(self.inertia, w.map(|x| x*x)))
    }
    fn frozen(&self) -> bool {
        !self.started || self.asleep || self.lost
    }
    fn iinv(&self, t: V3) -> V3 {
        let b = mv(&transpose(&self.r), t);
        mul(mv(&self.r, [b[0] / self.inertia[0], b[1] / self.inertia[1], b[2] / self.inertia[2]]), self.inv_mass)
    }
    /// How easily a push along `n` at `p` moves it.
    fn give(&self, p: V3, n: V3) -> f64 {
        if self.frozen() {
            return 0.0;
        }
        let rn = cross(sub(p, self.x), n);
        self.inv_mass + dot(rn, self.iinv(rn))
    }
    fn kick_at(&mut self, p: V3, n: V3, amount: f64) {
        if self.frozen() {
            return;
        }
        let turnby = self.iinv(cross(sub(p, self.x), n));
        self.v = add(self.v, mul(n, amount * self.inv_mass));
        self.w = add(self.w, mul(turnby, amount));
    }
    fn nudge_at(&mut self, p: V3, n: V3, amount: f64) {
        if self.frozen() {
            return;
        }
        let turnby = self.iinv(cross(sub(p, self.x), n));
        self.pv = add(self.pv, mul(n, amount * self.inv_mass));
        self.pw = add(self.pw, mul(turnby, amount));
    }
    fn speed_at(&self, p: V3) -> V3 {
        if self.frozen() { [0.0; 3] } else { add(self.v, cross(self.w, sub(p, self.x))) }
    }
    fn nudge_speed_at(&self, p: V3) -> V3 {
        if self.frozen() { [0.0; 3] } else { add(self.pv, cross(self.pw, sub(p, self.x))) }
    }
    /// A point now, as it was at rest.
    fn to_rest(&self, p: V3) -> V3 {
        add(self.com0, mv(&transpose(&self.r), sub(p, self.x)))
    }
}

/// One place where a body is against something: `n` is the way the body must go.
struct Contact {
    body: usize,
    other: usize,
    /// Which point of which of the two this is, so it is known again next step.
    id: usize,
    p: V3,
    n: V3,
    t: [V3; 2],
    depth: f64,
    /// The speed along `n` the two should part at.
    want: f64,
    friction: f64,
    /// How easily they move apart along n and along each tangent.
    k: [f64; 3],
    /// What has been applied so far, along n, each tangent, and to undo overlap.
    done: [f64; 4],
}

struct Sim<'a> {
    scene: &'a Scene,
    resolved: &'a Resolved,
    solids: Vec<Solid>,
    bodies: Vec<Body>,
    gravity: V3,
    ground: Option<(f64, f64)>,
    floor: f64,
    /// The last step's contacts: who, where, and what held them — a stack is held by nearly the
    /// same forces from one step to the next, so each step starts from the last one's answer.
    last: Vec<(usize, usize, usize, f64, V3)>,
    names: std::collections::BTreeMap<String, usize>,
    joints: Vec<Joint>,
    joint_facts: Vec<JointFact>,
    skip_pairs: std::collections::HashSet<(usize, usize)>,
    iterations: usize,
    sweeps: bool,
    last_h: f64,
    next_release: f64,
}

const GROUND: usize = usize::MAX;

impl Sim<'_> {
    fn can_hit(&self, mine: usize, other: usize) -> bool {
        let filter = self.solids.get(other).map_or(Filter::DEFAULT, |s| s.filter);
        self.solids[mine].filter.accepts(filter)
            && (self.skip_pairs.is_empty() || !self.skip_pairs.contains(&(mine, other)))
    }

    /// How far `p` is from the surface of solid `s` (negative inside).
    fn dist(&self, s: usize, p: V3) -> f64 {
        let solid = &self.solids[s];
        let q = match &solid.kind {
            Kind::Fixed => p,
            Kind::Moving(..) => solid.back.apply(p),
            Kind::Body(b) => self.bodies[*b].to_rest(p),
        };
        solid.parts.iter().map(|part| part.field.at(part.back.apply(q)) * part.scale).fold(f64::INFINITY, f64::min)
    }

    /// Which way is out of solid `s` at `p`.
    fn out_of(&self, s: usize, p: V3, _d: f64, e: f64) -> Option<V3> {
        // One-sided gradients add a spurious tangential impulse when a
        // sphere strikes a face head-on. Center the finite difference.
        let g = ID.map(|axis| {
            let step = mul(axis, e);
            self.dist(s, add(p, step)) - self.dist(s, sub(p, step))
        });
        let l = len(g);
        (l > 1e-12).then(|| mul(g, 1.0 / l))
    }

    /// Solid `s`'s boxes as they stand now, if boxes are all it is made of.
    fn bricks(&self, s: usize) -> Option<Vec<Brick>> {
        let solid = &self.solids[s];
        solid
            .parts
            .iter()
            .map(|part| {
                let k = part.brick?;
                Some(match &solid.kind {
                    Kind::Fixed => k,
                    Kind::Moving(..) => {
                        let m = &solid.now.m;
                        Brick { c: solid.now.apply(k.c), u: k.u.map(|u| mv(m, u)).map(|u| mul(u, 1.0 / len(u).max(1e-12))), h: k.h }
                    }
                    Kind::Body(b) => {
                        let b = &self.bodies[*b];
                        Brick { c: add(b.x, mv(&b.r, sub(k.c, b.com0))), u: k.u.map(|u| mv(&b.r, u)), h: k.h }
                    }
                })
            })
            .collect()
    }

    fn body_of(&self, s: usize) -> Option<usize> {
        match self.solids.get(s).map(|s| &s.kind) {
            Some(Kind::Body(b)) => Some(*b),
            _ => None,
        }
    }

    fn give(&self, s: usize, p: V3, n: V3) -> f64 {
        self.body_of(s).map(|b| self.bodies[b].give(p, n)).unwrap_or(0.0)
    }

    fn speed_at(&self, s: usize, p: V3, h: f64) -> V3 {
        match self.solids.get(s).map(|s| (&s.kind, s)) {
            Some((Kind::Body(b), _)) => self.bodies[*b].speed_at(p),
            Some((Kind::Moving(..), solid)) => mul(sub(p, solid.prev.apply(solid.back.apply(p))), 1.0 / if self.last_h > 0. { self.last_h } else { h }),
            _ => [0.0; 3],
        }
    }

    fn surface(&self, s: usize) -> (f64, f64) {
        match self.solids.get(s) {
            Some(solid) => (solid.friction, solid.bounce),
            None => self.ground.unwrap_or((0.5, 0.2)),
        }
    }

    /// Everywhere body `i` is into `other`, kept as at most four places: the deepest, and the
    /// ones that spread furthest from it. Four hold a box on a floor as surely as forty, and
    /// far fewer equations make a stack that stands.
    fn meet_all(&mut self, i: usize, other: usize, hits: &mut Vec<(V3, V3, f64, usize)>, skin: f64, h: f64, contacts: &mut Vec<Contact>) {
        // A point a hair inside, beside ones well inside, is on an edge or a corner of the other:
        // which way is out of it there is anyone's guess, so it is not asked.
        let most = hits.iter().map(|h| h.2).fold(f64::NEG_INFINITY, f64::max);
        hits.retain(|h| skin == 0.0 || h.2 <= 0.0 || h.2 >= most * 0.1);
        if hits.is_empty() {
            return;
        }
        // Four that face the way the deepest does, spread as far as they go; and two of any that
        // face another way (a corner pressed into a corner touches two walls).
        // (Starting from the point that bore the most a step ago, if it is still among them and
        // still pressed: the same four are then chosen as long as nothing changes.)
        let bore = self.last.iter().filter(|l| l.0 == i && l.1 == other && l.3 > 0.0).max_by(|a, b| a.3.total_cmp(&b.3)).and_then(|l| hits.iter().position(|h| h.3 == l.2 && h.2 > -1e-4));
        // A point beside an edge of the other is told "out is that way" by whichever of the
        // edge's two faces it happens to be a hair nearer: a direction that is noise, and a
        // different noise each step. The pair as a whole knows better: the way most of its points
        // agree on. A point takes that way instead of its own when, a hair further that way, it
        // is that hair further out — which is what it means for that to be the way out there.
        if other != GROUND && skin > 0.0 && hits.len() > 1 {
            let mine = self.bodies[i].solid;
            let agreed = (0..hits.len()).map(|a| (a, hits.iter().map(|h| dot(hits[a].1, h.1)).sum::<f64>())).max_by(|a, b| a.1.total_cmp(&b.1)).expect("not empty").0;
            let main = hits[agreed].1;
            let hair = 2.0 * skin;
            for k in 0..hits.len() {
                let (p, n, depth, id) = hits[k];
                if dot(n, main) > 0.99999 || (1_000_000..3_000_000).contains(&id) {
                    continue;
                }
                let out = |far: f64| if id >= 3_000_000 { self.dist(mine, sub(p, mul(main, far))) } else { self.dist(other, add(p, mul(main, far))) };
                let (one, two) = (out(hair), out(2.0 * hair));
                let _ = depth;
                if one > 0.0 && (two - one) / hair > 0.98 {
                    hits[k].1 = main;
                    hits[k].2 = hair - one;
                }
            }
        }
        let deepest = (0..hits.len()).max_by(|a, b| hits[*a].2.total_cmp(&hits[*b].2)).expect("not empty");
        let deepest = bore.filter(|k| *k < hits.len()).unwrap_or(deepest);
        let facing = |k: usize| dot(hits[k].1, hits[deepest].1) > 0.7;
        // Those that touch come before those that are only near: a contact that bears nothing
        // must not take the place of one that bears weight.
        let touching = |k: usize, top: f64| hits[k].2 >= top - 1e-4;
        let mut keep: Vec<usize> = vec![deepest];
        for group in [true, false] {
            let from = keep.len();
            let room = if group { 4 } else { from + 2 };
            if !group {
                match (0..hits.len()).filter(|k| !facing(*k)).max_by(|a, b| hits[*a].2.total_cmp(&hits[*b].2)) {
                    Some(k) => keep.push(k),
                    None => break,
                }
            }
            let start = if group { 0 } else { from };
            let top = (0..hits.len()).filter(|k| facing(*k) == group).map(|k| hits[k].2).fold(f64::NEG_INFINITY, f64::max);
            // Those that held last step and still touch hold again: on a flat face twenty points
            // are as deep as each other, and choosing afresh each step would never choose the same.
            for l in self.last.iter().filter(|l| l.0 == i && l.1 == other) {
                if keep.len() >= room {
                    break;
                }
                if let Some(k) = hits.iter().position(|h| h.3 == l.2) {
                    if facing(k) == group && touching(k, top) && !keep.contains(&k) {
                        keep.push(k);
                    }
                }
            }
            for near_only in [false, true] {
                while keep.len() < room {
                    // The one furthest from those kept (from the nearest of them).
                    let far = (0..hits.len())
                        .filter(|k| facing(*k) == group && !keep.contains(k) && touching(*k, top) != near_only)
                        .map(|k| (k, if near_only { hits[k].2 } else { keep[start..].iter().map(|j| len(sub(hits[k].0, hits[*j].0))).fold(f64::INFINITY, f64::min) }))
                        .max_by(|a, b| a.1.total_cmp(&b.1));
                    match far {
                        Some((k, d)) if near_only || d > 1e-4 => keep.push(k),
                        _ => break,
                    }
                }
            }
        }
        let mine = self.bodies[i].solid;
        let (fa, ba) = self.surface(mine);
        let (fb, bb) = self.surface(other);
        let j = self.body_of(other);
        let hop = 2.0 * len(self.gravity) * h + 0.25;
        for k in keep {
            let (p, n, depth, id) = hits[k];
            let approach = dot(sub(self.bodies[i].speed_at(p), self.speed_at(other, p, h)), n);
            // Something lying still is woken by what arrives with any speed.
            match j {
                Some(j) => {
                    for (a, b) in [(i, j), (j, i)] {
                        if self.bodies[a].asleep && self.bodies[a].started && !self.bodies[b].frozen() && approach < -0.1 {
                            self.bodies[a].asleep = false;
                            self.bodies[a].quiet = 0.0;
                        }
                    }
                }
                None => {
                    if matches!(self.solids.get(other).map(|s| &s.kind), Some(Kind::Moving(..))) && self.bodies[i].asleep && self.bodies[i].started && approach < -0.02 {
                        self.bodies[i].asleep = false;
                        self.bodies[i].quiet = 0.0;
                    }
                }
            }
            // Two directions along the surface.
            let side = if n[0].abs() < 0.7 { [1.0, 0.0, 0.0] } else { [0.0, 1.0, 0.0] };
            let t1 = cross(n, side);
            let t1 = mul(t1, 1.0 / len(t1));
            let t2 = cross(n, t1);
            let k = [n, t1, t2].map(|d| self.bodies[i].give(p, d) + self.give(other, p, d));
            if k[0] <= 0.0 {
                continue;
            }
            // Bounce: the two part at the speed they met, times how springy they are (not at all
            // when they met gently: resting things do not hop).
            // Not yet touching: they may close the gap this step and no more.
            let bouncing = depth >= 0.0 && approach < -hop;
            let want = if bouncing { -ba.max(bb) * approach } else { (depth / h).min(0.0) };
            let mut done = [0.0; 4];
            // The same point of the same thing against the same other, a step ago.
            // (Its friction is kept as a push in the world, not along this step's two directions:
            // those are chosen afresh each step and may come out the other way round.)
            let old = self.last.iter().find(|l| l.0 == i && l.1 == other && l.2 == id).map(|l| (l.3, l.4));
            if let (Some((pressed, held)), false) = (old, bouncing) {
                let most = (fa * fb).sqrt() * pressed;
                // Not all of it: nine tenths of the pressure and half of the friction. Kept whole, the
                // four corners of a box build up pushes against each other that cancel out and so
                // are never corrected, until one gives; a tower then shakes itself apart.
                let was = [pressed * 0.9, 0.5 * dot(held, t1).clamp(-most, most), 0.5 * dot(held, t2).clamp(-most, most)];
                for (axis, d) in [n, t1, t2].into_iter().enumerate() {
                    done[axis] = was[axis];
                    self.bodies[i].kick_at(p, d, done[axis]);
                    if let Some(j) = j {
                        self.bodies[j].kick_at(p, d, -done[axis]);
                    }
                }
            }
            contacts.push(Contact { body: i, other, id, p, n, t: [t1, t2], depth, want, friction: (fa * fb).sqrt(), k, done });
        }
        for (b, o) in [(Some(i), other), (j, mine)] {
            if let Some(b) = b {
                if !self.bodies[b].held {
                    // (What lies asleep keeps the list it fell asleep with.)
                    if !self.bodies[b].frozen() {
                        self.bodies[b].touching.clear();
                    }
                    self.bodies[b].held = true;
                }
                if !self.bodies[b].touching.contains(&o) {
                    self.bodies[b].touching.push(o);
                }
            }
        }
        hits.clear();
    }

    fn step(&mut self, t: f64, h: f64) {
        let g = self.gravity;
        for b in self.bodies.iter_mut() {
            if !b.started && t + 1e-9 >= b.start && !b.lost {
                b.started = true;
                (b.v, b.w) = b.kick;
            }
            b.held = false;
            (b.pv, b.pw) = ([0.0; 3], [0.0; 3]);
            if !b.frozen() {
                b.v = add(b.v, mul(g, h));
                let vector = |s: &crate::graph::Signal| {
                    let a = s.eval(t);
                    [a[0], a[1], a[2]]
                };
                if let Some(s) = &b.external.force {
                    b.v = add(b.v, mul(vector(s), h * b.inv_mass));
                }
                if let Some(s) = &b.external.torque {
                    b.w = add(b.w, b.iinv(mul(vector(s), h)));
                }
            }
        }
        for k in 0..self.solids.len() {
            if let Kind::Moving(path, undo) = &self.solids[k].kind {
                let now = super::eval::world_at(self.scene, self.resolved, path, t).then(undo);
                let s = &mut self.solids[k];
                s.prev = if t <= 0.0 { now } else { s.now };
                s.now = now;
                s.back = now.inverse().unwrap_or(Affine::IDENTITY);
            }
        }
        // Something asleep on something that has started to move wakes with it.
        for i in 0..self.bodies.len() {
            if self.bodies[i].asleep && self.bodies[i].started {
                let woken = self.bodies[i].touching.iter().any(|s| match self.solids.get(*s).map(|s| &s.kind) {
                    Some(Kind::Body(j)) => !self.bodies[*j].frozen() && (len(self.bodies[*j].v) > 0.05 || len(self.bodies[*j].w) * self.bodies[*j].reach > 0.05),
                    Some(Kind::Moving(..)) => self.solids[*s].now != self.solids[*s].prev,
                    _ => false,
                });
                if woken {
                    self.bodies[i].asleep = false;
                    self.bodies[i].quiet = 0.0;
                }
            }
        }

        // Where things are into each other.
        let mut contacts: Vec<Contact> = Vec::new();
        let mut hits: Vec<(V3, V3, f64, usize)> = Vec::new();
        for i in 0..self.bodies.len() {
            if self.bodies[i].lost {
                continue;
            }
            let mine = self.bodies[i].solid;
            let e = 1e-5_f64.max(self.bodies[i].reach * 1e-4);
            // Contacts are made a hair before things touch, and held to "come no nearer than the
            // gap": so what rests on something is in contact every step, not every other one.
            let skin = (self.bodies[i].reach * 0.02).clamp(0.0005, 0.002);
            if self.ground.is_some() && self.can_hit(mine, GROUND) && !self.bodies[i].frozen() && self.bodies[i].x[1] - self.bodies[i].reach < skin {
                let b = &self.bodies[i];
                hits.extend(b.local.iter().enumerate().map(|(k, q)| (k, add(b.x, mv(&b.r, *q)))).filter(|(_, p)| p[1] < skin).map(|(k, p)| (p, [0.0, 1.0, 0.0], -p[1], k)));
                for (k, (c0, r)) in self.solids[mine].balls.iter().enumerate() {
                    let c = add(b.x, mv(&b.r, sub(*c0, b.com0)));
                    if c[1] < *r + skin {
                        hits.push(([c[0], c[1] - r, c[2]], [0.0, 1.0, 0.0], r - c[1], 1_000_000 + k));
                    }
                }
                self.meet_all(i, GROUND, &mut hits, skin, h, &mut contacts);
            }
            for s in 0..self.solids.len() {
                if s == mine || !self.can_hit(mine, s) {
                    continue;
                }
                let other_body = self.body_of(s);
                if let Some(j) = other_body {
                    // Each pair of bodies once; two that cannot move have nothing to settle.
                    if self.bodies[j].lost || (j < i) || (self.bodies[i].frozen() && self.bodies[j].frozen()) {
                        continue;
                    }
                } else if self.bodies[i].frozen() && !(self.bodies[i].asleep && self.bodies[i].started && matches!(self.solids[s].kind, Kind::Moving(..)) && self.solids[s].now != self.solids[s].prev) {
                    // (Only something that moves by itself can wake what lies asleep.)
                    continue;
                }
                let (x, reach) = (self.bodies[i].x, self.bodies[i].reach);
                let near = match other_body {
                    Some(j) => len(sub(self.bodies[j].x, x)) <= reach + self.bodies[j].reach + skin,
                    None => {
                        let b = if matches!(self.solids[s].kind, Kind::Moving(..)) { self.solids[s].bounds.transformed(&self.solids[s].now) } else { self.solids[s].bounds };
                        (0..3).all(|a| x[a] + reach + skin >= b.min[a] && x[a] - reach - skin <= b.max[a])
                    }
                };
                if !near {
                    continue;
                }
                // Boxes against boxes are worked out as boxes.
                if let (Some(ma), Some(mb)) = (self.bricks(mine), self.bricks(s)) {
                    for (ia, ka) in ma.iter().enumerate() {
                        for (ib, kb) in mb.iter().enumerate() {
                            let from = hits.len();
                            bricks_meet(ka, kb, skin, &mut hits);
                            for hit in hits[from..].iter_mut() {
                                hit.3 += (ia * 64 + ib) << 40;
                            }
                        }
                    }
                    self.meet_all(i, s, &mut hits, 0.0, h, &mut contacts);
                    continue;
                }
                // The body's points into the other.
                for k in 0..self.bodies[i].local.len() {
                    let b = &self.bodies[i];
                    let p = add(b.x, mv(&b.r, b.local[k]));
                    let d = self.dist(s, p);
                    if d < skin {
                        if let Some(n) = self.out_of(s, p, d, e) {
                            hits.push((p, n, -d, k));
                        }
                    }
                }
                for k in 0..self.solids[mine].balls.len() {
                    let (c0, r) = self.solids[mine].balls[k];
                    let b = &self.bodies[i];
                    let c = add(b.x, mv(&b.r, sub(c0, b.com0)));
                    let d = self.dist(s, c);
                    if d < r + skin {
                        if let Some(n) = self.out_of(s, c, d, e) {
                            hits.push((sub(c, mul(n, r)), n, r - d, 1_000_000 + k));
                        }
                    }
                }
                if let Some(j) = other_body {
                    for k in 0..self.solids[s].balls.len() {
                        let (c0, r) = self.solids[s].balls[k];
                        let b = &self.bodies[j];
                        let c = add(b.x, mv(&b.r, sub(c0, b.com0)));
                        let d = self.dist(mine, c);
                        if d < r + skin {
                            if let Some(n) = self.out_of(mine, c, d, e) {
                                hits.push((sub(c, mul(n, r)), mul(n, -1.0), r - d, 2_000_000 + k));
                            }
                        }
                    }
                }
                // The other's points into the body.
                for k in 0..self.solids[s].points.len() {
                    let p0 = self.solids[s].points[k];
                    let p = match &self.solids[s].kind {
                        Kind::Fixed => p0,
                        Kind::Moving(..) => self.solids[s].now.apply(p0),
                        Kind::Body(j) => {
                            let b = &self.bodies[*j];
                            add(b.x, mv(&b.r, sub(p0, b.com0)))
                        }
                    };
                    if len(sub(p, self.bodies[i].x)) > self.bodies[i].reach + skin {
                        continue;
                    }
                    let d = self.dist(mine, p);
                    if d < skin {
                        if let Some(n) = self.out_of(mine, p, d, e) {
                            hits.push((p, mul(n, -1.0), -d, 3_000_000 + k));
                        }
                    }
                }
                self.meet_all(i, s, &mut hits, skin, h, &mut contacts);
            }
        }

        // Speeds: at every contact the two may not close, and friction holds what the pressure
        // allows. Each is set right in turn, several times over, so that a stack hears of the floor.
        // (From the lowest up: what is underneath is settled before what stands on it.)
        let up = mul(g, -1.0 / len(g).max(1e-9));
        contacts.sort_by(|a, b| dot(a.p, up).total_cmp(&dot(b.p, up)));
        let mut rows = joints::compile(self, t, h);
        for _ in 0..self.iterations {
            rows.solve(&mut self.bodies);
            for c in 0..contacts.len() {
                let (i, other, p) = (contacts[c].body, contacts[c].other, contacts[c].p);
                let j = self.body_of(other);
                for axis in [1, 2, 0] {
                    let d = if axis == 0 { contacts[c].n } else { contacts[c].t[axis - 1] };
                    if contacts[c].k[axis] <= 0.0 {
                        continue;
                    }
                    let rel = dot(sub(self.bodies[i].speed_at(p), self.speed_at(other, p, h)), d);
                    let before = contacts[c].done[axis];
                    let after = if axis == 0 {
                        (before + (contacts[c].want - rel) / contacts[c].k[0]).max(0.0)
                    } else {
                        let most = contacts[c].friction * contacts[c].done[0];
                        (before - rel / contacts[c].k[axis]).clamp(-most, most)
                    };
                    contacts[c].done[axis] = after;
                    self.bodies[i].kick_at(p, d, after - before);
                    if let Some(j) = j {
                        self.bodies[j].kick_at(p, d, before - after);
                    }
                }
            }
        }
        rows.record(self, t, h);
        for c in &contacts {
            for i in [Some(c.body), self.body_of(c.other)].into_iter().flatten() {
                let b = &mut self.bodies[i];
                b.penetration = b.penetration.max(c.depth);
                b.impulse = b.impulse.max(c.done[0]);
            }
        }
        self.last = contacts.iter().map(|c| (c.body, c.other, c.id, c.done[0], add(mul(c.t[0], c.done[1]), mul(c.t[1], c.done[2])))).collect();
        // Overlap: undone by a motion of its own, a share each step, less a hair that is let be.
        for _ in 0..6 {
            for c in 0..contacts.len() {
                let (i, other, p, n) = (contacts[c].body, contacts[c].other, contacts[c].p, contacts[c].n);
                let j = self.body_of(other);
                let want = (0.25 * (contacts[c].depth - 0.0002).max(0.0) / h).min(2.0);
                let rel = dot(sub(self.bodies[i].nudge_speed_at(p), j.map(|j| self.bodies[j].nudge_speed_at(p)).unwrap_or([0.0; 3])), n);
                let before = contacts[c].done[3];
                let after = (before + (want - rel) / contacts[c].k[0]).max(0.0);
                contacts[c].done[3] = after;
                self.bodies[i].nudge_at(p, n, after - before);
                if let Some(j) = j {
                    self.bodies[j].nudge_at(p, n, before - after);
                }
            }
        }

        self.last_h = h;
        // Move; air, and the give of real surfaces where it touches; then rest.
        let floor = self.floor;
        for b in self.bodies.iter_mut() {
            if b.frozen() {
                continue;
            }
            b.x = add(b.x, mul(add(b.v, b.pv), h));
            b.r = mm(&turn(mul(add(b.w, b.pw), h)), &b.r);
            b.v = mul(b.v, b.external.linear_damping.map_or(1.0 - 0.02 * h, |d| (-d * h).exp()));
            b.w = mul(b.w, b.external.angular_damping.map_or(1.0 - if b.held { 0.15 } else { 0.02 } * h, |d| (-d * h).exp()));
            let slow = len(b.v) < 0.03 && len(b.w) * b.reach < 0.03;
            if b.held && slow && !b.attached && b.external.force.is_none() && b.external.torque.is_none() {
                // The last creep is stopped, as rolling resistance stops a real ball.
                b.v = mul(b.v, 1.0 - 10.0 * h);
                b.w = mul(b.w, 1.0 - 10.0 * h);
                b.quiet += h;
                if b.quiet > 0.4 {
                    b.asleep = true;
                    (b.v, b.w) = ([0.0; 3], [0.0; 3]);
                }
            } else {
                b.quiet = 0.0;
            }
            if b.x[1] < floor - 100.0 {
                b.lost = true;
            }
        }
    }
}

/// The nearest object at or above `path` that is a body.
pub fn body_of<'a>(scene: &'a Scene, path: &str) -> Option<&'a str> {
    scene.objects.iter().filter(|(p, o)| within(path, p) && o.physics.as_ref().is_some_and(|p| p.is_body())).map(|(p, _)| p.as_str()).next()
}

pub fn has_bodies(scene: &Scene) -> bool {
    scene.objects.values().any(|o| o.physics.as_ref().is_some_and(|p| p.is_body()))
}

/// Run the scene's physics from 0 to `until` seconds.
pub fn run(scene: &Scene, resolved: &Resolved, until: f64) -> Baked {
    simulate(scene, resolved, until, replay::identity(scene), None)
}

fn simulate(scene: &Scene, resolved: &Resolved, until: f64, identity: Option<u64>, previous: Option<&Baked>) -> Baked {
    let began = std::time::Instant::now();
    let mut cache = std::collections::HashMap::new();
    let mut notes = Vec::new();
    let wp = scene.world.physics.clone().unwrap_or_default();
    let has_ground = scene.world.ground.as_ref().map(|g| g.as_bool() != Some(false)).unwrap_or(true);
    let stretch = |w: &Affine| (0..3).map(|j| (w.m[0][j].powi(2) + w.m[1][j].powi(2) + w.m[2][j].powi(2)).sqrt()).fold(f64::INFINITY, f64::min);
    // How a thing that is not a body takes a hit: its own word, or that of the nearest thing above it.
    let surface = |path: &str| -> (f64, f64, Filter) {
        let mut out = (0.5, 0.2, Filter::DEFAULT);
        for (p, o) in scene.objects.iter().filter(|(p, _)| within(path, p)) {
            let _ = p;
            if let Some(ph) = &o.physics {
                out.0 = ph.friction.unwrap_or(out.0);
                out.1 = ph.bounce.unwrap_or(out.1);
                if let Some(layer) = ph.layer { out.2.bit = 1u32 << layer; }
                if let Some(mask) = ph.mask { out.2.mask = mask; }
            }
        }
        out
    };

    let body_paths: Vec<&str> = scene.objects.iter().filter(|(_, o)| o.physics.as_ref().is_some_and(|p| p.is_body())).map(|(p, _)| p.as_str()).collect();
    let (mut solids, mut bodies): (Vec<Solid>, Vec<Body>) = (Vec::new(), Vec::new());
    let mut names = Vec::new();
    for path in &body_paths {
        let ph = scene.objects[*path].physics.clone().unwrap_or_default();
        let (mut parts, mut points, mut balls) = (Vec::new(), Vec::new(), Vec::new());
        let (mut failed, mut volume) = (None, 0.0);
        for (name, obj) in scene.objects.iter().filter(|(n, _)| within(n, path)) {
            let (Some(shape), Some(size)) = (&obj.shape, resolved.nodes[name].shape_size) else { continue };
            let world = resolved.nodes[name].world;
            match (describe(scene, name, &sharp(shape), size, &mut cache), world.inverse()) {
                (Ok((field, pts)), Some(back)) => {
                    volume += size[0].max(0.001) * size[1].max(0.001) * size[2].max(0.001) * world.det().abs();
                    let k: Vec<f64> = (0..3).map(|j| (world.m[0][j].powi(2) + world.m[1][j].powi(2) + world.m[2][j].powi(2)).sqrt()).collect();
                    match shape {
                        super::Shape::Sphere { radius } if (k[0] - k[1]).abs() < 1e-6 * k[0] && (k[0] - k[2]).abs() < 1e-6 * k[0] => balls.push((world.t, radius * k[0])),
                        _ => points.extend(pts.into_iter().map(|p| world.apply(p))),
                    }
                    parts.push(Part { field, back, scale: stretch(&world), brick: brick_of(shape, &world) });
                }
                (Err(e), _) => failed = Some(e.0),
                _ => failed = Some(format!("\"{name}\" has a scale of 0")),
            }
        }
        let Some(bounds) = resolved.nodes[*path].tree.filter(|_| failed.is_none() && !(points.is_empty() && balls.is_empty())) else {
            notes.push(format!("\"{path}\" takes no part in the physics: {}", failed.unwrap_or_else(|| "it has no shape, and neither has anything below it".into())));
            continue;
        };
        let com0 = bounds.center();
        let local: Vec<V3> = points.iter().map(|p| sub(*p, com0)).collect();
        let reach = local.iter().map(|p| len(*p)).chain(balls.iter().map(|(c, r)| len(sub(*c, com0)) + r)).fold(0.0, f64::max);
        let s = bounds.size();
        let low = (reach * reach * 0.05).max(1e-10);
        let inertia = [((s[1] * s[1] + s[2] * s[2]) / 12.0).max(low), ((s[0] * s[0] + s[2] * s[2]) / 12.0).max(low), ((s[0] * s[0] + s[1] * s[1]) / 12.0).max(low)];
        let mass = ph.mass.unwrap_or_else(|| (volume * 500.0_f64).max(0.001));
        let (f, b) = (ph.friction.unwrap_or(0.5), ph.bounce.unwrap_or(0.2));
        solids.push(Solid { name: path.to_string(), filter: surface(path).2, parts, points, balls, bounds, friction: f, bounce: b, kind: Kind::Body(bodies.len()), now: Affine::IDENTITY, back: Affine::IDENTITY, prev: Affine::IDENTITY });
        let spin_rad = ph.spin.map(|s| [s[0].to_radians(), s[1].to_radians(), s[2].to_radians()]).unwrap_or([0.0; 3]);
        bodies.push(Body {
            solid: solids.len() - 1,
            com0,
            local,
            x: com0,
            r: ID,
            v: [0.0; 3],
            w: [0.0; 3],
            pv: [0.0; 3],
            pw: [0.0; 3],
            inv_mass: 1.0 / mass,
            inertia,
            reach,
            start: ph.start.unwrap_or(0.0),
            kick: (ph.velocity.unwrap_or([0.0; 3]), spin_rad),
            started: false,
            asleep: false,
            quiet: 0.0,
            lost: false,
            touching: Vec::new(),
            held: false,
            external: ph,
            attached: false,
            penetration: 0.,
            impulse: 0.,
            splits: 0,
        });
        names.push(path.to_string());
    }
    // Everything else with a shape is in the way.
    for (name, obj) in &scene.objects {
        // Deforming surfaces resolve their own contacts. Their rest poses
        // must not leave invisible rigid obstacles in the world.
        if obj.cloth.is_some() || obj.deform.is_some() || obj.skin.is_some() {
            continue;
        }
        let (Some(shape), Some(size)) = (&obj.shape, resolved.nodes[name].shape_size) else { continue };
        if body_paths.iter().any(|b| within(name, b)) {
            continue;
        }
        let ghost = scene.objects.iter().any(|(p, o)| within(name, p) && o.physics.as_ref().is_some_and(|p| p.body.as_deref() == Some("none")));
        if ghost || obj.visible.as_ref().is_some_and(|v| !v.is_animated() && v.scalar(0.0) <= 0.0) {
            continue;
        }
        let node = &resolved.nodes[name];
        let (Some(back), Some(bounds)) = (node.world.inverse(), node.own) else { continue };
        match describe(scene, name, &sharp(shape), size, &mut cache) {
            Ok((field, pts)) => {
                let (friction, bounce, filter) = surface(name);
                let kind = if node.moves { Kind::Moving(name.clone(), back) } else { Kind::Fixed };
                solids.push(Solid { name: name.clone(), filter, parts: vec![Part { field, back, scale: stretch(&node.world), brick: brick_of(shape, &node.world) }], points: pts.into_iter().map(|p| node.world.apply(p)).collect(), balls: Vec::new(), bounds, friction, bounce, kind, now: Affine::IDENTITY, back: Affine::IDENTITY, prev: Affine::IDENTITY });
            }
            Err(e) => notes.push(format!("nothing collides with \"{name}\": {}", e.0)),
        }
    }

    let gravity = wp.gravity.unwrap_or([0.0, -9.81, 0.0]);
    let floor = resolved.extent.map(|e| e.min[1]).unwrap_or(0.0).min(0.0);
    let sweeps = bodies.iter().any(|b| b.external.ccd == Some(true));
    if sweeps {
        for b in &bodies {
            if b.external.ccd == Some(true) && solids[b.solid].balls.is_empty() {
                notes.push(format!("{}: ccd sweeps uniform spherical parts. Use a spherical collision proxy or smaller maxTravel.",solids[b.solid].name));
            }
        }
    }
    let mut sim = Sim { scene, resolved, solids, bodies, gravity, ground: has_ground.then_some((wp.friction.unwrap_or(0.5), wp.bounce.unwrap_or(0.2))), floor, last: Vec::new(),
        names: names.iter().cloned().enumerate().map(|(i, n)| (n, i)).collect(),
        joint_facts: (0..wp.joints.len()).map(|index| JointFact { index, ..Default::default() }).collect(),
        joints: wp.joints, skip_pairs: Default::default(), next_release: f64::INFINITY,
        iterations: wp.iterations.unwrap_or(16), sweeps, last_h: 0.,
    };
    sim.refresh_links();
    sim.release_due(0.);
    let n = (until * RATE).ceil() as usize;
    let mut coupled = cloth::Coupled::new(&sim, n + 1);
    let mut samples = Vec::with_capacity(n + 1);
    let mut facts: Vec<Fact> = sim.bodies.iter().zip(&names).map(|(b, name)| Fact { path: name.clone(), mass: 1.0 / b.inv_mass, from: b.com0, ..Fact::default() }).collect();
    let pose = |b: &Body| -> [f64; 12] { [b.x[0], b.x[1], b.x[2], b.r[0][0], b.r[0][1], b.r[0][2], b.r[1][0], b.r[1][1], b.r[1][2], b.r[2][0], b.r[2][1], b.r[2][2]] };
    let mut total_steps = 0;
    let mut start = 0;
    let mut checkpoints = Vec::new();
    let interval = (wp.checkpoint_seconds.unwrap_or(1.) * RATE).round().max(1.) as usize;
    let drives = replay::Inputs::new(scene);
    if let Some(old) = previous.filter(|b| identity.is_some() && b.identity == identity && b.bodies == names) {
        for (slot, c) in old.checkpoints.iter().enumerate().rev() {
            if c.k <= n && c.k < old.samples.len() && c.drives == drives.prefix(c.k as f64 / RATE)
                && old.samples[..c.k].iter().all(|s| s.len() == names.len()) && c.restore(&mut sim, &old.samples[c.k]) {
                start = c.k;
                total_steps = c.steps;
                facts.clone_from(&c.facts);
                samples.extend_from_slice(&old.samples[..start]);
                checkpoints.extend_from_slice(&old.checkpoints[..slot]);
                break;
            }
        }
    }
    for k in start..=n {
        coupled.save();
        samples.push(sim.bodies.iter().map(pose).collect::<Vec<_>>());
        if k == n || (k > 0 && k % interval == 0) {
            checkpoints.push(replay::Checkpoint::save(k, total_steps, drives.prefix(k as f64 / RATE), &sim, &facts));
            if checkpoints.len() > 32 { checkpoints.remove(0); }
        }
        if k == n {
            break;
        }
        // Steps short enough that nothing moves more than four millimeters between looks.
        let fastest = sim.bodies.iter().filter(|b| !b.frozen()).map(|b| len(b.v) + len(b.w) * b.reach + len(gravity) / RATE).fold(0.0, f64::max);
        let min_steps = wp.substeps.unwrap_or(4).max(coupled.min_steps);
        let max_steps = if wp.max_travel.is_some() { 256 } else { 64.max(min_steps) };
        let steps = ((fastest / wp.max_travel.unwrap_or(0.004) / RATE).ceil() as usize).clamp(min_steps, max_steps);
        let h = 1.0 / RATE / steps as f64;
        for j in 0..steps {
            let mut t = k as f64 / RATE + j as f64 * h;
            let mut remaining = h;
            for split in 0..=16 {
                let interval = if split < 16 && sim.next_release < t + remaining - 1e-10 { sim.next_release - t } else { remaining };
                let dt = if sim.sweeps && split < 16 { sim.swept_interval(t, interval) } else { interval };
                sim.step(t, dt);
                coupled.advance(&mut sim, &mut facts, t, dt);
                sim.release_due(t + dt);
                total_steps += 1;
                for (i, b) in sim.bodies.iter().enumerate() {
                    let f = &mut facts[i];
                    if b.lost {
                        f.lost.get_or_insert(t);
                        continue;
                    }
                    f.top_speed = f.top_speed.max(len(b.v));
                    f.peak_kinetic_j = f.peak_kinetic_j.max(b.kinetic());
                    if b.held && f.first_hit.is_none() && b.started {
                        let who = b.touching.first().map(|s| sim.solids.get(*s).map(|s| s.name.clone()).unwrap_or_else(|| "ground".into())).unwrap_or_default();
                        f.first_hit = Some((t, who));
                    }
                    match (b.asleep, f.rest_at) {
                        (true, None) => f.rest_at = Some(t),
                        (false, Some(_)) => f.rest_at = None,
                        _ => {}
                    }
                }
                if dt == remaining {
                    break;
                }
                remaining -= dt;
                t += dt;
            }
        }
    }
    for (i, b) in sim.bodies.iter().enumerate() {
        let f = &mut facts[i];
        f.to = b.x;
        f.end_speed = if b.frozen() { 0.0 } else { len(b.v) };
        f.end_kinetic_j = b.kinetic();
        f.end_velocity = b.v;
        f.end_spin_deg = b.w.map(f64::to_degrees);
        f.peak_penetration_m = b.penetration;
        f.peak_impulse_ns = b.impulse;
        f.ccd_splits = b.splits;
        f.turned = len(spin(&b.r)).to_degrees();
        if !b.started {
            f.rest_at = None;
        }
        let mut on: Vec<String> = b.touching.iter().map(|s| sim.solids.get(*s).map(|s| s.name.clone()).unwrap_or_else(|| "ground".into())).collect();
        on.sort();
        on.dedup();
        f.rests_on = on;
        (f.shake, f.shake_at, f.shake_for) = shaking(&samples, i, b.reach);
    }
    let com = sim.bodies.iter().map(|b| b.com0).collect();
    let surfaces = coupled.finish(&mut notes);
    Baked { until: n as f64 / RATE, bodies: names, com, samples, facts, surfaces, notes, seconds: began.elapsed().as_secs_f64(),
        joints: sim.joint_facts, steps: total_steps, resumed_at: start as f64 / RATE, checkpoints, identity }
}

fn cache_file(identity: u64) -> Option<std::path::PathBuf> {
    let dir = std::env::var_os("XDG_CACHE_HOME")
        .map(std::path::PathBuf::from)
        .or_else(|| std::env::var_os("HOME").map(|h| std::path::PathBuf::from(h).join(if cfg!(target_os = "macos") { "Library/Caches" } else { ".cache" })))?
        .join("scenewright")
        .join("physics");
    Some(dir.join(format!("{identity:016x}.json")))
}

/// The scene's physics up to at least `until`, from memory, from disk, or worked out now.
pub fn baked(scene: &Scene, resolved: &Resolved, until: f64) -> Option<Arc<Baked>> {
    if !has_bodies(scene) {
        return None;
    }
    let mut held = resolved.physics.lock().unwrap_or_else(|e| e.into_inner());
    if let Some(b) = held.as_ref().filter(|b| b.until + 1e-6 >= until) {
        return Some(b.clone());
    }
    // Asked for a moment at a time, it is run well past the moment, so it is not run again for the next.
    let want = until.max(scene.render.duration()).max(if held.is_some() { until * 1.5 } else { 0.0 }).clamp(1.0 / RATE, 600.0);
    let identity = replay::identity(scene);
    let file = identity.and_then(cache_file);
    let from_disk = file.as_ref().filter(|_| held.is_none()).and_then(|f| std::fs::read(f).ok()).and_then(|b| serde_json::from_slice::<Baked>(&b).ok());
    let out = Arc::new(match from_disk {
        Some(b) if b.valid_for(identity, want, scene) => b,
        old => {
            let b = simulate(scene, resolved, want, identity, held.as_deref().or(old.as_ref()));
            if let Some(f) = &file {
                if let Some(dir) = f.parent() {
                    let _ = std::fs::create_dir_all(dir);
                }
                let _ = serde_json::to_vec(&b).map(|bytes| std::fs::write(f, bytes));
                // Every change to a scene is a new file here: only the newest few are kept.
                if let Some(dir) = f.parent() {
                    let mut kept: Vec<(std::time::SystemTime, std::path::PathBuf)> = std::fs::read_dir(dir).into_iter().flatten().flatten().filter_map(|e| Some((e.metadata().ok()?.modified().ok()?, e.path()))).collect();
                    kept.sort();
                    for (_, old) in kept.iter().rev().skip(16) {
                        let _ = std::fs::remove_file(old);
                    }
                }
            }
            b
        }
    });
    *held = Some(out.clone());
    Some(out)
}
