//! Opaque pinhole visibility. Project bounds only to cull grid cells, then test
//! the actual surface at every surviving cell. Instances share the source BVH.
use super::{err, Resolved, Result, Rule, Scene, SceneError, V3};
use crate::{
    scene::{
        eval::{self, world_at, Aabb, Affine, Pose},
        mesh::{self, Built},
        parent_of, physics,
        settle::{add, cross, dot, len, mul, mv, sub},
        within, Object, Shape,
    },
    solid::Surface,
};
use serde::Serialize;
use std::{collections::BTreeMap, sync::Arc};

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Visibility {
    pub grid: [usize; 2],
    pub projected_rays: usize,
    pub visible_rays: usize,
    pub visible_fraction: f64,
    pub projected_pixels: f64,
    pub visible_pixels: f64,
    pub blocker_rays: BTreeMap<String, usize>,
    pub method: &'static str,
    pub diagnostics: Vec<String>,
}

struct Geometry {
    bounds: Aabb,
    surface: Option<Surface>,
}
pub(in crate::scene) struct Source {
    fixed: Option<Geometry>,
    base: Option<Arc<Built>>,
    cloth: Option<physics::ClothBake>,
}
pub(in crate::scene) type Cache = BTreeMap<String, Arc<Source>>;

impl Source {
    fn new(s: &Scene, r: &Resolved, path: &str, obj: &Object, shape: &Shape) -> Result<Self> {
        let moving = obj.deform.is_some() || obj.skin.is_some() || obj.cloth.is_some();
        if let Shape::Sphere { radius } = shape {
            if !moving {
                return Ok(Self {
                    fixed: Some(Geometry {
                        bounds: Aabb::centered([radius * 2.; 3]),
                        surface: None,
                    }),
                    base: None,
                    cloth: None,
                });
            }
        }
        let mesh = mesh::query::mesh(s, shape)?;
        let cloth = if obj.cloth.is_some() {
            let rate = s.render.fps();
            Some(physics::cloth_track(
                s,
                r,
                path,
                (s.render.duration() * rate).ceil() as usize + 1,
                rate,
            )?)
        } else {
            None
        };
        if moving {
            return Ok(Self {
                fixed: None,
                base: Some(mesh),
                cloth,
            });
        }
        let fixed = Geometry {
            bounds: Aabb::centered(mesh.size),
            surface: Some(Surface::from_mesh(&mesh.vertices, &mesh.indices)),
        };
        Ok(Self {
            fixed: Some(fixed),
            base: None,
            cloth,
        })
    }

    fn animate(&self, obj: &Object, time: f64) -> Result<Geometry> {
        let base = self.base.as_ref().unwrap();
        let indices = &base.indices[..];
        let points: Vec<V3> = if let Some(c) = &self.cloth {
            let stride = 3 * c.stats.particles;
            let f = (time * c.rate).clamp(0., (c.positions.len() / stride - 1) as f64);
            c.map
                .iter()
                .map(|i| {
                    [0, 1, 2].map(|k| {
                        let point =
                            |n: usize| c.positions[stride * n + 3 * (*i as usize) + k] as f64;
                        point(f.floor() as usize) * (1. - f.fract())
                            + point(f.ceil() as usize) * f.fract()
                    })
                })
                .collect()
        } else if let Some(skin) = &obj.skin {
            let pose = skin.sampler(time, obj.shape.as_ref().unwrap(), base.center, obj.deform.as_ref());
            base.vertices
                .chunks_exact(8)
                .enumerate()
                .map(|(i, v)| pose(i, [v[0] as f64, v[1] as f64, v[2] as f64]))
                .collect()
        } else if let (
            Some(d),
            Some(Shape::Mesh {
                positions,
                triangles,
                flat,
                ..
            }),
        ) = (&obj.deform, &obj.shape)
        {
            let pts = d.points(positions, time);
            if *flat {
                triangles
                    .iter()
                    .flatten()
                    .map(|&i| sub(pts[i as usize], base.center))
                    .collect()
            } else {
                pts.into_iter().map(|p| sub(p, base.center)).collect()
            }
        } else {
            return err("animated surface unavailable");
        };
        let bounds = points
            .iter()
            .map(|&p| Aabb { min: p, max: p })
            .reduce(|a, b| a.join(&b))
            .ok_or_else(|| SceneError("visibility: empty geometry".into()))?;
        let corners: Vec<_> = points.iter().map(|p| p.map(|v| v as f32)).collect();
        Ok(Geometry {
            bounds,
            surface: Some(Surface::from_positions(&corners, indices)),
        })
    }
}

impl Geometry {
    fn hit(&self, origin: V3, direction: V3) -> f64 {
        let scale = len(direction);
        let d = mul(direction, 1. / scale);
        if let Some(mesh) = &self.surface {
            mesh.raycast(origin.map(|x| x as f32), d.map(|x| x as f32), f32::INFINITY)
                .map_or(f64::INFINITY, |h| h.distance as f64 / scale)
        } else {
            let b = -dot(origin, d);
            let h = b * b - dot(origin, origin) + self.bounds.max[0].powi(2);
            if h < 0. {
                return f64::INFINITY;
            }
            let root = h.sqrt();
            let t = if b > root { b - root } else { b + root };
            if t > 0. {
                t / scale
            } else {
                f64::INFINITY
            }
        }
    }
}

pub(in crate::scene) struct Probe {
    grid: [usize; 2],
    objects: Vec<(String, bool, Arc<Source>)>,
    diagnostics: Vec<String>,
}

fn unit(v: V3) -> V3 {
    mul(v, 1. / len(v).max(1e-14))
}
fn rays(p: &Pose, aspect: f64, [w, h]: [usize; 2]) -> Vec<V3> {
    let f = unit(sub(p.target, p.eye));
    let a = p.azimuth.to_radians();
    let hint = if f[1].abs() > 0.999 {
        [a.sin() * f[1], 0., a.cos() * f[1]]
    } else {
        [0., 1., 0.]
    };
    let r = unit(cross(f, hint));
    let u = cross(r, f);
    let half = (p.fov.to_radians() / 2.).tan();
    (0..w * h)
        .map(|k| {
            let x = (2. * (k % w) as f64 + 1.) / w as f64 - 1.;
            let y = 1. - (2. * (k / w) as f64 + 1.) / h as f64;
            unit(add(f, add(mul(r, x * half * aspect), mul(u, y * half))))
        })
        .collect()
}

fn rect(p: &Pose, aspect: f64, b: Aabb, grid: [usize; 2]) -> ([usize; 2], [usize; 2]) {
    let mut lo = grid;
    let mut hi = [0, 0];
    let mut behind = 0;
    for i in 0..8 {
        let (x, y, z) = eval::project(
            p,
            aspect,
            [0, 1, 2].map(|j| {
                if i & (1 << j) == 0 {
                    b.min[j]
                } else {
                    b.max[j]
                }
            }),
        );
        if z <= 1e-8 {
            behind += 1;
            continue;
        }
        for (j, c) in [x, -y].into_iter().enumerate() {
            let cell = (c + 1.) * 0.5 * grid[j] as f64;
            lo[j] = lo[j].min(cell.floor() as usize);
            hi[j] = hi[j].max((cell.ceil() as usize).min(grid[j]));
        }
    }
    if (1..8).contains(&behind) {
        ([0, 0], grid)
    } else {
        (lo, hi)
    }
}

impl Probe {
    pub(in crate::scene) fn new(
        s: &Scene,
        r: &Resolved,
        rule: &Rule,
        frames: usize,
        cache: &mut Cache,
    ) -> Result<Self> {
        let grid = rule.grid.unwrap_or([96, 54]);
        let count = grid[0].saturating_mul(grid[1]);
        if count == 0 || count > 2_097_152 || count.saturating_mul(frames) > 128_000_000 {
            return err("visibility grid requires positive dimensions, up to 2,097,152 rays per sample and 128 million per rule");
        }
        for name in rule.blockers.iter().flatten() {
            s.object(name)?;
            if within(name, &rule.path) {
                return err(format!("{name}: blocker belongs to the measured subject"));
            }
        }
        let mut objects = vec![];
        let mut diagnostics = vec![];
        for (path, obj) in &s.objects {
            let Some(shape) = &obj.shape else { continue };
            let subject = within(path, &rule.path);
            if !subject
                && rule
                    .blockers
                    .as_ref()
                    .is_some_and(|list| !list.iter().any(|p| within(path, p)))
            {
                continue;
            }
            if obj
                .cloth
                .as_ref()
                .is_some_and(|c| c.subdivision.unwrap_or(0) > 0)
            {
                diagnostics.push(format!(
                    "{path}: simulated cloth control mesh before smoothing"
                ));
            }
            if !cache.contains_key(path) {
                cache.insert(
                    path.clone(),
                    Arc::new(
                        Source::new(s, r, path, obj, shape)
                            .map_err(|e| SceneError(format!("{path}: visibility surface: {e}")))?,
                    ),
                );
            }
            objects.push((path.clone(), subject, cache[path].clone()));
        }
        if !objects.iter().any(|o| o.1) {
            return err(format!(
                "{}: visibility requires drawable geometry",
                rule.path
            ));
        }
        objects.sort_by_key(|o| !o.1);
        Ok(Self {
            grid,
            objects,
            diagnostics,
        })
    }
    pub(in crate::scene) fn measure(&self, s: &Scene, r: &Resolved, p: &Pose, t: f64) -> Result<Visibility> {
        self.trace(s, r, p, t, None)
    }
    /// Optionally retain a row-major mask of visible subject cells for photometric evaluation.
    pub(in crate::scene) fn trace(
        &self, s: &Scene, r: &Resolved, p: &Pose, t: f64, mut mask: Option<&mut Vec<bool>>,
    ) -> Result<Visibility> {
        let [w, h] = self.grid;
        let [width, height] = s.render.size();
        let aspect = width as f64 / height as f64;
        let dirs = rays(p, aspect, self.grid);
        let mut hits = vec![(f64::INFINITY, None); dirs.len()];
        for (id, (path, subject, source)) in self.objects.iter().enumerate() {
            let obj = &s.objects[path];
            if std::iter::successors(Some(path.as_str()), |x| parent_of(x)).any(|x| {
                s.objects[x]
                    .visible
                    .as_ref()
                    .is_some_and(|v| v.scalar(t) < 0.5)
            }) {
                continue;
            }
            let current;
            let geom = match &source.fixed {
                Some(g) => g,
                None => {
                    current = source.animate(obj, t)?;
                    &current
                }
            };
            let world = world_at(s, r, path, t);
            let mut draw = |matrix: Affine| {
                let ([x0, y0], [x1, y1]) =
                    rect(p, aspect, geom.bounds.transformed(&matrix), self.grid);
                if x0 >= x1 || y0 >= y1 {
                    return;
                }
                let Some(inv) = matrix.inverse() else { return };
                let origin = inv.apply(p.eye);
                for y in y0..y1 {
                    for x in x0..x1 {
                        let k = y * w + x;
                        let (old, _) = hits[k];
                        if !subject && !old.is_finite() {
                            continue;
                        }
                        let d = geom.hit(origin, mv(&inv.m, dirs[k]));
                        if d < old {
                            hits[k] = (d, (!subject).then_some(id));
                        }
                    }
                }
            };
            if let Some(rows) = &obj.rows {
                for row in rows.iter() {
                    draw(world.then(&Affine::trs(row.pos, [0., row.yaw, 0.], [row.scale; 3])));
                }
            } else {
                draw(world);
            }
        }
        let mut projected = 0;
        let mut visible = 0;
        let mut blocker_rays = BTreeMap::new();
        for (depth, barrier) in hits {
            if let Some(m) = &mut mask {
                m.push(depth.is_finite() && barrier.is_none());
            }
            if !depth.is_finite() {
                continue;
            }
            projected += 1;
            if let Some(i) = barrier {
                *blocker_rays.entry(self.objects[i].0.clone()).or_default() += 1;
            } else {
                visible += 1;
            }
        }
        let area = width as f64 * height as f64 / (w * h) as f64;
        let mut diagnostics = self.diagnostics.clone();
        if projected == 0 {
            diagnostics.push("No projected samples. Check framing and visibility or increase the grid for a small subject.".into());
        }
        let method = "Estimated from pinhole cell centers. Opaque object geometry, no materials, lens effects or implicit ground.";
        Ok(Visibility {
            grid: self.grid,
            projected_rays: projected,
            visible_rays: visible,
            visible_fraction: visible as f64 / projected.max(1) as f64,
            projected_pixels: projected as f64 * area,
            visible_pixels: visible as f64 * area,
            blocker_rays,
            method,
            diagnostics,
        })
    }
}
