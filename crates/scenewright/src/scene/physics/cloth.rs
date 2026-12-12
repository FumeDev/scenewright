//! Mass-lumped triangle surfaces with stretch, bend, optional area and
//! volume preservation, air loads, moving pins and one-way scene contacts.
//! Simulate in world meters. Move the sampled results back to mesh space
//! only at the bridge to the renderer.
use super::*;
use crate::graph::Signal;
use crate::scene::{err, eval::world_at, mesh, Result, SceneError};
mod collision;
mod project;
mod smooth;
use project::Topology;

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields, rename_all = "camelCase")]
pub struct Cloth {
    pub density: Option<f64>,
    pub thickness: Option<f64>,
    pub friction: Option<f64>,
    pub damping: Option<f64>,
    pub stretch_compliance: Option<f64>,
    pub bend_compliance: Option<f64>,
    pub area_compliance: Option<f64>,
    pub volume_compliance: Option<f64>,
    pub pressure: Option<Signal>,
    pub wind: Option<Signal>,
    pub drag: Option<f64>,
    pub pins: Vec<Pin>,
    pub colliders: Option<Vec<String>>,
    pub self_collision: bool,
    pub iterations: Option<usize>,
    pub substeps: Option<usize>,
    /// Render-only Loop subdivision after the particle solve.
    pub subdivision: Option<u8>,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields, rename_all = "camelCase")]
pub struct Pin {
    pub target: Option<String>,
    pub vertices: Vec<usize>,
    pub edge: Option<String>,
    pub width: Option<f64>,
    pub release: Option<f64>,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClothFact {
    pub path: String,
    pub particles: usize,
    pub triangles: usize,
    pub stretch_edges: usize,
    pub bend_edges: usize,
    pub total_mass: f64,
    pub start_volume: Option<f64>,
    pub end_volume: Option<f64>,
    pub peak_strain: f64,
    pub contact_corrections: usize,
    pub self_corrections: usize,
    pub steps: usize,
}

pub struct ClothBake {
    pub stats: ClothFact,
    pub positions: Vec<f32>,
    pub map: Vec<u32>,
    pub rate: f64,
}
impl ClothBake {
    pub fn payload(&self) -> Result<serde_json::Value> {
        deformation(&self.positions, &self.map, self.rate)
    }
}

impl Cloth {
    pub(in crate::scene) fn rewrite(&mut self, fix: impl Fn(&mut String)) {
        for pin in &mut self.pins {
            pin.target.iter_mut().for_each(&fix);
        }
        if let Some(paths) = &mut self.colliders {
            paths.iter_mut().for_each(&fix);
        }
    }
    fn mesh(&self, scene: &Scene, path: &str) -> Result<Arc<mesh::Built>> {
        let o = scene.object(path)?;
        let Some(shape) = &o.shape else {
            return err(format!("{path}.cloth needs a shape"));
        };
        mesh::build(shape).map_err(SceneError)?.ok_or_else(|| {
            SceneError(format!(
                "{path}.cloth requires a triangulated surface, such as a sheet, mesh, cage, patch or geometry"
            ))
        })
    }
    fn pin_groups(&self, path: &str, mesh: &mesh::Built, map: &[u32]) -> Result<Vec<Vec<usize>>> {
        let mut claimed = std::collections::HashSet::new();
        let mut groups = vec![];
        for (i, p) in self.pins.iter().enumerate() {
            let label = format!("{path}.cloth.pins[{i}]");
            if p.vertices.is_empty() == p.edge.is_none() {
                return err(format!("{label}: specify either vertices or edge"));
            }
            if p.width.is_some_and(|w| p.edge.is_none() || !(0.0..=1e6).contains(&w))
                || p.release.is_some_and(|t| !(0.0..=3600.).contains(&t))
            {
                return err(format!("{label}: width needs an edge and a nonnegative distance, release needs seconds from 0 through 3600"));
            }
            let mut ids = std::collections::BTreeSet::new();
            if let Some(edge) = &p.edge {
                let (axis, sign) = match edge.as_str() {
                    "xMin" => (0, -1.),
                    "xMax" => (0, 1.),
                    "yMin" => (1, -1.),
                    "yMax" => (1, 1.),
                    "zMin" => (2, -1.),
                    "zMax" => (2, 1.),
                    _ => {
                        return err(format!("{label}.edge must be xMin, xMax, yMin, yMax, zMin or zMax in mesh space"))
                    }
                };
                let furthest =
                    mesh.vertices.chunks_exact(8).map(|p| p[axis] as f64 * sign).fold(f64::NEG_INFINITY, f64::max);
                for (v, &id) in mesh.vertices.chunks_exact(8).zip(map) {
                    if furthest - v[axis] as f64 * sign <= p.width.unwrap_or(0.) + 1e-7 {
                        ids.insert(id as usize);
                    }
                }
            } else {
                for &i in &p.vertices {
                    let Some(&id) = map.get(i) else {
                        return err(format!("{label}: vertex index {i} is outside the mesh of {} vertices", map.len()));
                    };
                    ids.insert(id as usize);
                }
            }
            if ids.iter().any(|&id| !claimed.insert(id)) {
                return err(format!("{label}: another pin already controls one of its points"));
            }
            groups.push(ids.into_iter().collect());
        }
        Ok(groups)
    }

    pub(in crate::scene) fn validate(&self, scene: &Scene, path: &str) -> Result<()> {
        let o = scene.object(path)?;
        if o.physics.is_some()
            || body_of(scene, path).is_some()
            || o.deform.is_some()
            || o.skin.is_some()
            || o.instances.is_some()
        {
            return err(format!(
                "{path}.cloth requires a single surface without a rigid body, instances or another deformation"
            ));
        }
        for (name, x, lo, hi) in [
            ("density", self.density, 1e-5, 1e5),
            ("thickness", self.thickness, 1e-6, 1.),
            ("friction", self.friction, 0., 2.),
            ("damping", self.damping, 0., 1e5),
            ("stretchCompliance", self.stretch_compliance, 0., 1e12),
            ("bendCompliance", self.bend_compliance, 0., 1e12),
            ("areaCompliance", self.area_compliance, 0., 1e12),
            ("volumeCompliance", self.volume_compliance, 0., 1e12),
            ("drag", self.drag, 0., 10.),
        ] {
            if x.is_some_and(|v| !(lo..=hi).contains(&v)) {
                return err(format!("{path}.cloth.{name} must be between {lo} and {hi}"));
            }
        }
        if self.iterations.is_some_and(|n| !(1..=64).contains(&n))
            || self.substeps.is_some_and(|n| !(1..=32).contains(&n))
        {
            return err(format!("{path}.cloth needs 1 to 64 iterations and 1 to 32 substeps"));
        }
        for (label, s, n, max) in [("wind", &self.wind, 3, 300.), ("pressure", &self.pressure, 1, 1e6)] {
            if let Some(s) = s {
                joints::check_input(&format!("{path}.cloth.{label}"), s, n, max)?;
            }
        }
        for other in self.pins.iter().filter_map(|p| p.target.as_ref()).chain(self.colliders.iter().flatten()) {
            if scene.object(other)?.cloth.is_some() {
                return err(format!(
                    "{path}.cloth: {other} cannot be a pin target or collider because it also deforms"
                ));
            }
        }
        let mesh = self.mesh(scene, path)?;
        let levels = self.subdivision.unwrap_or(0);
        if levels > 2 || (levels > 0 && mesh.indices.len() / 3 * 4usize.pow(levels as u32) > 250_000) {
            return err(format!(
                "{path}.cloth.subdivision needs 0, 1 or 2 levels and at most 250000 resulting triangles"
            ));
        }
        let topology = Topology::make(path, self, &mesh, &Affine::IDENTITY)?;
        self.pin_groups(path, &mesh, &topology.map)?;
        self.budget(
            path,
            topology.points.len(),
            ((scene.render.duration() * scene.render.fps()).ceil() as usize).saturating_add(1),
        )?;
        Ok(())
    }

    fn budget(&self, path: &str, n: usize, count: usize) -> Result<()> {
        if count == 0 || count.saturating_mul(n).saturating_mul(3) > deform::MAX_FLOATS {
            return err(format!("{path}.cloth: {count} frames × {n} particles exceeds 64 MiB. Reduce duration, sample rate or mesh resolution"));
        }
        Ok(())
    }
}

/// Aerodynamic normal drag based on relative flow and triangle area, plus
/// optional pressure in Pa on consistently wound closed shells.
fn load_surface(c: &Cloth, top: &Topology, x: &[V3], v: &[V3], t: f64, force: &mut [V3]) {
    let wind = c.wind.as_ref().map_or([0.; 3], |s| {
        let a = s.eval(t);
        [a[0], a[1], a[2]]
    });
    let drag = c.drag.unwrap_or(1.);
    let pressure = c.pressure.as_ref().map_or(0., |s| s.scalar(t) * top.rest_volume.signum());
    if drag == 0. && pressure == 0. {
        return;
    }
    for &[i, j, k] in &top.triangles {
        let normal = cross(sub(x[j], x[i]), sub(x[k], x[i]));
        let size = len(normal);
        if size < 1e-12 {
            continue;
        }
        let speed = mul(add(add(v[i], v[j]), v[k]), 1. / 3.);
        let flow = dot(normal, sub(wind, speed)) / size;
        let f = mul(normal, (pressure + 0.5 * 1.225 * drag * flow * flow.abs()) / 6.);
        for ix in [i, j, k] {
            force[ix] = add(force[ix], f);
        }
    }
}

/// Query the same sample tracks used by the renderers, without a GPU.
pub fn cloth_track(scene: &Scene, resolved: &Resolved, path: &str, count: usize, rate: f64) -> Result<ClothBake> {
    let Some(c) = &scene.object(path)?.cloth else {
        return err(format!("{path} has no cloth"));
    };
    if !(rate.is_finite() && rate > 0.) || count == 0 || (count - 1) as f64 / rate > 3601. {
        return err(format!("{path}.cloth: need positive fps and sample count for at most 3601 seconds"));
    }
    let mesh = c.mesh(scene, path)?;
    let world0 = world_at(scene, resolved, path, 0.);
    let mut top = Topology::make(path, c, &mesh, &world0)?;
    let n = top.points.len();
    c.budget(path, n, count)?;
    let pins = c.pin_groups(path, &mesh, &top.map)?;
    let mut targets = Vec::new();
    for p in &c.pins {
        let name = p.target.as_deref().unwrap_or(path);
        let inv = world_at(scene, resolved, name, 0.)
            .inverse()
            .ok_or_else(|| SceneError(format!("{path}.cloth pin {name} has zero scale")))?;
        targets.push((name, inv));
    }
    let solid = c.pressure.is_some() || c.volume_compliance.is_some();
    let mut stats = ClothFact {
        path: path.into(),
        particles: n,
        triangles: top.triangles.len(),
        stretch_edges: top.edges.len(),
        bend_edges: top.hinges.len(),
        total_mass: top.masses.iter().sum(),
        start_volume: solid.then_some(top.rest_volume.abs()),
        end_volume: solid.then_some(top.rest_volume.abs()),
        ..Default::default()
    };
    let mut contacts = collision::Contacts::make(scene, resolved, c)?;
    let mut x = top.points.clone();
    let mut v = vec![[0.; 3]; n];
    let mut previous = x.clone();
    let mut force = vec![[0.; 3]; n];
    let masses: Vec<_> = top.masses.iter().map(|m| 1. / m).collect();
    let mut inverse = masses.clone();
    let gravity = scene.world.physics.as_ref().and_then(|p| p.gravity).unwrap_or([0., -9.81, 0.]);
    let h = 1. / (RATE * c.substeps.unwrap_or(1) as f64);
    let damping = (-h * c.damping.unwrap_or(0.2)).exp();
    let mut positions = Vec::with_capacity(count * n * 3);
    for k in 0..count {
        let time = k as f64 / rate;
        while (stats.steps as f64) * h < time - 1e-10 {
            let t = stats.steps as f64 * h;
            previous.copy_from_slice(&x);
            force.fill([0.; 3]);
            inverse.copy_from_slice(&masses);
            load_surface(c, &top, &x, &v, t, &mut force);
            for i in 0..n {
                let accel = add(gravity, mul(force[i], inverse[i]));
                x[i] = add(x[i], mul(add(v[i], mul(accel, h)), h));
            }
            for ((p, group), (name, undo)) in c.pins.iter().zip(&pins).zip(&targets) {
                if p.release.is_some_and(|end| t >= end) {
                    continue;
                }
                let pose = world_at(scene, resolved, name, t + h).then(undo);
                for &i in group {
                    x[i] = pose.apply(top.points[i]);
                    inverse[i] = 0.;
                }
            }
            contacts.prepare(scene, resolved, t + h)?;
            if c.self_collision {
                contacts.prepare_self(&x, &top)?;
            }
            top.reset();
            for _ in 0..c.iterations.unwrap_or(8) {
                top.project(c, &mut x, &inverse, h);
                contacts.project(&previous, &mut x, &inverse, &mut stats);
            }
            top.facts(&x, &mut stats);
            for i in 0..n {
                v[i] = mul(sub(x[i], previous[i]), damping / h);
                if !v[i].iter().all(|v| v.is_finite() && v.abs() < 1e6) {
                    return err(format!("{path}.cloth became unstable at {t:.5}s. Increase substeps or reduce the pressure or wind speed"));
                }
            }
            stats.steps += 1;
        }
        // Fixed simulation clock, independent of rendering rate. Interpolate
        // the bracketing solve states when a requested frame lies between.
        let f = (time / h + 1. - stats.steps as f64).clamp(0., 1.);
        let back = world_at(scene, resolved, path, time)
            .inverse()
            .ok_or_else(|| SceneError(format!("{path}.cloth cannot use zero scale at {time}s")))?;
        for i in 0..n {
            let p = add(previous[i], mul(sub(x[i], previous[i]), f));
            positions.extend(back.apply(p).map(|a| a as f32));
        }
    }
    Ok(ClothBake { stats, positions, map: top.map, rate })
}
