//! One-way contact against scene shapes and the Y=0 ground. The rigid
//! solver and deformable solver use the same local signed distance fields.
use super::*;

struct Collider {
    path: String,
    field: Field,
    bounds: Aabb,
    size: V3,
    back: Affine,
    previous: Affine,
    world: Affine,
    scale: f64,
}
pub(super) struct Contacts {
    objects: Vec<Collider>,
    ground: bool,
    thickness: f64,
    friction: f64,
    pairs: Vec<(usize, usize)>,
}

impl Contacts {
    pub(super) fn make(scene: &Scene, resolved: &Resolved, c: &Cloth) -> Result<Self> {
        let mut cache = std::collections::HashMap::new();
        let mut objects = vec![];
        for (path, o) in &scene.objects {
            let Some(shape) = &o.shape else {
                continue;
            };
            if o.cloth.is_some()
                || o.deform.is_some()
                || o.skin.is_some()
                || o.instances.is_some()
                || c.colliders.as_ref().is_some_and(|list| !list.iter().any(|root| within(path, root)))
            {
                continue;
            }
            if scene.objects.iter().any(|(name, ancestor)| {
                within(path, name)
                    && (ancestor.physics.as_ref().and_then(|p| p.body.as_deref()) == Some("none")
                        || ancestor.visible.as_ref().is_some_and(|s| !s.is_animated() && s.scalar(0.) <= 0.))
            }) {
                continue;
            }
            let Some(size) = resolved.nodes[path].shape_size else { continue };
            let (field, _) = describe(scene, path, shape, size, &mut cache)?;
            let world = resolved.nodes[path].world;
            let bounds = Aabb::centered(size).transformed(&world);
            objects.push(Collider {
                path: path.clone(),
                field,
                bounds,
                size,
                back: Affine::IDENTITY,
                previous: world,
                world,
                scale: 1.,
            });
        }
        Ok(Self {
            objects,
            ground: scene.world.ground.as_ref().and_then(|g| g.as_bool()) != Some(false),
            thickness: c.thickness.unwrap_or(0.005),
            friction: c.friction.unwrap_or(0.35),
            pairs: vec![],
        })
    }

    pub(super) fn prepare(&mut self, scene: &Scene, resolved: &Resolved, t: f64) -> Result<()> {
        for o in &mut self.objects {
            o.previous = o.world;
            o.world = world_at(scene, resolved, &o.path, t);
            o.back = o
                .world
                .inverse()
                .ok_or_else(|| SceneError(format!("cloth collider {} has a zero scale at {t} s", o.path)))?;
            o.scale = transpose(&o.world.m).map(len).into_iter().fold(f64::INFINITY, f64::min);
            o.bounds = Aabb::centered(o.size).transformed(&o.world);
        }
        Ok(())
    }

    /// Stable particle pairs from neighboring spatial hash buckets. Exclude
    /// stitched edges, which may be shorter than twice the contact radius.
    pub(super) fn prepare_self(&mut self, x: &[V3], top: &Topology) -> Result<()> {
        self.pairs.clear();
        let radius = 2. * self.thickness;
        let mut grid = std::collections::HashMap::<[i32; 3], Vec<usize>>::new();
        for (i, &point) in x.iter().enumerate() {
            let key = point.map(|v| (v / radius).floor().clamp(-1e9, 1e9) as i32);
            for a in -1..=1 {
                for b in -1..=1 {
                    for c in -1..=1 {
                        if let Some(bucket) = grid.get(&[key[0] + a, key[1] + b, key[2] + c]) {
                            for &j in bucket {
                                if len(sub(point, x[j])) < radius && !top.adjacent.contains(&(j, i)) {
                                    self.pairs.push((j, i));
                                }
                            }
                        }
                    }
                }
            }
            if self.pairs.len() > x.len() * 64 {
                return err("cloth: too many self contacts. Reduce thickness or untangle the initial surface");
            }
            grid.entry(key).or_default().push(i);
        }
        Ok(())
    }

    pub(super) fn project(&self, prev: &[V3], x: &mut [V3], w: &[f64], stats: &mut ClothFact) {
        for &(i, j) in &self.pairs {
            let d = sub(x[i], x[j]);
            let distance = len(d);
            let overlap = 2. * self.thickness - distance;
            let mass = w[i] + w[j];
            if overlap <= 0. || mass == 0. {
                continue;
            }
            let dir = if distance < 1e-12 { ID[1] } else { mul(d, 1. / distance) };
            x[i] = add(x[i], mul(dir, overlap * w[i] / mass));
            x[j] = sub(x[j], mul(dir, overlap * w[j] / mass));
            stats.self_corrections += 1;
        }
        let push = |p: V3, origin: V3, n: V3, depth: f64| {
            let slip = sub(p, origin);
            let tangent = sub(slip, mul(n, dot(slip, n)));
            sub(add(p, mul(n, depth)), mul(tangent, (self.friction * depth / len(tangent).max(1e-12)).min(1.)))
        };
        for i in 0..x.len() {
            if w[i] == 0. {
                continue;
            }
            let p = &mut x[i];
            if self.ground && p[1] < self.thickness {
                *p = push(*p, prev[i], ID[1], self.thickness - p[1]);
                stats.contact_corrections += 1;
            }
            for o in &self.objects {
                if (0..3).any(|k| p[k] < o.bounds.min[k] - self.thickness || p[k] > o.bounds.max[k] + self.thickness) {
                    continue;
                }
                let q = o.back.apply(*p);
                let depth = self.thickness - o.field.at(q) * o.scale;
                if depth <= 0. {
                    continue;
                }
                let eps = (self.thickness * 0.01 / o.scale).max(1e-7);
                let slope = ID.map(|d| o.field.at(add(q, mul(d, eps))) - o.field.at(sub(q, mul(d, eps))));
                let normal = mv(&transpose(&o.back.m), slope);
                let size = len(normal);
                let n = if size > 1e-14 { mul(normal, 1. / size) } else { ID[1] };
                let origin = add(prev[i], sub(*p, o.previous.apply(q)));
                *p = push(*p, origin, n, depth);
                stats.contact_corrections += 1;
            }
        }
    }
}
