//! A crack-free, render-time triangle mesh for measured height and scalar fields.
use super::{
    err,
    field::Program,
    mesh::Built,
    textures::{Channel, Map},
    Material, Result, SceneError, V3,
};
use serde::{Deserialize, Serialize};
use std::{collections::HashMap, path::Path};
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Displacement {
    pub scale: f64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub field: Option<serde_json::Value>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub midlevel: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pixel_size: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub levels: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub max_triangles: Option<usize>,
}
impl Displacement {
    pub(super) fn validate(&self, scene: &super::Scene, m: &Material, name: &str) -> Result<()> {
        let prefix = format!("{name}.displacement");
        if self
            .pixel_size
            .is_some_and(|v| !(0.25..=4096.).contains(&v))
            || self.levels.is_some_and(|n| n > 12)
            || self
                .max_triangles
                .is_some_and(|n| !(1..=1_000_000).contains(&n))
        {
            return err(format!(
                "{prefix}: pixelSize must be 0.25..4096, levels 0..12 and maxTriangles 1..1000000"
            ));
        }
        if let Some(field) = &self.field {
            local_scalar(scene, field).map_err(|e| SceneError(format!("{prefix}.field: {e}")))?;
        } else if m.textures.as_ref().is_none_or(|t| t.height.is_none()) {
            return err(format!(
                "{prefix}: set a local scalar field or supply textures.height"
            ));
        }
        Ok(())
    }
}
fn local_scalar(scene: &super::Scene, expression: &serde_json::Value) -> Result<Program> {
    let field = Program::compile(expression, &scene.fields)?;
    field.require_local()?;
    if field.vector() {
        return err("expected scalar displacement");
    }
    Ok(field)
}
type UV = [f64; 2];
struct Heights {
    images: HashMap<u32, image::Rgba32FImage>,
    channel: usize,
    scale: UV,
    uv: bool,
}
impl Heights {
    fn load(dir: &Path, m: &Material) -> Result<Self> {
        let src = m
            .textures
            .as_ref()
            .and_then(|t| t.height.as_ref())
            .ok_or_else(|| SceneError("displacement requires textures.height".into()))?;
        let path = dir.join(src.file());
        let paths = if src.file().contains("<UDIM>") {
            super::textures::tiles(&path)?
        } else {
            vec![(0, path.to_string_lossy().into_owned())]
        };
        let channel = match src {
            Map::File(_) => 0,
            Map::Scalar { channel, .. } => match channel {
                Channel::R => 0,
                Channel::G => 1,
                Channel::B => 2,
                Channel::A => 3,
            },
        };
        let mut images = HashMap::new();
        let mut count = 0u64;
        for (id, path) in paths {
            let image = crate::pages::decode_image(Path::new(&path), |w, h| {
                count += w as u64 * h as u64;
                anyhow::ensure!(
                    count <= 67_108_864,
                    "displacement height inputs exceed 64 megapixels per surface"
                );
                Ok(())
            })
            .map_err(|e| SceneError(format!("displacement height {path}: {e:#}")))?;
            images.insert(id, image.into_rgba32f());
        }
        let sizes = m
            .image_size
            .as_ref()
            .map(|v| v.to_vec())
            .unwrap_or(vec![1.]);
        Ok(Self {
            images,
            channel,
            scale: [sizes[0], *sizes.last().unwrap()],
            uv: m.image_map.as_deref() == Some("uv"),
        })
    }
    fn get(&self, a: f64, b: f64) -> Result<f64> {
        let (u, v) = (a / self.scale[0], b / self.scale[1]);
        let (im, x, y, repeat) = if let Some(im) = self.images.get(&0) {
            (im, u.rem_euclid(1.), v.rem_euclid(1.), true)
        } else {
            let mut match_tile = None;
            // UV vertices often lie exactly on the outer boundary.
            for x in [u.floor(), u.ceil() - 1.] {
                for y in [v.floor(), v.ceil() - 1.] {
                    if (0.0..10.).contains(&x) && (0.0..100.).contains(&y) {
                        if let Some(img) = self.images.get(&(1001 + x as u32 + 10 * y as u32)) {
                            match_tile.get_or_insert((img, u - x, 1. - (v - y), false));
                        }
                    }
                }
            }
            match_tile.ok_or_else(|| SceneError(format!("missing height UDIM for UV {u}, {v}")))?
        };
        let coord = |i: i64, n: u32| {
            if repeat {
                i.rem_euclid(n as i64) as u32
            } else {
                i.clamp(0, n as i64 - 1) as u32
            }
        };
        let x = x * im.width() as f64 - 0.5;
        let y = y * im.height() as f64 - 0.5;
        let x0 = x.floor() as i64;
        let y0 = y.floor() as i64;
        let (fx, fy) = (x - x.floor(), y - y.floor());
        let v = |a, b| {
            im.get_pixel(coord(x0 + a, im.width()), coord(y0 + b, im.height()))[self.channel] as f64
        };
        Ok((v(0, 0) * (1. - fx) + v(1, 0) * fx) * (1. - fy)
            + (v(0, 1) * (1. - fx) + v(1, 1) * fx) * fy)
    }
    fn sample(&self, p: V3, n: V3, uv: UV) -> Result<f64> {
        if self.uv {
            return self.get(uv[0], uv[1]);
        }
        let w = n.map(|v| v.powi(4));
        let mut value = 0.;
        for (i, (j, k)) in [(2, 1), (0, 2), (0, 1)].into_iter().enumerate() {
            if w[i] > 0. {
                value += w[i] * self.get(p[j] + 0.5 * self.scale[0], p[k] + 0.5 * self.scale[1])?;
            }
        }
        Ok(value / w.iter().sum::<f64>().max(1e-20))
    }
}

#[derive(Clone, Copy)]
struct Vertex {
    p: V3,
    n: V3,
    uv: UV,
}
fn diff(a: V3, b: V3) -> V3 {
    [0, 1, 2].map(|i| a[i] - b[i])
}
fn add(a: V3, b: V3) -> V3 {
    [0, 1, 2].map(|i| a[i] + b[i])
}
fn norm(p: V3) -> f64 {
    p.iter().map(|v| v * v).sum::<f64>().sqrt()
}
fn normal(p: V3) -> V3 {
    let n = norm(p).max(1e-15);
    p.map(|v| v / n)
}
fn cross(a: V3, b: V3) -> V3 {
    [0, 1, 2].map(|i| a[(i + 1) % 3] * b[(i + 2) % 3] - a[(i + 2) % 3] * b[(i + 1) % 3])
}

/// Rotate an authored shading normal by the change in its incident area
/// vector. Replacing it with the final area vector alone would imprint the
/// original triangular facets on a smooth surface even with zero relief.
fn transport(n: V3, before: V3, after: V3) -> V3 {
    if before == after || norm(before) < 1e-15 || norm(after) < 1e-15 {
        return n;
    }
    let (a, b) = (normal(before), normal(after));
    let cos = a.iter().zip(b).map(|(x, y)| x * y).sum::<f64>();
    if cos < -1. + 1e-10 {
        // A completely inverted patch has no unique minimum-rotation axis.
        return n.map(|v| -v);
    }
    let k = cross(a, b);
    let t = cross(k, n);
    normal(add(add(n, t), cross(k, t).map(|v| v / (1. + cos))))
}

fn area_sums(v: &[Vertex], tris: &[[usize; 3]]) -> Vec<V3> {
    let mut sums = vec![[0.; 3]; v.len()];
    for &t in tris {
        let [a, b, c] = t;
        let n = cross(diff(v[b].p, v[a].p), diff(v[c].p, v[a].p));
        for i in t {
            sums[i] = add(sums[i], n);
        }
    }
    sums
}

pub(super) struct View<'a> {
    pub world: &'a super::eval::Affine,
    pub camera: &'a super::eval::Pose,
    pub height: u32,
    pub fixed: bool,
}
impl View<'_> {
    fn pixels(&self, a: V3, b: V3) -> f64 {
        if self.fixed {
            return f64::INFINITY;
        }
        let (a, b) = (self.world.apply(a), self.world.apply(b));
        let direction = normal(diff(self.camera.target, self.camera.eye));
        let depth = |p| {
            diff(p, self.camera.eye)
                .into_iter()
                .zip(direction)
                .map(|(a, b)| a * b)
                .sum::<f64>()
        };
        let z = depth(a).min(depth(b)).max(1e-5);
        self.height as f64 * norm(diff(a, b))
            / (2. * z * (self.camera.fov.to_radians() * 0.5).tan())
    }
}

fn refine(
    v: &mut Vec<Vertex>,
    tris: &mut Vec<[usize; 3]>,
    view: &View<'_>,
    d: &Displacement,
) -> Result<()> {
    let budget = d.max_triangles.unwrap_or(524288);
    if tris.len() > budget {
        return err("displacement base mesh exceeds maxTriangles");
    }
    for _ in 0..d.levels.unwrap_or(6) {
        // A fixed topology always splits all triangles four ways. When the
        // level is implicit, choose the finest complete level within the
        // budget. An explicit level remains a checked authoring request.
        if view.fixed && d.levels.is_none() && tris.len() > budget / 4 {
            break;
        }
        // Test each edge independently of either incident face. Duplicate UVs on
        // a seam still lead to the same split in space.
        let mut midpoints = HashMap::new();
        let mut out = Vec::with_capacity(tris.len().min(budget));
        for &t in tris.iter() {
            let mut mid = [None; 3];
            for i in 0..3 {
                let (a, b) = (t[i], t[(i + 1) % 3]);
                let (x, y) = (v[a], v[b]);
                if view.pixels(x.p, y.p) > d.pixel_size.unwrap_or(4.) {
                    let key = (a.min(b), a.max(b));
                    let id = *midpoints.entry(key).or_insert_with(|| {
                        v.push(Vertex {
                            p: add(x.p, y.p).map(|v| v * 0.5),
                            n: normal(add(x.n, y.n)),
                            uv: [0, 1].map(|j| (x.uv[j] + y.uv[j]) * 0.5),
                        });
                        v.len() - 1
                    });
                    mid[i] = Some(id);
                }
            }
            if let [Some(x), Some(y), Some(z)] = mid {
                let [a, b, c] = t;
                out.extend([[a, x, z], [x, b, y], [z, y, c], [x, y, z]]);
            } else if let Some(i) = (0..3).find(|&i| mid[i].is_some() && mid[(i + 2) % 3].is_none())
            {
                let (a, b, c) = (t[i], t[(i + 1) % 3], t[(i + 2) % 3]);
                let x = mid[i].unwrap();
                if let Some(y) = mid[(i + 1) % 3] {
                    out.extend([[b, y, x], [a, x, c], [x, y, c]]);
                } else {
                    out.extend([[a, x, c], [x, b, c]])
                }
            } else {
                out.push(t)
            }
            if out.len() > budget {
                return err(format!("displacement exceeds {budget} triangles: lower levels, raise pixelSize or set maxTriangles (up to 1000000)"));
            }
        }
        if out.len() == tris.len() {
            break;
        }
        *tris = out;
    }
    Ok(())
}

pub(super) fn build(
    src: &Built,
    m: &Material,
    scene: &super::Scene,
    view: View<'_>,
) -> Result<Built> {
    use std::hash::{Hash, Hasher};
    let d = m.displacement.as_ref().unwrap();
    let field = d
        .field
        .as_ref()
        .map(|expr| local_scalar(scene, expr))
        .transpose()?;
    let images = if field.is_none() {
        Some(Heights::load(&scene.dir, m)?)
    } else {
        None
    };
    let mut v: Vec<Vertex> = src
        .vertices
        .chunks_exact(8)
        .map(|a| Vertex {
            p: [0, 1, 2].map(|i| a[i] as f64),
            n: [4, 5, 6].map(|i| a[i] as f64),
            uv: [a[3] as f64, a[7] as f64],
        })
        .collect();
    let mut tris: Vec<_> = src
        .indices
        .chunks_exact(3)
        .map(|t| [0, 1, 2].map(|i| t[i] as usize))
        .collect();
    refine(&mut v, &mut tris, &view, d)?;
    // Coincident corners keep their own UVs and shading normals. Their displaced
    // position uses the same average height and normal, including at hard edges.
    let mut sums = Vec::<(V3, f64, u32)>::new();
    let mut groups = HashMap::new();
    let mut links = Vec::with_capacity(v.len());
    for vertex in &v {
        let Vertex { p, n, uv } = *vertex;
        let value = if let Some(field) = &field {
            field.sample(p, n, uv, 0.)
        } else {
            images.as_ref().unwrap().sample(p, n, uv)?
        };
        let id = *groups
            .entry(p.map(|x| if x == 0. { 0 } else { (x as f32).to_bits() }))
            .or_insert_with(|| {
                sums.push(([0.; 3], 0., 0));
                sums.len() - 1
            });
        let acc = &mut sums[id];
        acc.0 = add(acc.0, n);
        acc.1 += value;
        acc.2 += 1;
        links.push(id);
    }
    drop(groups);
    let before = area_sums(&v, &tris);
    for (vertex, k) in v.iter_mut().zip(links) {
        let (axis, height, count) = sums[k];
        let h = d.scale * (height / count as f64 - d.midlevel.unwrap_or(0.5));
        vertex.p = add(vertex.p, normal(axis).map(|c| c * h));
        if vertex.p.iter().any(|x| !(*x as f32).is_finite()) {
            return err("displacement produced a non-finite vertex");
        }
    }
    drop(sums);
    let after = area_sums(&v, &tris);
    let indices: Vec<_> = tris.into_iter().flatten().map(|i| i as u32).collect();
    let mut vertices = Vec::with_capacity(v.len() * 8);
    let mut radii = [0f64; 3];
    for (vert, (base, raised)) in v.into_iter().zip(before.into_iter().zip(after)) {
        let n = transport(vert.n, base, raised);
        let Vertex { p, uv, .. } = vert;
        for i in 0..3 {
            radii[i] = radii[i].max(p[i].abs());
        }
        vertices.extend([p[0], p[1], p[2], uv[0], n[0], n[1], n[2], uv[1]].map(|x| x as f32));
    }
    let mut digest = std::collections::hash_map::DefaultHasher::new();
    bytemuck::cast_slice::<f32, u8>(&vertices).hash(&mut digest);
    indices.hash(&mut digest);
    Ok(Built {
        key: format!("relief:{:016x}", digest.finish()),
        vertices,
        indices,
        center: src.center,
        size: radii.map(|v| v * 2.),
    })
}
