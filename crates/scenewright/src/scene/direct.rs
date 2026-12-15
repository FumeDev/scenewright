//! Search a continuous, editable camera track in a resolved scene. The planner
//! works in scene time. It measures the emitted rig again, including the
//! intervals between its search nodes. No changes are made to the input.
use super::{
    camera::Subject,
    clean_path, err,
    eval::{self, Aabb, Pose, Resolved},
    ops,
    sequence::{self, Rig},
    settle::{add, dot, mul, sub},
    verify::{
        visibility::{Cache, Probe},
        Metric, Rule,
    },
    Camera, Result, Scene, SceneError, V3,
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::{BTreeMap, BTreeSet};

mod lighting;
pub use lighting::{LightReport, Lighting, Preview};

/// Beat times are absolute seconds. Unspecified fields inherit from the
/// preceding beat. The brief supplies the initial goal at zero.
#[derive(Clone, Debug, Default, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct Beat {
    pub at: f64,
    pub subject: Option<String>,
    pub azimuth: Option<f64>,
    pub elevation: Option<f64>,
    pub fill: Option<f64>,
    pub anchor: Option<[f64; 2]>,
}

#[derive(Clone, Debug, Default, Deserialize)]
#[serde(default, deny_unknown_fields, rename_all = "camelCase")]
pub struct Brief {
    pub subject: String,
    pub camera: Option<String>,
    pub fill: Option<f64>,
    pub visibility: Option<f64>,
    pub azimuth: Option<f64>,
    pub elevation: Option<f64>,
    pub fov: Option<f64>,
    /// Screen point for the center of the subject bounds, top left = [0,0].
    pub anchor: Option<[f64; 2]>,
    /// Range either side of the requested azimuth; zero locks the azimuth.
    pub sweep: Option<f64>,
    pub samples: Option<usize>,
    pub grid: Option<[usize; 2]>,
    pub beats: Vec<Beat>,
    pub lighting: Lighting,
    pub light_frames: Option<usize>,
    pub light_samples: Option<u32>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Report {
    pub camera: String,
    pub passed: bool,
    pub candidates: usize,
    pub grid: [usize; 2],
    pub min_visibility: f64,
    pub before: Summary,
    pub after: Summary,
    pub checks: Vec<Check>,
    pub diagnostics: Vec<String>,
    pub suggestions: Vec<Suggestion>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub lighting: Option<LightReport>,
    pub ops: Vec<Value>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Suggestion {
    pub code: &'static str,
    pub at: f64,
    pub subject: String,
    pub action: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Check {
    pub at: f64,
    pub subject: String,
    pub requested_fill: f64,
    pub requested_anchor: [f64; 2],
    pub before: Measurement,
    pub after: Measurement,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Measurement {
    pub in_frame: bool,
    pub fill: f64,
    pub anchor: [f64; 2],
    pub visible_fraction: f64,
    pub projected_rays: usize,
    pub visible_pixels: f64,
    pub blocker_rays: BTreeMap<String, usize>,
    pub azimuth: f64,
    pub elevation: f64,
    pub distance: f64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Summary {
    pub min_visible_fraction: f64,
    pub mean_visible_pixels: f64,
    pub clipped_samples: usize,
    pub max_anchor_error: f64,
    pub peak_angular_speed: f64,
}

#[derive(Clone, Debug)]
struct Goal {
    at: f64,
    subject: String,
    az: f64,
    el: f64,
    fill: f64,
    anchor: [f64; 2],
}

fn delta(az: f64) -> f64 {
    (az + 180.).rem_euclid(360.) - 180.
}

fn goals(scene: &Scene, brief: &Brief) -> Result<Vec<Goal>> {
    let duration = scene.render.duration();
    if !(0.0..=1.).contains(&brief.visibility.unwrap_or(0.85))
        || !(0.0..=180.).contains(&brief.sweep.unwrap_or(180.))
        || !(5.0..=120.).contains(&brief.fov.unwrap_or(35.))
    {
        return err("direct needs visibility 0..1, sweep 0..180 and fov 5..120");
    }
    if brief.beats.len() > 128 || brief.beats.windows(2).any(|w| w[0].at >= w[1].at) {
        return err("direct needs at most 128 beats in strictly increasing time order");
    }
    if !(1..=8).contains(&brief.light_frames.unwrap_or(1))
        || !(1..=256).contains(&brief.light_samples.unwrap_or(4))
    {
        return err("direct needs lightFrames 1..8 and lightSamples 1..256");
    }
    let mut start = Goal {
        at: 0.,
        subject: brief.subject.clone(),
        az: brief.azimuth.unwrap_or(25.),
        el: brief.elevation.unwrap_or(18.),
        fill: brief.fill.unwrap_or(0.72),
        anchor: brief.anchor.unwrap_or([0.5; 2]),
    };
    let mut result = vec![start.clone()];
    for b in &brief.beats {
        if !(0.0..=duration).contains(&b.at) {
            return err(format!(
                "direct beat at {} outside 0..{duration} seconds",
                b.at
            ));
        }
        start.at = b.at;
        if let Some(s) = &b.subject {
            start.subject.clone_from(s);
        }
        start.az = b.azimuth.unwrap_or(start.az);
        start.el = b.elevation.unwrap_or(start.el);
        start.fill = b.fill.unwrap_or(start.fill);
        start.anchor = b.anchor.unwrap_or(start.anchor);
        if b.at == 0. {
            result.clear();
        }
        result.push(start.clone());
    }
    for g in &mut result {
        if g.subject.is_empty() {
            return err("direct needs a subject at time 0");
        }
        g.subject = clean_path(&g.subject)?;
        scene.object(&g.subject)?;
        if !(0.1..=0.98).contains(&g.fill)
            || !(-85.0..=85.).contains(&g.el)
            || !g.az.is_finite()
            || !g.anchor.iter().all(|v| (0.05..=0.95).contains(v))
        {
            return err(format!("direct at {}s needs fill 0.1..0.98, elevation -85..85, finite azimuth and anchor coordinates 0.05..0.95",g.at));
        }
    }
    Ok(result)
}

/// A new subject takes over on its beat. Interpolate composition and angle
/// preferences, taking the short arc through the azimuth wrap.
fn goal_at(goals: &[Goal], t: f64) -> Goal {
    let i = goals.partition_point(|g| g.at <= t);
    let a = &goals[i - 1];
    let mut g = a.clone();
    g.at = t;
    if let Some(b) = goals.get(i) {
        let u = (t - a.at) / (b.at - a.at);
        let k = u * u * (3. - 2. * u);
        g.az += delta(b.az - a.az) * k;
        g.el += (b.el - a.el) * k;
        g.fill += (b.fill - a.fill) * k;
        g.anchor = [0, 1].map(|j| a.anchor[j] + (b.anchor[j] - a.anchor[j]) * k);
    }
    g
}

fn probe(
    s: &Scene,
    r: &Resolved,
    path: &str,
    grid: [usize; 2],
    frames: usize,
    cache: &mut Cache,
) -> Result<Probe> {
    let rule = Rule {
        metric: Metric::VisibleFraction,
        path: path.to_owned(),
        grid: Some(grid),
        blockers: None,
        target: None,
        during: None,
        camera: None,
        min: None,
        max: None,
        weight: None,
    };
    Probe::new(s, r, &rule, frames, cache)
}

struct Actor<'a> {
    geometry: Subject<'a>,
    probe: Probe,
}
impl Actor<'_> {
    fn bounds(&self, s: &Scene, r: &Resolved, t: f64) -> Result<Aabb> {
        self.geometry
            .bounds(s, r, t)
            .ok_or_else(|| SceneError(format!("direct requires subject bounds at {t}s")))
    }
}

fn corners(b: Aabb) -> impl Iterator<Item = V3> {
    (0..8).map(move |c| {
        [0, 1, 2].map(|j| {
            if c & (1 << j) == 0 {
                b.min[j]
            } else {
                b.max[j]
            }
        })
    })
}

/// Exact perspective fit of all eight corners around a possibly off-center
/// screen anchor. For a corner at depth d-z, the horizontal deviation from
/// ax is (x / tan_h + ax * z) / (d-z). Intersect its allowed ranges in d.
fn fit(b: Aabb, g: &Goal, az: f64, el: f64, aspect: f64, fov: f64) -> Pose {
    let (sa, ca) = az.to_radians().sin_cos();
    let (se, ce) = el.to_radians().sin_cos();
    let back = [sa * ce, se, ca * ce];
    let right = [ca, 0., -sa];
    let up = [-sa * se, ce, -ca * se];
    let center = b.center();
    let ty = (fov.to_radians() * 0.5).tan();
    let tx = ty * aspect;
    let ax = 2. * g.anchor[0] - 1.;
    let ay = 1. - 2. * g.anchor[1];
    let mut d: f64 = 0.051;
    for point in corners(b) {
        let v = sub(point, center);
        let z = dot(v, back);
        let x = (dot(v, right) / tx + ax * z).abs() / g.fill.min(0.98 - ax.abs());
        let y = (dot(v, up) / ty + ay * z).abs() / g.fill.min(0.98 - ay.abs());
        d = d.max(z + 0.051_f64.max(x).max(y));
    }
    let target = sub(center, add(mul(right, d * ax * tx), mul(up, d * ay * ty)));
    Pose {
        target,
        eye: add(target, mul(back, d)),
        azimuth: az,
        elevation: el,
        distance: d,
        fov,
        subject: Some(b),
    }
}

struct Candidate {
    pose: Pose,
    cost: f64,
}
fn candidates(
    s: &Scene,
    r: &Resolved,
    actor: &Actor,
    g: &Goal,
    brief: &Brief,
    aspect: f64,
) -> Result<Vec<Candidate>> {
    let b = actor.bounds(s, r, g.at)?;
    let mut list = Vec::new();
    let sweep = brief.sweep.unwrap_or(180.);
    let min = brief.visibility.unwrap_or(0.85);
    let mut angles = vec![0.];
    for a in [15., 35., 65., 110., 180.] {
        if sweep == 0. {
            break;
        }
        let a = sweep.min(a);
        angles.push(a);
        if a < 180. {
            angles.push(-a);
        }
        if a == sweep {
            break;
        }
    }
    for a in angles {
        for offset in [0., 22., -22., 45.] {
            let el = g.el + offset;
            if !(-85.0..=85.).contains(&el) {
                continue;
            }
            let p = fit(b, g, g.az + a, el, aspect, brief.fov.unwrap_or(35.));
            if p.eye[1] < 0.
                && g.el >= 0.
                && offset != 0.
                && s.world.ground != Some(Value::Bool(false))
            {
                continue;
            }
            let seen = actor.probe.measure(s, r, &p, g.at)?;
            let area = seen.visible_rays as f64 / (seen.grid[0] * seen.grid[1]) as f64;
            let lost = (min - seen.visible_fraction).max(0.);
            let cost = 120. * lost.powi(2)
                + 8. * lost
                + 1.8 * (1. - seen.visible_fraction)
                + 0.28 * (a / 75.).powi(2)
                + 0.22 * (offset / 40.).powi(2)
                - 1.2 * area;
            list.push(Candidate { pose: p, cost });
        }
    }
    Ok(list)
}

fn velocity(a: &Pose, b: &Pose, dt: f64) -> V3 {
    [
        delta(b.azimuth - a.azimuth) / dt,
        (b.elevation - a.elevation) / dt,
        40. * (b.distance / a.distance).ln() / dt,
    ]
}

/// Dynamic programming over pairs of poses, so the cost for a turn can
/// depend on both incoming and outgoing velocities. A locally clear angle
/// is not worth a whip-pan in a crowded shot.
fn trajectory(times: &[f64], layers: &[Vec<Candidate>]) -> Vec<Pose> {
    let mut previous = vec![layers[0].iter().map(|c| c.cost).collect::<Vec<_>>()];
    let mut parents = vec![];
    for i in 1..layers.len() {
        let mut next = Vec::new();
        let mut parent = Vec::new();
        let dt = times[i] - times[i - 1];
        for (j, a) in layers[i - 1].iter().enumerate() {
            let mut costs = Vec::new();
            let mut choices = Vec::new();
            for b in &layers[i] {
                let v = velocity(&a.pose, &b.pose, dt);
                let transition = dot(v, v) / 75_f64.powi(2);
                let mut best = (0, f64::INFINITY);
                for (k, old) in previous.iter().enumerate() {
                    let bend = if i < 2 {
                        0.
                    } else {
                        let last =
                            velocity(&layers[i - 2][k].pose, &a.pose, times[i - 1] - times[i - 2]);
                        let turn = sub(v, last);
                        dot(turn, turn) / 95_f64.powi(2)
                    };
                    let cost = old[j] + bend;
                    if cost < best.1 {
                        best = (k, cost);
                    }
                }
                costs.push(best.1 + b.cost + transition);
                choices.push(best.0);
            }
            next.push(costs);
            parent.push(choices);
        }
        previous = next;
        parents.push(parent);
    }
    let mut best = (0, 0, f64::INFINITY);
    for (a, row) in previous.iter().enumerate() {
        for (b, &cost) in row.iter().enumerate() {
            if cost < best.2 {
                best = (a, b, cost);
            }
        }
    }
    let n = layers.len();
    let mut chosen = vec![0; n];
    chosen[n - 1] = best.1;
    if n > 1 {
        chosen[n - 2] = best.0;
    }
    for i in (2..n).rev() {
        chosen[i - 2] = parents[i - 1][chosen[i - 1]][chosen[i]];
    }
    let mut poses: Vec<_> = layers
        .iter()
        .zip(chosen)
        .map(|(layer, index)| layer[index].pose.clone())
        .collect();
    for i in 1..n {
        let last = poses[i - 1].azimuth;
        poses[i].azimuth = last + delta(poses[i].azimuth - last);
    }
    poses
}

/// Shape-preserving cubic interpolation avoids overshoot past a clear pose.
/// Emit ordinary linear keys so existing edit tools can adjust the shot.
fn smooth(times: &[f64], v: &[f64], i: usize, u: f64) -> f64 {
    let slope = |j: usize| (v[j + 1] - v[j]) / (times[j + 1] - times[j]);
    let tangent = |j: usize| {
        if j == 0 || j + 1 == times.len() {
            return 0.;
        }
        let a = slope(j - 1);
        let b = slope(j);
        if a * b <= 0. {
            0.
        } else {
            2. * a * b / (a + b)
        }
    };
    let h = times[i + 1] - times[i];
    v[i] + (v[i + 1] - v[i]) * u * u * (3. - 2. * u)
        + h * u * (1. - u) * ((1. - u) * tangent(i) - u * tangent(i + 1))
}

fn signal(times: &[f64], tracks: Vec<Vec<f64>>) -> Value {
    let value = |v: Vec<f64>| if v.len() == 1 { json!(v[0]) } else { json!(v) };
    let start = value(tracks.iter().map(|v| v[0]).collect());
    if tracks
        .iter()
        .all(|v| v.iter().all(|x| (*x - v[0]).abs() < 1e-8))
    {
        return start;
    }
    let mut keys = vec![json!([0., start])];
    for (i, pair) in times.windows(2).enumerate() {
        let count = ((pair[1] - pair[0]) * 16.).ceil().clamp(1., 12.) as usize;
        for k in 1..=count {
            let u = k as f64 / count as f64;
            let t = if k == count {
                pair[1]
            } else {
                pair[0] + u * (pair[1] - pair[0])
            };
            let v = value(tracks.iter().map(|v| smooth(times, v, i, u)).collect());
            keys.push(json!([t, v]));
        }
    }
    json!({"keys":keys})
}

fn edits(name: &str, times: &[f64], poses: &[Pose], goals: &[Goal]) -> Vec<Value> {
    let track = |f: fn(&Pose) -> f64| signal(times, vec![poses.iter().map(f).collect()]);
    let target = if goals
        .iter()
        .all(|g| g.subject == goals[0].subject && g.anchor == [0.5; 2])
    {
        // Preserve exact native tracking, even for fast motion between samples.
        json!(goals[0].subject)
    } else {
        signal(
            times,
            (0..3)
                .map(|j| poses.iter().map(|p| p.target[j]).collect())
                .collect(),
        )
    };
    vec![
        json!({"op":"camera","name":name,"target":target,"fov":poses[0].fov,
        "azimuth":track(|p|p.azimuth),"elevation":track(|p|p.elevation),"distance":track(|p|p.distance)}),
        json!({"op":"render","camera":name}),
    ]
}

fn rig(scene: &Scene, r: &Resolved, aspect: f64, name: Option<&str>) -> Result<Rig> {
    let fps = scene.render.fps();
    let n = (fps * scene.render.duration()).ceil() as usize + 1;
    let default = Camera::default();
    let cam = name.map(|c| &scene.cameras[c]).unwrap_or(&default);
    Rig::read(sequence::compiled(scene, r, cam, aspect, n, fps)?)
}

fn measure(
    s: &Scene,
    r: &Resolved,
    actor: &Actor,
    p: &Pose,
    time: f64,
    aspect: f64,
    diagnostics: &mut BTreeSet<String>,
) -> Result<Measurement> {
    let b = actor.bounds(s, r, time)?;
    let (x, y, _) = eval::project(p, aspect, b.center());
    let mut low = [f64::INFINITY; 2];
    let mut high = [f64::NEG_INFINITY; 2];
    let mut in_frame = true;
    for corner in corners(b) {
        let (x, y, z) = eval::project(p, aspect, corner);
        in_frame &= z > 0.05 && x.abs() <= 1. && y.abs() <= 1.;
        for (i, v) in [x, y].into_iter().enumerate() {
            low[i] = low[i].min(v);
            high[i] = high[i].max(v);
        }
    }
    let seen = actor.probe.measure(s, r, p, time)?;
    diagnostics.insert(seen.method.into());
    diagnostics.extend(seen.diagnostics);
    Ok(Measurement {
        in_frame,
        fill: (high[0] - low[0]).max(high[1] - low[1]) * 0.5,
        anchor: [0.5 + 0.5 * x, 0.5 - 0.5 * y],
        visible_fraction: seen.visible_fraction,
        visible_pixels: seen.visible_pixels,
        projected_rays: seen.projected_rays,
        blocker_rays: seen.blocker_rays,
        azimuth: p.azimuth,
        elevation: p.elevation,
        distance: p.distance,
    })
}

fn summary(checks: &[Check], get: fn(&Check) -> &Measurement) -> Summary {
    let mut result = Summary {
        min_visible_fraction: 1.,
        mean_visible_pixels: 0.,
        clipped_samples: 0,
        max_anchor_error: 0.,
        peak_angular_speed: 0.,
    };
    for (i, check) in checks.iter().enumerate() {
        let m = get(check);
        result.min_visible_fraction = result.min_visible_fraction.min(m.visible_fraction);
        result.mean_visible_pixels += m.visible_pixels / checks.len() as f64;
        result.clipped_samples += usize::from(!m.in_frame);
        result.max_anchor_error = result.max_anchor_error.max(anchor_error(check, m));
        if i > 0 {
            let last = get(&checks[i - 1]);
            let speed = delta(m.azimuth - last.azimuth).hypot(m.elevation - last.elevation)
                / (check.at - checks[i - 1].at);
            result.peak_angular_speed = result.peak_angular_speed.max(speed);
        }
    }
    result
}

fn anchor_error(c: &Check, m: &Measurement) -> f64 {
    (c.requested_anchor[0] - m.anchor[0]).hypot(c.requested_anchor[1] - m.anchor[1])
}

fn suggestions(checks: &[Check], visibility: f64) -> Vec<Suggestion> {
    let mut list = Vec::new();
    let mut given = BTreeSet::new();
    for c in checks {
        let m = &c.after;
        let mut suggest = |code: &'static str, action: String| {
            if given.insert((code, c.subject.clone())) {
                list.push(Suggestion {
                    code,
                    at: c.at,
                    subject: c.subject.clone(),
                    action,
                });
            }
        };
        if !m.in_frame {
            suggest(
                "clipped",
                format!(
                    "Lower fill to {:.2} or add a beat here to give the camera room.",
                    (c.requested_fill * 0.8).max(0.1)
                ),
            );
        }
        if anchor_error(c, m) > 0.07 {
            suggest(
                "tracking",
                "Increase samples or place another framing beat before this move.".into(),
            );
        }
        if m.projected_rays == 0 {
            suggest(
                "noProjection",
                "Check the subject's visible track, increase grid resolution or raise fill.".into(),
            );
        } else if m.visible_fraction < visibility {
            let blocker = m
                .blocker_rays
                .iter()
                .max_by_key(|(_, count)| *count)
                .map_or("the foreground", |(name, _)| name.as_str());
            suggest("occlusion",format!("Move {blocker} away from this sight line, raise elevation or allow a wider sweep."));
        }
    }
    list
}

/// CPU-only camera search. For rendered lighting comparisons, use
/// [plan_with_renderer] and provide an RGB preview callback.
pub fn plan(s: &Scene, b: &Brief) -> Result<Report> {
    if b.lighting != Lighting::Keep {
        return err("direct lighting requires plan_with_renderer");
    }
    plan_with_renderer(s, b, |_, _| unreachable!())
}

pub fn plan_with_renderer(
    s: &Scene,
    b: &Brief,
    render: impl FnMut(&Scene, Preview) -> Result<Vec<u8>>,
) -> Result<Report> {
    s.validate()?;
    let goals = goals(s, b)?;
    let camera = b.camera.clone().unwrap_or_else(|| {
        (1..)
            .map(|i| {
                if i == 1 {
                    "directed".into()
                } else {
                    format!("directed{i}")
                }
            })
            .find(|n| !s.cameras.contains_key(n))
            .unwrap()
    });
    if camera.is_empty() || s.cameras.contains_key(&camera) {
        return err("direct requires a new camera name");
    }
    let duration = s.render.duration();
    if duration * s.render.fps() > 2_000_000. {
        return err("direct supports at most two million frames");
    }
    let samples = b
        .samples
        .unwrap_or(((duration * 2.).ceil() as usize + 1).clamp(2, 25));
    if !(1..=128).contains(&samples) || duration > 0. && samples < 2 {
        return err("direct needs samples 2..128 for animation, 1..128 for a still");
    }
    let mut times = if duration > 0. {
        (0..samples)
            .map(|i| i as f64 / (samples - 1) as f64 * duration)
            .collect()
    } else {
        vec![0.]
    };
    times.extend(goals.iter().map(|g| g.at));
    times.sort_by(f64::total_cmp);
    times.dedup_by(|a, b| (*a - *b).abs() < 1e-8);
    let [w, h] = s.render.size();
    let aspect = w as f64 / h as f64;
    let grid = b.grid.unwrap_or(if aspect >= 1. {
        [64, (64. / aspect).round().max(8.) as usize]
    } else {
        [(64. * aspect).round().max(8.) as usize, 64]
    });
    let min_visibility = b.visibility.unwrap_or(0.85);
    let r = eval::resolve(s)?;
    let mut cache = Cache::new();
    let mut actors = BTreeMap::new();
    for g in &goals {
        if !actors.contains_key(&g.subject) {
            actors.insert(
                g.subject.clone(),
                Actor {
                    geometry: Subject::new(s, &r, &[&g.subject]),
                    probe: probe(s, &r, &g.subject, grid, times.len() * 44, &mut cache)?,
                },
            );
        }
    }
    // Compare against the active shot at each instant. Different shots may
    // have different aperture, iris and sensor settings.
    let mut original_rigs = BTreeMap::new();
    let layers = times
        .iter()
        .map(|&t| {
            let g = goal_at(&goals, t);
            candidates(s, &r, &actors[&g.subject], &g, b, aspect)
        })
        .collect::<Result<Vec<_>>>()?;
    let candidates = layers.iter().map(Vec::len).sum();
    let poses = trajectory(&times, &layers);
    let ops = edits(&camera, &times, &poses, &goals);
    let applied = ops::apply(s, &ops)?;
    let after = rig(&applied.scene, &applied.resolved, aspect, Some(&camera))?;
    let mut checks = Vec::new();
    let mut diagnostics = BTreeSet::new();
    if !s.render.shots.is_empty() {
        diagnostics.insert("Applying these operations selects a continuous camera and replaces render.shots. The original cameras remain available.".into());
    }
    let mut checked = times.clone();
    checked.extend(times.windows(2).map(|t| 0.5 * (t[0] + t[1])));
    checked.sort_by(f64::total_cmp);
    for t in checked {
        let g = goal_at(&goals, t);
        let actor = &actors[&g.subject];
        let original = s
            .render
            .shots
            .iter()
            .rev()
            .find(|shot| shot.at <= t)
            .map(|shot| shot.camera.as_str())
            .or_else(|| s.active_camera());
        if let std::collections::btree_map::Entry::Vacant(e) = original_rigs.entry(original) {
            e.insert(rig(s, &r, aspect, original)?);
        }
        let before = &original_rigs[&original];
        checks.push(Check {
            at: t,
            subject: g.subject,
            requested_fill: g.fill,
            requested_anchor: g.anchor,
            before: measure(s, &r, actor, &before.pose(t), t, aspect, &mut diagnostics)?,
            after: measure(s, &r, actor, &after.pose(t), t, aspect, &mut diagnostics)?,
        });
    }
    let suggestions = suggestions(&checks, min_visibility);
    let mut result = Report {
        camera,
        passed: suggestions.is_empty(),
        candidates,
        grid,
        min_visibility,
        before: summary(&checks, |c| &c.before),
        after: summary(&checks, |c| &c.after),
        checks,
        diagnostics: diagnostics.into_iter().collect(),
        suggestions,
        lighting: None,
        ops,
    };
    if b.lighting != Lighting::Keep {
        lighting::optimize(&applied, b, &goals, &after, &mut cache, render, &mut result)?;
    }
    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn scene(edits: Value) -> Scene {
        ops::apply(&Scene::default(), edits.as_array().unwrap())
            .unwrap()
            .scene
    }
    fn brief(v: Value) -> Brief {
        serde_json::from_value(v).unwrap()
    }

    #[test]
    fn chooses_a_clear_view_and_emits_applicable_non_destructive_ops() {
        let s = scene(json!([
            {"op":"add","path":"hero","shape":{"kind":"sphere","radius":0.35},"position":[0,1,0]},
            {"op":"add","path":"panel","shape":{"kind":"box","size":[1.2,1.8,0.1]},"position":[0,1,0.75]},
            {"op":"camera","name":"directed","target":"hero","azimuth":0,"elevation":0,"distance":3}
        ]));
        let original = s.to_text();
        let b = brief(json!({"subject":"/hero","azimuth":0,"elevation":0,"visibility":0.98}));
        let report = plan(&s, &b).unwrap();
        assert_eq!(s.to_text(), original);
        assert!(report.passed, "{report:?}");
        assert!(report.before.min_visible_fraction < 0.01);
        assert!(report.after.min_visible_fraction >= 0.98);
        assert!(report.checks[0].before.blocker_rays.contains_key("panel"));
        assert!(report.after.mean_visible_pixels > report.before.mean_visible_pixels);
        assert_eq!(report.camera, "directed2");
        let applied = ops::apply(&s, &report.ops).unwrap();
        assert_eq!(applied.scene.active_camera(), Some("directed2"));
        assert_eq!(applied.scene.cameras["directed"], s.cameras["directed"]);
        assert_eq!(report.ops, plan(&s, &b).unwrap().ops);
    }

    #[test]
    fn anchor_fit_preserves_a_portrait_frame() {
        let s = scene(json!([
            {"op":"add","path":"hero","shape":{"kind":"box","size":[2,1.2,0.5]},"position":[0,1,0]},
            {"op":"render","size":[540,960]}
        ]));
        let report = plan(
            &s,
            &brief(json!({"subject":"hero","anchor":[0.32,0.65],"fill":0.85})),
        )
        .unwrap();
        assert!(report.passed);
        assert!(report.after.max_anchor_error < 1e-5);
        assert!(report.checks[0].after.in_frame);
        assert!(report.checks[0].after.fill > 0.25);
    }

    #[test]
    fn short_arc_across_wrap_and_native_tracking_between_nodes() {
        let s = scene(json!([
            {"op":"add","path":"hero","shape":{"kind":"sphere","radius":0.25},
             "position":{"keys":[[0,[0,1,0]],[0.25,[2,3,-1]],[0.5,[0,1,0]],[1,[2,1,0]]]}},
            {"op":"render","duration":1,"fps":24}
        ]));
        let report = plan(
            &s,
            &brief(json!({"subject":"hero","azimuth":174,"sweep":0,"samples":3,
            "beats":[{"at":1,"azimuth":-174}]})),
        )
        .unwrap();
        assert!(report.passed, "{report:?}");
        assert_eq!(report.checks.len(), 5);
        assert_eq!(report.ops[0]["target"], "hero");
        assert!(report.after.peak_angular_speed < 40.);
        assert!(report.after.max_anchor_error < 1e-5);
        assert!((report.checks.last().unwrap().after.azimuth - 186.).abs() < 0.01);
    }

    #[test]
    fn impossible_sightline_identifies_the_blocker() {
        let s = scene(json!([
            {"op":"add","path":"hero","shape":{"kind":"sphere","radius":0.3},"position":[0,1,0]},
            {"op":"add","path":"shell","shape":{"kind":"sphere","radius":0.56},"position":[0,1,0]}
        ]));
        let report = plan(&s, &brief(json!({"subject":"hero"}))).unwrap();
        assert!(!report.passed);
        assert!(report
            .suggestions
            .iter()
            .any(|x| x.code == "occlusion" && x.action.contains("shell")));
    }

    #[test]
    fn lighting_compares_metered_previews_and_preserves_world() {
        let s = scene(json!([
            {"op":"add","path":"hero","shape":{"kind":"sphere","radius":0.3},"position":[0,1,0]},
            {"op":"world","ground":false,"background":"#485765"}
        ]));
        let b = brief(json!({"subject":"hero","lighting":"studio"}));
        assert!(plan(&s, &b).is_err());
        let report = plan_with_renderer(&s, &b, |trial, preview| {
            let luma = if trial.world.sun.is_some() { 132 } else { 0 };
            let [w, h] = preview.size;
            Ok(vec![luma; (w * h * 3) as usize])
        })
        .unwrap();
        let lights = report.lighting.unwrap();
        assert!(lights.trials.len() >= 5);
        assert!(lights.trials[lights.selected].loss < lights.trials[0].loss);
        let applied = ops::apply(&s, &report.ops).unwrap();
        assert_eq!(applied.scene.world.ground, s.world.ground);
        assert_eq!(applied.scene.world.background, s.world.background);
        assert!(applied.scene.world.sun.is_some());
        let keep = plan_with_renderer(&s, &b, |_, request| {
            Ok(vec![132; (request.size[0] * request.size[1] * 3) as usize])
        })
        .unwrap();
        assert_eq!(keep.lighting.unwrap().selected, 0);
        assert_eq!(keep.ops.len(), 2);
    }

    #[test]
    fn invalid_briefs_fail_early() {
        let s = scene(json!([
            {"op":"add","path":"hero","shape":{"kind":"sphere","radius":0.3}},
            {"op":"camera","name":"used","target":"hero"}
        ]));
        for v in [
            json!({}),
            json!({"subject":"missing"}),
            json!({"subject":"hero","grid":[0,9]}),
            json!({"subject":"hero","camera":"used"}),
            json!({"subject":"hero","beats":[{"at":1}]}),
            json!({"subject":"hero","fill":0}),
            json!({"subject":"hero","anchor":[1.1,0]}),
            json!({"subject":"hero","samples":0}),
        ] {
            assert!(plan(&s, &brief(v)).is_err());
        }
        assert!(serde_json::from_value::<Brief>(json!({"subject":"hero","misspelt":0})).is_err());
    }
}
