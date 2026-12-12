//! Persistent rigid bone palettes in the centered mesh's bind space.
//! One row per influencing bone, independent of LOD or display resolution.
use super::{err, Object, Result, Shape, V3};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashSet};
pub mod rig;

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Method {
    Linear,
    DualQuaternion,
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Bone {
    pub name: String,
    pub head: V3,
    pub tail: V3,
    pub radius: f64,
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(untagged, deny_unknown_fields)]
pub enum Corrective {
    Dense {
        offsets: Vec<V3>,
        weights: Vec<f64>,
    },
    Radial {
        center: V3,
        radius: f64,
        delta: V3,
        weights: Vec<f64>,
    },
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Skin {
    pub method: Method,
    pub rate: f64,
    pub bones: Vec<Bone>,
    /// Bind-to-pose translation and unit quaternion, [tx,ty,tz,x,y,z,w].
    pub frames: Vec<Vec<[f64; 7]>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub weights: Option<Vec<BTreeMap<String, f64>>>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub correctives: Vec<Corrective>,
}
const MAX_ROWS: usize = 128 * 1024 * 1024 / 32;
fn finite(x: f64) -> bool {
    (x as f32).is_finite()
}
impl Skin {
    pub(super) fn validate(&self, obj: &Object, path: &str) -> Result<()> {
        let name = format!("{path}.skin");
        if obj.instances.is_some() || matches!(&obj.shape, None | Some(Shape::Model { .. })) {
            return err(format!(
                "{name} needs a single scene shape without instances or an external model"
            ));
        }
        let vertices = match &obj.shape {
            Some(Shape::Mesh {
                positions,
                flat: false,
                ..
            }) => Some(positions.len()),
            _ => None,
        };
        if self.rate <= 0.
            || !finite(self.rate)
            || self.bones.is_empty()
            || self.frames.is_empty()
            || self.bones.len().saturating_mul(self.frames.len()) > MAX_ROWS
        {
            return err(format!("{name} needs a positive sample rate, bones and pose frames, with at most {MAX_ROWS} transforms"));
        }
        let mut names = HashSet::new();
        for bone in &self.bones {
            if bone.name.is_empty()
                || !names.insert(bone.name.as_str())
                || bone.radius <= 0.
                || !finite(bone.radius)
                || !bone.head.into_iter().chain(bone.tail).all(finite)
            {
                return err(format!("{name}.bones need unique names, finite head and tail points and positive radii"));
            }
        }
        for (i, frame) in self.frames.iter().enumerate() {
            if frame.len() != self.bones.len()
                || frame.iter().any(|row| {
                    !row.iter().copied().all(finite)
                        || row[3..].iter().map(|q| q * q).sum::<f64>() < 1e-16
                })
            {
                return err(format!("{name}.frames[{i}] needs one [tx,ty,tz,qx,qy,qz,qw] row per bone with a nonzero quaternion"));
            }
        }
        if let Some(weights) = &self.weights {
            if Some(weights.len()) != vertices {
                return err(format!(
                    "{name}.weights needs one map per point of a non-flat mesh"
                ));
            }
            for (i, row) in weights.iter().enumerate() {
                if row.is_empty()
                    || row.len() > 4
                    || row
                        .iter()
                        .any(|(k, v)| !names.contains(k.as_str()) || *v < 0. || !finite(*v))
                    || row.values().sum::<f64>() <= 0.
                {
                    return err(format!("{name}.weights[{i}] needs 1–4 known bone names with nonnegative weights and a positive sum"));
                }
            }
        }
        if self.correctives.len().saturating_mul(vertices.unwrap_or(0)) > MAX_ROWS
            || self.correctives.len().saturating_mul(self.frames.len()) > MAX_ROWS
        {
            return err(format!(
                "{name}.correctives exceed the deformation buffer size"
            ));
        }
        for (i, c) in self.correctives.iter().enumerate() {
            let (valid, weights) = match c {
                Corrective::Dense { offsets, weights } => (
                    Some(offsets.len()) == vertices
                        && offsets.iter().flatten().copied().all(finite),
                    weights,
                ),
                Corrective::Radial {
                    center,
                    radius,
                    delta,
                    weights,
                } => (
                    *radius > 0.
                        && finite(*radius)
                        && center.iter().chain(delta).copied().all(finite),
                    weights,
                ),
            };
            if !valid || weights.len() != self.frames.len() || !weights.iter().copied().all(finite)
            {
                return err(format!("{name}.correctives[{i}] needs one weight per frame, with either offsets per non-flat mesh point or center, positive radius and delta"));
            }
        }
        Ok(())
    }
}

// Queries and camera targeting must agree with the GPU even when the object
// transform is constant. Evaluate only positions, omitting UVs and normals.
use super::{
    eval::{Aabb, Affine},
    mesh,
    settle::{add, cross, dot, len, mul, sub},
};

#[derive(Clone, Copy, Default)]
struct Q(V3, f64);
impl Q {
    fn scaled(self, w: f64) -> Q {
        Q(mul(self.0, w), self.1 * w)
    }
    fn plus(self, b: Q) -> Q {
        Q(add(self.0, b.0), self.1 + b.1)
    }
    fn dot(self, b: Q) -> f64 {
        dot(self.0, b.0) + self.1 * b.1
    }
    fn unit(self) -> Q {
        self.scaled(1. / self.dot(self).sqrt())
    }
    fn product(self, b: Q) -> Q {
        Q(
            add(add(mul(self.0, b.1), mul(b.0, self.1)), cross(self.0, b.0)),
            self.1 * b.1 - dot(self.0, b.0),
        )
    }
    fn rotate(self, p: V3) -> V3 {
        add(
            p,
            mul(cross(self.0, add(cross(self.0, p), mul(p, self.1))), 2.),
        )
    }
}
fn pose_pair(row: &[f64; 7]) -> (Q, V3) {
    let [a, b, c, x, y, z, w] = *row;
    (Q([x, y, z], w).unit(), [a, b, c])
}
fn interpolate(a: &[f64; 7], b: &[f64; 7], u: f64) -> (Q, V3) {
    let (qa, pa) = pose_pair(a);
    let (qb, pb) = pose_pair(b);
    let real = qa
        .scaled(1. - u)
        .plus(qb.scaled(if qa.dot(qb) < 0. { -u } else { u }))
        .unit();
    (real, add(pa, mul(sub(pb, pa), u)))
}

impl Skin {
    /// The same four highest weights as character.ts. Keep tie order
    /// deterministic and the largest quaternion as the hemisphere reference.
    fn influences(&self, i: usize, point: V3) -> [(usize, f64); 4] {
        let mut best = [(0usize, 0.0); 4];
        let mut consider = |bone, w| {
            if w > best[3].1 {
                let mut k = 3;
                while k > 0 && best[k - 1].1 < w {
                    best[k] = best[k - 1];
                    k -= 1;
                }
                best[k] = (bone, w);
            }
        };
        if let Some(weights) = &self.weights {
            for (name, w) in &weights[i] {
                if let Some(j) = self.bones.iter().position(|b| b.name == *name) {
                    consider(j, *w);
                }
            }
        } else {
            for (j, b) in self.bones.iter().enumerate() {
                let axis = sub(b.tail, b.head);
                let v = sub(point, b.head);
                let nearest = mul(
                    axis,
                    (dot(v, axis) / dot(axis, axis).max(1e-12)).clamp(0., 1.),
                );
                let d = len(sub(v, nearest)) / b.radius;
                consider(j, 1. / (1. + d * d).powi(2));
            }
        }
        let sum = best.iter().map(|(_, w)| w).sum::<f64>();
        best.map(|(bone, w)| (bone, w / sum))
    }

    fn point(&self, rest: V3, mut p: V3, i: usize, frame: f64, palette: &[(Q, V3)]) -> V3 {
        for c in &self.correctives {
            let (d, weights) = match c {
                Corrective::Dense { offsets, weights } => (offsets[i], weights),
                Corrective::Radial {
                    center,
                    radius,
                    delta,
                    weights,
                } => {
                    let falloff = (1. - len(sub(rest, *center)) / radius).clamp(0., 1.);
                    (
                        mul(*delta, falloff * falloff * (3. - 2. * falloff)),
                        weights,
                    )
                }
            };
            let weight = weights[frame.floor() as usize] * (1. - frame.fract())
                + weights[frame.ceil() as usize] * frame.fract();
            p = add(p, mul(d, weight));
        }
        let best = self.influences(i, rest);
        let mut result = [0.; 3];
        let mut real = Q::default();
        let mut dual = Q::default();
        let reference = palette[best[0].0].0;
        for (bone, w) in best {
            if w <= 0. {
                continue;
            }
            let (q, t) = palette[bone];
            match self.method {
                Method::Linear => {
                    result = add(result, mul(add(q.rotate(p), t), w));
                }
                Method::DualQuaternion => {
                    let signed = q.scaled(if q.dot(reference) < 0. { -w } else { w });
                    real = real.plus(signed);
                    dual = dual.plus(Q(t, 0.).product(signed).scaled(0.5));
                }
            }
        }
        if let Method::DualQuaternion = self.method {
            let q = real.unit();
            let t = dual.product(Q(mul(q.0, -1.), q.1));
            result = add(q.rotate(p), mul(t.0, 2. / real.dot(real).sqrt()));
        }
        result
    }

    /// Pose the same bind-space vertices for measurement and visibility.
    pub(super) fn sampler(
        &self,
        time: f64,
        shape: &Shape,
        center: V3,
        deform: Option<&super::deform::Deform>,
    ) -> impl Fn(usize, V3) -> V3 + '_ {
        let input = match (shape, deform) {
            (
                Shape::Mesh {
                    positions,
                    triangles,
                    flat,
                    ..
                },
                Some(d),
            ) => {
                let points = d.points(positions, time);
                Some(if *flat {
                    triangles
                        .iter()
                        .flatten()
                        .map(|&i| points[i as usize])
                        .collect()
                } else {
                    points
                })
            }
            _ => None,
        };
        let frame = (time * self.rate).clamp(0., (self.frames.len() - 1) as f64);
        let palette = self.frames[frame.floor() as usize]
            .iter()
            .zip(&self.frames[frame.ceil() as usize])
            .map(|(a, b)| interpolate(a, b, frame.fract()))
            .collect::<Vec<_>>();
        move |i, p| {
            let point = input.as_ref().map_or(p, |v| sub(v[i], center));
            self.point(p, point, i, frame, &palette)
        }
    }

    pub(super) fn bounds(
        &self,
        shape: &Shape,
        size: V3,
        world: &Affine,
        time: f64,
        deform: Option<&super::deform::Deform>,
    ) -> Option<Aabb> {
        let mesh = mesh::build(shape).ok()?;
        let pose = self.sampler(
            time,
            shape,
            mesh.as_ref().map_or([0.; 3], |m| m.center),
            deform,
        );
        let place = |(i, p)| {
            let v = world.apply(pose(i, p));
            Aabb { min: v, max: v }
        };
        if let Some(built) = mesh {
            built
                .vertices
                .chunks_exact(8)
                .map(|row| [row[0] as f64, row[1] as f64, row[2] as f64])
                .enumerate()
                .map(place)
                .reduce(|a, b| a.join(&b))
        } else {
            // Stage-only primitives have view-dependent tessellation. Sample
            // the box including interior edges, plus both ends of each bone.
            let half = mul(size, 0.5);
            (0..27)
                .map(|i| [0, 1, 2].map(|k| half[k] * (((i / [1, 3, 9][k]) % 3) as f64 - 1.)))
                .chain(
                    self.bones
                        .iter()
                        .flat_map(|b| [b.head, b.tail])
                        .map(|p| [0, 1, 2].map(|k| p[k].clamp(-half[k], half[k]))),
                )
                .enumerate()
                .map(place)
                .reduce(|a, b| a.join(&b))
        }
    }
}
