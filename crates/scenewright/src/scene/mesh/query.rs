//! Nearest-surface queries share the solid BVH and mesh used for geometry programs.
//! Compute metric quantities after the object's linear transform. Remove only the
//! translation before f32 conversion so small objects remain precise far from zero.
use super::{add, build, cross, dot, mul, pipeline, sub, unit, Built, Shape, V3};
use crate::scene::{
    eval::{shape_box, Affine, Resolved},
    Result, Scene, SceneError,
};
use crate::solid::Surface;
use serde::Serialize;
use std::sync::Arc;

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct SurfaceQuery {
    pub path: String,
    /// Zero-based row for instances. Absent for an ordinary object.
    pub instance: Option<usize>,
    pub point: V3,
    pub normal: V3,
    pub face_normal: V3,
    pub tangent: Option<V3>,
    pub uv: [f64; 2],
    pub distance: f64,
    pub boundary_distance: Option<f64>,
    pub thickness: Option<f64>,
    pub closed: bool,
    pub inside: Option<bool>,
    pub triangle: usize,
    pub triangle_area: f64,
    pub surface_area: f64,
    pub curvature: f64,
}

pub(in crate::scene) fn mesh(scene: &Scene, shape: &Shape) -> Result<Arc<Built>> {
    if let Some(b) = build(shape).map_err(SceneError)? {
        return Ok(b);
    }
    if let Shape::Model { src, height } = shape {
        let model = crate::model::load_model(&scene.dir.join(src)).map_err(|e| SceneError(e.to_string()))?;
        let [min, max] = model.bounds;
        let center = [0, 1, 2].map(|i| (min[i] + max[i]) * 0.5);
        let scale = height.map_or(1., |h| h as f32 / (max[1] - min[1]).max(1e-9));
        let mut indices = Vec::new();
        let mut vertices = Vec::new();
        for part in model.parts {
            let offset = (vertices.len() / 8) as u32;
            for v in part.vertices.chunks_exact(8) {
                vertices.extend([0, 1, 2].map(|i| (v[i] - center[i]) * scale));
                vertices.extend_from_slice(&v[3..]);
            }
            indices.extend(part.indices.iter().map(|i| offset + i));
        }
        return Ok(Arc::new(Built {
            vertices,
            indices,
            center: center.map(f64::from),
            size: [0, 1, 2].map(|i| ((max[i] - min[i]) * scale) as f64),
            key: String::new(),
        }));
    }
    Ok(Arc::new(pipeline::compile(shape, String::new()).map_err(SceneError)?))
}

fn length(v: V3) -> f64 {
    dot(v, v).sqrt()
}
fn v64(v: [f32; 3]) -> V3 {
    v.map(f64::from)
}
fn v32(v: V3) -> [f32; 3] {
    v.map(|x| x as f32)
}
fn segment_distance(p: V3, a: V3, b: V3) -> f64 {
    let v = sub(b, a);
    let u = sub(p, a);
    length(sub(u, mul(v, (dot(u, v) / dot(v, v)).clamp(0., 1.))))
}

struct Prepared {
    geometry: Arc<Built>,
    points: Vec<[f32; 3]>,
    surface: Surface,
    source: Vec<usize>,
    inverse: Affine,
}

impl Prepared {
    fn new(geometry: Arc<Built>, mut linear: Affine) -> Result<Self> {
        linear.t = [0.; 3];
        let inverse = linear
            .inverse()
            .ok_or_else(|| SceneError("singular transform has no surface normal".into()))?;
        let points: Vec<_> = geometry
            .vertices
            .chunks_exact(8)
            .map(|v| v32(linear.apply(v64([v[0], v[1], v[2]]))))
            .collect();
        if points.iter().flatten().any(|v| !v.is_finite()) {
            return Err(SceneError("nonfinite transformed mesh".into()));
        }
        let mut source = Vec::new();
        let surface = Surface::from_indexed(&points, &geometry.indices, Some(&mut source));
        Ok(Self {
            geometry,
            points,
            surface,
            source,
            inverse,
        })
    }
    fn query(&self, path: &str, instance: Option<usize>, origin: V3, at: V3, limit: f32) -> Option<SurfaceQuery> {
        let local = v32(sub(at, origin));
        let hit = self.surface.closest(local, limit)?;
        let p = v64(hit.point);
        let triangle = self.source[hit.tri];
        let tri = &self.geometry.indices[3 * triangle..3 * triangle + 3];
        let [a, b, c] = [0, 1, 2].map(|i| v64(self.points[tri[i] as usize]));
        let (ab, ac, ap) = (sub(b, a), sub(c, a), sub(p, a));
        let area = cross(ab, ac);
        let len2 = dot(area, area);
        if len2 <= 0. {
            return None;
        }
        let v = dot(cross(ap, ac), area) / len2;
        let w = dot(cross(ab, ap), area) / len2;
        let face_normal = mul(unit(area), self.inverse.det().signum());
        let vertex = |i: usize| &self.geometry.vertices[8 * tri[i] as usize..][..8];
        let normals = [0, 1, 2].map(|i| {
            let value = vertex(i);
            let n = v64([value[4], value[5], value[6]]);
            let m = self.inverse.m;
            unit([0, 1, 2].map(|j| dot([m[0][j], m[1][j], m[2][j]], n)))
        });
        let normal = unit(add(mul(normals[0], 1. - v - w), add(mul(normals[1], v), mul(normals[2], w))));
        let [ta, tb, tc] = [0, 1, 2].map(|i| [vertex(i)[3] as f64, vertex(i)[7] as f64]);
        let uv = [0, 1].map(|j| ta[j] * (1. - v - w) + tb[j] * v + tc[j] * w);
        let jac = (tb[0] - ta[0]) * (tc[1] - ta[1]) - (tb[1] - ta[1]) * (tc[0] - ta[0]);
        let tangent = (jac.abs() > 1e-15).then(|| unit(mul(sub(mul(ab, tc[1] - ta[1]), mul(ac, tb[1] - ta[1])), jac.signum())));
        // Half the tangential divergence of the interpolated shading normals.
        // For a sphere of radius R, this estimate is approximately 1/R.
        let curvature =
            (dot(sub(normals[1], normals[0]), cross(ac, area)) + dot(sub(normals[2], normals[0]), cross(area, ab))) / (2. * len2);
        let boundary_distance = self
            .surface
            .open_edges
            .iter()
            .map(|&(a, b)| segment_distance(p, v64(a), v64(b)))
            .reduce(f64::min);
        let closed = boundary_distance.is_none() && self.surface.nonmanifold_edges == 0;
        let inside = closed.then(|| self.surface.inside(local));
        let thickness = if closed {
            self.surface
                .raycast(hit.point, v32(mul(normal, -1.)), f32::INFINITY)
                .map(|r| r.distance as f64)
        } else {
            None
        };
        let surface_area = self
            .geometry
            .indices
            .chunks_exact(3)
            .map(|t| {
                let [x, y, z] = [0, 1, 2].map(|i| v64(self.points[t[i] as usize]));
                length(cross(sub(y, x), sub(z, x))) * 0.5
            })
            .sum();
        Some(SurfaceQuery {
            path: path.to_owned(),
            instance,
            point: add(origin, p),
            normal,
            face_normal,
            tangent,
            uv,
            distance: hit.distance as f64,
            boundary_distance,
            thickness,
            closed,
            inside,
            triangle,
            triangle_area: len2.sqrt() * 0.5,
            surface_area,
            curvature,
        })
    }
}

/// Query one object or a group in the resolved scene at rest, including instances.
/// The nearest candidate wins. AABB lower bounds prune distant rows before tessellation.
pub fn closest(scene: &Scene, resolved: &Resolved, path: &str, at: V3) -> Result<SurfaceQuery> {
    scene.object(path)?;
    if !at.into_iter().all(|v| (v as f32).is_finite()) {
        return Err(SceneError("query point is outside finite range".into()));
    }
    let mut result = None;
    let mut best = f32::INFINITY;
    for key in scene.subtree(path) {
        let object = &scene.objects[key];
        let Some(shape) = &object.shape else { continue };
        let node = resolved
            .nodes
            .get(key)
            .ok_or_else(|| SceneError(format!("{key} is not resolved")))?;
        let Some(size) = node.shape_size else { continue };
        let mut candidates = Vec::new();
        let mut consider = |instance, space: Affine| {
            let bounds = shape_box(shape, size, &space);
            let lower = length([0, 1, 2].map(|k| (at[k] - bounds.max[k]).max(bounds.min[k] - at[k]).max(0.)));
            if lower <= best as f64 + 1e-6 {
                candidates.push((lower, instance, space))
            }
        };
        if let Some(rows) = &object.rows {
            for (i, row) in rows.iter().enumerate() {
                let local = Affine::trs(row.pos, [0., row.yaw, 0.], [row.scale; 3]);
                consider(Some(i), node.world.then(&local))
            }
        } else {
            consider(None, node.world)
        }
        if candidates.is_empty() {
            continue;
        }
        candidates.sort_by(|a, b| a.0.total_cmp(&b.0));
        let geometry = mesh(scene, shape)?;
        let mut prepared: Option<([V3; 3], Prepared)> = None;
        for (lower, instance, space) in candidates {
            if lower > best as f64 + 1e-6 {
                break;
            }
            if prepared.as_ref().is_none_or(|(m, _)| *m != space.m) {
                prepared = Some((space.m, Prepared::new(geometry.clone(), space)?))
            }
            if let Some(hit) = prepared.as_ref().unwrap().1.query(key, instance, space.t, at, best) {
                best = hit.distance as f32;
                result = Some(hit)
            }
        }
    }
    result.ok_or_else(|| SceneError(format!("no nondegenerate surface under {path}")))
}
