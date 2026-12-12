//! Run two-way surfaces inside the rigid integrator. Frames are sampled at
//! the same fixed clock as rigid poses even during CCD or joint-release splits.
use super::*;
use std::collections::BTreeMap;

#[derive(Clone, Debug)]
pub(in crate::scene::physics) struct Track {
    positions: Vec<f32>,
    map: Vec<u32>,
    stats: ClothFact,
}
pub(in crate::scene::physics) type Tracks = BTreeMap<String, std::result::Result<Track, String>>;
impl Track {
    pub(super) fn sampled(
        &self,
        scene: &Scene,
        resolved: &Resolved,
        path: &str,
        count: usize,
        rate: f64,
    ) -> Result<ClothBake> {
        let n = self.stats.particles;
        scene.objects[path]
            .cloth
            .as_ref()
            .unwrap()
            .budget(path, n, count)?;
        let stride = n * 3;
        let frames = self.positions.len() / stride;
        let mut positions = Vec::with_capacity(count * stride);
        for k in 0..count {
            let t = k as f64 / rate;
            let u = t * RATE;
            if u > (frames - 1) as f64 + 1e-6 {
                return err(format!(
                    "{path}: coupled cloth request exceeds rigid simulation duration"
                ));
            }
            let a = (u.floor() as usize).min(frames - 1);
            let b = (a + 1).min(frames - 1);
            let f = u - a as f64;
            let back = world_at(scene, resolved, path, t)
                .inverse()
                .ok_or_else(|| SceneError(format!("{path}.cloth cannot use zero scale at {t}s")))?;
            for i in 0..n {
                let point = [0, 1, 2].map(|c| {
                    let at = |j| self.positions[j * stride + 3 * i + c] as f64;
                    at(a) * (1. - f) + at(b) * f
                });
                positions.extend(back.apply(point).map(|v| v as f32));
            }
        }
        Ok(ClothBake {
            stats: self.stats.clone(),
            positions,
            map: self.map.clone(),
            rate,
        })
    }
}
pub(in crate::scene::physics) struct Coupled {
    solvers: Vec<(solver::Solver, Vec<f32>)>,
    errors: Tracks,
    pub(in crate::scene::physics) min_steps: usize,
}
impl Coupled {
    pub(in crate::scene::physics) fn new(sim: &Sim, count: usize) -> Self {
        let mut out = Self {
            solvers: vec![],
            errors: BTreeMap::new(),
            min_steps: 1,
        };
        for (path, obj) in &sim.scene.objects {
            let Some(c) = obj.cloth.as_ref().filter(|c| c.two_way) else {
                continue;
            };
            match solver::Solver::new(sim.scene, sim.resolved, path, c, count, Some(&sim.names)) {
                Ok(surface) => {
                    out.min_steps = out.min_steps.max(c.substeps.unwrap_or(1));
                    let capacity = count * surface.x.len() * 3;
                    out.solvers.push((surface, Vec::with_capacity(capacity)));
                }
                Err(e) => {
                    out.errors.insert(path.clone(), Err(e.0));
                }
            }
        }
        out
    }
    pub(in crate::scene::physics) fn save(&mut self) {
        for (s, frames) in &mut self.solvers {
            frames.extend(s.x.iter().flatten().map(|v| *v as f32));
        }
    }
    pub(in crate::scene::physics) fn advance(
        &mut self,
        sim: &mut Sim,
        facts: &mut [Fact],
        t: f64,
        h: f64,
    ) {
        for (solver, _) in &mut self.solvers {
            if self.errors.contains_key(&solver.stats.path) {
                continue;
            }
            if let Err(e) = solver.advance(sim.scene, sim.resolved, t, h, Some(&mut sim.bodies)) {
                self.errors.insert(solver.stats.path.clone(), Err(e.0));
            }
            for id in solver.contacts.hits.iter().copied() {
                facts[id]
                    .first_hit
                    .get_or_insert_with(|| (t + h, solver.stats.path.clone()));
            }
        }
    }
    pub(in crate::scene::physics) fn finish(mut self, notes: &mut Vec<String>) -> Tracks {
        for e in self.errors.values().filter_map(|v| v.as_ref().err()) {
            notes.push(e.clone());
        }
        for (s, positions) in self.solvers {
            self.errors.entry(s.stats.path.clone()).or_insert_with(|| {
                Ok(Track {
                    positions,
                    map: s.top.map,
                    stats: s.stats,
                })
            });
        }
        self.errors
    }
}
