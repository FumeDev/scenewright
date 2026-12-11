//! 3D inspection: where every object of a stage is, on screen and in the world.
//!
//! The stage library describes its camera and objects in the graph (`Graph::stages`); this
//! module evaluates that description at any time, using the same conventions as the library's
//! WGSL: meters, +Y up, azimuth 0 looks from +Z, rotation applied as Y · X · Z.

use std::collections::HashMap;

use anyhow::Result;
use serde::Serialize;

use crate::diag::{Diagnostic, Site};
use crate::exec::{Engine, Program};
use crate::graph::{ObjectMeta, RoundBound, Signal, StageMeta};
use crate::perceive::capture;

type V3 = [f64; 3];

fn sub(a: V3, b: V3) -> V3 {
    [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}
fn dot(a: V3, b: V3) -> f64 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}
fn cross(a: V3, b: V3) -> V3 {
    [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
}
fn normalize(a: V3) -> V3 {
    let l = dot(a, a).sqrt().max(1e-12);
    [a[0] / l, a[1] / l, a[2] / l]
}

fn vec3(sig: &Signal, t: f64) -> V3 {
    let v = sig.eval(t);
    match v.len() {
        0 => [0.0; 3],
        1 | 2 => [v[0]; 3],
        _ => [v[0], v[1], v[2]],
    }
}

/// Rotate by degrees about X, Y, Z, applied as Y · X · Z (matches `stage_rotation` in WGSL).
fn rotate(p: V3, deg: V3) -> V3 {
    let (rx, ry, rz) = (deg[0].to_radians(), deg[1].to_radians(), deg[2].to_radians());
    let (sz, cz) = rz.sin_cos();
    let p = [p[0] * cz - p[1] * sz, p[0] * sz + p[1] * cz, p[2]];
    let (sx, cx) = rx.sin_cos();
    let p = [p[0], p[1] * cx - p[2] * sx, p[1] * sx + p[2] * cx];
    let (sy, cy) = ry.sin_cos();
    [p[0] * cy + p[2] * sy, p[1], -p[0] * sy + p[2] * cy]
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum InView {
    /// Entirely inside the frame.
    Full,
    /// Crosses a frame edge.
    Partial,
    /// In front of the camera but entirely outside the frame.
    Outside,
    /// Behind the camera.
    Behind,
}

#[derive(Debug, Clone, Serialize)]
pub struct ObjectState {
    pub id: String,
    /// World-space box center and size, meters.
    pub center: V3,
    pub size: V3,
    /// Box on screen in video pixels [x0, y0, x1, y1], if any of it is in front of the camera.
    pub screen: Option<[f64; 4]>,
    pub in_view: InView,
    /// Meters from the camera to the box center.
    pub distance: f64,
    /// Fraction of the frame's pixels that actually show this object (from the id buffer).
    pub coverage: Option<f64>,
    /// Which frame edges the box crosses.
    pub crosses: Vec<&'static str>,
    /// False while the object's `visible` is 0.
    pub visible: bool,
    pub lint: bool,
    pub site: Option<Site>,
    #[serde(skip)]
    min: V3,
    #[serde(skip)]
    max: V3,
    #[serde(skip)]
    resting: bool,
    /// Not displaced from its rest position right now.
    #[serde(skip)]
    still: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct StageState {
    /// The id the script gave the stage.
    pub id: String,
    /// When the stage is on screen, if it lives in a scene.
    pub window: Option<[f64; 2]>,
    /// Whether it is on screen at this frame.
    pub showing: bool,
    pub eye: V3,
    pub target: V3,
    pub azimuth: f64,
    pub elevation: f64,
    pub distance: f64,
    pub fov: f64,
    pub objects: Vec<ObjectState>,
}

struct Cam {
    eye: V3,
    right: V3,
    up: V3,
    forward: V3,
    tan_half: f64,
    near: f64,
}

impl Cam {
    fn new(stage: &StageMeta, t: f64) -> (Self, V3, [f64; 4]) {
        let target = vec3(&stage.camera.target, t);
        let (az, el, dist, fov) = (stage.camera.azimuth.scalar(t), stage.camera.elevation.scalar(t), stage.camera.distance.scalar(t), stage.camera.fov.scalar(t));
        let (a, e) = (az.to_radians(), el.to_radians());
        let eye = [target[0] + dist * a.sin() * e.cos(), target[1] + dist * e.sin(), target[2] + dist * a.cos() * e.cos()];
        let forward = normalize(sub(target, eye));
        let hint = if el.abs() > 89.0 { [-a.sin() * el.signum(), 0.0, -a.cos() * el.signum()] } else { [0.0, 1.0, 0.0] };
        let right = normalize(cross(forward, hint));
        let up = cross(right, forward);
        (Self { eye, right, up, forward, tan_half: (fov.to_radians() * 0.5).tan(), near: stage.camera.near }, target, [az, el, dist, fov])
    }

    /// Project a world point to video pixels. None if it is behind the camera.
    fn project(&self, p: V3, size: (f64, f64)) -> Option<[f64; 2]> {
        let d = sub(p, self.eye);
        let z = dot(d, self.forward);
        if z <= self.near {
            return None;
        }
        let aspect = size.0 / size.1;
        let x = dot(d, self.right) / (z * self.tan_half * aspect);
        let y = dot(d, self.up) / (z * self.tan_half);
        Some([(x * 0.5 + 0.5) * size.0, (0.5 - y * 0.5) * size.1])
    }
}

fn object_state(o: &ObjectMeta, cam: &Cam, t: f64, size: (f64, f64)) -> ObjectState {
    object_state_with(o, cam, t, size, false)
}

/// `steady`: for an object that only turns about the vertical axis, use the box its whole turn
/// sweeps, so a label pinned to its side does not wobble as it spins.
fn object_state_with(o: &ObjectMeta, cam: &Cam, t: f64, size: (f64, f64), steady: bool) -> ObjectState {
    let (offset, mut rot, scale) = (vec3(&o.offset, t), vec3(&o.rotate, t), vec3(&o.scale, t));
    let [mut lo, mut hi] = o.bounds;
    if steady && o.rotate.is_animated() && rot[0].abs() < 0.01 && rot[2].abs() < 0.01 {
        // A turning object sweeps a cylinder: stand in a box of its radius, squarely facing the
        // camera. (The radius of its widest side, so a point on the box touches a round object;
        // the corners of a turning box swing a little past it.)
        let r = (lo[0].abs().max(hi[0].abs()) * scale[0].abs()).max(lo[2].abs().max(hi[2].abs()) * scale[2].abs());
        let (kx, kz) = (scale[0].abs().max(1e-9), scale[2].abs().max(1e-9));
        (lo, hi) = ([-r / kx, lo[1], -r / kz], [r / kx, hi[1], r / kz]);
        rot = [0.0, (-cam.forward[0]).atan2(-cam.forward[2]).to_degrees(), 0.0];
    }
    let (mut min, mut max) = ([f64::MAX; 3], [f64::MIN; 3]);
    let (mut sx0, mut sy0, mut sx1, mut sy1) = (f64::MAX, f64::MAX, f64::MIN, f64::MIN);
    let (mut front, mut behind) = (0, 0);
    for k in 0..8 {
        let c = [if k & 1 == 0 { lo[0] } else { hi[0] }, if k & 2 == 0 { lo[1] } else { hi[1] }, if k & 4 == 0 { lo[2] } else { hi[2] }];
        let r = rotate([c[0] * scale[0], c[1] * scale[1], c[2] * scale[2]], rot);
        let w = [r[0] + o.position[0] + offset[0], r[1] + o.position[1] + offset[1], r[2] + o.position[2] + offset[2]];
        for a in 0..3 {
            min[a] = min[a].min(w[a]);
            max[a] = max[a].max(w[a]);
        }
        match cam.project(w, size) {
            Some(p) => {
                front += 1;
                sx0 = sx0.min(p[0]);
                sy0 = sy0.min(p[1]);
                sx1 = sx1.max(p[0]);
                sy1 = sy1.max(p[1]);
            }
            None => behind += 1,
        }
    }
    let center = [(min[0] + max[0]) / 2.0, (min[1] + max[1]) / 2.0, (min[2] + max[2]) / 2.0];
    let mut crosses = Vec::new();
    let in_view = if front == 0 {
        InView::Behind
    } else if sx1 < 0.0 || sy1 < 0.0 || sx0 > size.0 || sy0 > size.1 {
        InView::Outside
    } else {
        for (cond, name) in [(sx0 < -1.0, "left"), (sx1 > size.0 + 1.0, "right"), (sy0 < -1.0, "top"), (sy1 > size.1 + 1.0, "bottom")] {
            if cond {
                crosses.push(name);
            }
        }
        if crosses.is_empty() && behind == 0 { InView::Full } else { InView::Partial }
    };
    let d = sub(center, cam.eye);
    ObjectState {
        id: o.id.clone(),
        center,
        size: sub(max, min),
        screen: (front > 0).then_some([sx0, sy0, sx1, sy1]),
        in_view,
        distance: dot(d, d).sqrt(),
        coverage: None,
        crosses,
        visible: o.visible.as_ref().is_none_or(|v| v.scalar(t) >= 0.5),
        lint: o.lint,
        site: o.stack.first().cloned(),
        min,
        max,
        still: offset.iter().all(|v| v.abs() < 1e-3),
        resting: offset.iter().all(|v| v.abs() < 1e-6) && !o.offset.is_animated() && !o.rotate.is_animated() && !o.scale.is_animated() && rot.iter().all(|r| r.abs() < 0.01),
    }
}

/// The screen point (video pixels) a `follow` refers to at time `t`, or None when the object is
/// behind the camera.
pub fn follow_at(graph: &crate::graph::Graph, follow: &crate::graph::Follow, t: f64) -> Option<[f64; 2]> {
    let stage = graph.stages.iter().find(|s| s.id == follow.stage || s.output.as_deref() == Some(follow.stage.as_str()))?;
    let object = stage.objects.iter().find(|o| o.id == follow.object)?;
    let size = (graph.size[0] as f64, graph.size[1] as f64);
    let (cam, _, _) = Cam::new(stage, t);
    let state = object_state_with(object, &cam, t, size, true);
    if !state.visible {
        return None;
    }
    let s = state.screen?;
    let (fx, fy) = follow.at.fractions();
    Some([s[0] + (s[2] - s[0]) * fx, s[1] + (s[3] - s[1]) * fy])
}

/// Where every object of every stage is at `frame` (geometry only; no rendering).
pub fn stage_states(program: &Program, frame: u32) -> Vec<StageState> {
    let t = frame as f64 / program.graph.fps;
    let size = (program.graph.size[0] as f64, program.graph.size[1] as f64);
    program
        .graph
        .stages
        .iter()
        .map(|stage| {
            let (cam, target, [azimuth, elevation, distance, fov]) = Cam::new(stage, t);
            let window = program.graph.node(&stage.id).and_then(|n| n.when);
            StageState {
                id: stage.output.clone().unwrap_or_else(|| stage.id.clone()),
                window,
                showing: window.is_none_or(|[a, b]| t >= a - 1e-9 && t < b - 1e-9),
                eye: cam.eye,
                target,
                azimuth,
                elevation,
                distance,
                fov,
                objects: stage.objects.iter().map(|o| object_state(o, &cam, t, size)).collect(),
            }
        })
        .collect()
}

/// Ids of the object-id buffers of every stage: compile with these as extra roots to measure
/// real visibility.
pub fn id_nodes(program_graph: &crate::graph::Graph) -> Vec<String> {
    program_graph.stages.iter().filter_map(|s| s.id_node.clone()).collect()
}

/// Fill in `coverage` from each stage's id buffer. The frame must be rendered, and the program
/// compiled with `id_nodes` as extra roots.
pub fn measure_coverage(engine: &Engine, program: &Program, states: &mut [StageState]) -> Result<()> {
    for (stage, state) in program.graph.stages.iter().zip(states.iter_mut()) {
        let Some(node) = &stage.id_node else { continue };
        if program.texture(node).is_none() {
            continue;
        }
        let cap = capture(engine, program, Some(node))?;
        let mut counts: HashMap<u32, u64> = HashMap::new();
        for px in &cap.linear {
            let id = px[0].round() as u32;
            if id > 0 {
                *counts.entry(id).or_default() += 1;
            }
        }
        let total = cap.linear.len().max(1) as f64;
        for (meta, obj) in stage.objects.iter().zip(state.objects.iter_mut()) {
            obj.coverage = Some(counts.get(&meta.index).copied().unwrap_or(0) as f64 / total);
        }
    }
    Ok(())
}

/// The id of the 3D object drawn at a pixel (video coordinates) of a stage, read from its
/// object-id picture. None where the stage shows nothing, or is not on screen.
pub fn object_at(engine: &Engine, program: &Program, state: &StageState, x: f64, y: f64) -> Result<Option<String>> {
    if !state.showing {
        return Ok(None);
    }
    let Some(stage) = program.graph.stages.iter().find(|s| s.output.as_deref().unwrap_or(&s.id) == state.id || s.id == state.id) else { return Ok(None) };
    let Some(node) = &stage.id_node else { return Ok(None) };
    if program.texture(node).is_none() {
        return Ok(None);
    }
    let cap = capture(engine, program, Some(node))?;
    let [vw, vh] = program.graph.size;
    let px = (((x / vw as f64) * cap.width as f64) as u32).min(cap.width.saturating_sub(1));
    let py = (((y / vh as f64) * cap.height as f64) as u32).min(cap.height.saturating_sub(1));
    let id = cap.linear[(py * cap.width + px) as usize][0].round() as u32;
    Ok(stage.objects.iter().find(|o| o.index == id && id > 0).map(|o| o.id.clone()))
}

/// Find text whose box is largely over a 3D object's pixels at this frame.
fn text_over_objects(engine: &Engine, program: &Program, states: &[StageState], frame: u32, t: f64, covers: &mut Vec<((String, String), (usize, f64, f64, Option<Site>))>) -> Result<()> {
    let texts: Vec<(crate::vector::ItemState, Option<String>)> = program
        .vector_nodes()
        .iter()
        .flat_map(|id| {
            let follows: Vec<Option<String>> = match program.graph.node(id).map(|n| &n.kind) {
                Some(crate::graph::NodeKind::Vector(v)) => v.items.iter().map(|it| it.xform().follow.as_ref().map(|f| f.object.clone())).collect(),
                _ => vec![],
            };
            let skip = id.len();
            program.vector_states(id, frame).into_iter().filter(|s| s.text.is_some() && s.lint && s.opacity > 0.6).map(move |s| {
                let top: Option<usize> = s.path[skip..].split('/').find(|p| !p.is_empty()).and_then(|k| k.parse().ok());
                let own = top.and_then(|k| follows.get(k).cloned().flatten());
                (s, own)
            })
        })
        .collect();
    if texts.is_empty() {
        return Ok(());
    }
    for (stage, state) in program.graph.stages.iter().zip(states) {
        let Some(node) = &stage.id_node else { continue };
        if !state.showing || program.texture(node).is_none() {
            continue;
        }
        let cap = capture(engine, program, Some(node))?;
        let (kx, ky) = (cap.width as f64 / cap.logical.0, cap.height as f64 / cap.logical.1);
        for (item, own) in &texts {
            // Text from another scene only meets this stage during a transition.
            if program.window_of(&item.path) != state.window {
                continue;
            }
            let (x0, y0) = ((item.bounds[0] * kx).floor().max(0.0) as u32, (item.bounds[1] * ky).floor().max(0.0) as u32);
            let (x1, y1) = (((item.bounds[2] * kx).ceil() as i64).clamp(0, cap.width as i64) as u32, ((item.bounds[3] * ky).ceil() as i64).clamp(0, cap.height as i64) as u32);
            if x1 <= x0 || y1 <= y0 {
                continue;
            }
            let mut counts: HashMap<u32, u32> = HashMap::new();
            for y in y0..y1 {
                for x in x0..x1 {
                    let id = cap.linear[(y * cap.width + x) as usize][0].round() as u32;
                    if id > 0 {
                        *counts.entry(id).or_default() += 1;
                    }
                }
            }
            let area = ((x1 - x0) * (y1 - y0)) as f64;
            for (meta, obj) in stage.objects.iter().zip(&state.objects) {
                let share = counts.get(&meta.index).copied().unwrap_or(0) as f64 / area;
                // A label on the object it follows is deliberate; so is anything over an unchecked object.
                if share < 0.35 || !obj.lint || own.as_deref() == Some(obj.id.as_str()) {
                    continue;
                }
                let key = (item.path.clone(), obj.id.clone());
                match covers.iter_mut().find(|(k, _)| *k == key) {
                    Some((_, v)) => {
                        v.0 += 1;
                        v.2 = v.2.max(share);
                    }
                    None => covers.push((key, (1, t, share, item.site.clone()))),
                }
            }
        }
    }
    Ok(())
}

fn volume(min: V3, max: V3) -> f64 {
    (0..3).map(|a| (max[a] - min[a]).max(0.0)).product()
}

/// 3D rules over sampled frames: objects never in view, hidden, tiny, cut off, sunk or floating,
/// intersecting, and a camera inside an object.
pub fn lint_stages(engine: &mut Engine, program: &mut Program, frames: &[u32]) -> Result<Vec<Diagnostic>> {
    if program.graph.stages.is_empty() {
        return Ok(vec![]);
    }
    let fps = program.fps();
    #[derive(Default)]
    struct Track {
        site: Option<Site>,
        seen: usize,
        in_view: usize,
        partial: usize,
        /// Cut off while standing still (so the camera, not an entrance, is the cause): count and first time.
        partial_still: usize,
        partial_at: Option<f64>,
        crosses: Vec<&'static str>,
        max_coverage: f64,
        measured: bool,
        sunk: Option<f64>,
        floating: Option<f64>,
    }
    let mut tracks: Vec<(String, Track)> = Vec::new();
    // Text sitting on top of a 3D object: (text, object) → (frames, first time, worst share).
    let mut covers: Vec<((String, String), (usize, f64, f64, Option<Site>))> = Vec::new();
    for &f in frames {
        program.render_frame(engine, f)?;
        let mut states = stage_states(program, f);
        measure_coverage(engine, program, &mut states)?;
        let t = f as f64 / fps;
        text_over_objects(engine, program, &states, f, t, &mut covers)?;
        for st in &states {
            // A stage inside a scene is only judged while its scene is on screen.
            if !st.showing {
                continue;
            }
            for (i, o) in st.objects.iter().enumerate() {
                // Hidden objects (visible = 0) are judged only while they show. Parts of something
                // (`car-7.wheel-fl`) are framed with the thing they belong to.
                if !o.lint || !o.visible || o.id.contains('.') {
                    continue;
                }
                let key = format!("{}\u{1f}{}", st.id, o.id);
                let pos = match tracks.iter().position(|(k, _)| *k == key) {
                    Some(p) => p,
                    None => {
                        tracks.push((key, Track { site: o.site.clone(), ..Default::default() }));
                        tracks.len() - 1
                    }
                };
                let tr = &mut tracks[pos].1;
                tr.seen += 1;
                if matches!(o.in_view, InView::Full | InView::Partial) {
                    tr.in_view += 1;
                }
                if o.in_view == InView::Partial {
                    tr.partial += 1;
                    tr.crosses = o.crosses.clone();
                    if o.still {
                        tr.partial_still += 1;
                        tr.partial_at.get_or_insert(t);
                    }
                }
                if let Some(c) = o.coverage {
                    tr.measured = true;
                    tr.max_coverage = tr.max_coverage.max(c);
                }
                // (The camera inside an object is judged on every frame, by motion_findings.)
                if o.resting {
                    if o.min[1] < -0.02 {
                        tr.sunk = Some(-o.min[1]);
                    } else if o.min[1] > 0.02 {
                        // Floating unless it sits on something.
                        let supported = st.objects.iter().enumerate().any(|(j, other)| {
                            j != i && (other.max[1] - o.min[1]).abs() < 0.03 && o.center[0] > other.min[0] - 0.01 && o.center[0] < other.max[0] + 0.01 && o.center[2] > other.min[2] - 0.01 && o.center[2] < other.max[2] + 0.01
                        });
                        if !supported {
                            tr.floating = Some(o.min[1]);
                        }
                    }
                }
                // (Objects passing through each other are judged on every frame: motion_findings.)
            }
        }
    }

    let mut out = Vec::new();
    for (key, tr) in tracks {
        let name = key.split('\u{1f}').next_back().unwrap_or(&key).to_string();
        let diag = |msg: String| {
            let d = Diagnostic::warning(msg);
            match &tr.site {
                Some(s) => d.at(s.clone()),
                None => d,
            }
        };
        // Objects of a scene document (named by path) are judged by the scene's own rules
        // (`scene::report`): a scene is a place, where one camera rightly leaves things out,
        // small things are small, and a table top stands on its legs. These rules are for a
        // shot built around its objects.
        if name.contains('/') {
            continue;
        }
        if tr.in_view == 0 {
            out.push(diag(format!("3D object {name:?} is never in the camera's view")).note("aim the camera at it (camera target), raise `fill`, or move the object; `sw inspect` shows where it is on screen"));
            continue;
        }
        if tr.measured && tr.max_coverage < 0.00005 {
            out.push(diag(format!("3D object {name:?} is in the camera's view but never visible: it is hidden behind other objects")).note("move it or the camera; `sw frame --node <stage>.ids` shows which object owns each pixel"));
        } else if tr.measured && tr.max_coverage < 0.002 {
            out.push(diag(format!("3D object {name:?} is tiny on screen: at most {:.2}% of the frame (the check wants 0.2%)", tr.max_coverage * 100.0)).note("move the camera closer or make it bigger; if it is a small part of something larger, build that thing with group3d([...]) so it counts as one object, or set `lint: false` on a deliberate detail"));
        }
        if tr.partial == tr.seen && tr.seen > 1 {
            out.push(diag(format!("3D object {name:?} is cut off by the {} edge of the frame in every sampled frame", tr.crosses.join(" and "))).note("lower the camera's `fill`, increase `distance`, or change the target"));
        } else if tr.partial_still >= 2 {
            out.push(
                diag(format!("3D object {name:?} is cut off by the {} edge of the frame in {} of {} sampled frames (first at {:.2}s)", tr.crosses.join(" and "), tr.partial_still, tr.seen, tr.partial_at.unwrap_or(0.0)))
                    .note("the camera move loses it: include it in the camera target, lower `fill`, or move it closer to the hero; `sw inspect --at T` shows its box"),
            );
        }
        if let Some(d) = tr.sunk {
            out.push(diag(format!("3D object {name:?} sinks {d:.2} m below the floor (y = 0)")).note("use `on: [x, z]` to rest it on the floor; `position` is the object's CENTER"));
        }
        if let Some(d) = tr.floating {
            out.push(diag(format!("3D object {name:?} floats {d:.2} m above the floor with nothing under it")).note("use `on: [x, z]`, or onTopOf(other, object); set `lint: false` if floating is intended"));
        }
    }
    for ((path, object), (count, t, share, site)) in covers {
        let label = program.vector_states(program.split_item_path(&path).0, (t * fps).round() as u32).into_iter().find(|s| s.path == path).map(|s| s.label).unwrap_or_else(|| "text".into());
        let d = Diagnostic::warning(format!("{label} ({path}) sits on top of 3D object {object:?} at {t:.2}s: {:.0}% of the text is over it{}", share * 100.0, if count > 1 { format!(" ({count} sampled frames)") } else { String::new() }))
            .note("move the text, the object or the camera so they do not collide; if the text names that object, pin it with `follow`; `lint: false` on the text if it is meant to overlap");
        out.push(match site {
            Some(s) => d.at(s),
            None => d,
        });
    }
    Ok(out)
}


// ---------------------------------------------------------------- motion over time

/// Something a viewer would notice only in playback, found by following every object and the
/// camera through every frame (geometry only: nothing is rendered).
#[derive(Debug, Clone, Serialize)]
pub struct Moment {
    /// Seconds: where it starts and ends.
    pub from: f64,
    pub to: f64,
    pub what: String,
}

/// An object's box in the world at one moment: center, axes, half sizes.
#[derive(Clone, Copy)]
struct Obb {
    c: V3,
    axes: [V3; 3],
    half: V3,
    round: RoundBound,
}

impl Obb {
    // Projection onto an arbitrary axis. Rotation around the axis of a round
    // object must not turn its box corners into a collision.
    fn extent(&self, axis: V3) -> f64 {
        let [x,y,z] = [0,1,2].map(|k| self.half[k] * dot(self.axes[k], axis));
        match self.round {
            RoundBound::Box => x.abs() + y.abs() + z.abs(),
            RoundBound::Cylinder => (x*x + z*z).sqrt() + y.abs(),
            RoundBound::Sphere => (x*x + y*y + z*z).sqrt(),
        }
    }
    fn contains(&self, p: V3) -> bool {
        if self.half.iter().any(|v| *v <= 0.0) { return false; }
        let d = sub(p,self.c);
        let [x,y,z] = [0,1,2].map(|k| dot(d,self.axes[k]) / self.half[k]);
        match self.round {
            RoundBound::Box => x.abs() < 1.0 && y.abs() < 1.0 && z.abs() < 1.0,
            RoundBound::Cylinder => x*x + z*z < 1.0 && y.abs() < 1.0,
            RoundBound::Sphere => x*x + y*y + z*z < 1.0,
        }
    }
}

fn obb_of(o: &ObjectMeta, t: f64) -> Obb {
    let (offset, rot, scale) = (vec3(&o.offset, t), vec3(&o.rotate, t), vec3(&o.scale, t));
    let [lo, hi] = o.bounds;
    let mid = [(lo[0] + hi[0]) / 2.0 * scale[0], (lo[1] + hi[1]) / 2.0 * scale[1], (lo[2] + hi[2]) / 2.0 * scale[2]];
    let r = rotate(mid, rot);
    Obb {
        round: o.round,
        c: [r[0] + o.position[0] + offset[0], r[1] + o.position[1] + offset[1], r[2] + o.position[2] + offset[2]],
        axes: [rotate([1.0, 0.0, 0.0], rot), rotate([0.0, 1.0, 0.0], rot), rotate([0.0, 0.0, 1.0], rot)],
        half: [(hi[0] - lo[0]) / 2.0 * scale[0].abs(), (hi[1] - lo[1]) / 2.0 * scale[1].abs(), (hi[2] - lo[2]) / 2.0 * scale[2].abs()],
    }
}

/// How deep two boxes overlap: the smallest overlap over every separating axis (0 = apart or
/// only touching).
fn penetration(a: &Obb, b: &Obb) -> f64 {
    let d = sub(b.c, a.c);
    let mut axes: Vec<V3> = Vec::with_capacity(15);
    axes.extend(a.axes);
    axes.extend(b.axes);
    for x in a.axes {
        for y in b.axes {
            let c = cross(x, y);
            if dot(c, c) > 1e-10 {
                axes.push(normalize(c));
            }
        }
    }
    let mut least = f64::MAX;
    for ax in axes {
        let ra = a.extent(ax);
        let rb = b.extent(ax);
        let overlap = ra + rb - dot(d, ax).abs();
        if overlap <= 0.0 {
            return 0.0;
        }
        least = least.min(overlap);
    }
    least
}

/// The world box around an oriented box.
fn aabb(b: &Obb) -> (V3, V3) {
    let e = [[1.,0.,0.],[0.,1.,0.],[0.,0.,1.]].map(|axis| b.extent(axis));
    ([b.c[0] - e[0], b.c[1] - e[1], b.c[2] - e[2]], [b.c[0] + e[0], b.c[1] + e[1], b.c[2] + e[2]])
}

/// Is `inner` (nearly) all inside `outer`? A room, a track or a stand holds what stands in it:
/// that is not an object passing through another.
fn holds(outer: &Obb, inner: &Obb) -> bool {
    let (olo, ohi) = aabb(outer);
    let (ilo, ihi) = aabb(inner);
    let lo: V3 = std::array::from_fn(|a| olo[a].max(ilo[a]));
    let hi: V3 = std::array::from_fn(|a| ohi[a].min(ihi[a]));
    let v = volume(ilo, ihi);
    v > 0.0 && volume(lo, hi) / v > 0.9 && volume(olo, ohi) > 4.0 * v
}

/// Follow every object and the camera of every stage through every frame, and report what only
/// shows in motion: objects passing through each other, objects that jump, and camera moves too
/// fast to be anything but a missing cut. Each finding names the time range.
pub fn motion_findings(graph: &crate::graph::Graph) -> (Vec<Diagnostic>, Vec<Moment>) {
    let fps = graph.fps;
    let frames = (graph.duration * fps).round().max(1.0) as usize;
    let mut out = Vec::new();
    let mut moments = Vec::new();
    let span = |a: usize, b: usize| format!("{} to {}", clock(a as f64 / fps), clock(b as f64 / fps));
    for stage in &graph.stages {
        let window = graph.node(&stage.id).and_then(|n| n.when);
        let showing = |t: f64| window.is_none_or(|[a, b]| t >= a - 1e-9 && t < b - 1e-9);
        let crosses_cut = |f: usize| stage.camera.cuts.iter().any(|&c| (c * fps).round() as usize == f);
        let objs: Vec<&ObjectMeta> = stage.objects.iter().filter(|o| o.lint).collect();
        // Boxes, frame by frame (None while hidden or while the stage is off screen).
        let boxes: Vec<Vec<Option<Obb>>> = (0..frames)
            .map(|f| {
                let t = f as f64 / fps;
                objs.iter().map(|o| (showing(t) && o.visible.as_ref().is_none_or(|v| v.scalar(t) >= 0.5)).then(|| obb_of(o, t))).collect()
            })
            .collect();

        // 1. Passing through each other: runs of frames where two boxes overlap by more than a
        // touch (1 cm and 3% of the smaller), worst depth per run.
        // Parts of one thing (`car-7` and `car-7.wheel-fl`) touch by design.
        // Objects of a scene document are named by path (`/fan/hub/blade.1`): one top-level object is one thing.
        let top = |id: &str| id.split_once('/').map(|(before, rest)| (before.to_string(), rest.split('/').next().unwrap_or("").to_string()));
        let family = |a: &str, b: &str| match (top(a), top(b)) {
            (Some(x), Some(y)) => x == y,
            _ => a.split('.').next() == b.split('.').next(),
        };
        for i in 0..objs.len() {
            for j in i + 1..objs.len() {
                if family(&objs[i].id, &objs[j].id) {
                    continue;
                }
                let mut run: Option<(usize, usize, f64)> = None;
                let mut flush = |run: &mut Option<(usize, usize, f64)>| {
                    if let Some((a, b, depth)) = run.take() {
                        if b > a || depth > 0.03 {
                            let what = format!("3D objects {:?} and {:?} pass through each other from {} (up to {:.0} cm deep)", objs[i].id, objs[j].id, span(a, b), depth * 100.0);
                            moments.push(Moment { from: a as f64 / fps, to: b as f64 / fps, what: what.clone() });
                            let of_scene = objs[i].id.contains('/');
                            let d = Diagnostic::warning(what).note(if of_scene && a == b {
                                "move one of them apart (`sw measure` gives the distances), or set `check: false` on a part meant to sit inside another"
                            } else if of_scene {
                                "move one of them, or change the keyframes so they stay apart; `sw sheet --from T --to T` shows the moment"
                            } else {
                                "move one of them, or make the motion keep them apart (a car on a track: give it its own lane or a gap); `sw review` shows the moment in motion"
                            });
                            out.push(match objs[i].stack.first() {
                                Some(s) => d.at(s.clone()),
                                None => d,
                            });
                        }
                    }
                };
                for (f, row) in boxes.iter().enumerate() {
                    let deep = match (&row[i], &row[j]) {
                        (Some(a), Some(b)) if !holds(a, b) && !holds(b, a) => {
                            let p = penetration(a, b);
                            let small = (a.half[0].min(a.half[1]).min(a.half[2])).min(b.half[0].min(b.half[1]).min(b.half[2])) * 2.0;
                            (p > 0.01 + 0.03 * small).then_some(p)
                        }
                        _ => None,
                    };
                    match (deep, &mut run) {
                        (Some(p), Some((_, b, worst))) if *b + 1 == f => {
                            *b = f;
                            *worst = worst.max(p);
                        }
                        (Some(p), _) => {
                            flush(&mut run);
                            run = Some((f, f, p));
                        }
                        (None, _) => flush(&mut run),
                    }
                }
                flush(&mut run);
            }
        }

        // 1b. The camera inside an object (looking out through its walls).
        for (k, o) in objs.iter().enumerate() {
            let mut run: Option<(usize, usize)> = None;
            let mut flush = |run: &mut Option<(usize, usize)>| {
                if let Some((a, b)) = run.take() {
                    let what = format!("the camera is inside 3D object {:?} from {}", o.id, span(a, b));
                    moments.push(Moment { from: a as f64 / fps, to: b as f64 / fps, what: what.clone() });
                    let d = Diagnostic::warning(what).note("move the camera out of it (for a camera riding on a car: mount it above the roof or ahead of the nose)");
                    out.push(match o.stack.first() {
                        Some(s) => d.at(s.clone()),
                        None => d,
                    });
                }
            };
            for f in 0..frames {
                let t = f as f64 / fps;
                // (An onboard camera rides on its subject: being at it is the point.)
                let riding = stage.camera.shots.iter().enumerate().any(|(n, s)| {
                    let end = stage.camera.shots.get(n + 1).map(|x| x.start).unwrap_or(f64::INFINITY);
                    s.rides && t >= s.start - 1e-9 && t < end && s.subject.as_deref().is_some_and(|sub| o.id.split('.').next() == Some(sub))
                });
                let (c, _, _) = Cam::new(stage, t);
                let inside = !riding && boxes[f][k].as_ref().is_some_and(|b| b.contains(c.eye));
                match (inside, &mut run) {
                    (true, Some((_, b))) => *b = f,
                    (true, None) => run = Some((f, f)),
                    (false, _) => flush(&mut run),
                }
            }
            flush(&mut run);
        }

        // 1c. Each shot shows what it is about: its subject in frame, and big enough to read.
        for (n, shot) in stage.camera.shots.iter().enumerate() {
            let Some(subject) = &shot.subject else { continue };
            // (A camera riding on its subject cannot see it.)
            if shot.rides {
                continue;
            }
            let Some(o) = stage.objects.iter().find(|o| o.id == *subject) else { continue };
            let end = stage.camera.shots.get(n + 1).map(|s| s.start).unwrap_or(graph.duration);
            let (a, b) = ((shot.start * fps).round() as usize, ((end * fps).round() as usize).min(frames));
            if b <= a {
                continue;
            }
            let size = (graph.size[0] as f64, graph.size[1] as f64);
            let (mut shown, mut readable) = (0usize, 0usize);
            for f in a..b {
                let t = f as f64 / fps;
                let (cam, _, _) = Cam::new(stage, t);
                let st = object_state(o, &cam, t, size);
                if matches!(st.in_view, InView::Full | InView::Partial) {
                    shown += 1;
                    if let Some(sc) = st.screen {
                        if (sc[3] - sc[1]).max(sc[2] - sc[0]) > 0.04 * size.1 {
                            readable += 1;
                        }
                    }
                }
            }
            let frames_in = (b - a) as f64;
            let label = format!("shot {} ({} to {})", n + 1, clock(shot.start), clock(end));
            if (shown as f64) < 0.6 * frames_in {
                let what = format!("{label} is about {subject:?}, but it is in frame only {:.0}% of the shot", 100.0 * shown as f64 / frames_in);
                moments.push(Moment { from: shot.start, to: end, what: what.clone() });
                out.push(Diagnostic::warning(what).note("move the camera (for trackside: a place the car passes during the shot; `sw race` shows where every car is at each cut)"));
            } else if (readable as f64) < 0.5 * frames_in {
                let what = format!("{label} is about {subject:?}, but it is smaller than 4% of the frame for most of the shot");
                moments.push(Moment { from: shot.start, to: end, what: what.clone() });
                out.push(Diagnostic::warning(what).note("move the camera closer, or narrow its field of view (`fov`) for a longer lens"));
            }
        }

        // 2. Jumps: a frame in which an object moves far more than it does around it.
        for (k, o) in objs.iter().enumerate() {
            let step: Vec<f64> = (1..frames)
                .map(|f| match (&boxes[f - 1][k], &boxes[f][k]) {
                    (Some(a), Some(b)) => {
                        let d = sub(b.c, a.c);
                        dot(d, d).sqrt()
                    }
                    _ => 0.0,
                })
                .collect();
            for f in 0..step.len() {
                let around: Vec<f64> = (f.saturating_sub(6)..(f + 7).min(step.len())).filter(|&g| g != f).map(|g| step[g]).collect();
                let mut sorted = around.clone();
                sorted.sort_by(|a, b| a.total_cmp(b));
                let usual = sorted.get(sorted.len() / 2).copied().unwrap_or(0.0);
                if step[f] > 0.25 && step[f] > 6.0 * usual.max(0.01) {
                    let t = (f + 1) as f64 / fps;
                    let what = format!("3D object {:?} jumps {:.2} m in one frame at {} (it moves {:.2} m per frame around then)", o.id, step[f], clock(t), usual);
                    moments.push(Moment { from: t - 1.0 / fps, to: t, what: what.clone() });
                    let d = Diagnostic::warning(what).note("a keyframe in the wrong place, or two shots that disagree about where it is; `sw review` shows it in motion");
                    out.push(match o.stack.first() {
                        Some(s) => d.at(s.clone()),
                        None => d,
                    });
                }
            }
        }

        // 3. The camera: runs of frames where it turns fast (over 60° a second) and, in all,
        // turns more than 30° in under 0.75 s — a whip that should be a cut — or travels faster
        // than 8 m a second. Frames across a declared cut are not moves.
        let size = (graph.size[0] as f64, graph.size[1] as f64);
        let _ = size;
        let cams: Vec<(V3, V3, V3, f64)> = (0..frames).map(|f| {
            let (c, target, [_, _, dist, _]) = Cam::new(stage, f as f64 / fps);
            (c.eye, c.forward, target, dist)
        }).collect();
        // A fast move that keeps something in frame is following it, not rushing: some object
        // stays near the point the camera looks at for the whole move.
        let following = |a: usize, b: usize| -> bool {
            // (…or near the camera itself: a camera riding on a car turns with it.)
            [false, true].iter().any(|&at_eye| {
                (0..objs.len()).any(|k| {
                    (a..=b.min(frames - 1)).all(|f| match &boxes[f][k] {
                        Some(bx) => {
                            let (eye, _, target, dist) = cams[f];
                            let d = sub(bx.c, if at_eye { eye } else { target });
                            dot(d, d).sqrt() < if at_eye { 4.0 } else { (0.35 * dist).max(6.0) }
                        }
                        None => false,
                    })
                })
            })
        };
        let mut run: Option<(usize, usize, f64, f64)> = None; // from, to, degrees, meters
        let mut report = |run: &mut Option<(usize, usize, f64, f64)>| {
            if let Some((a, b, deg, m)) = run.take() {
                let secs = (b + 1 - a) as f64 / fps;
                if b == a && (deg > 20.0 || m > 2.0) {
                    // One frame: the picture jumps — a cut, made by snapping a keyframe.
                    let what = format!("the camera of stage {:?} jumps to a new view at {} without a declared cut ({:.0}°, {:.1} m in one frame)", stage.output.as_deref().unwrap_or(&stage.id), clock((a + 1) as f64 / fps), deg, m);
                    moments.push(Moment { from: a as f64 / fps, to: (b + 1) as f64 / fps, what: what.clone() });
                    out.push(Diagnostic::warning(what).note("declare it: cameras([...]) cuts between cameras on a frame boundary, and motion blur and the fast renderer's history then start fresh at the cut instead of smearing across it"));
                } else if ((deg > 30.0 && secs < 0.75) || m / secs > 8.0) && !following(a, b + 1) {
                    let what = format!("the camera of stage {:?} swings {:.0}° and travels {:.1} m in {:.2} s ({}): it reads as a rush, not a shot", stage.output.as_deref().unwrap_or(&stage.id), deg, m, secs, span(a, b + 1));
                    moments.push(Moment { from: a as f64 / fps, to: (b + 1) as f64 / fps, what: what.clone() });
                    out.push(Diagnostic::warning(what).note("if the picture should jump to a new view, make it a cut: cameras([...]) switches cameras on a frame; otherwise slow the move down"));
                }
            }
        };
        for f in 1..frames {
            let t = f as f64 / fps;
            if crosses_cut(f) || !showing(t) {
                report(&mut run);
                continue;
            }
            let ((e0, d0, _, _), (e1, d1, _, _)) = (cams[f - 1], cams[f]);
            let deg = dot(d0, d1).clamp(-1.0, 1.0).acos().to_degrees();
            let dm = sub(e1, e0);
            let m = dot(dm, dm).sqrt();
            if deg * fps > 60.0 || m * fps > 8.0 {
                match &mut run {
                    Some((_, b, d, mm)) if *b + 1 == f - 1 || *b == f - 1 => {
                        *b = f - 1;
                        *d += deg;
                        *mm += m;
                    }
                    _ => {
                        report(&mut run);
                        run = Some((f - 1, f - 1, deg, m));
                    }
                }
            } else {
                report(&mut run);
            }
        }
        report(&mut run);
    }
    // 4. Continuity across cuts: the race keeps its order and every car its lane.
    let cuts: Vec<f64> = graph.stages.iter().flat_map(|s| s.camera.cuts.iter().copied()).collect();
    for &c in &cuts {
        let (before, after) = (c - 1.0 / fps, c);
        let order = |t: f64| race_order(graph, t).into_iter().map(|r| r.id).collect::<Vec<_>>();
        let (a, b) = (order(before), order(after));
        if a != b {
            let what = format!("the race order changes across the cut at {}: {} before, {} after", clock(c), a.join(" "), b.join(" "));
            moments.push(Moment { from: before, to: after, what: what.clone() });
            out.push(Diagnostic::warning(what).note("a cut must not move cars: change the race (pace, lane, events), not one shot"));
        }
        for actor in &graph.actors {
            let (l0, l1) = (actor.lane.scalar(before), actor.lane.scalar(after));
            if (l1 - l0).abs() > 0.5 {
                let what = format!("actor {:?} jumps {:.1} m across the track at the cut at {}", actor.id, (l1 - l0).abs(), clock(c));
                moments.push(Moment { from: before, to: after, what: what.clone() });
                out.push(Diagnostic::warning(what).note("a cut must not move cars: change the race, not one shot"));
            }
        }
    }
    moments.sort_by(|a, b| a.from.total_cmp(&b.from));
    (out, moments)
}

/// One actor at one moment, for the race report.
#[derive(Debug, Clone, Serialize)]
pub struct RaceRow {
    pub id: String,
    /// Laps completed and meters into the current lap.
    pub lap: u32,
    pub into_lap: f64,
    /// Meters left of the centerline.
    pub lane: f64,
    /// m/s, and km/h for people.
    pub speed: f64,
    pub kmh: f64,
    /// Meters behind the leader.
    pub behind: f64,
}

/// Every actor at time t, leader first.
pub fn race_order(graph: &crate::graph::Graph, t: f64) -> Vec<RaceRow> {
    let mut rows: Vec<RaceRow> = graph
        .actors
        .iter()
        .map(|a| {
            let s = a.s.scalar(t);
            // (One-sided at the very start, where there is no before.)
            let end = a.s.settles_at();
            let (t0, t1) = if t < 0.05 { (t, t + 0.1) } else if t + 0.05 > end { (t - 0.1, t) } else { (t - 0.05, t + 0.05) };
            let speed = (a.s.scalar(t1) - a.s.scalar(t0)) / (t1 - t0);
            let lap = (s / a.length.max(1e-9)).floor().max(0.0);
            RaceRow { id: a.id.clone(), lap: lap as u32, into_lap: s - lap * a.length, lane: a.lane.scalar(t), speed, kmh: speed * 3.6, behind: -s }
        })
        .collect();
    rows.sort_by(|a, b| a.behind.total_cmp(&b.behind));
    let lead = rows.first().map(|r| r.behind).unwrap_or(0.0);
    for r in &mut rows {
        r.behind -= lead;
    }
    rows
}

/// 2:05.40 style time.
pub fn clock(t: f64) -> String {
    let m = (t / 60.0).floor();
    format!("{}:{:05.2}", m as i64, t - m * 60.0)
}
