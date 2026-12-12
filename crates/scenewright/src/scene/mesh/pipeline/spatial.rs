//! CPU field queries and conforming edits share the triangle BVH implementation.
//! Keep the pre-pack point IDs so scalar attributes and split UVs can be sampled
//! even after degenerate removal, seam welding and BVH triangle reordering.
use super::*;
use crate::scene::{eval::Affine, field::Program};
use crate::solid::{Hit, Surface};
use serde_json::Value;

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(untagged, deny_unknown_fields)]
pub enum SurfaceTarget {
    Direct(Box<Shape>),
    Placed {
        shape: Box<Shape>,
        #[serde(default)]
        position: V3,
        #[serde(default)]
        rotation: V3,
        #[serde(default = "ones")]
        scale: V3,
    },
}
fn ones() -> V3 {
    [1.; 3]
}
fn one() -> f64 {
    1.
}
impl SurfaceTarget {
    pub(crate) fn shape_mut(&mut self) -> &mut Shape {
        match self {
            Self::Direct(s) | Self::Placed { shape: s, .. } => s,
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Project {
    pub target: SurfaceTarget,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ray: Option<Value>,
    #[serde(default)]
    pub bidirectional: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub max_distance: Option<f64>,
    #[serde(default)]
    pub require_hit: bool,
    #[serde(default = "one")]
    pub amount: f64,
    #[serde(default)]
    pub offset: f64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub selection: Option<String>,
    #[serde(default)]
    pub uv: bool,
    #[serde(default)]
    pub normals: bool,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub weights: BTreeMap<String, String>,
}

#[derive(Clone, Debug, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase")]
enum Channel {
    Hit,
    Position,
    Normal,
    FaceNormal,
    Uv,
    Barycentric,
    Distance,
    SignedDistance,
    Weight(String),
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct LookupExpr {
    target: SurfaceTarget,
    channel: Channel,
    #[serde(default = "position")]
    pub at: Value,
    #[serde(default)]
    pub ray: Option<Value>,
    #[serde(default)]
    bidirectional: bool,
    #[serde(default)]
    max_distance: Option<f64>,
}
fn position() -> Value {
    Value::String("position".into())
}

#[derive(Clone, Debug, PartialEq)]
pub(crate) struct Lookup {
    target: usize,
    channel: Channel,
    bidirectional: bool,
    limit: f32,
}

fn options(ray: bool, both: bool, limit: Option<f64>) -> Result<f32, String> {
    if both && !ray {
        return Err("bidirectional needs a ray".into());
    }
    if let Some(m) = limit {
        if !(m as f32).is_finite() || (m as f32) <= 0. {
            return Err("maxDistance must be finite and positive".into());
        }
        Ok(m as f32)
    } else {
        Ok(f32::INFINITY)
    }
}
impl LookupExpr {
    pub(crate) fn prepare(self, targets: &mut Vec<Prepared>) -> Result<(Lookup, bool), String> {
        let limit = options(self.ray.is_some(), self.bidirectional, self.max_distance)?;
        let index = match targets.iter().position(|x| x.spec == self.target) {
            Some(i) => i,
            None => {
                if targets.len() >= 32 {
                    return Err("at most 32 surface targets per field".into());
                }
                let data = Prepared::new(self.target)?;
                if data.source.len() + targets.iter().map(|p| p.source.len()).sum::<usize>() > 2 * LIMIT {
                    return Err("surface targets exceed two million triangles".into());
                }
                targets.push(data);
                targets.len() - 1
            }
        };
        let target = &targets[index];
        let vector = match &self.channel {
            Channel::Position | Channel::Normal | Channel::FaceNormal | Channel::Uv | Channel::Barycentric => true,
            Channel::SignedDistance => {
                if !target.bvh.open_edges.is_empty()
                    || target.bvh.nonmanifold_edges > 0
                    || self.ray.is_some()
                    || self.max_distance.is_some()
                {
                    return Err("signedDistance requires a closed manifold target without ray or maxDistance".into());
                }
                false
            }
            Channel::Weight(name) => {
                target.require_weight(name)?;
                false
            }
            _ => false,
        };
        Ok((
            Lookup {
                target: index,
                channel: self.channel,
                bidirectional: self.bidirectional,
                limit,
            },
            vector,
        ))
    }
}

pub(crate) struct Prepared {
    spec: SurfaceTarget,
    data: Data,
    origin: V3,
    bvh: Surface,
    source: Vec<usize>,
}
impl std::fmt::Debug for Prepared {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("Prepared")
            .field("triangles", &self.source.len())
            .finish()
    }
}
struct Sample {
    point: V3,
    normal: V3,
    face_normal: V3,
    uv: V2,
    triangle: Tri,
    bary: V3,
}
impl Prepared {
    fn new(spec: SurfaceTarget) -> Result<Self, String> {
        let (shape, origin, transform) = match &spec {
            SurfaceTarget::Direct(shape) => (shape, [0.; 3], Affine::IDENTITY),
            SurfaceTarget::Placed {
                shape,
                position,
                rotation,
                scale,
            } => {
                if scale.iter().any(|s| *s <= 0.)
                    || position.iter().chain(rotation).chain(scale).any(|v| !v.is_finite())
                {
                    return Err("surface target needs a finite transform with positive scale".into());
                }
                (shape, *position, Affine::trs([0.; 3], *rotation, *scale))
            }
        };
        let inverse = transform.inverse().ok_or("surface target transform is singular")?.m;
        let mut data = source_data(shape).map_err(|e| format!("surface target: {e}"))?;
        for row in data.ensure_shading() {
            for n in row {
                *n = unit([0, 1, 2].map(|j| dot(*n, [inverse[0][j], inverse[1][j], inverse[2][j]])));
            }
        }
        let mut points = Vec::with_capacity(data.points.len());
        for p in &mut data.points {
            *p = transform.apply(*p);
            let x = p.map(|v| v as f32);
            if !x.iter().all(|v| v.is_finite()) {
                return Err("non-finite surface target point".into());
            }
            points.push(x);
        }
        let mut source = Vec::new();
        let bvh = Surface::from_indexed(&points, data.triangles.as_flattened(), Some(&mut source));
        if source.is_empty() {
            return Err("surface target has no nondegenerate triangles".into());
        }
        Ok(Self {
            spec,
            origin,
            bvh,
            data,
            source,
        })
    }
    fn require_weight(&self, name: &str) -> Result<(), String> {
        if !self.data.weights.contains_key(name) {
            return Err(format!("target has no weight {name:?}"));
        }
        Ok(())
    }
    fn weight(&self, s: &Sample, name: &str) -> f64 {
        let values = &self.data.weights[name];
        dot(s.bary, s.triangle.map(|i| values[i as usize])).clamp(0., 1.)
    }
    fn cast(&self, p: V3, ray: Option<V3>, both: bool, limit: f32) -> Option<Hit> {
        let at = sub(p, self.origin).map(|x| x as f32);
        if !at.iter().all(|x| x.is_finite()) {
            return None;
        }
        let Some(dir) = ray else {
            return self.bvh.closest(at, limit);
        };
        if length(dir) < 1e-12 || !dir.iter().all(|v| v.is_finite()) {
            return None;
        }
        let d = unit(dir).map(|x| x as f32);
        let first = self.bvh.raycast(at, d, limit);
        if both {
            let far = first.as_ref().map_or(limit, |h| h.distance);
            self.bvh.raycast(at, d.map(|x| -x), far).or(first)
        } else {
            first
        }
    }
    fn sample(&self, hit: &Hit) -> Sample {
        let idx = self.source[hit.tri];
        let triangle = self.data.triangles[idx];
        let [a, b, c] = triangle.map(|k| self.data.points[k as usize]);
        let point = hit.point.map(f64::from);
        let ab = sub(b, a);
        let ac = sub(c, a);
        let ap = sub(point, a);
        let face = cross(ab, ac);
        let denom = dot(face, face).max(f64::MIN_POSITIVE);
        let v = (dot(cross(ap, ac), face) / denom).clamp(0., 1.);
        let w = (dot(cross(ab, ap), face) / denom).clamp(0., 1. - v);
        let bary = [1. - v - w, v, w];
        let ns = self.data.shading.as_ref().unwrap()[idx];
        let uvs = self.data.uv[idx];
        let normal = unit([0, 1, 2].map(|j| dot(bary, ns.map(|n| n[j]))));
        let uv = [0, 1].map(|j| dot(bary, uvs.map(|p| p[j])));
        Sample {
            point: add(point, self.origin),
            normal,
            face_normal: unit(face),
            triangle,
            bary,
            uv,
        }
    }
}

impl Lookup {
    pub(crate) fn sample(&self, targets: &[Prepared], at: V3, ray: Option<V3>) -> V3 {
        let target = &targets[self.target];
        let Some(hit) = target.cast(at, ray, self.bidirectional, self.limit) else {
            return match self.channel {
                Channel::Position => at,
                Channel::Distance if self.limit.is_finite() => [self.limit as f64; 3],
                _ => [0.; 3],
            };
        };
        match self.channel {
            Channel::Hit => return [1.; 3],
            Channel::Position => return add(hit.point.map(f64::from), target.origin),
            Channel::Distance => return [hit.distance as f64; 3],
            Channel::SignedDistance => {
                let inside = target.bvh.inside(sub(at, target.origin).map(|x| x as f32));
                return [if inside {
                    -(hit.distance as f64)
                } else {
                    hit.distance as f64
                }; 3];
            }
            _ => (),
        }
        let s = target.sample(&hit);
        match &self.channel {
            Channel::Normal => s.normal,
            Channel::FaceNormal => s.face_normal,
            Channel::Uv => [s.uv[0], s.uv[1], 0.],
            Channel::Barycentric => s.bary,
            Channel::Weight(name) => [target.weight(&s, name); 3],
            _ => unreachable!(),
        }
    }
}

impl Data {
    pub(super) fn ensure_shading(&mut self) -> &mut Vec<[V3; 3]> {
        if self.shading.is_none() {
            let sums = self.normal_sums();
            self.shading = Some(
                self.triangles
                    .iter()
                    .zip(&self.groups)
                    .map(|(t, &g)| t.map(|i| unit(sums[&(g, i)])))
                    .collect(),
            );
        }
        self.shading.as_mut().unwrap()
    }

    pub(super) fn project(&mut self, spec: &Project) -> Result<(), String> {
        let limit = options(spec.ray.is_some(), spec.bidirectional, spec.max_distance)?;
        if !(0.0..=1.).contains(&spec.amount) || !spec.offset.is_finite() {
            return Err("project requires amount in [0,1] and a finite offset".into());
        }
        if self.weights.len() + spec.weights.len() > 32
            || spec
                .weights
                .keys()
                .any(|k| k.trim().is_empty() || self.weights.contains_key(k))
        {
            return Err("project needs new weight names and at most 32 selections".into());
        }
        let mut mask = self.mask(spec.selection.as_deref())?;
        // Polygon edits keep point IDs stable, so a deleted face may have
        // left isolated points. A required projection concerns live points.
        let mut active = vec![false; self.points.len()];
        for &id in self.triangles.as_flattened() {
            active[id as usize] = true;
        }
        for (w, used) in mask.iter_mut().zip(active) {
            if !used {
                *w = 0.;
            }
        }
        let target = Prepared::new(spec.target.clone())?;
        for name in spec.weights.values() {
            target.require_weight(name)?;
        }
        let mut directions = None;
        if let Some(expr) = &spec.ray {
            let program = Program::local(expr).map_err(|e| e.to_string())?;
            if !program.vector() {
                return Err("project ray must be a vector field".into());
            }
            let ns = super::super::normals(&self.points, &self.triangles);
            let mut uvs = vec![[0.; 2]; self.points.len()];
            for (face, row) in self.triangles.iter().zip(&self.uv).rev() {
                for i in 0..3 {
                    uvs[face[i] as usize] = row[i];
                }
            }
            let mut ds = Vec::with_capacity(self.points.len());
            for (i, &p) in self.points.iter().enumerate() {
                if mask[i] == 0. {
                    ds.push([0.; 3]);
                    continue;
                }
                let dir = program.evaluate(p, ns[i], uvs[i], 0.);
                if length(dir) < 1e-12 || !dir.iter().all(|x| x.is_finite()) {
                    return Err(format!("project ray at point {i} must be finite and nonzero"));
                }
                ds.push(dir);
            }
            directions = Some(ds);
        }
        let mut samples = Vec::with_capacity(self.points.len());
        let mut moved = false;
        for (i, p) in self.points.iter_mut().enumerate() {
            if mask[i] <= 0. {
                samples.push(None);
                continue;
            }
            let ray = directions.as_ref().map(|ds| ds[i]);
            let Some(hit) = target.cast(*p, ray, spec.bidirectional, limit) else {
                if spec.require_hit {
                    return Err(format!("project missed target at point {i}"));
                }
                samples.push(None);
                continue;
            };
            let s = target.sample(&hit);
            if spec.amount > 0. {
                let to = add(s.point, mul(s.normal, spec.offset));
                let delta = mul(sub(to, *p), mask[i] * spec.amount);
                moved |= length(delta) > 0.;
                *p = add(*p, delta);
            }
            samples.push(Some(s));
        }
        if moved {
            self.shading = None;
        }
        if spec.normals {
            self.ensure_shading();
        }
        if spec.uv || spec.normals {
            for (j, t) in self.triangles.iter().enumerate() {
                for (k, &id) in t.iter().enumerate() {
                    let i = id as usize;
                    let Some(s) = samples[i].as_ref() else {
                        continue;
                    };
                    let m = mask[i];
                    if spec.uv {
                        let old = self.uv[j][k];
                        self.uv[j][k] = [0, 1].map(|a| old[a] + m * (s.uv[a] - old[a]));
                    }
                    if spec.normals {
                        let n = &mut self.shading.as_mut().unwrap()[j][k];
                        *n = unit(add(mul(*n, 1. - m), mul(s.normal, m)));
                    }
                }
            }
        }
        for (out, name) in &spec.weights {
            let values = samples
                .iter()
                .zip(&mask)
                .map(|(s, &w)| s.as_ref().map_or(0., |s| w * target.weight(s, name)))
                .collect();
            self.weights.insert(out.clone(), values);
        }
        Ok(())
    }
}
