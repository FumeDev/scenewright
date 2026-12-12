//! The same XPBD step is used on the independent clock and inside a rigid step.
//! A live rigid pose must come straight from the integrator. Querying its baked
//! track here would re-enter the scene's physics cache during simulation.
use super::*;
use std::collections::BTreeMap;

pub(super) type Names = BTreeMap<String, usize>;
pub(super) fn owner(scene: &Scene, name: &str, live: Option<&Names>) -> Result<Option<usize>> {
    let Some(ids) = live else { return Ok(None) };
    let Some(root) = body_of(scene, name) else {
        return Ok(None);
    };
    ids.get(root).copied().map(Some).ok_or_else(|| {
        SceneError(format!(
            "{name}: rigid body {root} has no simulated shape for cloth coupling"
        ))
    })
}
pub(super) fn motion(b: &Body) -> Affine {
    Affine {
        m: b.r,
        t: sub(b.x, mv(&b.r, b.com0)),
    }
}

// Pairwise mass-weighted projection. Add the counter correction to both the
// body's integrated pose and its velocity, including the angular impulse.
// 'gap' is the desired relative change along axis. limit is a Coulomb cap.
pub(super) fn project_pair(
    body: &mut Body,
    point: &mut V3,
    contact: V3,
    axis: V3,
    gap: f64,
    limit: f64,
    inverse: f64,
    h: f64,
    stats: &mut ClothFact,
    pin: bool,
) -> f64 {
    if body.asleep && gap.abs() > 1e-10 && limit > 0. {
        body.asleep = false;
        body.quiet = 0.;
    }
    let denom = inverse + body.give(contact, axis);
    if denom <= 0. {
        return 0.;
    }
    let lambda = (gap / denom).clamp(-limit, limit);
    *point = add(*point, mul(axis, inverse * lambda));
    if !body.frozen() && lambda != 0. {
        let correction = mul(axis, -lambda);
        let dx = mul(correction, body.inv_mass);
        let rotation = body.iinv(cross(sub(contact, body.x), correction));
        body.x = add(body.x, dx);
        body.r = mm(&turn(rotation), &body.r);
        body.v = add(body.v, mul(dx, 1. / h));
        body.w = add(body.w, mul(rotation, 1. / h));
        stats.rigid_impulse_ns = add(stats.rigid_impulse_ns, mul(correction, 1. / h));
        if pin {
            stats.pin_impulse_ns += lambda.abs() / h;
        } else {
            stats.contact_impulse_ns += lambda.abs() / h;
        }
    }
    lambda
}

struct Attachment {
    name: String,
    undo: Affine,
    body: Option<usize>,
    ids: Vec<usize>,
}
pub(super) struct Solver {
    path: String,
    settings: Cloth,
    mesh: Arc<mesh::Built>,
    sources: Vec<usize>,
    pub(super) top: Topology,
    pins: Vec<Attachment>,
    pub(super) contacts: collision::Contacts,
    pub(super) stats: ClothFact,
    pub(super) x: Vec<V3>,
    pub(super) previous: Vec<V3>,
    initial: Vec<V3>,
    v: Vec<V3>,
    force: Vec<V3>,
    inverse: Vec<f64>,
    pinned_to: Vec<Option<usize>>,
    gravity: V3,
}

fn skin_pose<'a>(
    scene: &'a Scene,
    resolved: &Resolved,
    path: &str,
    mesh: &'a mesh::Built,
    sources: &'a [usize],
    t: f64,
) -> Option<impl Fn(usize) -> V3 + 'a> {
    let obj = &scene.objects[path];
    obj.skin.as_ref().map(|skin| {
        let pose = skin.sampler(t, obj.shape.as_ref().unwrap(), mesh.center, None);
        let world = world_at(scene, resolved, path, t);
        move |i: usize| {
            let vi = sources[i];
            let rest = [0, 1, 2].map(|axis| mesh.vertices[8 * vi + axis] as f64);
            world.apply(pose(vi, rest))
        }
    })
}
impl Solver {
    pub(super) fn new(
        scene: &Scene,
        resolved: &Resolved,
        path: &str,
        c: &Cloth,
        count: usize,
        live: Option<&Names>,
    ) -> Result<Self> {
        let mesh = c.mesh(scene, path)?;
        let world0 = world_at(scene, resolved, path, 0.);
        let top = Topology::make(path, c, &mesh, &world0)?;
        let n = top.points.len();
        c.budget(path, n, count)?;
        let groups = c.pin_groups(path, &mesh, &top.map)?;
        // A seam shares a simulation particle. Its first render vertex supplies the skin.
        let mut sources = vec![];
        if scene.objects[path].skin.is_some() {
            sources.resize(n, 0);
            for (vertex, &id) in top.map.iter().enumerate().rev() {
                sources[id as usize] = vertex;
            }
        }
        let mut pins = vec![];
        for (p, ids) in c.pins.iter().zip(groups) {
            let name = p.target.as_deref().unwrap_or(path);
            let body = owner(scene, name, live)?;
            let frame = if body.is_some() {
                resolved.nodes[name].world
            } else {
                world_at(scene, resolved, name, 0.)
            };
            let undo = frame
                .inverse()
                .ok_or_else(|| SceneError(format!("{path}.cloth pin {name} has zero scale")))?;
            pins.push(Attachment {
                name: name.into(),
                body,
                undo,
                ids,
            });
        }
        let solid = c.pressure.is_some() || c.volume_compliance.is_some();
        let stats = ClothFact {
            path: path.into(),
            particles: n,
            triangles: top.triangles.len(),
            stretch_edges: top.edges.len(),
            bend_edges: top.hinges.len(),
            total_mass: top.masses.iter().sum(),
            start_volume: solid.then_some(top.rest_volume.abs()),
            end_volume: solid.then_some(top.rest_volume.abs()),
            two_way: live.is_some(),
            ..Default::default()
        };
        let contacts = collision::Contacts::make(scene, resolved, c, live)?;
        let mut x = top.points.clone();
        if let Some(pose) = skin_pose(scene, resolved, path, &mesh, &sources, 0.) {
            for (i, point) in x.iter_mut().enumerate() {
                *point = pose(i);
            }
        }
        Ok(Self {
            path: path.into(),
            settings: c.clone(),
            mesh,
            sources,
            top,
            pins,
            contacts,
            stats,
            initial: x.clone(),
            previous: x.clone(),
            x,
            v: vec![[0.; 3]; n],
            force: vec![[0.; 3]; n],
            inverse: vec![0.; n],
            pinned_to: vec![None; n],
            gravity: scene
                .world
                .physics
                .as_ref()
                .and_then(|p| p.gravity)
                .unwrap_or([0., -9.81, 0.]),
        })
    }

    pub(super) fn advance(
        &mut self,
        scene: &Scene,
        resolved: &Resolved,
        t: f64,
        h: f64,
        mut live: Option<&mut [Body]>,
    ) -> Result<()> {
        let c = &self.settings;
        let n = self.x.len();
        let damping = (-h * c.damping.unwrap_or(0.2)).exp();
        self.previous.copy_from_slice(&self.x);
        self.force.fill([0.; 3]);
        self.pinned_to.fill(None);
        load_surface(c, &self.top, &self.x, &self.v, t, &mut self.force);
        for i in 0..n {
            self.inverse[i] = 1. / self.top.masses[i];
            let accel = add(self.gravity, mul(self.force[i], self.inverse[i]));
            self.x[i] = add(self.x[i], mul(add(self.v[i], mul(accel, h)), h));
        }
        let skin = skin_pose(
            scene,
            resolved,
            &self.path,
            &self.mesh,
            &self.sources,
            t + h,
        );
        let mut has_dynamic_pins = false;
        for (p, attach) in c.pins.iter().zip(&self.pins) {
            if p.release.is_some_and(|end| t + 1e-10 >= end) {
                continue;
            }
            if let Some(body) = attach.body {
                has_dynamic_pins = true;
                for &i in &attach.ids {
                    self.pinned_to[i] = Some(body);
                }
                continue;
            }
            let pose = world_at(scene, resolved, &attach.name, t + h).then(&attach.undo);
            for &i in &attach.ids {
                self.x[i] = if p.skin {
                    skin.as_ref().ok_or_else(|| {
                        SceneError(format!("{}: a skin pin needs a palette", self.path))
                    })?(i)
                } else {
                    pose.apply(self.initial[i])
                };
                self.inverse[i] = 0.;
            }
        }
        self.contacts
            .prepare(scene, resolved, t + h, live.as_deref())?;
        if c.self_collision {
            self.contacts.prepare_self(&self.x, &self.top)?;
        }
        self.top.reset();
        for _ in 0..c.iterations.unwrap_or(8) {
            self.top.project(c, &mut self.x, &self.inverse, h);
            self.contacts.project(
                &self.previous,
                &mut self.x,
                &self.inverse,
                &mut self.stats,
                live.as_deref_mut(),
                &self.pinned_to,
                h,
            );
            if has_dynamic_pins {
                if let Some(bodies) = live.as_deref_mut() {
                    for (i, &body) in self.pinned_to.iter().enumerate() {
                        let Some(id) = body else { continue };
                        let b = &mut bodies[id];
                        // Sequential scalar bilateral projections keep each pin at a fixed
                        // material coordinate on the body, including during rotation.
                        for axis in ID {
                            let target = motion(b).apply(self.initial[i]);
                            let gap = dot(axis, sub(target, self.x[i]));
                            project_pair(
                                b,
                                &mut self.x[i],
                                target,
                                axis,
                                gap,
                                f64::INFINITY,
                                self.inverse[i],
                                h,
                                &mut self.stats,
                                true,
                            );
                        }
                    }
                }
            }
        }
        self.contacts.finish(live.as_deref());
        self.top.facts(&self.x, &mut self.stats);
        for i in 0..n {
            self.v[i] = mul(sub(self.x[i], self.previous[i]), damping / h);
            if !self.v[i].iter().all(|v| v.is_finite() && v.abs() < 1e6) {
                return err(format!("{}.cloth became unstable at {t:.5}s. Increase substeps or reduce pressure or wind speed",self.path));
            }
        }
        self.stats.steps += 1;
        Ok(())
    }
}
