//! What a scene document means: where every object is, how big, what it rests on.
//!
//! Pure arithmetic on the document — no GPU, no meshes — so it answers in microseconds and can run
//! after every operation. Sizes come from the shapes' own descriptions.

use std::collections::{BTreeMap, HashMap};

use super::{err, parent_of, within, Camera, Object, Result, Scene, SceneError, Shape, Target, V3};

// ---------------------------------------------------------------- arithmetic

/// A rotation-and-scale part (rows) and a translation.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Affine {
    pub m: [[f64; 3]; 3],
    pub t: V3,
}

impl Affine {
    pub const IDENTITY: Affine = Affine { m: [[1.0, 0.0, 0.0], [0.0, 1.0, 0.0], [0.0, 0.0, 1.0]], t: [0.0; 3] };

    /// Translate · rotate (degrees, Y·X·Z) · scale.
    pub fn trs(t: V3, deg: V3, s: V3) -> Affine {
        let r = rotation(deg);
        let mut m = [[0.0; 3]; 3];
        for i in 0..3 {
            for j in 0..3 {
                m[i][j] = r[i][j] * s[j];
            }
        }
        Affine { m, t }
    }

    pub fn apply(&self, p: V3) -> V3 {
        let m = &self.m;
        [m[0][0] * p[0] + m[0][1] * p[1] + m[0][2] * p[2] + self.t[0], m[1][0] * p[0] + m[1][1] * p[1] + m[1][2] * p[2] + self.t[1], m[2][0] * p[0] + m[2][1] * p[1] + m[2][2] * p[2] + self.t[2]]
    }

    /// `self` after `b`: (self ∘ b)(p) = self(b(p)).
    pub fn then(&self, b: &Affine) -> Affine {
        let mut m = [[0.0; 3]; 3];
        for i in 0..3 {
            for j in 0..3 {
                m[i][j] = (0..3).map(|k| self.m[i][k] * b.m[k][j]).sum();
            }
        }
        Affine { m, t: self.apply(b.t) }
    }

    pub fn det(&self) -> f64 {
        let m = &self.m;
        m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0])
    }

    pub fn inverse(&self) -> Option<Affine> {
        let m = &self.m;
        let d = self.det();
        if d.abs() < 1e-18 {
            return None;
        }
        let c = |a: usize, b: usize, c: usize, e: usize| m[a][b] * m[c][e] - m[a][e] * m[c][b];
        let inv = [
            [c(1, 1, 2, 2) / d, -c(0, 1, 2, 2) / d, c(0, 1, 1, 2) / d],
            [-c(1, 0, 2, 2) / d, c(0, 0, 2, 2) / d, -c(0, 0, 1, 2) / d],
            [c(1, 0, 2, 1) / d, -c(0, 0, 2, 1) / d, c(0, 0, 1, 1) / d],
        ];
        let t = [-(inv[0][0] * self.t[0] + inv[0][1] * self.t[1] + inv[0][2] * self.t[2]), -(inv[1][0] * self.t[0] + inv[1][1] * self.t[1] + inv[1][2] * self.t[2]), -(inv[2][0] * self.t[0] + inv[2][1] * self.t[1] + inv[2][2] * self.t[2])];
        Some(Affine { m: inv, t })
    }

    /// Split into rotation (degrees, Y·X·Z) and scale. `exact` is false when the transform also
    /// shears (a rotated child of an unevenly scaled parent), which three angles and three sizes cannot say.
    pub fn decompose(&self) -> (V3, V3, bool) {
        let col = |j: usize| [self.m[0][j], self.m[1][j], self.m[2][j]];
        let mut s = [0.0; 3];
        let mut r = [[0.0; 3]; 3];
        for j in 0..3 {
            let c = col(j);
            s[j] = (c[0] * c[0] + c[1] * c[1] + c[2] * c[2]).sqrt();
            for i in 0..3 {
                r[i][j] = if s[j] > 1e-12 { c[i] / s[j] } else { if i == j { 1.0 } else { 0.0 } };
            }
        }
        if self.det() < 0.0 {
            // A mirror: carried by the X size.
            s[0] = -s[0];
            for row in r.iter_mut() {
                row[0] = -row[0];
            }
        }
        let dot = |a: usize, b: usize| (0..3).map(|i| r[i][a] * r[i][b]).sum::<f64>();
        let exact = dot(0, 1).abs() < 1e-6 && dot(0, 2).abs() < 1e-6 && dot(1, 2).abs() < 1e-6;
        // R = Ry·Rx·Rz: r[1][2] = −sin x, r[0][2] = sin y cos x, r[2][2] = cos y cos x, r[1][0] = cos x sin z, r[1][1] = cos x cos z.
        let sx = (-r[1][2]).clamp(-1.0, 1.0);
        let (x, y, z);
        if sx.abs() > 1.0 - 1e-9 {
            x = sx.asin();
            z = 0.0;
            y = (-r[2][0]).atan2(r[0][0]);
        } else {
            x = sx.asin();
            y = r[0][2].atan2(r[2][2]);
            z = r[1][0].atan2(r[1][1]);
        }
        ([x.to_degrees(), y.to_degrees(), z.to_degrees()], s, exact)
    }
}

/// Rotation by degrees about X, Y, Z, applied as Y · X · Z (the renderer's `stage_rotation`).
pub fn rotation(deg: V3) -> [[f64; 3]; 3] {
    let (sx, cx) = deg[0].to_radians().sin_cos();
    let (sy, cy) = deg[1].to_radians().sin_cos();
    let (sz, cz) = deg[2].to_radians().sin_cos();
    [[cy * cz + sy * sx * sz, -cy * sz + sy * sx * cz, sy * cx], [cx * sz, cx * cz, -sx], [-sy * cz + cy * sx * sz, sy * sz + cy * sx * cz, cy * cx]]
}

/// A box with sides along the axes.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Aabb {
    pub min: V3,
    pub max: V3,
}

impl Aabb {
    pub fn centered(size: V3) -> Aabb {
        Aabb { min: [-size[0] / 2.0, -size[1] / 2.0, -size[2] / 2.0], max: [size[0] / 2.0, size[1] / 2.0, size[2] / 2.0] }
    }
    pub fn center(&self) -> V3 {
        [(self.min[0] + self.max[0]) / 2.0, (self.min[1] + self.max[1]) / 2.0, (self.min[2] + self.max[2]) / 2.0]
    }
    pub fn size(&self) -> V3 {
        [self.max[0] - self.min[0], self.max[1] - self.min[1], self.max[2] - self.min[2]]
    }
    pub fn join(&self, o: &Aabb) -> Aabb {
        Aabb { min: [self.min[0].min(o.min[0]), self.min[1].min(o.min[1]), self.min[2].min(o.min[2])], max: [self.max[0].max(o.max[0]), self.max[1].max(o.max[1]), self.max[2].max(o.max[2])] }
    }
    pub fn moved(&self, by: V3) -> Aabb {
        Aabb { min: [self.min[0] + by[0], self.min[1] + by[1], self.min[2] + by[2]], max: [self.max[0] + by[0], self.max[1] + by[1], self.max[2] + by[2]] }
    }
    /// The box around this box after a transform.
    pub fn transformed(&self, a: &Affine) -> Aabb {
        let mut out = Aabb { min: [f64::INFINITY; 3], max: [f64::NEG_INFINITY; 3] };
        for c in 0..8 {
            let p = a.apply([if c & 1 == 0 { self.min[0] } else { self.max[0] }, if c & 2 == 0 { self.min[1] } else { self.max[1] }, if c & 4 == 0 { self.min[2] } else { self.max[2] }]);
            for k in 0..3 {
                out.min[k] = out.min[k].min(p[k]);
                out.max[k] = out.max[k].max(p[k]);
            }
        }
        out
    }
    /// How far apart two boxes are along each axis: negative where they overlap.
    pub fn gaps(&self, o: &Aabb) -> V3 {
        [0, 1, 2].map(|k| (o.min[k] - self.max[k]).max(self.min[k] - o.max[k]))
    }
    /// The volume both boxes share.
    pub fn overlap(&self, o: &Aabb) -> f64 {
        (0..3).map(|k| (self.max[k].min(o.max[k]) - self.min[k].max(o.min[k])).max(0.0)).product()
    }
    pub fn volume(&self) -> f64 {
        let s = self.size();
        s[0] * s[1] * s[2]
    }
}

fn vec3(v: &[f64], fallback: f64) -> V3 {
    match v.len() {
        0 => [fallback; 3],
        1 | 2 => [v[0]; 3],
        _ => [v[0], v[1], v[2]],
    }
}

// ---------------------------------------------------------------- shapes

/// The size of a shape's box, [width, height, depth], before any transform.
pub fn shape_size(scene: &Scene, path: &str, shape: &Shape) -> Result<V3> {
    Ok(match shape {
        Shape::Box { size, .. } => *size,
        Shape::Sphere { radius } => [radius * 2.0; 3],
        Shape::Cylinder { radius, height, top_radius } => {
            let r = radius.max(top_radius.unwrap_or(*radius));
            [r * 2.0, *height, r * 2.0]
        }
        Shape::Cone { radius, height } => [radius * 2.0, *height, radius * 2.0],
        Shape::Torus { radius, tube } => [(radius + tube) * 2.0, tube * 2.0, (radius + tube) * 2.0],
        Shape::Plane { size } => [size[0], 0.0, size[1]],
        Shape::Lathe { profile } => {
            let r = profile.iter().map(|p| p[0]).fold(0.0, f64::max);
            let lo = profile.iter().map(|p| p[1]).fold(f64::INFINITY, f64::min);
            let hi = profile.iter().map(|p| p[1]).fold(f64::NEG_INFINITY, f64::max);
            [r * 2.0, hi - lo, r * 2.0]
        }
        Shape::Model { src, height } => {
            let b = model_bounds(&scene.dir.join(src)).map_err(|e| SceneError(format!("\"{path}\".shape (model): {e}")))?;
            let size = [b[1][0] - b[0][0], b[1][1] - b[0][1], b[1][2] - b[0][2]];
            let k = height.map(|h| h / size[1].max(1e-9)).unwrap_or(1.0);
            [size[0] * k, size[1] * k, size[2] * k]
        }
        Shape::Sheet { .. } | Shape::Mesh { .. } | Shape::Tube { .. } | Shape::Isosurface { .. } | Shape::Loft { .. } | Shape::Cage(_) | Shape::Patch(_) | Shape::Sweep { .. } | Shape::Geometry { .. } => super::mesh::build(shape).map_err(|e| SceneError(format!("\"{path}\".shape ({}): {e}", shape.kind())))?.expect("a sheet or mesh").size,
        Shape::Solid { tree, cell } => solid_size(&tree.to_string(), *cell).map_err(|e| SceneError(format!("\"{path}\".shape (solid): {e}")))?.0,
    })
}

thread_local! {
    /// Model files already measured, by path and modification time.
    static MODELS: std::cell::RefCell<HashMap<(std::path::PathBuf, Option<std::time::SystemTime>), [[f64; 3]; 2]>> = std::cell::RefCell::new(HashMap::new());
}

fn model_bounds(file: &std::path::Path) -> std::result::Result<[[f64; 3]; 2], String> {
    let stamp = std::fs::metadata(file).and_then(|m| m.modified()).ok();
    let key = (file.to_path_buf(), stamp);
    if let Some(b) = MODELS.with(|m| m.borrow().get(&key).copied()) {
        return Ok(b);
    }
    if !file.exists() {
        return Err(format!("file not found: {} (model files are relative to the scene file)", file.display()));
    }
    let model = crate::model::load_model(file).map_err(|e| format!("{e:#}"))?;
    let b = [model.bounds[0].map(f64::from), model.bounds[1].map(f64::from)];
    MODELS.with(|m| m.borrow_mut().insert(key, b));
    Ok(b)
}

// ---------------------------------------------------------------- where things are

/// One object, placed.
#[derive(Clone, Debug)]
pub struct Placed {
    /// Its space in the world at t = 0.
    pub world: Affine,
    /// Its origin in its parent's space at t = 0 (what `place` solved to).
    pub position: V3,
    /// Its own shape's size before any transform.
    pub shape_size: Option<V3>,
    /// The box around its own shape, in the world.
    pub own: Option<Aabb>,
    /// The box around it and everything below it, in the world.
    pub tree: Option<Aabb>,
    /// What `place` put it against ("ground" or a path).
    pub rests_on: Option<String>,
    /// It, or something above it, moves, turns or changes size over time.
    pub moves: bool,
}

/// A scene with everything placed, at rest (t = 0).
#[derive(Clone, Debug, Default)]
pub struct Resolved {
    pub nodes: BTreeMap<String, Placed>,
    /// The box around every shape.
    pub extent: Option<Aabb>,
    /// The scene's physics, once it has been worked out.
    pub physics: std::sync::Arc<std::sync::Mutex<Option<std::sync::Arc<super::physics::Baked>>>>,
}

fn rest(obj: &Object) -> (V3, V3) {
    let rot = obj.rotation.as_ref().map(|s| vec3(&s.eval(0.0), 0.0)).unwrap_or([0.0; 3]);
    let scale = obj.scale.as_ref().map(|s| vec3(&s.eval(0.0), 1.0)).unwrap_or([1.0; 3]);
    (rot, scale)
}

fn animated(obj: &Object) -> bool {
    obj.deform.is_some() || obj.cloth.is_some() || obj.skin.is_some() || !obj.constraints.is_empty() || obj.physics.as_ref().is_some_and(|p| p.is_body()) || [&obj.position, &obj.rotation, &obj.scale].iter().any(|s| s.as_ref().is_some_and(|s| s.is_animated()))
}

struct Solver<'a> {
    scene: &'a Scene,
    world: HashMap<&'a str, (Affine, V3, Option<String>)>,
    busy: Vec<&'a str>,
    sizes: HashMap<&'a str, Option<V3>>,
}

impl<'a> Solver<'a> {
    fn size(&mut self, path: &'a str) -> Result<Option<V3>> {
        if let Some(s) = self.sizes.get(path) {
            return Ok(*s);
        }
        let obj = &self.scene.objects[path];
        let s = match &obj.shape {
            Some(shape) => Some(shape_size(self.scene, path, shape)?),
            None => None,
        };
        self.sizes.insert(path, s);
        Ok(s)
    }

    /// The box of `path` and what is below it, if `path`'s space were `space`. Descendants placed
    /// by relation are left out: they are put down after their parent.
    fn loose_box(&mut self, path: &'a str, space: &Affine) -> Result<Option<Aabb>> {
        let mut out = self.size(path)?.map(|s| super::instances::bounds(&self.scene.objects[path], s, space));
        let scene = self.scene;
        for child in scene.children(path) {
            let c = &scene.objects[child];
            if c.place.is_some() {
                continue;
            }
            let pos = c.position.as_ref().map(|s| vec3(&s.eval(0.0), 0.0)).unwrap_or_else(|| match &c.shape {
                Some(shape @ (Shape::Tube { .. } | Shape::Mesh { .. })) => super::mesh::build(shape).ok().flatten().map(|b| b.center).unwrap_or([0.0; 3]),
                _ => [0.0; 3],
            });
            let (rot, scale) = rest(c);
            if let Some(b) = self.loose_box(child, &space.then(&Affine::trs(pos, rot, scale)))? {
                out = Some(out.map(|o| o.join(&b)).unwrap_or(b));
            }
        }
        Ok(out)
    }

    /// The world box of `path` and everything below it, placed — except what is inside `except`.
    fn tree_box(&mut self, path: &'a str, except: &str) -> Result<Option<Aabb>> {
        let space = self.place(path)?.0;
        let mut out = self.size(path)?.map(|s| super::instances::bounds(&self.scene.objects[path], s, &space));
        let scene = self.scene;
        for child in scene.children(path) {
            if within(child, except) {
                continue;
            }
            if let Some(b) = self.tree_box(child, except)? {
                out = Some(out.map(|o| o.join(&b)).unwrap_or(b));
            }
        }
        Ok(out)
    }

    /// The world boxes of every shape at or below `path`, placed — except what is inside `except`.
    fn leaves(&mut self, path: &'a str, except: &str, out: &mut Vec<Aabb>) -> Result<()> {
        let space = self.place(path)?.0;
        if let Some(s) = self.size(path)? {
            let obj = &self.scene.objects[path];
            if let (Some(rows), Some(shape)) = (&obj.rows, &obj.shape) {
                // A short copy supports objects at its own height, even if a taller
                // instance contributes to the aggregate bounds somewhere else.
                out.extend(rows.iter().map(|r| {
                    let local = Affine::trs(r.pos, [0., r.yaw, 0.], [r.scale; 3]);
                    shape_box(shape, s, &space.then(&local))
                }));
            } else {
                out.push(super::instances::bounds(obj, s, &space));
            }
        }
        let scene = self.scene;
        for child in scene.children(path) {
            if !within(child, except) {
                self.leaves(child, except, out)?;
            }
        }
        Ok(())
    }

    /// Where `path` is: its space in the world, its position in its parent, what it was put against.
    fn place(&mut self, path: &'a str) -> Result<(Affine, V3, Option<String>)> {
        if let Some(done) = self.world.get(path) {
            return Ok(done.clone());
        }
        if self.busy.contains(&path) {
            let mut chain: Vec<&str> = self.busy.iter().skip_while(|p| **p != path).copied().collect();
            chain.push(path);
            return err(format!("placement goes in a circle: {}. Give one of them a `position` instead of `place`", chain.join(" → ")));
        }
        self.busy.push(path);
        let scene = self.scene;
        let obj = &scene.objects[path];
        let parent = match parent_of(path) {
            Some(p) => {
                let (key, _) = scene.objects.get_key_value(p).ok_or_else(|| SceneError(format!("{path}: missing parent {p}")))?;
                self.place(key)?.0
            }
            None => Affine::IDENTITY,
        };
        let (rot, scale) = rest(obj);
        // A top-level object with neither rests on the ground at the middle.
        let ground = super::Place { on: Some("ground".into()), ..Default::default() };
        // A tube or mesh is described in coordinates: given no place, it stands where they say.
        let described = match &obj.shape {
            Some(shape @ (Shape::Tube { .. } | Shape::Mesh { .. })) if obj.position.is_none() && obj.place.is_none() => super::mesh::build(shape).ok().flatten().map(|b| b.center),
            _ => None,
        };
        let relation = match (&obj.place, &obj.position, parent_of(path)) {
            (Some(p), _, _) => Some(p),
            (None, None, None) if described.is_none() => Some(&ground),
            _ => None,
        };
        let (position, against) = match relation {
            None => (obj.position.as_ref().map(|s| vec3(&s.eval(0.0), 0.0)).or(described).unwrap_or([0.0; 3]), None),
            Some(rel) => {
                // Where it would be with its origin on its parent's.
                let space = parent.then(&Affine::trs([0.0; 3], rot, scale));
                let me = self.loose_box(path, &space)?.ok_or_else(|| SceneError(format!("\"{path}\" has no shape, and neither has anything below it, so it has no size to place. Add its parts first, or give it a `position`")))?;
                let target_name = match (&rel.on, &rel.beside) {
                    (Some(t), None) if rel.at.as_ref().is_none_or(|a| a.len() == 2) => t.as_str(),
                    (None, Some(t)) if t != "ground" && rel.at.as_ref().is_none_or(|a| a.len() == 1) => t.as_str(),
                    _ => return err(format!("{path}: placement needs on with optional [dx,dz] or beside with optional [d]")),
                };
                let gap = rel.gap.unwrap_or(0.0);
                let by: V3 = if target_name == "ground" {
                    let at = rel.at.clone().unwrap_or(vec![0.0, 0.0]);
                    let c = me.center();
                    [at[0] - c[0], gap - me.min[1], at[1] - c[2]]
                } else {
                    let (key, _) = scene.objects.get_key_value(target_name).ok_or_else(|| SceneError(format!("{path}: missing placement target {target_name}")))?;
                    let target = self.tree_box(key, path)?.ok_or_else(|| SceneError(format!("\"{path}\" is placed against \"{target_name}\", which has no shape and nothing below it")))?;
                    let (c, tc) = (me.center(), target.center());
                    if rel.on.is_some() {
                        let at = rel.at.clone().unwrap_or(vec![0.0, 0.0]);
                        let (dx, dz) = (tc[0] + at[0] - c[0], tc[2] + at[1] - c[2]);
                        // It comes to rest on whatever part of the target is under it: a mug on a
                        // table stands on the table top, not at the height of the lamp beside it.
                        let mut parts = Vec::new();
                        self.leaves(key, path, &mut parts)?;
                        let under = parts.iter().filter(|b| b.max[0] > me.min[0] + dx && b.min[0] < me.max[0] + dx && b.max[2] > me.min[2] + dz && b.min[2] < me.max[2] + dz).map(|b| b.max[1]).fold(f64::NEG_INFINITY, f64::max);
                        let top = if under.is_finite() { under } else { target.max[1] };
                        [dx, top + gap - me.min[1], dz]
                    } else {
                        let along = rel.at.as_ref().map(|a| a[0]).unwrap_or(0.0);
                        let mut by = [tc[0] - c[0], target.min[1] - me.min[1], tc[2] - c[2]];
                        match rel.side.as_deref().unwrap_or("right") {
                            "right" => (by[0], by[2]) = (target.max[0] + gap - me.min[0], by[2] + along),
                            "left" => (by[0], by[2]) = (target.min[0] - gap - me.max[0], by[2] + along),
                            "front" => (by[2], by[0]) = (target.max[2] + gap - me.min[2], by[0] + along),
                            _ => (by[2], by[0]) = (target.min[2] - gap - me.max[2], by[0] + along),
                        }
                        by
                    }
                };
                let origin = [parent.t[0] + by[0], parent.t[1] + by[1], parent.t[2] + by[2]];
                let local = parent.inverse().ok_or_else(|| SceneError(format!("\"{path}\": its parent has a scale of 0")))?.apply(origin);
                (local, Some(target_name.to_string()))
            }
        };
        let mut world = parent.then(&Affine::trs(position, rot, scale));
        for rule in &obj.constraints {
            let target = rule.target().map(|name| {
                let (k, _) = scene.objects.get_key_value(name).ok_or_else(|| SceneError(format!("{path}: missing constraint target {name}")))?;
                Ok::<Affine, SceneError>(self.place(k)?.0)
            }).transpose()?;
            world = rule.apply(world, target, 0.0);
        }
        self.busy.pop();
        self.world.insert(path, (world, position, against.clone()));
        Ok((world, position, against))
    }
}

/// Place everything. Fails with one clear sentence when the document cannot be placed (a circle of
/// relations, a missing model file, a group with nothing in it placed by relation).
pub fn resolve(scene: &Scene) -> Result<Resolved> {
    let mut solver = Solver { scene, world: HashMap::new(), busy: Vec::new(), sizes: HashMap::new() };
    for (path, obj) in &scene.objects {
        super::constraint::validate(scene, path, obj)?;
    }
    for path in scene.objects.keys() {
        solver.place(path)?;
        solver.size(path)?;
    }
    let mut out = Resolved::default();
    let bodies = super::physics::has_bodies(scene);
    for (path, obj) in &scene.objects {
        let (world, position, rests_on) = solver.world[path.as_str()].clone();
        let shape_size = solver.sizes.get(path.as_str()).copied().flatten();
        let own = shape_size.map(|s| super::instances::bounds(obj, s, &world));
        // An object's parent space depends on its own line of ancestors only.
        // Following that line avoids scanning every sibling for each placed part.
        let ancestors = || std::iter::successors(Some(path.as_str()), |p| parent_of(p))
            .filter_map(|p| scene.objects.get(p));
        let moves = ancestors().any(animated);
        if obj.rows.is_some() {
            // A fixed collider would otherwise use just the prototype at the set's origin.
            if bodies && !obj.visible.as_ref().is_some_and(|v| !v.is_animated() && v.scalar(0.) <= 0.)
                && !ancestors().any(|o| o.physics.as_ref().is_some_and(|ph| ph.body.as_deref() == Some("none"))) {
                return err(format!("{path}: physics cannot collide with an instance set. Use explicit copies, or set physics.body to 'none' for scenery"));
            }
            let (rot,scale,exact)=world.decompose();
            if moves || !exact || rot[0].abs()>1e-6 || rot[2].abs()>1e-6 || (scale[0]-scale[2]).abs()>1e-6 || scale.iter().any(|v|*v<=0.) {
                return err(format!("{path}: instance sets require static, upright transforms with equal positive X/Z scale"));
            }
        }
        if let Some(b) = &own {
            out.extent = Some(out.extent.map(|e| e.join(b)).unwrap_or(*b));
        }
        out.nodes.insert(path.clone(), Placed { world, position, shape_size, own, tree: own, rests_on, moves });
    }
    // Boxes of groups: deepest paths first, each joined into its parent.
    let mut paths: Vec<&String> = scene.objects.keys().collect();
    paths.sort_by_key(|p| std::cmp::Reverse(p.matches('/').count()));
    for path in paths {
        if let (Some(parent), Some(b)) = (parent_of(path), out.nodes[path].tree) {
            let p = out.nodes.get_mut(parent).ok_or_else(|| SceneError(format!("{path}: missing parent {parent}")))?;
            p.tree = Some(p.tree.map(|t| t.join(&b)).unwrap_or(b));
        }
    }
    Ok(out)
}

/// An object's space in the world at time `t` (placement by relation stays where it was solved).
pub fn world_at(scene: &Scene, resolved: &Resolved, path: &str, t: f64) -> Affine {
    world_cached(scene, resolved, path, t, &mut HashMap::new())
}

// Cache shared upstream targets. A chain of copyRotation + follow rules on the
// same target would otherwise double the cost of evaluation at every level.
fn world_cached<'a>(scene: &'a Scene, resolved: &Resolved, path: &'a str, t: f64, seen:&mut HashMap<&'a str,Affine>)->Affine {
    if let Some(value) = seen.get(path) { return *value; }
    // A body, and what is below it, is where the physics has carried it from its place at rest.
    if let Some(body) = super::physics::body_of(scene, path) {
        if let Some(about) = super::physics::baked(scene, resolved, t).and_then(|b| b.about(body, t)) {
            return about.then(&resolved.nodes[path].world);
        }
    }
    let obj = &scene.objects[path];
    let parent = parent_of(path).map(|p| world_cached(scene, resolved, p, t, seen)).unwrap_or(Affine::IDENTITY);
    let position = match (&obj.position, &obj.place) {
        (Some(s), None) => vec3(&s.eval(t), 0.0),
        _ => resolved.nodes[path].position,
    };
    let rot = obj.rotation.as_ref().map(|s| vec3(&s.eval(t), 0.0)).unwrap_or([0.0; 3]);
    let scale = obj.scale.as_ref().map(|s| vec3(&s.eval(t), 1.0)).unwrap_or([1.0; 3]);
    let mut world = parent.then(&Affine::trs(position, rot, scale));
    for rule in &obj.constraints {
        let target = rule.target().map(|name| world_cached(scene, resolved, name, t, seen));
        world = rule.apply(world, target, t);
    }
    if !obj.constraints.is_empty() { seen.insert(path,world); }
    world
}

// ---------------------------------------------------------------- cameras

/// A camera as the renderer needs it and as a reader wants it: where it looks, from where.
#[derive(Clone, Debug)]
pub struct Pose {
    pub target: V3,
    pub azimuth: f64,
    pub elevation: f64,
    pub distance: f64,
    pub fov: f64,
    pub eye: V3,
    /// What it frames, when it frames objects.
    pub subject: Option<Aabb>,
}

fn target_box(resolved: &Resolved, target: &Target) -> (V3, Option<Aabb>) {
    let boxes = |paths: &[&String]| -> Option<Aabb> { paths.iter().filter_map(|p| resolved.nodes.get(p.as_str()).and_then(|n| n.tree)).reduce(|a, b| a.join(&b)) };
    match target {
        Target::Point(p) => (*p, None),
        Target::Animated(signal) => (vec3(&signal.eval(0.0), 0.0), None),
        Target::Path(p) => {
            let b = boxes(&[p]);
            (b.map(|b| b.center()).unwrap_or(resolved.nodes.get(p).map(|n| n.world.t).unwrap_or([0.0; 3])), b)
        }
        Target::Paths(ps) => {
            let b = boxes(&ps.iter().collect::<Vec<_>>());
            (b.map(|b| b.center()).unwrap_or([0.0; 3]), b)
        }
    }
}

/// The distance at which `subject`, seen from these angles, spans `fill` of the frame in the tighter direction.
fn framing_distance(subject: &Aabb, target: V3, azimuth: f64, elevation: f64, fov: f64, aspect: f64, fill: f64) -> f64 {
    let (a, e) = (azimuth.to_radians(), elevation.clamp(-89.0, 89.0).to_radians());
    let back = [a.sin() * e.cos(), e.sin(), a.cos() * e.cos()];
    let right = [a.cos(), 0.0, -a.sin()];
    let up = [-a.sin() * e.sin(), e.cos(), -a.cos() * e.sin()];
    let (tan_v, tan_h) = ((fov.to_radians() / 2.0).tan(), (fov.to_radians() / 2.0).tan() * aspect);
    let dot = |d: V3, v: [f64; 3]| d[0] * v[0] + d[1] * v[1] + d[2] * v[2];
    let corners: Vec<[f64; 3]> = (0..8)
        .map(|c| {
            let d = [0, 1, 2].map(|k| if (c >> k) & 1 == 1 { subject.max[k] } else { subject.min[k] } - target[k]);
            [dot(d, right), dot(d, up), dot(d, back)]
        })
        .collect();
    let span = |distance: f64| -> f64 {
        let (mut x0, mut x1, mut y0, mut y1) = (f64::INFINITY, f64::NEG_INFINITY, f64::INFINITY, f64::NEG_INFINITY);
        for [x, y, toward] in &corners {
            let depth = distance - toward;
            if depth < 0.05 {
                return f64::INFINITY;
            }
            x0 = x0.min(x / (depth * tan_h));
            x1 = x1.max(x / (depth * tan_h));
            y0 = y0.min(y / (depth * tan_v));
            y1 = y1.max(y / (depth * tan_v));
        }
        (x1 - x0).max(y1 - y0) / 2.0
    };
    let s = subject.size();
    let radius = ((s[0] * s[0] + s[1] * s[1] + s[2] * s[2]).sqrt() / 2.0).max(0.05);
    let (mut near, mut far) = (0.0, radius.max(0.1));
    while span(far) > fill && far < 1e6 {
        far *= 2.0;
    }
    for _ in 0..40 {
        let mid = (near + far) / 2.0;
        if span(mid) > fill {
            near = mid;
        } else {
            far = mid;
        }
    }
    far
}

/// Where a camera is at rest. `None` as the camera is the default view: three-quarter, everything in frame.
pub fn pose(scene: &Scene, resolved: &Resolved, camera: Option<&Camera>, aspect: f64) -> Pose {
    let default = Camera::default();
    let cam = camera.unwrap_or(&default);
    let fov = cam.vertical_fov(aspect, 0.0);
    let everything = resolved.extent.unwrap_or(Aabb::centered([1.0; 3]));
    if let (Some(eye), Some(look)) = (cam.position, &cam.look_at) {
        let (target, subject) = target_box(resolved, look);
        let target = cam.offset_target(target);
        let eye = cam.eye_at(eye, 0.0);
        let d = [eye[0] - target[0], eye[1] - target[1], eye[2] - target[2]];
        let distance = (d[0] * d[0] + d[1] * d[1] + d[2] * d[2]).sqrt().max(1e-6);
        return Pose { target, azimuth: d[0].atan2(d[2]).to_degrees(), elevation: (d[1] / distance).clamp(-1.0, 1.0).asin().to_degrees(), distance, fov, eye, subject };
    }
    let (target, subject) = match &cam.target {
        Some(t) => target_box(resolved, t),
        None => (everything.center(), Some(everything)),
    };
    let target = cam.offset_target(target);
    let azimuth = cam.azimuth.as_ref().map(|s| s.scalar(0.0)).unwrap_or(25.0);
    let elevation = cam.elevation.as_ref().map(|s| s.scalar(0.0)).unwrap_or(15.0);
    let distance = match &cam.distance {
        Some(d) => d.scalar(0.0),
        None => {
            // Keyframed angles: the widest view decides, so the subject never leaves the frame.
            let values = |s: &Option<crate::graph::Signal>, fallback: f64| -> Vec<f64> {
                match s {
                    Some(crate::graph::Signal::Keys { keys, .. }) => keys.iter().map(|k| k.1.get(0)).collect(),
                    Some(s) => vec![s.scalar(0.0)],
                    None => vec![fallback],
                }
            };
            let frame = subject.unwrap_or(Aabb { min: target, max: target });
            let mut best: f64 = 0.0;
            for az in values(&cam.azimuth, 25.0) {
                for el in values(&cam.elevation, 15.0) {
                    best = best.max(framing_distance(&frame, target, az, el, fov, aspect, cam.fill.unwrap_or(0.6)));
                }
            }
            best
        }
    };
    let (a, e) = (azimuth.to_radians(), elevation.to_radians());
    let eye = [target[0] + distance * a.sin() * e.cos(), target[1] + distance * e.sin(), target[2] + distance * a.cos() * e.cos()];
    let _ = scene;
    Pose { target, azimuth, elevation, distance, fov, eye, subject }
}

/// Where a world point lands in the picture: x and y from −1 to 1 (inside the frame), and its depth
/// in front of the camera (negative: behind it).
pub fn project(pose: &Pose, aspect: f64, p: V3) -> (f64, f64, f64) {
    let f = [pose.target[0] - pose.eye[0], pose.target[1] - pose.eye[1], pose.target[2] - pose.eye[2]];
    let l = (f[0] * f[0] + f[1] * f[1] + f[2] * f[2]).sqrt().max(1e-12);
    let f = [f[0] / l, f[1] / l, f[2] / l];
    // Looking straight down or up, "up" on screen is the way the camera came from.
    let a = pose.azimuth.to_radians();
    let hint = if f[1].abs() > 0.999 { [-a.sin() * f[1].signum() * -1.0, 0.0, -a.cos() * f[1].signum() * -1.0] } else { [0.0, 1.0, 0.0] };
    let cross = |a: [f64; 3], b: [f64; 3]| [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    let r = cross(f, hint);
    let rl = (r[0] * r[0] + r[1] * r[1] + r[2] * r[2]).sqrt().max(1e-12);
    let r = [r[0] / rl, r[1] / rl, r[2] / rl];
    let u = cross(r, f);
    let d = [p[0] - pose.eye[0], p[1] - pose.eye[1], p[2] - pose.eye[2]];
    let dot = |a: [f64; 3], b: [f64; 3]| a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    let depth = dot(d, f);
    let tan_v = (pose.fov.to_radians() / 2.0).tan();
    let z = depth.abs().max(1e-9);
    (dot(d, r) / (z * tan_v * aspect), dot(d, u) / (z * tan_v), depth)
}

/// How much of a box the camera's frame holds: 1 all of it, 0 none (by the box's eight corners and center).
pub fn in_frame(pose: &Pose, aspect: f64, b: &Aabb) -> f64 {
    let mut points: Vec<V3> = (0..8).map(|c| [0, 1, 2].map(|k| if (c >> k) & 1 == 1 { b.max[k] } else { b.min[k] })).collect();
    points.push(b.center());
    let inside = points.iter().filter(|p| {
        let (x, y, depth) = project(pose, aspect, **p);
        depth > 0.05 && x.abs() <= 1.0 && y.abs() <= 1.0
    });
    inside.count() as f64 / points.len() as f64
}

/// How deep two boxes are into each other, each given by its space and its size before any
/// transform: 0 when they are apart or only touch, else the shortest distance one would have to
/// move to come free. The boxes may be turned any way (a separating-axis test).
pub fn penetration(a: (&Affine, V3), b: (&Affine, V3)) -> f64 {
    let halves = |(space, size): (&Affine, V3)| -> [V3; 3] { [0, 1, 2].map(|j| [space.m[0][j] * size[j] / 2.0, space.m[1][j] * size[j] / 2.0, space.m[2][j] * size[j] / 2.0]) };
    let (ha, hb) = (halves(a), halves(b));
    let d = [b.0.t[0] - a.0.t[0], b.0.t[1] - a.0.t[1], b.0.t[2] - a.0.t[2]];
    let dot = |x: V3, y: V3| x[0] * y[0] + x[1] * y[1] + x[2] * y[2];
    let cross = |x: V3, y: V3| [x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]];
    let unit = |x: V3| -> Option<V3> {
        let l = dot(x, x).sqrt();
        (l > 1e-9).then(|| [x[0] / l, x[1] / l, x[2] / l])
    };
    // A flat shape (a plane) has no third edge of its own: its normal is across the other two.
    let normals = |h: &[V3; 3]| -> Vec<V3> {
        let mut out: Vec<V3> = h.iter().filter_map(|e| unit(*e)).collect();
        if out.len() == 2 {
            out.extend(unit(cross(out[0], out[1])));
        }
        out
    };
    let (na, nb) = (normals(&ha), normals(&hb));
    let mut axes: Vec<V3> = na.iter().chain(nb.iter()).copied().collect();
    for x in &na {
        for y in &nb {
            axes.extend(unit(cross(*x, *y)));
        }
    }
    let mut least = f64::INFINITY;
    for axis in axes {
        let reach = |h: &[V3; 3]| h.iter().map(|e| dot(*e, axis).abs()).sum::<f64>();
        let overlap = reach(&ha) + reach(&hb) - dot(d, axis).abs();
        if overlap <= 0.0 {
            return 0.0;
        }
        least = least.min(overlap);
    }
    if least.is_finite() { least } else { 0.0 }
}

/// Does the straight line from `from` to `to` pass through a box (given by its space and size)?
/// Returns how far along the line it enters, 0 to 1.
pub fn blocks(space: &Affine, size: V3, from: V3, to: V3) -> Option<f64> {
    let inv = space.inverse()?;
    let (a, b) = (inv.apply(from), inv.apply(to));
    let (mut near, mut far) = (0.0_f64, 1.0_f64);
    for k in 0..3 {
        let (h, d) = (size[k] / 2.0, b[k] - a[k]);
        if d.abs() < 1e-12 {
            if a[k].abs() > h {
                return None;
            }
            continue;
        }
        let (t0, t1) = ((-h - a[k]) / d, (h - a[k]) / d);
        near = near.max(t0.min(t1));
        far = far.min(t0.max(t1));
        if near > far {
            return None;
        }
    }
    Some(near)
}

/// The box around a shape in a given space, as tight as the shape allows: a ball stays a ball's
/// width however it is turned, and a cylinder, cone, ring or lathed profile is boxed as the round
/// thing it is. (Boxes, solids and models are boxed by their own box, turned.)
pub fn shape_box(shape: &Shape, size: V3, space: &Affine) -> Aabb {
    let m = &space.m;
    // A flat disc of radius r at height y on the shape's axis.
    let disc = |r: f64, y: f64| -> Aabb {
        let c = space.apply([0.0, y, 0.0]);
        let e = [0, 1, 2].map(|i| r * (m[i][0] * m[i][0] + m[i][2] * m[i][2]).sqrt());
        Aabb { min: [c[0] - e[0], c[1] - e[1], c[2] - e[2]], max: [c[0] + e[0], c[1] + e[1], c[2] + e[2]] }
    };
    let row = |i: usize| (m[i][0] * m[i][0] + m[i][1] * m[i][1] + m[i][2] * m[i][2]).sqrt();
    match shape {
        Shape::Sphere { radius } => {
            let e = [0, 1, 2].map(|i| radius * row(i));
            Aabb { min: [space.t[0] - e[0], space.t[1] - e[1], space.t[2] - e[2]], max: [space.t[0] + e[0], space.t[1] + e[1], space.t[2] + e[2]] }
        }
        Shape::Cylinder { radius, height, top_radius } => disc(*radius, -height / 2.0).join(&disc(top_radius.unwrap_or(*radius), height / 2.0)),
        Shape::Cone { radius, height } => disc(*radius, -height / 2.0).join(&disc(0.0, height / 2.0)),
        Shape::Torus { radius, tube } => {
            let d = disc(*radius, 0.0);
            let e = [0, 1, 2].map(|i| tube * row(i));
            Aabb { min: [d.min[0] - e[0], d.min[1] - e[1], d.min[2] - e[2]], max: [d.max[0] + e[0], d.max[1] + e[1], d.max[2] + e[2]] }
        }
        Shape::Lathe { profile } => {
            let lo = profile.iter().map(|p| p[1]).fold(f64::INFINITY, f64::min);
            let hi = profile.iter().map(|p| p[1]).fold(f64::NEG_INFINITY, f64::max);
            let mid = (lo + hi) / 2.0;
            profile.iter().map(|p| disc(p[0], p[1] - mid)).reduce(|a, b| a.join(&b)).unwrap_or(Aabb::centered(size).transformed(space))
        }
        _ => Aabb::centered(size).transformed(space),
    }
}

/// The grid a solid is meshed on: what the scene says, else 1/120 of the largest side of the box it can be in.
fn solid_cell(cell: Option<f64>, loose: V3) -> f64 {
    cell.unwrap_or_else(|| (loose.iter().cloned().fold(0.0, f64::max) / 120.0).max(0.001))
}

thread_local! {
    static SOLIDS: std::cell::RefCell<HashMap<u64, (V3, f64)>> = std::cell::RefCell::new(HashMap::new());
}

/// The size of a solid as it is meshed (not the looser box its description allows), and its grid.
/// A solid's origin is the middle of this box, so the document and the picture agree on where it
/// is. Meshing is the cost; the answer is kept on disk by what the solid says.
pub fn solid_size(tree: &str, cell: Option<f64>) -> std::result::Result<(V3, f64), String> {
    use std::hash::{Hash, Hasher};
    let b = crate::solid::solid_bounds(tree)?;
    let loose = [(b[1][0] - b[0][0]) as f64, (b[1][1] - b[0][1]) as f64, (b[1][2] - b[0][2]) as f64];
    let cell = solid_cell(cell, loose);
    let mut h = std::collections::hash_map::DefaultHasher::new();
    ("solid-size-1", tree, cell.to_bits()).hash(&mut h);
    let key = h.finish();
    if let Some(hit) = SOLIDS.with(|m| m.borrow().get(&key).copied()) {
        return Ok(hit);
    }
    let file = std::env::var_os("XDG_CACHE_HOME")
        .map(std::path::PathBuf::from)
        .or_else(|| std::env::var_os("HOME").map(|h| std::path::PathBuf::from(h).join(if cfg!(target_os = "macos") { "Library/Caches" } else { ".cache" })))
        .map(|d| d.join("scenewright").join("solids").join(format!("{key:016x}.json")));
    let cached: Option<V3> = file.as_ref().and_then(|f| std::fs::read_to_string(f).ok()).and_then(|t| serde_json::from_str(&t).ok());
    let size = match cached {
        Some(s) => s,
        None => {
            let mesh = crate::solid::mesh_solid_cached(tree, cell as f32, None)?;
            if mesh.positions.is_empty() {
                return Err(format!("nothing is left of the solid when meshed on a {cell} m grid: its details are thinner than about two cells. Give a smaller `cell`"));
            }
            let (mut lo, mut hi) = ([f32::MAX; 3], [f32::MIN; 3]);
            for v in mesh.positions.chunks_exact(3) {
                for a in 0..3 {
                    lo[a] = lo[a].min(v[a]);
                    hi[a] = hi[a].max(v[a]);
                }
            }
            let s = [(hi[0] - lo[0]) as f64, (hi[1] - lo[1]) as f64, (hi[2] - lo[2]) as f64];
            if let Some(f) = &file {
                if let Some(d) = f.parent() {
                    let _ = std::fs::create_dir_all(d);
                }
                let _ = std::fs::write(f, serde_json::to_string(&s).unwrap_or_default());
            }
            s
        }
    };
    SOLIDS.with(|m| m.borrow_mut().insert(key, (size, cell)));
    Ok((size, cell))
}

/// Does the camera's frame show any of this box? True for a counter that fills the picture though
/// every corner of it is outside the frame.
pub fn sees(pose: &Pose, aspect: f64, b: &Aabb) -> bool {
    if in_frame(pose, aspect, b) > 0.0 {
        return true;
    }
    let far = |x: f64, y: f64| -> V3 {
        // The point that lands at (x, y) in the picture, a long way out: found from three probes.
        let f = [pose.target[0] - pose.eye[0], pose.target[1] - pose.eye[1], pose.target[2] - pose.eye[2]];
        let l = (f[0] * f[0] + f[1] * f[1] + f[2] * f[2]).sqrt().max(1e-12);
        let f = [f[0] / l, f[1] / l, f[2] / l];
        let a = pose.azimuth.to_radians();
        let hint = if f[1].abs() > 0.999 { [a.sin() * f[1].signum(), 0.0, a.cos() * f[1].signum()] } else { [0.0, 1.0, 0.0] };
        let cross = |a: [f64; 3], b: [f64; 3]| [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
        let r = cross(f, hint);
        let rl = (r[0] * r[0] + r[1] * r[1] + r[2] * r[2]).sqrt().max(1e-12);
        let r = [r[0] / rl, r[1] / rl, r[2] / rl];
        let u = cross(r, f);
        let t = (pose.fov.to_radians() / 2.0).tan();
        let reach = 1e4;
        [0, 1, 2].map(|k| pose.eye[k] + reach * (f[k] + r[k] * x * t * aspect + u[k] * y * t))
    };
    let space = Affine { m: Affine::IDENTITY.m, t: b.center() };
    (0..5).any(|i| (0..5).any(|j| blocks(&space, b.size(), pose.eye, far(-0.9 + 0.45 * i as f64, -0.9 + 0.45 * j as f64)).is_some()))
}
