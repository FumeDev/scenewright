//! Shape keys and point caches in the authored mesh coordinate system.
//! Center once at bind time. A moving bounding box must not recenter the shape.
use super::{
    check_signal, err,
    eval::{Aabb, Affine},
    mesh, physics, Object, Result, SceneError, Shape, V3,
};
use crate::graph::Signal;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{BTreeMap, HashSet};
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Target {
    pub weight: Signal,
    pub deltas: Vec<(usize, V3)>,
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase", deny_unknown_fields)]
pub enum Deform {
    Cache { frames: Vec<Vec<V3>>, rate: f64 },
    Morph { targets: BTreeMap<String, Target> },
}
const LIMIT: usize = 16_777_216 / 3;

impl Deform {
    pub(super) fn validate(&self, obj: &Object, path: &str) -> Result<()> {
        let Some(Shape::Mesh { positions, .. }) = &obj.shape else {
            return err(format!("{path}.deform requires a mesh"));
        };
        if obj.instances.is_some() {
            return err(format!("{path}.deform requires a single mesh"));
        }
        match self {
            Self::Cache { frames, rate } => {
                if *rate <= 0.
                    || frames.is_empty()
                    || frames.len().saturating_mul(positions.len()) > LIMIT
                    || frames.iter().any(|f| f.len() != positions.len())
                {
                    return err(format!("{path}.deform requires a positive rate, frames with one point per mesh point and at most {LIMIT} point samples"));
                }
            }
            Self::Morph { targets } => {
                if targets.is_empty() {
                    return err(format!("{path}.deform needs a morph target"));
                }
                for (name, t) in targets {
                    let label = format!("{path}.deform.targets.{name}");
                    check_signal(&label, &t.weight, &[1])?;
                    let mut used = HashSet::new();
                    if name.is_empty()
                        || t.deltas.is_empty()
                        || t.deltas
                            .iter()
                            .any(|(i, _)| *i >= positions.len() || !used.insert(*i))
                    {
                        return err(format!(
                            "{label} needs unique [point index, delta] pairs in range"
                        ));
                    }
                }
            }
        }
        Ok(())
    }
    pub(super) fn points(&self, base: &[V3], time: f64) -> Vec<V3> {
        match self {
            Self::Cache { frames, rate } => {
                let p = (time * rate).clamp(0., (frames.len() - 1) as f64);
                let a = &frames[p.floor() as usize];
                let b = &frames[p.ceil() as usize];
                a.iter()
                    .zip(b)
                    .map(|(a, b)| [0, 1, 2].map(|k| a[k] + (b[k] - a[k]) * p.fract()))
                    .collect()
            }
            Self::Morph { targets } => {
                let mut points = base.to_vec();
                for target in targets.values() {
                    let w = target.weight.scalar(time);
                    for &(i, d) in &target.deltas {
                        for (dst, dx) in points[i].iter_mut().zip(d) {
                            *dst += w * dx
                        }
                    }
                }
                points
            }
        }
    }
    pub(super) fn bounds(&self, shape: &Shape, world: &Affine, t: f64) -> Option<Aabb> {
        let Shape::Mesh { positions, .. } = shape else {
            return None;
        };
        let mid = mesh::build(shape).ok()??.center;
        self.points(positions, t)
            .into_iter()
            .map(|p| {
                let v = world.apply([0, 1, 2].map(|k| p[k] - mid[k]));
                Aabb { min: v, max: v }
            })
            .reduce(|a, b| a.join(&b))
    }
    pub(super) fn lower(&self, shape: &Shape, count: usize, rate: f64) -> Result<Value> {
        let Shape::Mesh {
            positions,
            triangles,
            flat,
            ..
        } = shape
        else {
            return err("deform needs a mesh");
        };
        let mid = mesh::build(shape).map_err(SceneError)?.unwrap().center;
        let map: Vec<u32> = if *flat {
            triangles.iter().flatten().copied().collect()
        } else {
            (0..positions.len() as u32).collect()
        };
        let n = map.iter().copied().max().unwrap() as usize + 1;
        let (frames, rate) = match self {
            Self::Cache { frames, rate: r } if count > 1 => (frames.len(), *r),
            _ => (count, rate),
        };
        if n.saturating_mul(frames) > LIMIT {
            return err("deform sample budget exceeded (64 MiB)");
        }
        let mut samples = Vec::with_capacity(n * frames * 3);
        for f in 0..frames {
            for p in self.points(positions, f as f64 / rate).iter().take(n) {
                samples.extend([0, 1, 2].map(|k| (p[k] - mid[k]) as f32));
            }
        }
        physics::deformation(&samples, &map, rate)
    }
}
