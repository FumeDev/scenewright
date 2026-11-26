//! Operations: the only way a scene changes.
//!
//! An operation is a small JSON value, `{ "op": "add", "path": "table", "shape": { … } }`. It names
//! everything it touches — there is no selection, no active object, no mode to be in. A batch
//! applies whole or not at all: every operation is checked, the result is placed, and only then
//! does the document change. Nothing is renamed behind the author's back, and a wrong name fails
//! with the nearest right one.

use std::path::{Path, PathBuf};

use serde::de::DeserializeOwned;
use serde::Serialize;
use serde_json::{Map, Value};

use super::eval::{resolve, Affine, Resolved};
use super::{clean_path, err, explain_serde, hint, parent_of, within, Camera, Material, MaterialRef, Object, Render, Result, Scene, SceneError, Target, World};
use crate::graph::Signal;

/// The operations, as `sw ops` prints them. Kept beside the code that reads them.
pub const OPS_HELP: &str = r##"Operations change a scene. Each is one JSON object; a batch is a JSON array and applies whole or not at all.
`null` as a value removes that field. Paths name objects: "table/leg.1" is a child of "table" and moves with it.

add       {"op":"add", "path":"table/top", "shape":{"kind":"box","size":[1.6,0.05,0.8]}, "material":"oak", "position":[0,0.725,0]}
          A new object. Fails if the path is taken. Missing parents are made as groups. Fields:
            shape      box{size,radius,soft} · sphere{radius} · cylinder{radius,height,topRadius} · cone{radius,height}
                       torus{radius,tube} · plane{size:[w,d]} · lathe{profile:[[radius,height],…]} · model{src,height}
                       solid{tree,cell}   (tree: {"op":"subtract","from":{"op":"box","center":[0,0,0],"half":[.5,.5,.5]},"items":[{"op":"sphere","center":[0,.5,0],"radius":.4}]})
                         sphere{center,radius} · box{center,half,radius} · capsule{a,b,radius} · ellipsoid{center,radii} · union{items,blend}
                         intersect{items,blend} · subtract{from,items,blend} · offset{item,by} · shell{item,thickness}
                         turn{item,rotate,about,shift}: a part turned ([x,y,z] degrees about `about`) and moved
                         cell: the meshing grid, meters (default 1/120 of the largest side); detail thinner than two cells is lost
                       sheet{outline:[[x,z],…],fold,curl,twist,thickness}: a thin surface cut to an outline and bent — leaves,
                         petals, blades, pages. z runs along its length from the stem end; fold: degrees of V along it;
                         curl: degrees the length bends up (negative: droops); thickness 0 is a surface, above 0 a slab
                       mesh{positions:[[x,y,z],…],triangles:[[a,b,c],…],flat,uvs}: your own triangles
                       No shape: a group.
            position   [x,y,z] of its origin (the center of its box) in its parent's space
            place      {"on":"table"} · {"on":"ground","at":[x,z]} · {"beside":"sofa","side":"left","gap":0.3}
                       Instead of position. A top-level object with neither rests on the ground at [0,0].
            rotation   [x,y,z] degrees · scale: n or [x,y,z] · visible: 0/1 · castShadow · tags:[…] · note:"…" · check:false
            material   a name (the scene's, or plastic matte metal chrome rubber glossy glass) or {base,color,roughness,metallic,emissive,transmission,translucency,ior,shader}
                       translucency 0–1: light through a thin sheet lights its far side (leaves, petals, paper, shades)
                       shader: WGSL "fn surface(pt: SurfacePoint, base: Surface) -> Surface { var s = base; …; return s; }" — a pattern from pt.local (meters, the object's own space);
                       helpers: noise3 fbm3(p, octaves) hash31 bump(normal, object_turn * gradient, strength) object_origin — see GUIDE.md "Patterns"
            color      "#rrggbb" — over the material's
          position, rotation, scale, visible and material numbers may be keyframes: {"keys":[[0,[0,0,0]],[2,[0,1,0],"outCubic"]]}

set       {"op":"set", "path":"table/top", "color":"#553311", "shape":{"size":[2,0.05,0.9]}}
          Change fields of an object; the rest stay. A shape without "kind" changes the existing shape's fields.
          Setting position drops place, and the other way round.

remove    {"op":"remove", "path":"table"}        the object and everything below it
          {"op":"remove", "material":"oak"} · {"op":"remove", "camera":"side"}

move      {"op":"move", "path":"lamp", "to":"desk/lamp"}
          Rename or re-parent, with everything below it. Whatever referred to it follows. It keeps its place in the world.

copy      {"op":"copy", "path":"chair", "to":"chair.2", "position":[1,0.45,0]}
          {"op":"copy", "path":"chair", "to":"chair.#", "count":5, "around":{"center":[0,0]}}      # is 2, 3, …: five more, in a ring
          {"op":"copy", "path":"post", "to":"post.#", "count":9, "step":[0.5,0,0]}                  a row
          A copy with everything below it. Other fields are set on the copy as with "set".

material  {"op":"material", "name":"oak", "base":"matte", "color":"#8a5a2b", "roughness":0.6}      make or change
camera    {"op":"camera", "name":"main", "target":"table", "azimuth":30, "elevation":20, "fill":0.7}
          or {"op":"camera","name":"door","position":[2,1.6,3],"lookAt":"table"}
          fov: vertical degrees (35) · distance: meters · blur: background blur as a share of the frame height (0.01 subtle, 0.03 clear, 0.05 strong)
          aperture: f-number, instead of blur · focus: an object's path or meters (default: the target)
world     {"op":"world", "lighting":"soft", "sun":{"azimuth":-40,"elevation":50,"intensity":1}, "ground":{"color":"#888888"}, "background":"#101418"}
          lighting: studio soft sunset night · sun{azimuth,elevation,intensity,color,size}: where the light comes FROM (azimuth as for cameras:
          0 front, 90 right); size in degrees softens shadows (path tracer) · ambient{sky,ground,intensity}: light from everywhere else
          ground: true (shadows only) | false | {color,roughness,material} (a preset or a scene material) · fog{density,color} (path tracer)
render    {"op":"render", "size":[1920,1080], "engine":"pathtrace", "samples":64, "duration":4, "fps":30, "camera":"main"}
          samples: light paths per pixel (64; 256–1024 for a clean final) · bounces (6; 16 by itself when the scene has glass)
          exposure: brightness multiplier (1) · shutter: motion blur, share of a frame (0)
"##;

const OP_NAMES: &[&str] = &["add", "set", "remove", "move", "copy", "material", "camera", "world", "render"];

/// What a batch did.
#[derive(Debug)]
pub struct Applied {
    pub scene: Scene,
    pub resolved: Resolved,
    /// Object paths that were made or changed, in order.
    pub touched: Vec<String>,
    /// Things done that were not asked for in so many words ("made group \"table\"").
    pub notes: Vec<String>,
    /// Paths that no longer exist.
    pub removed: Vec<String>,
}

fn take_str(map: &mut Map<String, Value>, key: &str, what: &str) -> Result<String> {
    match map.remove(key) {
        Some(Value::String(s)) => Ok(s),
        Some(other) => err(format!("{what}: `{key}` must be text, got {other}")),
        None => err(format!("{what}: needs `{key}`")),
    }
}

/// A value of type T with some of its fields replaced (`null` removes one).
fn patched<T: Serialize + DeserializeOwned>(old: &T, patch: Map<String, Value>) -> Result<T> {
    let mut value = serde_json::to_value(old).expect("serializable");
    let map = value.as_object_mut().expect("a struct");
    for (k, v) in patch {
        if v.is_null() {
            map.remove(&k);
        } else {
            map.insert(k, v);
        }
    }
    serde_json::from_value(value).map_err(|e| SceneError(explain_serde(&e.to_string())))
}

fn patch_object(old: &Object, mut patch: Map<String, Value>) -> Result<Object> {
    // A shape given without its kind changes the shape that is there.
    if let Some(Value::Object(new_shape)) = patch.get("shape") {
        if !new_shape.contains_key("kind") {
            let Some(shape) = &old.shape else {
                return err("`shape` needs a \"kind\" (box, sphere, cylinder, cone, torus, plane, lathe, model, solid): this object has no shape to change");
            };
            let mut merged = serde_json::to_value(shape).expect("serializable");
            for (k, v) in new_shape.clone() {
                if v.is_null() {
                    merged.as_object_mut().expect("a shape").remove(&k);
                } else {
                    merged[k] = v;
                }
            }
            patch.insert("shape".into(), merged);
        }
    }
    // One way of saying where it is at a time.
    let gives = |k: &str| patch.get(k).is_some_and(|v| !v.is_null());
    if gives("position") && !gives("place") {
        patch.insert("place".into(), Value::Null);
    } else if gives("place") && !gives("position") {
        patch.insert("position".into(), Value::Null);
    }
    patched(old, patch)
}

struct Batch {
    scene: Scene,
    touched: Vec<String>,
    notes: Vec<String>,
    removed: Vec<String>,
}

impl Batch {
    fn touch(&mut self, path: &str) {
        if !self.touched.iter().any(|p| p == path) {
            self.touched.push(path.to_string());
        }
    }

    /// Make the groups a new path needs above it.
    fn ensure_parents(&mut self, path: &str) {
        let mut missing = Vec::new();
        let mut at = parent_of(path);
        while let Some(p) = at {
            if self.scene.objects.contains_key(p) {
                break;
            }
            missing.push(p.to_string());
            at = parent_of(p);
        }
        for p in missing.into_iter().rev() {
            self.notes.push(format!("made group \"{p}\" (it did not exist)"));
            // A group made in passing sits at its parent's origin, not "on the ground": its children say where they are.
            self.scene.objects.insert(p.clone(), Object { position: Some(Signal::Const(crate::graph::Value::Vec(vec![0.0, 0.0, 0.0]))), ..Object::default() });
            self.touch(&p);
        }
    }

    fn free(&self, path: &str, verb: &str) -> Result<()> {
        if self.scene.objects.contains_key(path) {
            return err(format!("\"{path}\" already exists. Use \"set\" to change it, or {verb} under another name (nothing is renamed for you)"));
        }
        Ok(())
    }

    /// Every reference to `from` (or below it) now points at `to`.
    fn repoint(&mut self, from: &str, to: &str) {
        let fix = |name: &mut String| {
            if within(name, from) {
                *name = format!("{to}{}", &name[from.len()..]);
            }
        };
        for obj in self.scene.objects.values_mut() {
            if let Some(p) = &mut obj.place {
                p.on.iter_mut().for_each(&fix);
                p.beside.iter_mut().for_each(&fix);
            }
        }
        for cam in self.scene.cameras.values_mut() {
            for t in [&mut cam.target, &mut cam.look_at].into_iter().flatten() {
                match t {
                    Target::Path(p) => fix(p),
                    Target::Paths(ps) => ps.iter_mut().for_each(&fix),
                    Target::Point(_) => {}
                }
            }
        }
    }

    fn apply(&mut self, op: &Value) -> Result<()> {
        let Some(map) = op.as_object() else {
            return err(format!("an operation is a JSON object like {{\"op\":\"add\",\"path\":\"table\",…}}, got {op}"));
        };
        let mut map = map.clone();
        let name = match map.remove("op") {
            Some(Value::String(s)) => s,
            _ => return err(format!("the operation has no \"op\": one of {}", OP_NAMES.join(", "))),
        };
        match name.as_str() {
            "add" => {
                let path = clean_path(&take_str(&mut map, "path", "add")?)?;
                self.free(&path, "add it")?;
                self.ensure_parents(&path);
                let obj = patch_object(&Object::default(), map).map_err(|e| SceneError(format!("add \"{path}\": {}", e.0)))?;
                self.scene.objects.insert(path.clone(), obj);
                self.touch(&path);
            }
            "set" => {
                let path = clean_path(&take_str(&mut map, "path", "set")?)?;
                let old = self.scene.object(&path).map_err(|e| SceneError(format!("set: {}", e.0)))?.clone();
                if map.is_empty() {
                    return err(format!("set \"{path}\": nothing to set; give fields, e.g. {{\"op\":\"set\",\"path\":\"{path}\",\"color\":\"#335577\"}}"));
                }
                let had_place = old.place.is_some();
                let obj = patch_object(&old, map).map_err(|e| SceneError(format!("set \"{path}\": {}", e.0)))?;
                if had_place && obj.place.is_none() && obj.position.is_some() {
                    self.notes.push(format!("\"{path}\" now has a position; its `place` was dropped"));
                }
                self.scene.objects.insert(path.clone(), obj);
                self.touch(&path);
            }
            "remove" => {
                if let Some(Value::String(m)) = map.get("material") {
                    if self.scene.materials.remove(m).is_none() {
                        return err(format!("remove: no material \"{m}\"{}", hint(m, self.scene.materials.keys().map(String::as_str))));
                    }
                    let users: Vec<&str> = self.scene.objects.iter().filter(|(_, o)| matches!(&o.material, Some(MaterialRef::Name(n)) if n == m)).map(|(p, _)| p.as_str()).collect();
                    if !users.is_empty() {
                        return err(format!("remove: material \"{m}\" is used by {}. Give them another material first", list(&users)));
                    }
                    return Ok(());
                }
                if let Some(Value::String(c)) = map.get("camera") {
                    if self.scene.cameras.remove(c).is_none() {
                        return err(format!("remove: no camera \"{c}\"{}", hint(c, self.scene.cameras.keys().map(String::as_str))));
                    }
                    if self.scene.render.camera.as_deref() == Some(c) {
                        self.scene.render.camera = None;
                        self.notes.push(format!("render.camera was \"{c}\"; it is now unset"));
                    }
                    return Ok(());
                }
                let path = clean_path(&take_str(&mut map, "path", "remove")?)?;
                self.scene.object(&path).map_err(|e| SceneError(format!("remove: {}", e.0)))?;
                // What leaned on it stays where it is.
                let resolved = resolve(&self.scene)?;
                let leaning: Vec<String> = self
                    .scene
                    .objects
                    .iter()
                    .filter(|(p, o)| !within(p, &path) && o.place.as_ref().is_some_and(|pl| pl.on.as_deref().or(pl.beside.as_deref()).is_some_and(|t| within(t, &path))))
                    .map(|(p, _)| p.clone())
                    .collect();
                for p in leaning {
                    let at = resolved.nodes[&p].position;
                    let obj = self.scene.objects.get_mut(&p).expect("listed");
                    obj.place = None;
                    obj.position = Some(Signal::Const(crate::graph::Value::Vec(at.to_vec())));
                    self.notes.push(format!("\"{p}\" was placed against \"{path}\"; it keeps its position {} and now stands on nothing", fmt3(at)));
                    self.touch(&p);
                }
                for cam in self.scene.cameras.values_mut() {
                    for t in [&mut cam.target, &mut cam.look_at].into_iter().flatten() {
                        let gone = match t {
                            Target::Path(p) => within(p, &path),
                            Target::Paths(ps) => {
                                ps.retain(|p| !within(p, &path));
                                ps.is_empty()
                            }
                            Target::Point(_) => false,
                        };
                        if gone {
                            let c = resolved.nodes.get(&path).and_then(|n| n.tree).map(|b| b.center()).unwrap_or([0.0; 3]);
                            *t = Target::Point(c);
                        }
                    }
                }
                let gone: Vec<String> = self.scene.subtree(&path).map(str::to_string).collect();
                for p in &gone {
                    self.scene.objects.remove(p);
                    self.touched.retain(|t| t != p);
                }
                self.removed.extend(gone);
            }
            "move" => {
                let path = clean_path(&take_str(&mut map, "path", "move")?)?;
                let to = clean_path(&take_str(&mut map, "to", "move")?)?;
                self.scene.object(&path).map_err(|e| SceneError(format!("move: {}", e.0)))?;
                if within(&to, &path) {
                    return err(format!("move: \"{to}\" is {} \"{path}\"", if to == path { "the same as" } else { "inside" }));
                }
                self.free(&to, "move it")?;
                // It keeps its place in the world: its position is re-expressed in the new parent's space.
                let before = resolve(&self.scene)?;
                let world = before.nodes[&path].world;
                self.ensure_parents(&to);
                let moved: Vec<(String, Object)> = self.scene.subtree(&path).map(str::to_string).collect::<Vec<_>>().into_iter().map(|p| (format!("{to}{}", &p[path.len()..]), self.scene.objects.remove(&p).expect("listed"))).collect();
                for (p, o) in moved {
                    self.scene.objects.insert(p, o);
                }
                self.repoint(&path, &to);
                if parent_of(&path) != parent_of(&to) {
                    let parent_world = match parent_of(&to) {
                        Some(p) => resolve_partial(&self.scene, p)?,
                        None => Affine::IDENTITY,
                    };
                    let local = parent_world.inverse().ok_or_else(|| SceneError(format!("move: the new parent of \"{to}\" has a scale of 0")))?.then(&world);
                    let (rot, scale, exact) = local.decompose();
                    let obj = self.scene.objects.get_mut(&to).expect("just moved");
                    if [&obj.position, &obj.rotation, &obj.scale].iter().any(|s| s.as_ref().is_some_and(|s| s.is_animated())) {
                        self.notes.push(format!("\"{to}\" is keyframed: its keys are now read in its new parent's space, so it may have moved"));
                    } else {
                        let v = |a: [f64; 3]| Some(Signal::Const(crate::graph::Value::Vec(a.iter().map(|x| round(*x)).collect())));
                        obj.place = None;
                        obj.position = v(local.t);
                        obj.rotation = if rot.iter().all(|a| a.abs() < 1e-9) { None } else { v(rot) };
                        obj.scale = if scale.iter().all(|s| (s - 1.0).abs() < 1e-9) { None } else { v(scale) };
                        if !exact {
                            self.notes.push(format!("\"{to}\" could not keep its exact shape under its new parent (the parent is scaled unevenly and turned); check it"));
                        }
                    }
                }
                self.removed.extend(std::iter::once(path.clone()));
                self.touch(&to);
            }
            "copy" => {
                let path = clean_path(&take_str(&mut map, "path", "copy")?)?;
                let to = take_str(&mut map, "to", "copy")?;
                self.scene.object(&path).map_err(|e| SceneError(format!("copy: {}", e.0)))?;
                let count = match map.remove("count") {
                    None => 1,
                    Some(v) => v.as_u64().filter(|n| (1..=10_000).contains(n)).ok_or_else(|| SceneError(format!("copy: `count` is how many copies to make, 1 to 10000, got {v}")))? as usize,
                };
                let step: Option<[f64; 3]> = match map.remove("step") {
                    None => None,
                    Some(v) => Some(serde_json::from_value(v).map_err(|_| SceneError("copy: `step` is [dx, dy, dz] meters between one copy and the next".into()))?),
                };
                let around = match map.remove("around") {
                    None => None,
                    Some(v) => {
                        #[derive(serde::Deserialize)]
                        #[serde(deny_unknown_fields)]
                        struct Around {
                            center: [f64; 2],
                            step: Option<f64>,
                        }
                        let a: Around = serde_json::from_value(v).map_err(|e| SceneError(format!("copy: `around` is {{\"center\":[x,z]}} with an optional \"step\" in degrees ({})", explain_serde(&e.to_string()))))?;
                        Some((a.center, a.step.unwrap_or(360.0 / (count as f64 + 1.0))))
                    }
                };
                if step.is_some() && around.is_some() {
                    return err("copy: give `step` (a row) or `around` (a ring), not both");
                }
                if count > 1 && !to.contains('#') {
                    return err(format!("copy: with `count`, put # in `to` where the number goes: \"{to}.#\" makes {to}.2, {to}.3, …"));
                }
                let spread = step.is_some() || around.is_some();
                let resolved = if spread { Some(resolve(&self.scene)?) } else { None };
                let source: Vec<(String, Object)> = self.scene.subtree(&path).map(|p| (p.to_string(), self.scene.objects[p].clone())).collect();
                for i in 1..=count {
                    let name = clean_path(&to.replace('#', &(i + 1).to_string()))?;
                    if within(&name, &path) {
                        return err(format!("copy: \"{name}\" is inside \"{path}\"; copy it to a path of its own"));
                    }
                    self.free(&name, "copy it")?;
                    self.ensure_parents(&name);
                    for (p, o) in &source {
                        self.scene.objects.insert(format!("{name}{}", &p[path.len()..]), o.clone());
                    }
                    let mut root = self.scene.objects[&name].clone();
                    if let Some(resolved) = &resolved {
                        if parent_of(&name) != parent_of(&path) {
                            return err(format!("copy: with `step` or `around`, copies stay beside the original (under \"{}\")", parent_of(&path).unwrap_or("the top level")));
                        }
                        if [&root.position, &root.rotation].iter().any(|s| s.as_ref().is_some_and(|s| s.is_animated())) {
                            return err(format!("copy: \"{path}\" is keyframed; `step` and `around` need a still object"));
                        }
                        let at = resolved.nodes[&path].position;
                        let mut rot = root.rotation.as_ref().map(|s| s.eval(0.0)).unwrap_or(vec![0.0; 3]);
                        let pos = match (step, around) {
                            (Some(s), _) => [at[0] + s[0] * i as f64, at[1] + s[1] * i as f64, at[2] + s[2] * i as f64],
                            (_, Some((c, deg))) => {
                                // Around the vertical line through `center`, turning the copy with it.
                                let a = (deg * i as f64).to_radians();
                                let (dx, dz) = (at[0] - c[0], at[2] - c[1]);
                                rot[1] += deg * i as f64;
                                [c[0] + dx * a.cos() + dz * a.sin(), at[1], c[1] - dx * a.sin() + dz * a.cos()]
                            }
                            _ => at,
                        };
                        root.place = None;
                        root.position = Some(Signal::Const(crate::graph::Value::Vec(pos.iter().map(|x| round(*x)).collect())));
                        if rot.iter().any(|r| r.abs() > 1e-9) {
                            root.rotation = Some(Signal::Const(crate::graph::Value::Vec(rot.iter().map(|x| round(*x)).collect())));
                        }
                    }
                    if !map.is_empty() {
                        root = patch_object(&root, map.clone()).map_err(|e| SceneError(format!("copy \"{name}\": {}", e.0)))?;
                    }
                    self.scene.objects.insert(name.clone(), root);
                    self.touch(&name);
                }
            }
            "material" => {
                let name = take_str(&mut map, "name", "material")?;
                let old = self.scene.materials.get(&name).cloned().unwrap_or_default();
                let m: Material = patched(&old, map).map_err(|e| SceneError(format!("material \"{name}\": {}", e.0)))?;
                self.scene.materials.insert(name.clone(), m);
                let users: Vec<String> = self.scene.objects.iter().filter(|(_, o)| matches!(&o.material, Some(MaterialRef::Name(n)) if *n == name)).map(|(p, _)| p.clone()).collect();
                if !users.is_empty() {
                    self.notes.push(format!("material \"{name}\" is on {}", list(&users.iter().map(String::as_str).collect::<Vec<_>>())));
                }
            }
            "camera" => {
                let name = take_str(&mut map, "name", "camera")?;
                let old = self.scene.cameras.get(&name).cloned().unwrap_or_default();
                // One way of saying where it is: switching form drops the other form's fields.
                let gives = |k: &str| map.get(k).is_some_and(|v| !v.is_null());
                if gives("position") || gives("lookAt") {
                    for k in ["target", "azimuth", "elevation", "distance", "fill"] {
                        map.entry(k).or_insert(Value::Null);
                    }
                } else if ["target", "azimuth", "elevation", "distance", "fill"].iter().any(|k| gives(k)) {
                    for k in ["position", "lookAt"] {
                        map.entry(k).or_insert(Value::Null);
                    }
                }
                let cam: Camera = patched(&old, map).map_err(|e| SceneError(format!("camera \"{name}\": {}", e.0)))?;
                self.scene.cameras.insert(name, cam);
            }
            "world" => {
                let w: World = patched(&self.scene.world, map).map_err(|e| SceneError(format!("world: {}", e.0)))?;
                self.scene.world = w;
            }
            "render" => {
                let r: Render = patched(&self.scene.render, map).map_err(|e| SceneError(format!("render: {}", e.0)))?;
                self.scene.render = r;
            }
            other => return err(format!("unknown op \"{other}\"{} (`sw ops` lists them)", hint(other, OP_NAMES.iter().copied()))),
        }
        Ok(())
    }
}

/// The world space of one object in a scene that may not be fully valid yet.
fn resolve_partial(scene: &Scene, path: &str) -> Result<Affine> {
    Ok(resolve(scene)?.nodes[path].world)
}

fn round(x: f64) -> f64 {
    let r = (x * 1e6).round() / 1e6;
    if r == 0.0 { 0.0 } else { r }
}

fn fmt3(v: [f64; 3]) -> String {
    format!("[{}, {}, {}]", round(v[0]), round(v[1]), round(v[2]))
}

fn list(names: &[&str]) -> String {
    let shown: Vec<String> = names.iter().take(6).map(|n| format!("\"{n}\"")).collect();
    match names.len() {
        n if n > 6 => format!("{} and {} more", shown.join(", "), n - 6),
        _ => shown.join(", "),
    }
}

/// Apply operations to a scene. All of them, or none: the scene passed in is never changed.
pub fn apply(scene: &Scene, ops: &[Value]) -> Result<Applied> {
    let mut batch = Batch { scene: scene.clone(), touched: Vec::new(), notes: Vec::new(), removed: Vec::new() };
    for (i, op) in ops.iter().enumerate() {
        batch.apply(op).map_err(|e| if ops.len() > 1 { SceneError(format!("operation {} of {}: {} — nothing was changed", i + 1, ops.len(), e.0)) } else { e })?;
    }
    // References are paths like any other: "/table/top" and "table/top" are the same object.
    let tidy = |name: &mut String| {
        if name != "ground" {
            if let Ok(clean) = clean_path(name) {
                *name = clean;
            }
        }
    };
    for obj in batch.scene.objects.values_mut() {
        if let Some(p) = &mut obj.place {
            p.on.iter_mut().for_each(tidy);
            p.beside.iter_mut().for_each(tidy);
        }
    }
    for cam in batch.scene.cameras.values_mut() {
        for t in [&mut cam.target, &mut cam.look_at].into_iter().flatten() {
            match t {
                Target::Path(p) => tidy(p),
                Target::Paths(ps) => ps.iter_mut().for_each(tidy),
                Target::Point(_) => {}
            }
        }
    }
    let whole = |e: SceneError| if ops.len() > 1 { SceneError(format!("{} — nothing was changed", e.0)) } else { e };
    batch.scene.validate().map_err(whole)?;
    let resolved = resolve(&batch.scene).map_err(whole)?;
    batch.touched.retain(|p| batch.scene.objects.contains_key(p));
    Ok(Applied { scene: batch.scene, resolved, touched: batch.touched, notes: batch.notes, removed: batch.removed })
}

/// Operations as text: one JSON object, an array of them, or one object per line.
pub fn parse_ops(text: &str) -> Result<Vec<Value>> {
    let trimmed = text.trim();
    if trimmed.is_empty() {
        return err("no operations given");
    }
    match serde_json::from_str::<Value>(trimmed) {
        Ok(Value::Array(a)) => Ok(a),
        Ok(v @ Value::Object(_)) => Ok(vec![v]),
        Ok(other) => err(format!("operations are JSON objects, got {other}")),
        Err(first) => {
            let lines: std::result::Result<Vec<Value>, _> = trimmed.lines().filter(|l| !l.trim().is_empty()).map(|l| serde_json::from_str::<Value>(l.trim())).collect();
            match lines {
                Ok(v) if v.len() > 1 => Ok(v),
                _ => err(format!("the operations are not valid JSON: {first}")),
            }
        }
    }
}

// ---------------------------------------------------------------- history

/// Where a scene's history is kept: `room.scene.json` → `room.scene.history.json`, beside it.
pub fn history_file(scene: &Path) -> PathBuf {
    let name = scene.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    scene.with_file_name(format!("{}.history.json", name.strip_suffix(".json").unwrap_or(&name)))
}

#[derive(serde::Serialize, serde::Deserialize)]
struct Step {
    ops: Vec<Value>,
    /// The whole document before the step: scenes are descriptions, not vertex data, so this is small.
    before: Value,
}

const HISTORY_STEPS: usize = 200;

fn read_history(file: &Path) -> Vec<Step> {
    std::fs::read_to_string(file).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default()
}

/// Remember a step so it can be undone.
pub fn record(scene_file: &Path, before: &Scene, ops: &[Value]) -> Result<()> {
    let file = history_file(scene_file);
    let mut steps = read_history(&file);
    steps.push(Step { ops: ops.to_vec(), before: serde_json::to_value(before).expect("serializable") });
    let excess = steps.len().saturating_sub(HISTORY_STEPS);
    steps.drain(..excess);
    std::fs::write(&file, serde_json::to_string(&steps).expect("serializable")).map_err(|e| SceneError(format!("cannot write {}: {e}", file.display())))
}

/// Take back the last step: the scene as it was before it, and the operations that are undone.
pub fn undo(scene_file: &Path) -> Result<(Scene, Vec<Value>, usize)> {
    let file = history_file(scene_file);
    let mut steps = read_history(&file);
    let Some(step) = steps.pop() else {
        return err(format!("nothing to undo: {} has no recorded steps", scene_file.display()));
    };
    let mut scene: Scene = serde_json::from_value(step.before).map_err(|e| SceneError(format!("the history file is damaged: {e}")))?;
    scene.dir = scene_file.parent().map(Path::to_path_buf).unwrap_or_default();
    std::fs::write(&file, serde_json::to_string(&steps).expect("serializable")).map_err(|e| SceneError(format!("cannot write {}: {e}", file.display())))?;
    Ok((scene, step.ops, steps.len()))
}

/// The recorded steps, oldest first: each one's operations.
pub fn history(scene_file: &Path) -> Vec<Vec<Value>> {
    read_history(&history_file(scene_file)).into_iter().map(|s| s.ops).collect()
}
