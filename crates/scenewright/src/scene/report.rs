//! A scene as words and numbers: what a reader without eyes needs to know it.
//!
//! `describe` is the whole scene in a few lines per object; `issues` is what is probably wrong
//! (things in mid-air, things inside each other, sizes that are not meters, a camera looking at
//! nothing); `measure` is one pair of objects. All of it is arithmetic on the document: it runs
//! after every operation and costs microseconds.

use serde_json::json;

use super::eval::{blocks, in_frame, penetration, pose, sees, Aabb, Resolved};
use super::{parent_of, within, MaterialRef, Scene, V3};

#[derive(Clone, Debug, PartialEq)]
pub struct Issue {
    /// "error", "warning" or "note".
    pub level: &'static str,
    /// The object (or "camera main", "render") it is about.
    pub about: String,
    pub message: String,
}

/// A length for reading: millimeters below a centimeter, centimeters below a meter, else meters.
pub fn length(v: f64) -> String {
    let a = v.abs();
    if a < 0.0005 {
        "0".into()
    } else if a < 0.01 {
        format!("{} mm", trim(v * 1000.0, 1))
    } else if a < 1.0 {
        format!("{} cm", trim(v * 100.0, 1))
    } else {
        format!("{} m", trim(v, 2))
    }
}

/// A number with at most `places` decimals and no trailing zeros.
pub fn trim(v: f64, places: usize) -> String {
    let s = format!("{v:.places$}");
    let s = if s.contains('.') { s.trim_end_matches('0').trim_end_matches('.').to_string() } else { s };
    if s == "-0" { "0".into() } else { s }
}

fn triple(v: V3) -> String {
    format!("{}, {}, {}", trim(v[0], 3), trim(v[1], 3), trim(v[2], 3))
}

fn size_text(s: V3) -> String {
    format!("{} × {} × {}", trim(s[0], 3), trim(s[1], 3), trim(s[2], 3))
}

/// Objects that take part in the placement checks: drawn, visible at rest, not opted out (nor below something opted out).
fn checked<'a>(scene: &'a Scene, resolved: &Resolved) -> Vec<(&'a str, Aabb)> {
    scene
        .objects
        .iter()
        .filter(|(path, obj)| {
            obj.shape.is_some()
                && obj.visible.as_ref().map(|v| v.scalar(0.0) > 0.0).unwrap_or(true)
                && !scene.objects.iter().any(|(p, o)| within(path, p) && o.check == Some(false))
        })
        .filter_map(|(path, _)| resolved.nodes[path].own.map(|b| (path.as_str(), b)))
        .collect()
}

fn top_level(path: &str) -> &str {
    path.split('/').next().unwrap_or(path)
}

/// What is probably wrong with the scene as it stands.
pub fn issues(scene: &Scene, resolved: &Resolved) -> Vec<Issue> {
    let mut out = Vec::new();
    let boxes = checked(scene, resolved);
    let has_ground = scene.world.ground.as_ref().map(|g| g.as_bool() != Some(false)).unwrap_or(true);
    // How near counts as touching: half a centimeter, or a hundredth of the smaller thing.
    let slack = |a: &Aabb, b: Option<&Aabb>| -> f64 {
        let least = |x: &Aabb| x.size().iter().cloned().filter(|s| *s > 0.0).fold(f64::INFINITY, f64::min);
        let s = b.map(|b| least(a).min(least(b))).unwrap_or(least(a));
        (if s.is_finite() { s * 0.01 } else { 0.0 }).max(0.005)
    };

    // Sizes that are not meters.
    for (path, b) in &boxes {
        let s = b.size();
        let big = s.iter().cloned().fold(0.0, f64::max);
        if big > 500.0 {
            out.push(Issue { level: "warning", about: path.to_string(), message: format!("is {} across. Sizes are meters — was this meant in centimeters or millimeters?", length(big)) });
        } else if big < 0.002 {
            out.push(Issue { level: "warning", about: path.to_string(), message: format!("is only {} across. Sizes are meters", length(big)) });
        }
    }

    // Things in mid-air: groups of touching shapes none of which reaches the ground.
    if has_ground && !boxes.is_empty() {
        let n = boxes.len();
        let mut group: Vec<usize> = (0..n).collect();
        fn find(g: &mut [usize], i: usize) -> usize {
            let mut r = i;
            while g[r] != r {
                r = g[r];
            }
            let mut i = i;
            while g[i] != r {
                let next = g[i];
                g[i] = r;
                i = next;
            }
            r
        }
        if n <= 4000 {
            for i in 0..n {
                for j in i + 1..n {
                    let gaps = boxes[i].1.gaps(&boxes[j].1);
                    if gaps.iter().all(|g| *g <= slack(&boxes[i].1, Some(&boxes[j].1))) {
                        let (a, b) = (find(&mut group, i), find(&mut group, j));
                        group[a] = b;
                    }
                }
            }
            let mut by_root: std::collections::BTreeMap<usize, Vec<usize>> = Default::default();
            for i in 0..n {
                let r = find(&mut group, i);
                by_root.entry(r).or_default().push(i);
            }
            for members in by_root.values() {
                // A body in mid-air is about to fall: that is what it is for.
                if members.iter().any(|i| super::physics::body_of(scene, boxes[*i].0).is_some()) {
                    continue;
                }
                let lowest = members.iter().map(|i| boxes[*i].1.min[1]).fold(f64::INFINITY, f64::min);
                let all = members.iter().map(|i| boxes[*i].1).reduce(|a, b| a.join(&b)).expect("not empty");
                let eps = slack(&all, None);
                if lowest <= eps {
                    if lowest < -eps.max(0.01) && all.max[1] > 0.0 {
                        let name = common_path(members.iter().map(|i| boxes[*i].0));
                        out.push(Issue { level: "warning", about: name, message: format!("reaches {} below the ground (y = 0)", length(-lowest)) });
                    }
                    continue;
                }
                // What is under it, if anything.
                let under = boxes
                    .iter()
                    .enumerate()
                    .filter(|(k, _)| !members.contains(k))
                    .filter(|(_, (_, b))| b.max[1] <= lowest + eps && b.max[0] > all.min[0] && b.min[0] < all.max[0] && b.max[2] > all.min[2] && b.min[2] < all.max[2])
                    .max_by(|a, b| a.1 .1.max[1].total_cmp(&b.1 .1.max[1]));
                let name = common_path(members.iter().map(|i| boxes[*i].0));
                let (gap, what) = match under {
                    Some((_, (p, b))) => (lowest - b.max[1], format!("\"{p}\"")),
                    None => (lowest, "the ground".to_string()),
                };
                out.push(Issue {
                    level: "warning",
                    about: name.clone(),
                    message: format!("floats {} above {what}, touching nothing. Rest it with {{\"op\":\"set\",\"path\":\"{name}\",\"place\":{{\"on\":{}}}}}, or set `check: false` if it is meant to hang", length(gap), if under.is_some() { what.clone() } else { "\"ground\"".into() }),
                });
            }
        }
    }

    // Things passing through each other: different top-level objects whose boxes — turned as the
    // objects are — are into each other by more than a touch.
    if boxes.len() <= 2500 {
        let solid = |path: &str| (&resolved.nodes[path].world, resolved.nodes[path].shape_size.expect("checked objects have shapes"));
        let mut shapes = super::settle::Shapes::new(scene, resolved);
        for (i, (pa, a)) in boxes.iter().enumerate() {
            for (pb, b) in boxes.iter().skip(i + 1) {
                if top_level(pa) == top_level(pb) || a.gaps(b).iter().any(|g| *g >= 0.0) {
                    continue;
                }
                // Wholly inside is usual (a book in a shelf, a chair in a room); partly inside is a mistake.
                let inside = |inner: &str, outer: &str| -> bool {
                    let ((wi, si), (wo, so)) = (solid(inner), solid(outer));
                    let Some(inv) = wo.inverse() else { return false };
                    (0..8).all(|c| {
                        let p = inv.apply(wi.apply([0, 1, 2].map(|k| if (c >> k) & 1 == 1 { si[k] / 2.0 } else { -si[k] / 2.0 })));
                        (0..3).all(|k| p[k].abs() <= so[k] / 2.0 + 1e-6)
                    })
                };
                if inside(pa, pb) || inside(pb, pa) {
                    continue;
                }
                // Their boxes are into each other: now by their real surfaces (a ball in a bowl is in its box, not in the bowl).
                if penetration(solid(pa), solid(pb)) <= 0.0 {
                    continue;
                }
                let depth = shapes.depth(pa, pb).unwrap_or_else(|| penetration(solid(pa), solid(pb)));
                let thin = |x: &Aabb| x.size().iter().cloned().filter(|s| *s > 0.0).fold(f64::INFINITY, f64::min);
                let least = thin(a).min(thin(b));
                if depth > 0.01_f64.max(if least.is_finite() { least * 0.15 } else { 0.0 }) {
                    out.push(Issue { level: "warning", about: pa.to_string(), message: format!("passes {} into \"{pb}\". Move one, settle it ({{\"op\":\"settle\",\"path\":\"{pa}\"}}), or set `check: false` on a part meant to sit inside another", length(depth)) });
                }
            }
        }
    }

    // Cameras that see nothing of what they look at.
    let [w, h] = scene.render.size();
    let aspect = w as f64 / h as f64;
    let active = scene.active_camera();
    for (name, cam) in &scene.cameras {
        let p = pose(scene, resolved, Some(cam), aspect);
        if let Some(subject) = &p.subject {
            let seen = in_frame(&p, aspect, subject);
            if seen < 0.45 {
                out.push(Issue { level: "warning", about: format!("camera {name}"), message: format!("holds only about {}% of what it looks at in frame from {} away; raise `distance` or use `fill`", (seen * 100.0).round(), length(p.distance)) });
            }
        }
        // Something between the camera and the one thing it looks at.
        if let Some(super::Target::Path(target)) = cam.target.as_ref().or(cam.look_at.as_ref()) {
            let aim = resolved.nodes[target].tree.map(|b| b.center()).unwrap_or(p.target);
            let hit = boxes
                .iter()
                .filter(|(path, _)| !within(path, target) && !within(target, path))
                .filter_map(|(path, _)| blocks(&resolved.nodes[*path].world, resolved.nodes[*path].shape_size.expect("checked objects have shapes"), p.eye, aim).map(|t| (t, *path)))
                .filter(|(t, _)| *t > 0.0 && *t < 0.98)
                .min_by(|a, b| a.0.total_cmp(&b.0));
            if let Some((_, path)) = hit {
                out.push(Issue { level: "warning", about: format!("camera {name}"), message: format!("cannot see the middle of \"{target}\": \"{path}\" is in the way. Change `azimuth` or `elevation`, or move one of them") });
            }
        }
        if has_ground && p.eye[1] < 0.0 {
            out.push(Issue { level: "warning", about: format!("camera {name}"), message: format!("is {} below the ground; raise `elevation`", length(-p.eye[1])) });
        }
    }
    if scene.cameras.is_empty() && !scene.objects.is_empty() {
        out.push(Issue { level: "note", about: "cameras".into(), message: "none yet: pictures use a three-quarter view of everything. Add one with {\"op\":\"camera\",\"name\":\"main\",\"target\":\"…\",\"azimuth\":30,\"elevation\":20}".into() });
    }
    // What the picture-taking camera leaves out entirely.
    if let Some(cam) = active.and_then(|c| scene.cameras.get(c)) {
        let p = pose(scene, resolved, Some(cam), aspect);
        let mut out_of_frame: Vec<&str> = scene.children("").filter(|top| resolved.nodes[*top].tree.is_some_and(|b| !sees(&p, aspect, &b))).collect();
        out_of_frame.retain(|top| scene.objects[*top].check != Some(false));
        if !out_of_frame.is_empty() && out_of_frame.len() < scene.children("").count() {
            out.push(Issue { level: "note", about: format!("camera {}", active.unwrap_or("")), message: format!("does not see {}", quoted(&out_of_frame)) });
        }
    }

    // Motion that will not show, or cannot be drawn.
    let moving: Vec<&str> = scene.objects.keys().map(String::as_str).filter(|p| resolved.nodes[*p].moves).collect();
    if !moving.is_empty() && scene.render.duration() == 0.0 {
        let roots: Vec<&str> = moving.iter().copied().filter(|p| !moving.iter().any(|q| q != p && within(p, q))).collect();
        let bodies = roots.iter().filter(|p| super::physics::body_of(scene, p).is_some()).count();
        let what = if bodies == roots.len() { "moved by physics" } else if bodies == 0 { "keyframed" } else { "keyframed or moved by physics" };
        out.push(Issue { level: "warning", about: "render".into(), message: format!("{} {what} but render.duration is 0 (a still), so nothing moves: set {{\"op\":\"render\",\"duration\":4}}{}", if roots.len() == 1 { format!("\"{}\" is", roots[0]) } else { format!("{} objects are", roots.len()) }, if bodies > 0 { ", or keep the bodies where they come to rest with {\"op\":\"bake\",\"at\":3}" } else { "" }) });
    }
    if let Some(done) = physics_of(scene, resolved) {
        for f in &done.facts {
            if let Some(t) = f.lost {
                out.push(Issue { level: "warning", about: f.path.clone(), message: format!("falls out of the world (gone by {} s): nothing is under it{}", trim(t, 2), if has_ground { "" } else { " and the world has no ground" }) });
            } else if f.rest_at.is_none() && f.end_speed > 0.05 {
                out.push(Issue { level: "note", about: f.path.clone(), message: format!("is still moving when the scene ends ({} m/s at {} s)", trim(f.end_speed, 2), trim(scene.render.duration(), 2)) });
            }
        }
        // Flicker: a thing that stays in place and goes back and forth for a second or more.
        for f in done.facts.iter().filter(|f| f.shake >= 0.001 && f.shake_for >= 1.0) {
            out.push(Issue { level: "warning", about: f.path.clone(), message: format!("shakes in place for {} s (up to {} back and forth in half a second, from {} s): it will flicker in the film. Things wedged against each other or balanced on an edge do this; move it a little, change what it rests on, or end the scene before then", trim(f.shake_for, 1), length(f.shake), trim(f.shake_at, 2)) });
        }
        for n in &done.notes {
            out.push(Issue { level: "warning", about: "physics".into(), message: n.clone() });
        }
    }
    for path in &moving {
        if scene.objects[*path].shape.is_some() && !resolved.nodes[*path].world.decompose().2 {
            out.push(Issue { level: "warning", about: path.to_string(), message: "moves under a parent that is scaled unevenly and turned: it would shear, which is drawn as a plain turn. Scale the parts instead of the parent".into() });
        }
    }
    for (path, obj) in &scene.objects {
        if obj.shape.is_none() && scene.children(path).next().is_none() {
            out.push(Issue { level: "note", about: path.clone(), message: "is an empty group: it has no shape and nothing below it".into() });
        }
    }
    out
}

fn common_path<'a>(paths: impl Iterator<Item = &'a str>) -> String {
    let paths: Vec<&str> = paths.collect();
    let mut prefix = paths[0].to_string();
    for p in &paths[1..] {
        while !within(p, &prefix) {
            match parent_of(&prefix) {
                Some(up) => prefix = up.to_string(),
                None => return paths[0].to_string(),
            }
        }
    }
    prefix
}

fn quoted(names: &[&str]) -> String {
    let shown: Vec<String> = names.iter().take(8).map(|n| format!("\"{n}\"")).collect();
    match names.len() {
        n if n > 8 => format!("{} and {} more", shown.join(", "), n - 8),
        _ => shown.join(", "),
    }
}

fn material_text(scene: &Scene, path: &str) -> String {
    let obj = &scene.objects[path];
    let mut parts = Vec::new();
    match &obj.material {
        Some(MaterialRef::Name(n)) => parts.push(n.clone()),
        Some(MaterialRef::Inline(m)) => parts.push(m.base.clone().unwrap_or_else(|| "own material".into())),
        None => {}
    }
    if let Some(c) = obj.color.as_ref().or(match &obj.material {
        Some(MaterialRef::Inline(m)) => m.color.as_ref(),
        _ => None,
    }) {
        parts.push(match c {
            serde_json::Value::String(s) => s.clone(),
            other => other.to_string(),
        });
    }
    parts.join(" ")
}

/// One object's line of facts.
fn facts(scene: &Scene, resolved: &Resolved, path: &str) -> (String, String, String, String) {
    let obj = &scene.objects[path];
    let node = &resolved.nodes[path];
    let mut kind = obj.shape.as_ref().map(|s| s.kind()).unwrap_or("group").to_string();
    if let Some(rows) = &obj.rows {kind = format!("{} × {kind}", rows.len());}
    // A shape's size is its own, however it is turned; a group's is the box around its parts.
    let own = node.shape_size.filter(|_| obj.rows.is_none() && scene.children(path).next().is_none()).map(|s| {
        let k = node.world.decompose().1;
        [s[0] * k[0].abs(), s[1] * k[1].abs(), s[2] * k[2].abs()]
    });
    let (size, center) = match (own, node.tree) {
        (Some(s), Some(b)) => (size_text(s), triple(b.center())),
        (None, Some(b)) => (size_text(b.size()), triple(b.center())),
        _ => ("—".into(), triple(node.world.t)),
    };
    let mut notes = Vec::new();
    match (&node.rests_on, &obj.place) {
        (Some(t), Some(p)) if p.beside.is_some() => notes.push(format!("{} of {t}", p.side.as_deref().unwrap_or("right"))),
        (Some(t), _) => notes.push(format!("on {t}")),
        _ => {}
    }
    let m = material_text(scene, path);
    if !m.is_empty() {
        notes.push(m);
    }
    if let Some(r) = obj.rotation.as_ref().filter(|r| !r.is_animated()) {
        let r = r.eval(0.0);
        if r.iter().any(|a| a.abs() > 1e-9) {
            notes.push(format!("turned {}", r.iter().map(|a| trim(*a, 1)).collect::<Vec<_>>().join(",")));
        }
    }
    if [&obj.position, &obj.rotation, &obj.scale].iter().any(|s| s.as_ref().is_some_and(|s| s.is_animated())) {
        notes.push("keyframed".into());
    }
    match obj.physics.as_ref().map(|p| p.body.as_deref().unwrap_or("dynamic")) {
        Some("dynamic") => notes.push("physics body".into()),
        Some(other) => notes.push(format!("physics {other}")),
        None => {}
    }
    if obj.visible.as_ref().is_some_and(|v| !v.is_animated() && v.scalar(0.0) <= 0.0) {
        notes.push("hidden".into());
    }
    if !obj.tags.is_empty() {
        notes.push(format!("#{}", obj.tags.join(" #")));
    }
    if let Some(n) = &obj.note {
        notes.push(format!("“{n}”"));
    }
    (kind, size, center, notes.join(" · "))
}

pub struct DescribeOptions<'a> {
    /// Only this object and what is below it.
    pub under: Option<&'a str>,
    /// Only objects with this tag (and their parents, for context).
    pub tag: Option<&'a str>,
    /// How many levels below the start to list. Deeper levels are counted, not listed.
    pub depth: Option<usize>,
}

/// The scene in words: every object's kind, size, where it is and what it rests on; cameras, light, render settings, issues.
pub fn describe(scene: &Scene, resolved: &Resolved, name: &str, options: &DescribeOptions) -> String {
    let mut out = String::new();
    let shapes = scene.objects.values().filter(|o| o.shape.is_some()).count();
    let extent = resolved.extent.map(|e| format!(" · extent {} m", size_text(e.size()))).unwrap_or_default();
    out.push_str(&format!("{name} · {} object{} ({shapes} drawn) · {} material{} · {} camera{}{extent}\n", scene.objects.len(), plural(scene.objects.len()), scene.materials.len(), plural(scene.materials.len()), scene.cameras.len(), plural(scene.cameras.len())));
    out.push_str("meters · Y up · +Z front · size is width × height × depth (a shape's own, before it is turned; a group's is the box around its parts) · center is its middle in the world\n");

    let start_depth = options.under.map(|u| u.matches('/').count()).unwrap_or(0);
    let shown: Vec<&str> = scene
        .objects
        .keys()
        .map(String::as_str)
        .filter(|p| options.under.map(|u| within(p, u)).unwrap_or(true))
        .filter(|p| match options.tag {
            Some(tag) => scene.objects.iter().any(|(q, o)| within(q, p) && o.tags.iter().any(|t| t == tag)),
            None => true,
        })
        .collect();
    let within_depth = |p: &str| options.depth.map(|d| p.matches('/').count() - start_depth.min(p.matches('/').count()) <= d).unwrap_or(true);
    let rows: Vec<(String, String, String, String, String)> = shown
        .iter()
        .filter(|p| within_depth(p))
        .map(|p| {
            let depth = p.matches('/').count();
            let label = if depth == 0 || options.under == Some(*p) { p.to_string() } else { format!("{}{}", "  ".repeat(depth - start_depth.min(depth)), super::leaf_of(p)) };
            let (kind, size, center, mut notes) = facts(scene, resolved, p);
            let hidden = shown.iter().filter(|q| *q != p && within(q, p) && !within_depth(q)).count();
            if hidden > 0 && !shown.iter().any(|q| parent_of(q) == Some(*p) && within_depth(q)) {
                notes = format!("{}{hidden} below", if notes.is_empty() { String::new() } else { format!("{notes} · ") });
            }
            (label, kind, size, center, notes)
        })
        .collect();
    if rows.is_empty() {
        out.push_str(match (options.under, options.tag) {
            (Some(_), _) | (_, Some(_)) => "\nnothing matches\n",
            _ => "\nno objects yet. Add one: sw do FILE '{\"op\":\"add\",\"path\":\"cube\",\"shape\":{\"kind\":\"box\",\"size\":[1,1,1]}}'   (`sw ops` lists every operation)\n",
        });
    } else {
        let w = |f: fn(&(String, String, String, String, String)) -> &String, head: &str| rows.iter().map(|r| f(r).chars().count()).max().unwrap_or(0).max(head.len());
        let (w0, w1, w2, w3) = (w(|r| &r.0, "object"), w(|r| &r.1, "kind"), w(|r| &r.2, "size"), w(|r| &r.3, "center"));
        let pad = |s: &str, n: usize| format!("{s}{}", " ".repeat(n.saturating_sub(s.chars().count())));
        out.push_str(&format!("\n{}  {}  {}  {}\n", pad("object", w0), pad("kind", w1), pad("size", w2), pad("center", w3)));
        for (label, kind, size, center, notes) in &rows {
            out.push_str(format!("{}  {}  {}  {}  {}", pad(label, w0), pad(kind, w1), pad(size, w2), pad(center, w3), notes).trim_end());
            out.push('\n');
        }
    }
    if options.under.is_some() || options.tag.is_some() {
        return out;
    }

    let [w, h] = scene.render.size();
    let aspect = w as f64 / h as f64;
    if !scene.cameras.is_empty() {
        out.push_str("\ncameras\n");
        for (name, cam) in &scene.cameras {
            let p = pose(scene, resolved, Some(cam), aspect);
            let looks = match cam.target.as_ref().or(cam.look_at.as_ref()) {
                Some(super::Target::Path(t)) => format!("at {t}"),
                Some(super::Target::Paths(ts)) => format!("at {}", ts.join(" + ")),
                Some(super::Target::Animated(_)) => "at a keyed point".to_string(),
                Some(super::Target::Point(pt)) => format!("at ({})", triple(*pt)),
                None => "at everything".into(),
            };
            let moving = cam.moves(resolved);
            out.push_str(&format!(
                "  {name}{}  looks {looks} · from azimuth {}° elevation {}° · {} away · fov {}° · stands at ({}){}\n",
                if scene.active_camera() == Some(name.as_str()) { "*" } else { "" },
                trim(p.azimuth, 1),
                trim(p.elevation, 1),
                length(p.distance),
                trim(p.fov, 1),
                triple(p.eye),
                if moving { " · keyframed" } else { "" }
            ));
        }
    }
    if !scene.materials.is_empty() {
        out.push_str("\nmaterials\n");
        for (name, m) in &scene.materials {
            let mut parts = Vec::new();
            if let Some(b) = &m.base {
                parts.push(b.clone());
            }
            if let Some(c) = &m.color {
                parts.push(c.as_str().map(str::to_string).unwrap_or_else(|| c.to_string()));
            }
            for (label, s) in [("roughness", &m.roughness), ("metallic", &m.metallic), ("transmission", &m.transmission)] {
                if let Some(s) = s {
                    parts.push(format!("{label} {}", trim(s.scalar(0.0), 2)));
                }
            }
            if m.emissive.is_some() {
                parts.push("gives off light".into());
            }
            let users = scene.objects.values().filter(|o| matches!(&o.material, Some(MaterialRef::Name(n)) if n == name)).count();
            out.push_str(&format!("  {name}  {} · on {users} object{}\n", parts.join(" · "), plural(users)));
        }
    }
    let world = &scene.world;
    let ground = match &world.ground {
        Some(g) if g.as_bool() == Some(false) => "none",
        Some(g) if g.is_object() => "a visible floor at y = 0",
        _ => "at y = 0, catches shadows only",
    };
    out.push_str(&format!("\nworld   lighting {} · ground {ground}{}\n", world.lighting.as_deref().unwrap_or("studio"), world.background.as_ref().map(|b| format!(" · background {b}")).unwrap_or_default()));
    let r = &scene.render;
    out.push_str(&format!(
        "render  {w}×{h} · {} · {} · camera {}\n",
        if r.duration() > 0.0 { format!("{} s at {} fps", trim(r.duration(), 2), trim(r.fps(), 2)) } else { "a still".into() },
        r.engine.as_deref().unwrap_or("realtime"),
        scene.active_camera().unwrap_or("default (three-quarter view of everything)")
    ));

    let ph = physics_lines(scene, resolved);
    if !ph.is_empty() {
        out.push_str(&format!("\n{ph}"));
    }

    let found = issues(scene, resolved);
    let real = found.iter().filter(|i| i.level != "note").count();
    if found.is_empty() {
        out.push_str("\nno issues\n");
    } else {
        out.push_str(&format!("\n{}\n", if real > 0 { format!("issues ({real})") } else { "notes".into() }));
        out.push_str(&issue_lines(&found));
    }
    out
}

pub fn issue_lines(found: &[Issue]) -> String {
    let mut out = String::new();
    for i in found {
        out.push_str(&format!("  {:<7}  {} {}\n", i.level, if i.about.contains(' ') || i.about == "render" || i.about == "physics" || i.about == "cameras" { i.about.clone() } else { format!("\"{}\"", i.about) }, i.message));
    }
    out
}

fn plural(n: usize) -> &'static str {
    if n == 1 { "" } else { "s" }
}

/// The same facts as data.
pub fn describe_json(scene: &Scene, resolved: &Resolved) -> serde_json::Value {
    let [w, h] = scene.render.size();
    let aspect = w as f64 / h as f64;
    let objects: serde_json::Map<String, serde_json::Value> = scene
        .objects
        .iter()
        .map(|(path, obj)| {
            let n = &resolved.nodes[path];
            let b = n.tree;
            let mut facts = json!({
                    "kind": obj.shape.as_ref().map(|s| s.kind()).unwrap_or("group"),
                    "size": b.map(|b| b.size()),
                    "center": b.map(|b| b.center()),
                    "min": b.map(|b| b.min),
                    "max": b.map(|b| b.max),
                    "origin": n.world.t,
                    "position": n.position,
                    "restsOn": n.rests_on,
                    "moves": n.moves,
                    "tags": obj.tags,
                });
            if let Some(summary) = &obj.rig_summary { facts["rig"] = summary.clone(); }
            if let Some(mount) = &obj.joint { facts["joint"] = json!(mount)["name"].clone(); }
            if obj.rig_bind.is_some() { facts["rigBind"] = json!(true); }
            if obj.cloth.is_some() {
                // Only retain the endpoints here. The fixed solver clock
                // covers the full interval at the same rate as a render.
                let duration = scene.render.duration();
                let (count,rate) = if duration > 0. { (2,1./duration) } else { (1,1.) };
                facts["cloth"] = match super::physics::cloth_track(scene,resolved,path,count,rate) {
                    Ok(track) => json!(track.stats),
                    Err(error) => json!({"error": error.0}),
                };
            }
            (path.clone(), facts)
        })
        .collect();
    let cameras: serde_json::Map<String, serde_json::Value> = scene
        .cameras
        .iter()
        .map(|(name, cam)| {
            let p = pose(scene, resolved, Some(cam), aspect);
            (name.clone(), json!({ "target": p.target, "azimuth": p.azimuth, "elevation": p.elevation, "distance": p.distance, "fov": p.fov, "eye": p.eye, "active": scene.active_camera() == Some(name.as_str()) }))
        })
        .collect();
    let found: Vec<serde_json::Value> = issues(scene, resolved).iter().map(|i| json!({ "level": i.level, "about": i.about, "message": i.message })).collect();
    json!({
        "extent": resolved.extent.map(|e| json!({ "min": e.min, "max": e.max, "size": e.size() })),
        "objects": objects,
        "cameras": cameras,
        "physics": physics_of(scene,resolved).map(|b| json!({
            "until": b.until, "steps": b.steps, "resumedAt": b.resumed_at, "checkpoints": b.checkpoint_times(),
            "bodies": b.facts, "joints": b.joints, "notes": b.notes,
        })),
        "issues": found,
    })
}

/// What an operation batch did, said as facts about what it touched.
pub fn changes(scene: &Scene, resolved: &Resolved, touched: &[String], removed: &[String], notes: &[String], before: &[Issue]) -> String {
    let mut out = String::new();
    for path in touched.iter().take(40) {
        let (kind, size, center, notes) = facts(scene, resolved, path);
        out.push_str(format!("{path}  {kind}  {size} m  center ({center})  {notes}").trim_end());
        out.push('\n');
    }
    if touched.len() > 40 {
        out.push_str(&format!("… and {} more objects\n", touched.len() - 40));
    }
    for path in removed {
        out.push_str(&format!("{path}  removed\n"));
    }
    // Groups made in passing are said in one line, however many.
    let made: Vec<&str> = notes.iter().filter_map(|n| n.strip_prefix("made group \"")).filter_map(|n| n.split('"').next()).collect();
    if made.len() > 3 {
        out.push_str(&format!("note: made {} groups that did not exist (\"{}\", \"{}\", …)\n", made.len(), made[0], made[1]));
    }
    for n in notes.iter().filter(|n| made.len() <= 3 || !n.starts_with("made group \"")) {
        out.push_str(&format!("note: {n}\n"));
    }
    out.push_str(&physics_lines(scene, resolved));
    let now = issues(scene, resolved);
    let new: Vec<Issue> = now.iter().filter(|i| i.level != "note" && !before.contains(i)).cloned().collect();
    let fixed = before.iter().filter(|i| i.level != "note" && !now.contains(i)).count();
    if !new.is_empty() {
        out.push_str(&format!("new issue{}:\n{}", plural(new.len()), issue_lines(&new)));
    }
    if fixed > 0 {
        out.push_str(&format!("{fixed} issue{} gone\n", plural(fixed)));
    }
    let left = now.iter().filter(|i| i.level != "note").count() - new.len();
    if left > 0 {
        out.push_str(&format!("{left} earlier issue{} remain{} (`sw describe` lists them)\n", plural(left), if left == 1 { "s" } else { "" }));
    }
    if out.is_empty() {
        out.push_str("done\n");
    }
    // The last line always says how the scene stands, so nothing has to be inferred from silence.
    let open = now.iter().filter(|i| i.level != "note").count();
    out.push_str(&if open == 0 { "scene: no issues\n".to_string() } else { format!("scene: {open} issue{} open\n", plural(open)) });
    out
}

/// Two objects against each other: how far apart, which way, how their tops and bottoms line up.
pub fn measure(resolved: &Resolved, a: &str, b: &str) -> Option<(String, serde_json::Value)> {
    let (ba, bb) = (resolved.nodes.get(a)?.tree?, resolved.nodes.get(b)?.tree?);
    let (ca, cb) = (ba.center(), bb.center());
    let d = [cb[0] - ca[0], cb[1] - ca[1], cb[2] - ca[2]];
    let dist = (d[0] * d[0] + d[1] * d[1] + d[2] * d[2]).sqrt();
    let gaps = ba.gaps(&bb);
    let apart: Vec<f64> = gaps.iter().map(|g| g.max(0.0)).collect();
    let clearance = (apart[0] * apart[0] + apart[1] * apart[1] + apart[2] * apart[2]).sqrt();
    let touching = gaps.iter().all(|g| *g <= 0.005);
    let overlapping = gaps.iter().all(|g| *g < -0.005);
    let mut text = String::new();
    text.push_str(&format!("{a}  {} m  center ({})\n{b}  {} m  center ({})\n", size_text(ba.size()), triple(ca), size_text(bb.size()), triple(cb)));
    text.push_str(&format!("centers {} apart: \"{b}\" is {} of \"{a}\"\n", length(dist), direction(d)));
    text.push_str(&if overlapping {
        format!("their boxes overlap by {} × {} × {} m ({}% of the smaller)\n", trim(-gaps[0], 3), trim(-gaps[1], 3), trim(-gaps[2], 3), ((ba.overlap(&bb) / ba.volume().min(bb.volume()).max(1e-12)) * 100.0).round())
    } else if touching {
        "their boxes touch\n".to_string()
    } else {
        format!("clear space between their boxes: {} (x {}, y {}, z {})\n", length(clearance), length(apart[0]), length(apart[1]), length(apart[2]))
    });
    text.push_str(&format!("tops: {} vs {} · bottoms: {} vs {}\n", trim(ba.max[1], 3), trim(bb.max[1], 3), trim(ba.min[1], 3), trim(bb.min[1], 3)));
    let data = json!({ "distance": dist, "offset": d, "gaps": gaps, "clearance": clearance, "touching": touching, "overlapping": overlapping });
    Some((text, data))
}

fn direction(d: V3) -> String {
    let mut parts = Vec::new();
    for (k, (plus, minus)) in [("right (+X)", "left (−X)"), ("above", "below"), ("in front (+Z)", "behind (−Z)")].iter().enumerate() {
        if d[k].abs() > 0.005 {
            parts.push(format!("{} {}", length(d[k].abs()), if d[k] > 0.0 { plus } else { minus }));
        }
    }
    if parts.is_empty() { "at the same place".into() } else { parts.join(", ") }
}

/// The scene's physics over its own duration, if it has bodies and time to move in.
fn physics_of(scene: &Scene, resolved: &Resolved) -> Option<std::sync::Arc<super::physics::Baked>> {
    (scene.render.duration() > 0.0).then(|| super::physics::baked(scene, resolved, scene.render.duration())).flatten()
}

/// What the physics does, a line a body: read instead of watching the film.
pub fn physics_lines(scene: &Scene, resolved: &Resolved) -> String {
    let Some(done) = physics_of(scene, resolved) else { return String::new() };
    let g = scene.world.physics.as_ref().and_then(|p| p.gravity).unwrap_or([0.0, -9.81, 0.0]);
    let mut out = format!("physics over {} s · {} bod{} · gravity ({})\n", trim(scene.render.duration(), 2), done.facts.len(), if done.facts.len() == 1 { "y" } else { "ies" }, triple(g));
    for f in done.facts.iter().take(24) {
        let mut parts = vec![format!("{} kg", trim(f.mass, 3))];
        match &f.first_hit {
            Some((t, who)) if *t > 1.0 / 60.0 => parts.push(format!("first touches {who} at {} s", trim(*t, 2))),
            Some(_) => {}
            None => parts.push("touches nothing".into()),
        }
        parts.push(format!("top speed {} m/s", trim(f.top_speed, 2)));
        if f.peak_impulse_ns > 0.0 {
            parts.push(format!("peak impulse {} N·s", trim(f.peak_impulse_ns, 4)));
        }
        if f.ccd_splits > 0 {
            parts.push(format!("{} swept impacts", f.ccd_splits));
        }
        let moved = [f.to[0] - f.from[0], f.to[1] - f.from[1], f.to[2] - f.from[2]];
        let far = (moved[0] * moved[0] + moved[1] * moved[1] + moved[2] * moved[2]).sqrt();
        let on = if f.rests_on.is_empty() { String::new() } else { format!(" on {}", f.rests_on.join(", ")) };
        let ends = match (f.lost, f.rest_at) {
            (Some(t), _) => format!("falls out of the world by {} s", trim(t, 2)),
            (None, Some(t)) if far < 0.002 && f.turned < 0.5 => format!("stays where it is{on}{}", if t > 0.5 { String::new() } else { String::new() }),
            (None, Some(t)) => format!("at rest from {} s{on}, center ({}), {} from its start, turned {}°", trim(t, 2), triple(f.to), length(far), trim(f.turned, 0)),
            (None, None) if f.end_speed < 0.03 && f.end_spin_deg.iter().any(|a| a.abs() > 5.) => format!("spinning at ({}) °/s, center ({})", triple(f.end_spin_deg), triple(f.to)),
            (None, None) if f.end_speed < 0.03 => format!("just coming to rest at the end{on}, center ({}), {} from its start, turned {}°", triple(f.to), length(far), trim(f.turned, 0)),
            (None, None) => format!("still moving at the end: {} m/s, center ({})", trim(f.end_speed, 2), triple(f.to)),
        };
        parts.push(ends);
        if f.shake >= 0.001 {
            parts.push(format!("SHAKES in place for {} s: up to {} back and forth in half a second (from {} s)", trim(f.shake_for, 1), length(f.shake), trim(f.shake_at, 2)));
        }
        out.push_str(&format!("  {}  {}\n", f.path, parts.join(" · ")));
    }
    if done.facts.len() > 24 {
        out.push_str(&format!("  … and {} more bodies\n", done.facts.len() - 24));
    }
    if let Some(world) = &scene.world.physics {
        for (j, f) in world.joints.iter().zip(&done.joints).take(24) {
            use super::physics::JointKind;
            let coordinate = match j.kind {
                JointKind::Hinge => format!(" · {}°", trim(f.coordinate, 2)),
                JointKind::Ball | JointKind::Weld => String::new(),
                _ => format!(" · {} m", trim(f.coordinate, 4)),
            };
            let detached = match (f.detached_at, &f.detached_by) {
                (Some(t), Some(mode)) => format!(" · detached at {} s ({mode})", trim(t, 4)),
                _ => String::new(),
            };
            out.push_str(&format!("  {:?} {} to {}{} · peak error {} m / {}° · peak load {} N / {} N·m{detached}\n",
                j.kind, j.a, j.b.as_deref().unwrap_or("world"), coordinate,
                trim(f.peak_error, 6), trim(f.peak_angle_error, 3), trim(f.peak_force, 3), trim(f.peak_torque, 3)));
        }
        if done.joints.len() > 24 {
            out.push_str(&format!("  … and {} more joints\n", done.joints.len() - 24));
        }
    }
    out
}
