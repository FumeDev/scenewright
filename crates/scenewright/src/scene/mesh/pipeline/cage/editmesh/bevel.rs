//! Partial edge bevels. A trihedral corner has three cases: one selected
//! edge ends in its opposite face, two share an arc, three leave a cap.
//! All incident faces share the same cut points, including across UV seams.
use super::*;

type ArcKey = (Id, Edge);
struct Cuts {
    // (original endpoint, neighboring vertex) -> point trimming that segment.
    trim: BTreeMap<Edge, (Id, f64)>,
    arcs: BTreeMap<ArcKey, Vec<Id>>,
    origin: BTreeMap<Id, Vec<Id>>,
    segments: usize,
}
impl Cuts {
    fn fresh(&mut self, p: &mut Poly, v: Id, point: V3) -> Id {
        let id = p.fresh(point, &[(v, 1.)]);
        self.origin.entry(v).or_default().push(id);
        id
    }
    fn arc(&mut self, p: &mut Poly, v: Id, a: Id, b: Id, axis: Option<V3>) -> Vec<Id> {
        let (l, r) = edge(a, b);
        let key = (v, (l, r));
        if !self.arcs.contains_key(&key) {
            // At a capped corner the two rail ends are already inset along
            // the source edge. Project their midpoint back onto its line.
            // A control point at the untrimmed tip folds the cap over the strip.
            let control = if let Some(dir) = axis {
                cap_control(p.p[v as usize], dir, p.p[l as usize], p.p[r as usize])
            } else {
                p.p[v as usize]
            };
            let mut ids = vec![l];
            for j in 1..self.segments {
                let t = j as f64 / self.segments as f64;
                let pi = add(
                    add(
                        mul(p.p[l as usize], (1. - t).powi(2)),
                        mul(p.p[r as usize], t * t),
                    ),
                    mul(control, 2. * (1. - t) * t),
                );
                ids.push(self.fresh(p, v, pi));
            }
            ids.push(r);
            self.arcs.insert(key, ids);
        }
        let mut ids = self.arcs[&key].clone();
        if a != l {
            ids.reverse()
        }
        ids
    }
}
impl Book {
    pub(super) fn bevel(
        &mut self,
        p: &mut Poly,
        idx: &Index,
        chosen: &Set<Edge>,
        name: &str,
        width: f64,
        segments: u32,
    ) -> Result<(), String> {
        if width <= 0. || !(1..=64).contains(&segments) {
            return Err("bevel requires positive width and 1–64 segments".into());
        }
        let mut selected = BTreeMap::<Id, usize>::new();
        for &(a, b) in chosen {
            if idx.edges[&(a, b)].len() != 2 {
                return Err(format!("bevel needs two faces at {}", self.id(E((a, b)))));
            }
            for id in [a, b] {
                *selected.entry(id).or_default() += 1;
            }
        }
        let mut cuts = Cuts {
            trim: BTreeMap::new(),
            arcs: BTreeMap::new(),
            origin: BTreeMap::new(),
            segments: segments as usize,
        };
        let steps = chosen.len() * segments as usize;
        budget(
            p.p.len() + steps * 6,
            p.triangles() + steps * 5,
            p.weights.len(),
        )?;
        let mut caps = BTreeMap::new();
        for (&v, &n) in &selected {
            let star = &idx.around[v as usize];
            if star.len() < 3 || star.iter().any(|h| idx.edges[&edge(v, h.b)].len() != 2) {
                return Err(format!(
                    "bevel needs a closed fan of valence ≥ 3 at {}",
                    self.id(V(v))
                ));
            }
            if n == star.len() {
                caps.insert(v, BTreeMap::new());
                continue;
            }
            if star.len() != 3 {
                return Err(format!("partial bevel at {} needs a three-edge corner. Select every incident edge here or simplify the fan",self.id(V(v))));
            }
            for h in star {
                let end = h.b;
                let e = edge(v, end);
                if chosen.contains(&e) {
                    continue;
                }
                let point = p.p[v as usize];
                let line = sub(p.p[end as usize], point);
                let mut t = 0_f64;
                for side in &idx.edges[&e] {
                    let f = &p.f[side.face];
                    let other = if side.a == v {
                        f[(side.slot + f.len() - 1) % f.len()].id
                    } else {
                        f[(side.slot + 2) % f.len()].id
                    };
                    if chosen.contains(&edge(v, other)) {
                        let axis = unit(sub(p.p[other as usize], point));
                        let altitude = length(cross(line, axis));
                        if altitude <= width {
                            return Err(format!("bevel width consumes edge {}", self.id(E(e))));
                        }
                        t = t.max(width / altitude);
                    }
                }
                if t == 0. {
                    return Err("unreachable bevel corner".into());
                }
                let id = cuts.fresh(p, v, add(point, mul(line, t)));
                cuts.trim.insert((v, end), (id, t));
            }
        }
        let mut faces = Vec::with_capacity(p.f.len() + steps);
        let mut offsets = Vec::with_capacity(p.f.len());
        for i in 0..p.f.len() {
            let old = p.f[i].clone();
            let normal = unit(p.normal(&old));
            let mut ring = Vec::new();
            let mut slots = Vec::new();
            for (k, &c) in old.iter().enumerate() {
                let v = c.id;
                slots.push(ring.len());
                if !selected.contains_key(&v) {
                    ring.push(c);
                    continue;
                }
                let a = old[(k + old.len() - 1) % old.len()];
                let b = old[(k + 1) % old.len()];
                let left = cuts.trim.get(&(v, a.id)).copied();
                let right = cuts.trim.get(&(v, b.id)).copied();
                match (left, right) {
                    (None, None) => {
                        let q = p.p[v as usize];
                        let inward = unit(cross(normal, sub(q, p.p[a.id as usize])));
                        let next = unit(cross(normal, sub(p.p[b.id as usize], q)));
                        let d = 1. + dot(inward, next);
                        if d < 1e-10 {
                            return Err("bevel encounters a folded corner".into());
                        }
                        let id = cuts.fresh(p, v, add(q, mul(add(inward, next), width / d)));
                        ring.push(Corner { id, ..c });
                    }
                    (Some((id, t)), None) => ring.push(Corner {
                        id,
                        uv: uv_mix(c.uv, a.uv, t),
                    }),
                    (None, Some((id, t))) => ring.push(Corner {
                        id,
                        uv: uv_mix(c.uv, b.uv, t),
                    }),
                    (Some((l, t)), Some((r, u))) => {
                        let x = uv_mix(c.uv, a.uv, t);
                        let y = uv_mix(c.uv, b.uv, u);
                        for (j, id) in cuts.arc(p, v, l, r, None).into_iter().enumerate() {
                            ring.push(Corner {
                                id,
                                uv: uv_mix(x, y, j as f64 / segments as f64),
                            });
                        }
                    }
                }
            }
            for k in 0..old.len() {
                let j = (k + 1) % old.len();
                let a = ring[(slots[j] + ring.len() - 1) % ring.len()].id;
                let b = ring[slots[j]].id;
                let old_edge = sub(p.p[old[j].id as usize], p.p[old[k].id as usize]);
                if dot(old_edge, sub(p.p[b as usize], p.p[a as usize])) < 1e-16 {
                    return Err(format!(
                        "bevel would reverse an edge of {}. Reduce width",
                        self.faces[i]
                    ));
                }
            }
            faces.push(ring);
            offsets.push(slots);
        }
        let mut rails = BTreeMap::new();
        for &e in chosen {
            let [a, b] = idx.edges[&e].as_slice() else {
                unreachable!()
            };
            let ends = |h: &Half| {
                let slots = &offsets[h.face];
                [
                    faces[h.face][slots[h.slot]].id,
                    faces[h.face][slots[(h.slot + 1) % slots.len()]].id,
                ]
            };
            let [l0, l1] = ends(a);
            let [r1, r0] = ends(b);
            rails.insert(e, [edge(l0, l1), edge(r0, r1)]);
            let axis = unit(sub(p.p[a.a as usize], p.p[a.b as usize]));
            let left = cuts.arc(p, a.a, l0, r0, caps.contains_key(&a.a).then_some(axis));
            let right = cuts.arc(p, a.b, l1, r1, caps.contains_key(&a.b).then_some(axis));
            for j in 0..segments as usize {
                let mut q = quad(right[j], left[j], left[j + 1], right[j + 1]);
                for c in &mut q {
                    c.uv[1] = (j as f64 + c.uv[1]) / segments as f64;
                }
                faces.push(q);
                if let Some(map) = caps.get_mut(&a.a) {
                    map.insert(left[j + 1], left[j]);
                }
                if let Some(map) = caps.get_mut(&a.b) {
                    map.insert(right[j], right[j + 1]);
                }
            }
        }
        let cap_start = faces.len();
        for (v, mut rim) in caps {
            let center = avg(rim.keys().map(|&id| p.p[id as usize]), rim.len());
            let id = cuts.fresh(p, v, add(mul(center, 0.75), mul(p.p[v as usize], 0.25)));
            let first = *rim.keys().next().unwrap();
            let mut a = first;
            while let Some(b) = rim.remove(&a) {
                faces.push(vec![
                    Corner {
                        id: a,
                        uv: [0., 0.],
                    },
                    Corner {
                        id: b,
                        uv: [1., 0.],
                    },
                    Corner { id, uv: [0.5, 1.] },
                ]);
                a = b;
            }
            if a != first || !rim.is_empty() {
                return Err("bevel failed to close corner".into());
            }
        }
        let remap = |(a, b): Edge| {
            edge(
                cuts.trim.get(&(a, b)).map_or(a, |r| r.0),
                cuts.trim.get(&(b, a)).map_or(b, |r| r.0),
            )
        };
        p.sharp = p
            .sharp
            .iter()
            .filter(|e| !chosen.contains(e))
            .copied()
            .map(remap)
            .collect();
        self.relabel(|it| match it {
            E(e) => {
                if let Some(pair) = rails.get(&e) {
                    pair.iter().copied().map(E).collect()
                } else {
                    vec![E(remap(e))]
                }
            }
            V(v) => {
                if let Some(row) = cuts.origin.get(&v) {
                    row.iter().copied().map(V).collect()
                } else {
                    vec![it]
                }
            }
            F(_) => vec![it],
        });
        p.f = faces;
        self.created(p, name, Domain::Face);
        self.save(
            &format!("{name}.rails"),
            Domain::Edge,
            rails.values().flatten().copied().map(E),
        );
        self.save(
            &format!("{name}.caps"),
            Domain::Face,
            (cap_start..p.f.len()).map(F),
        );
        Ok(())
    }
}
