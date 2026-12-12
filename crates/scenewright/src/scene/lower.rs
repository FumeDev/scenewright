//! A scene, placed, as the renderers take it.
//!
//! The renderers (the real-time rasterizer and the path tracer, both library code on the GPU
//! executor) draw flat lists of objects with a position, three angles and a size. This turns the
//! document's hierarchy into that list: a still object gets its whole place in the world as one
//! transform; an object that moves — or sits under something that does — gets its motion sampled
//! through the shutter, so parents can turn and children follow.

use serde_json::{json, Value};

use super::eval::{pose, resolve, world_at, Affine, Resolved};
use super::{Camera, Result, Scene};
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
    pub pass: Option<String>,
    /// Leave the background clear instead of filling it (for a scene used as a layer of a film).
    #[serde(default)]
    pub transparent: bool,
    /// Seconds, when the caller's film is longer than the scene's own duration.
    pub duration: Option<f64>,
    /// Use the containing film's clock for subframe sampling and exposure.
    pub fps: Option<f64>,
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

pub(super) fn sampled(values: &[f32], dims: usize, rate: f64) -> Value {
    serde_json::to_value(Signal::Sampled { sampled: values.to_vec(), rate, start: 0.0, dims }).expect("serializable")
}

/// Angles that follow on from the last sample's: the same turn, without a jump of 360°.
fn unwrap(prev: [f64; 3], now: [f64; 3]) -> [f64; 3] {
    // Both triples describe the same Y·X·Z turn. Near ±90° pitch the principal
    // angles alone can make a wheel flip yaw and roll by 180° across the shutter.
    let near = |a: [f64; 3]| [0, 1, 2].map(|i| a[i] + 360.0 * ((prev[i] - a[i]) / 360.0).round());
    let error = |a: [f64; 3]| (0..3).map(|i| (a[i] - prev[i]).powi(2)).sum::<f64>();
    let mut primary = near(now);
    if (now[0].abs() - 90.0).abs() < 1e-6 {
        // At the singularity only yaw minus (signed) roll is determined.
        primary[1] += prev[2] * now[0].signum();
        primary[2] = prev[2];
        return near(primary);
    }
    let other = near([180.0 - now[0], now[1] + 180.0, now[2] + 180.0]);
    if error(other) < error(primary) { other } else { primary }
}

/// Keep source keyframes for a root transform. In particular, do not reduce a
/// complete spin to identical endpoints. Position becomes relative to frame 0.
fn relative(position: &Signal, first: [f64; 3]) -> Signal {
    let mut offset = position.clone();
    let shift = |v: &mut crate::graph::Value| {
        if let crate::graph::Value::Vec(v) = v {
            for (x, start) in v.iter_mut().zip(first) { *x -= start; }
        }
    };
    match &mut offset {
        Signal::Const(v) => shift(v),
        Signal::Keys { keys, .. } => keys.iter_mut().for_each(|k| shift(&mut k.1)),
        Signal::Sampled { sampled, .. } => {
            for (i, x) in sampled.iter_mut().enumerate() { *x -= first[i % 3] as f32; }
        }
    }
    offset
}

/// The scene as a list of things to draw, a camera and a light.
pub fn lower(scene: &Scene, view: &View) -> Result<Value> {
    let resolved = resolve(scene)?;
    lower_resolved(scene, &resolved, view)
}

pub fn lower_resolved(scene: &Scene, resolved: &Resolved, view: &View) -> Result<Value> {
    let render = &scene.render;
    let size = view.size.unwrap_or(render.size());
    let fps = view.fps.unwrap_or_else(|| render.fps());
    if !(fps > 0.0 && fps <= 240.0) {
        return super::err(format!("film fps must be positive and at most 240, got {fps}"));
    }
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
    if let (Some(_), Some(c)) = (view.fps, &detail_cam) {
        super::camera::validate(c, fps, &|field| format!("camera.{field} at {fps} fps"))?;
    }
    let sequence = !still && !render.shots.is_empty() && view.camera.is_none() && view.look.is_none();
    let moving_camera = sequence || detail_cam.as_ref().is_some_and(|c| c.moves(resolved));
    let shutter = detail_cam.as_ref().and_then(|c| c.shutter_seconds).map(|dt| (dt * fps).min(1.0)).or(render.shutter);
    let traced = view.engine.as_deref().or(render.engine.as_deref()) == Some("pathtrace");
    let readout = detail_cam.as_ref().and_then(|c| c.rolling_readout_seconds).map_or(0.0, |dt| (dt * fps).min(1.0));
    let span = shutter.unwrap_or(0.0) + readout;
    let substeps = if traced && span > 0.0 { render.motion_substeps.unwrap_or(4) } else { 1 };
    let rate = fps * substeps as f64;
    // The last scanline can be exposed after the nominal end of this frame.
    let extra = if traced && !still && span > 1.0 { ((span - 1.0) * substeps as f64).ceil() as usize } else { 0 };
    let count = (frames - 1) * substeps as usize + 1 + extra;
    // Each mesh payload crosses the script bridge once, followed by keyed references.
    let mut payloads = std::collections::HashSet::new();
    let mut objects = Vec::new();
    for (path, obj) in &scene.objects {
        let Some(shape) = &obj.shape else { continue };
        if view.hide.iter().any(|h| super::within(path, h)) {
            continue;
        }
        let node = &resolved.nodes[path];
        let m = scene.material_of(obj);
        let cloth = if !still && obj.cloth.is_some() {
            let sample_rate = rate.min(120.);
            let samples = ((count - 1) as f64 * sample_rate / rate).ceil() as usize + 1;
            Some(super::physics::cloth_track(scene, resolved, path, samples, sample_rate)?)
        } else { None };
        let mut subdivision = None;
        // Model files are found from the scene file, wherever the script that draws it is.
        let shape_json = match shape {
            super::Shape::Model { src, height } => json!({ "kind": "model", "src": scene.dir.join(src).canonicalize().unwrap_or_else(|_| scene.dir.join(src)).to_string_lossy(), "height": height }),
            // The grid the document's own arithmetic measured the solid on, so both mesh it alike.
            super::Shape::Solid { tree, cell } if m.displacement.is_none() => json!({ "kind": "solid", "tree": tree, "cell": super::eval::solid_size(&tree.to_string(), *cell).map(|s| s.1).unwrap_or(0.005) }),
            // Sheets and meshes are built here and handed over as triangles.
            _ if m.displacement.is_some() || matches!(shape, super::Shape::Sheet { .. } | super::Shape::Mesh { .. } | super::Shape::Tube { .. } | super::Shape::Isosurface { .. } | super::Shape::Loft { .. } | super::Shape::Cage(_) | super::Shape::Patch(_) | super::Shape::Sweep { .. } | super::Shape::Geometry { .. }) => {
                use base64::Engine as _;
                // Keep authored normals and UVs on native meshes. Only shapes normally
                // built in stage.ts need an equivalent triangle source for true relief.
                let mut built = match super::mesh::build(shape).map_err(super::SceneError)? {
                    Some(mesh) => mesh,
                    None => std::sync::Arc::new(super::mesh::primitive_for_relief(shape).map_err(super::SceneError)?),
                };
                if let (Some(track), Some(levels)) = (&cloth, obj.cloth.as_ref().and_then(|c| c.subdivision).filter(|n| *n > 0)) {
                    let (refined, weights) = track.refine(&built, levels)?;
                    built = std::sync::Arc::new(refined);
                    subdivision = Some(weights);
                }
                // A moving view or object always uses one fixed, full-resolution mesh. Exports
                // likewise stay independent of the active camera. Checks use full bounds.
                if !view.rest && !moving_camera && !node.moves && obj.skin.is_none() && obj.deform.is_none() && obj.cloth.is_none() {
                    if let (Some(b), super::Shape::Geometry { .. }) = (node.own, shape) {
                        let c = b.center();
                        let dist = (0..3).map(|k| (c[k] - detail_pose.eye[k]).powi(2)).sum::<f64>().sqrt();
                        let diameter = b.size().into_iter().map(|s| s*s).sum::<f64>().sqrt();
                        let near = (dist - diameter * 0.5).max(1e-6);
                        let pixels = diameter * size[1] as f64 / (2.0 * near * (detail_pose.fov.to_radians() * 0.5).tan());
                        built = super::mesh::for_view(shape, pixels, built);
                    }
                }
                if m.displacement.is_some() {
                    let view = super::micromesh::View{world:&node.world,camera:&detail_pose,height:size[1],
                        fixed:view.rest || moving_camera || node.moves || obj.rows.is_some()};
                    built=std::sync::Arc::new(super::micromesh::build(&built,&m,scene,view)
                        .map_err(|e|super::SceneError(format!("{path}.displacement: {e}")))?);
                }
                let b64 = |bytes: Vec<u8>| base64::engine::general_purpose::STANDARD.encode(bytes);
                if !payloads.insert(built.key.clone()) {
                    json!({"kind":"mesh","key":built.key,"preserveOrigin":m.displacement.is_some()})
                } else {
                    json!({ "kind": "mesh", "key": built.key, "preserveOrigin":m.displacement.is_some(), "vertices": b64(built.vertices.iter().flat_map(|v| v.to_le_bytes()).collect()), "indices": b64(built.indices.iter().flat_map(|v| v.to_le_bytes()).collect()) })
                }
            }
            other => serde_json::to_value(other).expect("serializable"),
        };
        let image = match &m.image {
            None if m.textures.is_some() => m.textures.as_ref().unwrap().lower(&m, &scene.dir, path)?,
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
        let (shader, sample_emission) = super::material_mix::compile(scene, &m)?;
        let mut out = json!({
            // Named by absolute path, as `sw inspect` and `sw probe` print it and `sw do` accepts it.
            "id": format!("/{path}"),
            "shape": shape_json,
            "size": node.shape_size,
            "material": {
                "base": m.base, "coat": m.coat.as_ref().filter(|_| m.mix.is_none()), "color": m.color,
                "sampleEmission": sample_emission, "roughness": m.roughness, "metallic": m.metallic,
                "emissive": m.emissive, "transmission": m.transmission, "translucency": m.translucency, "scatter": m.scatter, "ior": m.ior, "shader": shader, "image": image,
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
            if super::parent_of(path).is_none() && obj.constraints.is_empty() && obj.physics.is_none() && obj.scale.as_ref().is_none_or(|s| s.arity() == 3) {
                let offset = obj.position.as_ref().filter(|_| obj.place.is_none()).map(|pos| relative(pos, first.t));
                out["motion"] = json!({
                    "position": first.t,
                    "offset": offset.map_or(json!([0,0,0]), |s| json!(s)),
                    "rotate": obj.rotation.as_ref().map_or(json!([0,0,0]), |s| json!(s)),
                    "scale": obj.scale.as_ref().map_or(json!([1,1,1]), |s| json!(s))
                });
            } else {
                let (mut offset, mut rotate, mut scale) = (Vec::with_capacity(count * 3), Vec::with_capacity(count * 3), Vec::with_capacity(count * 3));
                let mut last = first.decompose().0;
                for k in 0..count {
                    let w = world_at(scene, resolved, path, k as f64 / rate);
                    let (angles, sizes, _) = w.decompose();
                    last = unwrap(last, angles);
                    for a in 0..3 {
                        offset.push((w.t[a] - first.t[a]) as f32);
                        rotate.push(last[a] as f32);
                        scale.push(sizes[a] as f32);
                    }
                }
                out["motion"] = json!({ "position": first.t, "offset": sampled(&offset, 3, rate), "rotate": sampled(&rotate, 3, rate), "scale": sampled(&scale, 3, rate) });
            }
        } else if let (true, (angles, sizes, true)) = (!view.rest && (obj.skin.is_some() || m.mix.is_some() || m.shader.is_some() || !m.channels.is_empty() || m.image.is_some() || m.textures.is_some()), node.world.decompose()) {
            // A pattern is written in the object's own space: keep that space, so it turns with the object.
            out["motion"] = json!({ "position": node.world.t, "offset": [0, 0, 0], "rotate": angles, "scale": sizes });
        } else {
            let w: Affine = node.world;
            out["matrix"] = json!([w.m[0][0], w.m[0][1], w.m[0][2], w.t[0], w.m[1][0], w.m[1][1], w.m[1][2], w.t[1], w.m[2][0], w.m[2][1], w.m[2][2], w.t[2]]);
        }
        if let Some(d)=&obj.deform {
            out["deform"]=d.lower(shape,count,rate)?;
        }
        if let Some(track) = cloth {
            out["deform"] = track.payload()?;
            if let Some(weights) = subdivision { out["deform"]["refine"] = weights; }
            out["clothStats"] = json!(track.stats);
            out["lint"] = json!(false);
        }
        // Cloth used the skin as initial conditions and kinematic boundary
        // pins. Its solved vertices already include the rig motion.
        if let (false, Some(skin)) = (view.rest || obj.cloth.is_some(), &obj.skin) {
            if out.get("motion").is_none() {
                return Err(super::SceneError(format!("{path}.skin: remove shear from the parent transform")));
            }
            out["skin"] = json!(skin);
        }
        if let Some(rows)=&obj.rows {
            let w=&node.world;
            let (rot,scale,_)=w.decompose();
            out["instances"]=json!(rows.iter().map(|r| {
                let mut row=r.clone();
                row.pos=w.apply(r.pos);
                row.yaw+=rot[1];
                row
            }).collect::<Vec<_>>());
            out["instanceScale"]=json!(scale);
        }
        objects.push(out);
    }

    // The camera: a named one, a fixed look, or the scene's own.
    let cam: Option<Camera> = match (&view.look, &view.camera) {
        (Some(look), _) => Some(look_camera(look).ok_or_else(|| super::SceneError(format!("unknown view \"{look}\"{}", super::hint(look, LOOKS.iter().copied()))))?),
        (None, Some(name)) => Some(scene.cameras.get(name).cloned().ok_or_else(|| super::SceneError(format!("no camera \"{name}\"{}", super::hint(name, scene.cameras.keys().map(String::as_str)))))?),
        (None, None) => scene.active_camera().and_then(|c| scene.cameras.get(c)).cloned(),
    };
    let c = cam.unwrap_or_default();
    let (camera,exposure) = if sequence {
        super::sequence::lower(scene,resolved,aspect,count,rate,fps)?
    } else {
        (super::sequence::compiled(scene,resolved,&c,aspect,count,rate)?,json!(c.exposure(render.exposure)))
    };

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
        "denoiseStrength":render.denoise_strength,
        "adaptiveThreshold":render.adaptive_threshold,
        "indirectClamp":render.indirect_clamp,
        "caustics":render.caustics,
        "sensorResponse":render.sensor_response,
        "textureBudgetMiB":render.texture_budget_mib,
        "shutter": shutter,
        "rollingReadout": readout,
        "readoutBands": c.readout_bands,
        "exposure": exposure,
        // The lens's marks belong to a finished picture, not to a layer or a diagnostic view.
        "lens": if view.pass.is_some() || view.clay || view.transparent || view.look.is_some() { None } else { render.lens.clone() },
        "clay": view.clay,
        "pass": view.pass,
        "transparent": view.transparent,
        "background": world.background.clone().unwrap_or_else(|| "#b9b9b4".into()),
        "lighting": world.lighting,
        "sun": world.sun,
        "ambient": world.ambient,
        "ground": ground,
        "fog": super::lighting::medium(scene)?,
        "environment": super::lighting::environment(scene)?,
        "camera": camera,
        "eye": detail_pose.eye,
        "objects": objects,
    }))
}
