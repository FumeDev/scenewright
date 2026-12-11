//! Operations that change connectivity. Work on indexed, consistently wound meshes.
use super::*;
use std::collections::BTreeSet;

fn lerp(a: V3, b: V3, t: f64) -> V3 {
    add(a, mul(sub(b, a), t))
}
fn average<T: IntoIterator<Item = V3>>(v: T) -> V3 {
    let mut count = 0;
    let sum = v.into_iter().fold([0.; 3], |sum, p| {
        count += 1;
        add(sum, p)
    });
    mul(sum, 1. / count as f64)
}
impl Data {
    fn new_vertex(&mut self, a: u32, b: u32, t: f64) -> u32 {
        let id = self.points.len() as u32;
        self.points.push(lerp(self.points[a as usize], self.points[b as usize], t));
        for w in self.weights.values_mut() {
            w.push(w[a as usize] * (1. - t) + w[b as usize] * t);
        }
        id
    }
    fn next_group(&self) -> usize {
        self.groups.iter().max().copied().unwrap_or(0) + 1
    }
    fn edge_cos(&self, a: u32, b: u32, c: u32, d: u32) -> f64 {
        dot(unit(self.surface([a, b, c])), unit(self.surface([b, a, d]))).clamp(-1., 1.)
    }
    pub(super) fn select_edges(&mut self, name: &str, boundary: bool, min_angle: Option<f64>) -> Result<(), String> {
        if !boundary && min_angle.is_none() {
            return Err("selectEdges needs boundary:true or minAngle".into());
        }
        if min_angle.is_some_and(|v| !(0.0..=180.0).contains(&v)) {
            return Err("minAngle is degrees from 0 to 180".into());
        }
        let mut weights = vec![0.; self.points.len()];
        for ((a, b), adj) in self.edges() {
            let chosen = match &adj[..] {
                [_] => boundary,
                &[c, d] => min_angle.is_some_and(|v| self.edge_cos(a, b, c, d) <= v.to_radians().cos() + 1e-12),
                _ => return Err("selectEdges requires manifold edges".into()),
            };
            if chosen {
                weights[a as usize] = 1.;
                weights[b as usize] = 1.
            }
        }
        self.weights.insert(name.to_owned(), weights);
        Ok(())
    }
    /// Translate each selected face as one region, adding a sidewall only at its border.
    pub(super) fn extrude(&mut self, field: &serde_json::Value, by: V3, cap: bool) -> Result<(), String> {
        if length(by) < 1e-10 {
            return Err("extrude requires a nonzero by vector".into());
        }
        let f = crate::scene::field::Program::scalar(field).map_err(|e| e.to_string())?;
        let mut chosen = Vec::new();
        let mut border = BTreeMap::new();
        let mut used = BTreeMap::new();
        for (i, &tri) in self.triangles.iter().enumerate() {
            let center = average(tri.map(|v| self.points[v as usize]));
            let uv = [0, 1].map(|j| self.uv[i].iter().map(|v| v[j]).sum::<f64>() / 3.);
            let normal = unit(self.surface(tri));
            let value = f.sample(center, normal, uv, 0.);
            if !value.is_finite() {
                return Err(format!("nonfinite field at face {i}"));
            }
            let include = value >= 0.5;
            if include {
                chosen.push(i);
                if cap && dot(normal, by) <= 0. {
                    return Err("a capped extrusion must go out along the surface normal".into());
                }
            }
            for k in 0..3 {
                let (a, b) = (tri[k], tri[(k + 1) % 3]);
                let key = edge(a, b);
                if used.insert((a, b), include).is_some() {
                    return Err("extrude requires manifold edges with consistent winding".into());
                }
                if include && border.remove(&key).is_none() {
                    border.insert(key, (a, b));
                }
            }
        }
        if chosen.is_empty() || border.is_empty() {
            return Err("extrude needs a selected region with a border".into());
        }
        if cap && border.values().any(|&(a, b)| used.contains_key(&(b, a))) {
            return Err("only cap a whole open surface, not a patch on an object".into());
        }
        if self.triangles.len() + 2 * border.len() + if cap { chosen.len() } else { 0 } > LIMIT {
            return Err("extrusion exceeds triangle budget".into());
        }
        let mut remap = BTreeMap::new();
        for i in chosen {
            let [a, b, c] = self.triangles[i];
            if cap {
                let [u, v, w] = self.uv[i];
                self.face([a, c, b], [u, w, v], self.groups[i]);
            }
            self.triangles[i] = [a, b, c].map(|k| {
                *remap.entry(k).or_insert_with(|| {
                    let id = self.new_vertex(k, k, 0.);
                    self.points[id as usize] = add(self.points[id as usize], by);
                    id
                })
            });
        }
        let first = self.next_group();
        for (j, (_, (a, b))) in border.into_iter().enumerate() {
            let (c, d) = (remap[&a], remap[&b]);
            self.face([a, b, d], [[0., 0.], [1., 0.], [1., 1.]], first + j);
            self.face([a, d, c], [[0., 0.], [1., 1.], [0., 1.]], first + j);
        }
        Ok(())
    }
    /// Cut convex edges by intersecting the mesh with an inward-offset bisector half-space.
    /// Vertex intersections are shared, corner UVs remain independent.
    pub(super) fn bevel(&mut self, width: f64, min_angle: f64, selection: Option<&str>) -> Result<(), String> {
        if width <= 0. || !(0.01..=180.).contains(&min_angle) {
            return Err("bevel needs a positive width and minAngle 0.01–180".into());
        }
        let mask = self.mask(selection)?;
        let mut normals = BTreeMap::new();
        for &t in &self.triangles {
            let n = unit(self.surface(t));
            for k in 0..3 {
                let e = (t[k], t[(k + 1) % 3]);
                if normals.insert(e, n).is_some() {
                    return Err("bevel needs consistently wound triangles".into());
                }
            }
        }
        let mut cuts = Vec::new();
        for (&(a, b), &n) in &normals {
            let Some(&m) = normals.get(&(b, a)) else {
                return Err("bevel requires a closed convex mesh".into());
            };
            if a > b || mask[a as usize] < 0.5 || mask[b as usize] < 0.5 || dot(n, m) > min_angle.to_radians().cos() + 1e-12 {
                continue;
            }
            if length(add(n, m)) < 1e-8 {
                return Err("edge has opposing normals".into());
            }
            let bisector = unit(add(n, m));
            let plane = dot(bisector, self.points[a as usize]);
            if self
                .triangles
                .iter()
                .flatten()
                .any(|i| dot(bisector, self.points[*i as usize]) > plane + 1e-7)
            {
                return Err("bevel supports convex meshes only".into());
            }
            let distance = plane - width * ((1. - dot(n, m)) * 0.5).sqrt();
            if cuts.len() >= 256 {
                return Err("more than 256 bevel cuts, increase minAngle".into());
            }
            cuts.push((bisector, distance));
        }
        if cuts.is_empty() {
            return Err("no edges met the bevel selection".into());
        }
        for (n, d) in cuts {
            self.clip(n, d)?;
        }
        Ok(())
    }

    fn clip(&mut self, n: V3, d: f64) -> Result<(), String> {
        let mut next = Self::default();
        let mut cache = HashMap::new();
        let mut rim = BTreeSet::new();
        let distances: Vec<_> = self.points.iter().map(|p| dot(n, *p) - d).collect();
        for i in 0..self.triangles.len() {
            let t = self.triangles[i];
            let uv = self.uv[i];
            let mut ring = Vec::with_capacity(4);
            for k in 0..3 {
                let j = (k + 1) % 3;
                let (a, b) = (t[k], t[j]);
                let (x, y) = (distances[a as usize], distances[b as usize]);
                if x <= 1e-10 {
                    ring.push((a, uv[k]))
                }
                if (x > 1e-10 && y < -1e-10) || (x < -1e-10 && y > 1e-10) {
                    let r = x / (x - y);
                    let id = *cache.entry(edge(a, b)).or_insert_with(|| self.new_vertex(a, b, r));
                    ring.push((id, [0, 1].map(|l| uv[k][l] * (1. - r) + uv[j][l] * r)));
                }
            }
            if ring.len() < 3 {
                continue;
            }
            for &(id, _) in &ring {
                if id as usize >= distances.len() || distances[id as usize].abs() <= 1e-10 {
                    rim.insert(id);
                }
            }
            for j in 1..ring.len() - 1 {
                let tri = [ring[0], ring[j], ring[j + 1]];
                next.face(tri.map(|v| v.0), tri.map(|v| v.1), self.groups[i]);
            }
        }
        if next.triangles.is_empty() {
            return Err("bevel width removed the whole mesh".into());
        }
        if !cache.is_empty() {
            if rim.len() < 3 {
                return Err("bevel is degenerate, change width".into());
            }
            let mut rim: Vec<u32> = rim.into_iter().collect();
            let center = average(rim.iter().map(|i| self.points[*i as usize]));
            let base = self.points.len() as u32;
            self.points.push(center);
            for w in self.weights.values_mut() {
                w.push(rim.iter().map(|i| w[*i as usize]).sum::<f64>() / rim.len() as f64);
            }
            let u = unit(sub(self.points[rim[0] as usize], center));
            let v = cross(n, u);
            let map = |id: u32| {
                let p = sub(self.points[id as usize], center);
                [dot(p, u), dot(p, v)]
            };
            let angle = |id: u32| {
                let [x, y] = map(id);
                y.atan2(x)
            };
            rim.sort_by(|a, b| angle(*a).total_cmp(&angle(*b)));
            let group = self.next_group();
            for i in 0..rim.len() {
                let a = rim[i];
                let b = rim[(i + 1) % rim.len()];
                next.face([base, a, b], [[0.; 2], map(a), map(b)], group)
            }
        }
        if next.triangles.len() > LIMIT {
            return Err("bevel exceeds triangle budget".into());
        }
        self.groups = next.groups;
        self.triangles = next.triangles;
        self.uv = next.uv;
        Ok(())
    }
}
