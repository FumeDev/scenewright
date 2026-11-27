//! A scene, placed, as the renderers take it.
//!
//! The renderers (the real-time rasterizer and the path tracer, both library code on the GPU
//! executor) draw flat lists of objects with a position, three angles and a size. This turns the
//! document's hierarchy into that list: a still object gets its whole place in the world as one
//! transform; an object that moves — or sits under something that does — gets its motion sampled
//! once per frame, exactly, so parents can turn and children follow.

use serde_json::{json, Value};

use super::eval::{pose, resolve, world_at, Affine, Resolved};
use super::{Camera, Result, Scene, Target};
use crate::graph::Signal;

/// What a view of the scene may override without changing the document.
#[derive(Clone, Debug, Default, serde::Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct View {
    /// A camera by name. Default: the scene's own choice.
    pub camera: Option<String>,
    /// Or one of the fixed looks: "front", "back", "left", "right", "top", "persp".
    pub look: Option<String>,
    pub engine: Option<String>,
    pub size: Option<[u32; 2]>,
    pub samples: Option<u32>,
    /// Draw every object in a flat color of its own, unlit (for telling parts apart).
    #[serde(default)]
    pub clay: bool,
    /// Leave the background clear instead of filling it (for a scene used as a layer of a film).
    #[serde(default)]
    pub transparent: bool,
    /// Seconds, when the caller's film is longer than the scene's own duration.
    pub duration: Option<f64>,
    /// Objects (and everything below them) left out of this picture: a ceiling, a near wall.
    #[serde(default)]
    pub hide: Vec<String>,
    /// Everything as it stands at t = 0, whatever the scene's duration (for exports).
    #[serde(default)]
    pub rest: bool,
}

pub const LOOKS: &[&str] = &["front", "back", "left", "right", "top", "persp"];

fn look_camera(look: &str) -> Option<Camera> {
    let (azimuth, elevation) = match look {
        "front" => (0.0, 0.0),
        "back" => (180.0, 0.0),
        "right" => (90.0, 0.0),
        "left" => (-90.0, 0.0),
        "top" => (0.0, 89.9),
        "persp" => (35.0, 25.0),
        _ => return None,
    };
    let c = |v: f64| Some(Signal::Const(crate::graph::Value::Num(v)));
    Some(Camera { azimuth: c(azimuth), elevation: c(elevation), fill: Some(0.8), ..Camera::default() })
}

fn sampled(values: &[f32], dims: usize, rate: f64) -> Value {
    serde_json::to_value(Signal::Sampled { sampled: values.to_vec(), rate, start: 0.0, dims }).expect("serializable")
}

/// Angles that follow on from the last sample's: the same turn, without a jump of 360°.
fn unwrap(prev: [f64; 3], mut now: [f64; 3]) -> [f64; 3] {
    for k in 0..3 {
        now[k] += ((prev[k] - now[k]) / 360.0).round() * 360.0;
    }
    now
}

/// The scene as a list of things to draw, a camera and a light.
pub fn lower(scene: &Scene, view: &View) -> Result<Value> {
    let resolved = resolve(scene)?;
    lower_resolved(scene, &resolved, view)
}

pub fn lower_resolved(scene: &Scene, resolved: &Resolved, view: &View) -> Result<Value> {
    let render = &scene.render;
    let size = view.size.unwrap_or(render.size());
    let fps = render.fps();
    let still = view.rest || (render.duration() <= 0.0 && view.duration.is_none());
    let duration = view.duration.unwrap_or(if still { 1.0 / fps } else { render.duration() });
    let frames = if still { 1 } else { (duration * fps).ceil() as usize + 1 };
    let aspect = size[0] as f64 / size[1] as f64;

    for h in &view.hide {
        if !scene.objects.contains_key(h) {
            return Err(super::SceneError(format!("hide: no object \"{h}\"{}", super::hint(h, scene.objects.keys().map(String::as_str)))));
        }
    }
    // How finely round things are meshed follows how large they are in this picture.
    let detail_cam: Option<Camera> = match (&view.look, &view.camera) {
        (Some(look), _) => look_camera(look),
        (None, Some(name)) => scene.cameras.get(name).cloned(),
        (None, None) => scene.active_camera().and_then(|c| scene.cameras.get(c)).cloned(),
    };
    let detail_pose = pose(scene, resolved, detail_cam.as_ref(), aspect);
    let moving_camera = detail_cam.as_ref().is_some_and(|c| [&c.azimuth, &c.elevation, &c.distance, &c.fov].iter().any(|s| s.as_ref().is_some_and(|s| s.is_animated())));
    let mut objects = Vec::new();
    for (path, obj) in &scene.objects {
        let Some(shape) = &obj.shape else { continue };
        if view.hide.iter().any(|h| super::within(path, h)) {
            continue;
        }
        let node = &resolved.nodes[path];
        let m = scene.material_of(obj);
        // Model files are found from the scene file, wherever the script that draws it is.
        let shape_json = match shape {
            super::Shape::Model { src, height } => json!({ "kind": "model", "src": scene.dir.join(src).canonicalize().unwrap_or_else(|_| scene.dir.join(src)).to_string_lossy(), "height": height }),
            // The grid the document's own arithmetic measured the solid on, so both mesh it alike.
            super::Shape::Solid { tree, cell } => json!({ "kind": "solid", "tree": tree, "cell": super::eval::solid_size(&tree.to_string(), *cell).map(|s| s.1).unwrap_or(0.005) }),
            // Sheets and meshes are built here and handed over as triangles.
            super::Shape::Sheet { .. } | super::Shape::Mesh { .. } | super::Shape::Tube { .. } => {
                use base64::Engine as _;
                let built = super::mesh::build(shape).map_err(super::SceneError)?.expect("a sheet or mesh");
                let b64 = |bytes: Vec<u8>| base64::engine::general_purpose::STANDARD.encode(bytes);
                json!({ "kind": "mesh", "key": built.key, "vertices": b64(built.vertices.iter().flat_map(|v| v.to_le_bytes()).collect()), "indices": b64(built.indices.iter().flat_map(|v| v.to_le_bytes()).collect()) })
            }
            other => serde_json::to_value(other).expect("serializable"),
        };
        let image = match &m.image {
            None => Value::Null,
            Some(file) => {
                let full = scene.dir.join(file);
                if !full.exists() {
                    return Err(super::SceneError(format!("\"{path}\": its material's image was not found: {} (image files are relative to the scene file)", full.display())));
                }
                let size = m.image_size.as_ref().map(|v| v.to_vec()).unwrap_or(vec![1.0]);
                json!({ "file": full.canonicalize().unwrap_or(full).to_string_lossy(), "size": [size[0], *size.last().unwrap_or(&1.0)], "map": m.image_map.as_deref().unwrap_or("box"), "bump": m.image_bump.unwrap_or(0.0) })
            }
        };
        let mut out = json!({
            // Named by absolute path, as `sw inspect` and `sw probe` print it and `sw do` accepts it.
            "id": format!("/{path}"),
            "shape": shape_json,
            "size": node.shape_size,
            "material": {
                "base": m.base, "color": m.color, "roughness": m.roughness, "metallic": m.metallic,
                "emissive": m.emissive, "transmission": m.transmission, "translucency": m.translucency, "scatter": m.scatter, "ior": m.ior, "shader": m.shader, "image": image,
            },
        });
        if let (super::Shape::Sphere { .. }, Some(b)) = (shape, node.own) {
            // About one segment per five pixels of its width, 24 to 96 (a moving camera or object may come close: 96).
            let c = b.center();
            let away = ((c[0] - detail_pose.eye[0]).powi(2) + (c[1] - detail_pose.eye[1]).powi(2) + (c[2] - detail_pose.eye[2]).powi(2)).sqrt().max(1e-6);
            let pixels = b.size()[0].max(b.size()[1]) / (2.0 * away * (detail_pose.fov.to_radians() / 2.0).tan()) * size[1] as f64;
            let segments = if (node.moves || moving_camera) && !still { 96.0 } else { ((pixels / 5.0 / 8.0).ceil() * 8.0).clamp(24.0, 96.0) };
            out["segments"] = json!(segments);
        }
        // Hidden if it, or anything above it, is hidden.
        let hidden_by: Vec<&Signal> = scene.objects.iter().filter(|(p, _)| super::within(path, p)).filter_map(|(_, o)| o.visible.as_ref()).collect();
        match hidden_by.as_slice() {
            [] => {}
            [one] => out["visible"] = serde_json::to_value(one).expect("serializable"),
            many => {
                let values: Vec<f32> = (0..frames).map(|k| many.iter().map(|s| s.scalar(k as f64 / fps)).fold(1.0, f64::min) as f32).collect();
                out["visible"] = if values.iter().all(|v| *v == values[0]) { json!(values[0]) } else { sampled(&values, 1, fps) };
            }
        }
        if let Some(c) = obj.cast_shadow {
            out["castShadow"] = json!(c);
        }
        // Exempt if it, or anything above it, is.
        // …or if the physics moves it: that keeps real surfaces apart, which the film's check, working on boxes, cannot see.
        if scene.objects.iter().any(|(p, o)| super::within(path, p) && o.check == Some(false)) || (!still && super::physics::body_of(scene, path).is_some()) {
            out["lint"] = json!(false);
        }
        if node.moves && !still {
            let first = world_at(scene, resolved, path, 0.0);
            let (mut offset, mut rotate, mut scale) = (Vec::with_capacity(frames * 3), Vec::with_capacity(frames * 3), Vec::with_capacity(frames * 3));
            let mut last = first.decompose().0;
            for k in 0..frames {
                let w = world_at(scene, resolved, path, k as f64 / fps);
                let (angles, sizes, _) = w.decompose();
                last = unwrap(last, angles);
                for a in 0..3 {
                    offset.push((w.t[a] - first.t[a]) as f32);
                    rotate.push(last[a] as f32);
                    scale.push(sizes[a] as f32);
                }
            }
            out["motion"] = json!({ "position": first.t, "offset": sampled(&offset, 3, fps), "rotate": sampled(&rotate, 3, fps), "scale": sampled(&scale, 3, fps) });
        } else if let (true, (angles, sizes, true)) = (m.shader.is_some() || m.image.is_some(), node.world.decompose()) {
            // A pattern is written in the object's own space: keep that space, so it turns with the object.
            out["motion"] = json!({ "position": node.world.t, "offset": [0, 0, 0], "rotate": angles, "scale": sizes });
        } else {
            let w: Affine = node.world;
            out["matrix"] = json!([w.m[0][0], w.m[0][1], w.m[0][2], w.t[0], w.m[1][0], w.m[1][1], w.m[1][2], w.t[1], w.m[2][0], w.m[2][1], w.m[2][2], w.t[2]]);
        }
        objects.push(out);
    }

    // The camera: a named one, a fixed look, or the scene's own.
    let cam: Option<Camera> = match (&view.look, &view.camera) {
        (Some(look), _) => Some(look_camera(look).ok_or_else(|| super::SceneError(format!("unknown view \"{look}\"{}", super::hint(look, LOOKS.iter().copied()))))?),
        (None, Some(name)) => Some(scene.cameras.get(name).cloned().ok_or_else(|| super::SceneError(format!("no camera \"{name}\"{}", super::hint(name, scene.cameras.keys().map(String::as_str)))))?),
        (None, None) => scene.active_camera().and_then(|c| scene.cameras.get(c)).cloned(),
    };
    let p = pose(scene, resolved, cam.as_ref(), aspect);
    let c = cam.clone().unwrap_or_default();
    let orbit = c.position.is_none();
    let signal = |s: &Option<Signal>, rest: f64| -> Value {
        match s {
            Some(s) if orbit && s.is_animated() && !still => serde_json::to_value(s).expect("serializable"),
            _ => json!(rest),
        }
    };
    // A camera that looks at one moving object follows it.
    let mut target = json!(p.target);
    if let (Some(Target::Path(path)), false) = (c.target.as_ref().or(c.look_at.as_ref()), still) {
        if resolved.nodes.get(path).is_some_and(|n| n.moves) && orbit {
            if let (Some(b), Some(inv)) = (resolved.nodes[path].tree, resolved.nodes[path].world.inverse()) {
                let local = inv.apply(b.center());
                let points: Vec<f32> = (0..frames).flat_map(|k| world_at(scene, resolved, path, k as f64 / fps).apply(local).map(|v| v as f32)).collect();
                target = sampled(&points, 3, fps);
            }
        }
    }
    let mut camera = json!({
        "target": target,
        "azimuth": signal(&c.azimuth, p.azimuth),
        "elevation": signal(&c.elevation, p.elevation),
        "distance": signal(&c.distance, p.distance),
        "fov": signal(&c.fov, p.fov),
    });
    let focus = match &c.focus {
        Some(super::Focus::Distance(d)) => Some(*d),
        Some(super::Focus::Path(path)) => resolved.nodes.get(path).and_then(|n| n.tree).map(|b| {
            let at = b.center();
            ((at[0] - p.eye[0]).powi(2) + (at[1] - p.eye[1]).powi(2) + (at[2] - p.eye[2]).powi(2)).sqrt()
        }),
        None => None,
    };
    for (key, v) in [("blur", c.blur), ("aperture", c.aperture), ("focus", focus)] {
        if let Some(v) = v {
            camera[key] = json!(v);
        }
    }

    let world = &scene.world;
    // Light must cross a glass and what is in it several times: the usual six bounces leave it dark.
    let glass = scene.objects.values().filter(|o| o.shape.is_some()).any(|o| {
        let m = scene.material_of(o);
        m.transmission.as_ref().map(|t| t.is_animated() || t.scalar(0.0) > 0.0).unwrap_or(m.base.as_deref() == Some("glass"))
    });
    let bounces = render.bounces.or(glass.then_some(16));
    // A floor wearing one of the scene's materials: the renderers know presets, so it is spelled out.
    let mut ground = world.ground.clone();
    if let Some(g) = ground.as_mut().and_then(|g| g.as_object_mut()) {
        if let Some(m) = g.get("material").and_then(|m| m.as_str()).and_then(|m| scene.materials.get(m)).cloned() {
            g.remove("material");
            if let Some(b) = &m.base {
                g.insert("material".into(), json!(b));
            }
            if let (false, Some(c)) = (g.contains_key("color"), m.color.as_ref().filter(|c| c.is_string())) {
                g.insert("color".into(), c.clone());
            }
            if let (false, Some(r)) = (g.contains_key("roughness"), m.roughness.as_ref().filter(|r| !r.is_animated())) {
                g.insert("roughness".into(), json!(r.scalar(0.0)));
            }
        }
    }
    Ok(json!({
        "size": size,
        "fps": fps,
        "duration": duration,
        "still": still,
        "engine": view.engine.clone().or(render.engine.clone()).unwrap_or_else(|| "realtime".into()),
        "samples": view.samples.or(render.samples),
        "bounces": bounces,
        "shutter": render.shutter,
        "exposure": render.exposure,
        // The lens's marks belong to a finished picture, not to a layer or a diagnostic view.
        "lens": if view.clay || view.transparent || view.look.is_some() { None } else { render.lens.clone() },
        "clay": view.clay,
        "transparent": view.transparent,
        "background": world.background.clone().unwrap_or_else(|| "#b9b9b4".into()),
        "lighting": world.lighting,
        "sun": world.sun,
        "ambient": world.ambient,
        "ground": ground,
        "fog": world.fog,
        "camera": camera,
        "eye": p.eye,
        "objects": objects,
    }))
}
