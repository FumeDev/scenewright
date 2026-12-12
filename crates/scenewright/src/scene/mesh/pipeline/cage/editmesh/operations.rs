use super::*;

impl Book {
    pub(super) fn apply(&mut self, p: &mut Poly, idx: &Index, step: Step) -> Result<bool, String> {
        match step {
            Step::Select {
                name,
                domain,
                filter,
                expect,
            } => {
                self.name(&name)?;
                let items = self.select(p, idx, domain, filter)?;
                items.require(expect.as_ref(), &name)?;
                self.sets.insert(name, items);
                return Ok(false);
            }
            Step::Check {
                from,
                expect,
                closed,
                min_length,
                min_area,
            } => {
                self.check(
                    p,
                    idx,
                    from.as_deref(),
                    expect.as_ref(),
                    closed,
                    min_length,
                    min_area,
                )?;
                return Ok(false);
            }
            Step::Extrude {
                from,
                name,
                by,
                distance,
            } => {
                self.name(&name)?;
                let selected = self.need(&from, Some(Domain::Face))?.faces();
                let by = match (by, distance) {
                    (Some(v), None) => v,
                    (None, Some(d)) => {
                        let normal = unit(p.normal(&p.f[*selected.first().unwrap()]));
                        if selected
                            .iter()
                            .any(|i| dot(normal, unit(p.normal(&p.f[*i]))) < 1. - 1e-7)
                        {
                            return Err("extruding by distance needs parallel faces facing the same way. Use by:[x,y,z] for a direction".into());
                        }
                        mul(normal, d)
                    }
                    _ => return Err("extrude needs by:[x,y,z] or a signed distance".into()),
                };
                p.extrude_region(idx, &selected, by)?;
                self.caps(p, &name, &selected)?;
            }
            Step::Inset {
                from,
                name,
                width,
                depth,
            } => {
                self.name(&name)?;
                let selected = self.need(&from, Some(Domain::Face))?.faces();
                p.inset(&selected.iter().copied().collect::<Vec<_>>(), width, depth)?;
                self.caps(p, &name, &selected)?;
            }
            Step::Delete { from } => {
                let remove = self.need(&from, Some(Domain::Face))?.faces();
                self.remove_faces(p, &remove, &BTreeMap::new())?;
            }
            Step::Transform {
                from,
                by,
                rotation,
                scale,
                pivot,
            } => {
                let verts = self.need(&from, None)?.vertices(p);
                if scale.iter().any(|s| *s < 1e-10) {
                    return Err("transform scale must be positive".into());
                }
                let center = pivot
                    .unwrap_or_else(|| avg(verts.iter().map(|&v| p.p[v as usize]), verts.len()));
                let transform = crate::scene::eval::Affine::trs(add(center, by), rotation, scale);
                for v in verts {
                    let pt = &mut p.p[v as usize];
                    *pt = transform.apply(sub(*pt, center));
                }
            }
            Step::Crease { from, clear } => {
                let edges = self.need(&from, Some(Domain::Edge))?.edges();
                if clear {
                    p.sharp.retain(|e| !edges.contains(e))
                } else {
                    p.sharp.extend(edges)
                }
                return Ok(false);
            }
            Step::Mask { from, name } => {
                if p.weights.contains_key(&name) || name.is_empty() {
                    return Err(format!("mask needs a new point weight name, got {name:?}"));
                }
                let mut weights = vec![0.; p.p.len()];
                for v in self.need(&from, None)?.vertices(p) {
                    weights[v as usize] = 1.;
                }
                p.weights.insert(name, weights);
            }
            Step::Split { from, name, at } => {
                self.name(&name)?;
                let selected = self.need(&from, Some(Domain::Edge))?.edges();
                let mids = p.split_edges(&selected, at)?;
                self.inherit_split(&mids);
                self.created(p, &name, Domain::Vertex);
            }
            Step::LoopCut {
                from,
                name,
                at,
                direction,
            } => {
                self.name(&name)?;
                let selected = self.need(&from, Some(Domain::Edge))?.edges();
                if selected.len() != 1 {
                    return Err(
                        "loopCut needs exactly one starting edge. Use nearest to choose one".into(),
                    );
                }
                let &(mut a, mut b) = selected.first().unwrap();
                if let Some(d) = direction {
                    let alignment = dot(d, sub(p.p[b as usize], p.p[a as usize]));
                    if alignment.abs() < 1e-12 {
                        return Err(
                            "loopCut direction must have a component along its first edge".into(),
                        );
                    }
                    if alignment < 0. {
                        std::mem::swap(&mut a, &mut b)
                    }
                }
                let start = p.f.len();
                let (mids, parents) = p.cut(idx, [a, b], at)?;
                self.inherit_split(&mids);
                let mut cuts = Vec::with_capacity(parents.len());
                let mut children = BTreeMap::new();
                for (k, &parent) in parents.iter().enumerate() {
                    let f = &p.f[start + k];
                    cuts.push(E(edge(f[0].id, f[3].id)));
                    children.insert(parent, start + k);
                }
                for s in self.sets.values_mut().filter(|s| s.domain == Domain::Face) {
                    for (&a, &b) in &children {
                        if s.items.contains(&F(a)) {
                            s.items.insert(F(b));
                        }
                    }
                }
                self.created(p, &name, Domain::Edge);
                self.save(&name, Domain::Edge, cuts);
            }
            Step::Bevel {
                from,
                name,
                width,
                segments,
            } => {
                self.name(&name)?;
                let selected = self.need(&from, Some(Domain::Edge))?.edges();
                self.bevel(p, idx, &selected, &name, width, segments)?;
            }
            Step::Weld {
                from,
                tolerance,
                expect,
            } => {
                let selected = self.need(&from, Some(Domain::Vertex))?.vertices(p);
                let ids = p.weld(&selected, tolerance)?;
                Selection::new(Domain::Vertex, ids.keys().copied().map(V))
                    .require(expect.as_ref(), "welded away")?;
                let new = |v| ids.get(&v).copied().unwrap_or(v);
                self.relabel(|i| match i {
                    V(v) => vec![V(new(v))],
                    E((a, b)) => vec![E(edge(new(a), new(b)))],
                    _ => vec![i],
                });
            }
            Step::Dissolve { from } => {
                let seams = self.need(&from, Some(Domain::Edge))?.edges();
                self.dissolve(p, idx, &seams)?;
            }
            Step::Bridge {
                from,
                to,
                name,
                steps,
                twist,
            } => {
                self.name(&name)?;
                let mut left = self.boundary(idx, &from)?;
                left.reverse();
                let mut right = self.boundary(idx, &to)?;
                let n = left.len();
                if n != right.len() {
                    return Err("bridge needs loops of equal length".into());
                }
                // Start at the closest correspondence, then apply an explicit twist.
                let ref_point = p.p[left[0] as usize];
                let offset = (0..n)
                    .min_by(|&a, &b| {
                        let d = |i: usize| length(sub(p.p[right[i] as usize], ref_point));
                        d(a).total_cmp(&d(b))
                    })
                    .unwrap();
                right.rotate_left((offset + twist.rem_euclid(n as i32) as usize) % n);
                p.bridge(idx, &left, &right, steps)?;
                self.created(p, &name, Domain::Face);
            }
            Step::Fill { from, name } => {
                self.name(&name)?;
                let ring = self.boundary(idx, &from)?;
                if ring.len() > 512 {
                    return Err("fill supports loops with at most 512 corners".into());
                }
                let f = ring
                    .iter()
                    .rev()
                    .enumerate()
                    .map(|(i, &id)| {
                        let a = TAU * i as f64 / ring.len() as f64;
                        Corner {
                            id,
                            uv: [0.5 + 0.5 * a.cos(), 0.5 + 0.5 * a.sin()],
                        }
                    })
                    .collect();
                p.f.push(f);
                self.created(p, &name, Domain::Face);
            }
        }
        Ok(true)
    }

    fn boundary(&self, idx: &Index, name: &str) -> Result<Vec<Id>, String> {
        let edges = self.need(name, Some(Domain::Edge))?.edges();
        let mut next = BTreeMap::new();
        for e in edges {
            let [h] = idx.edges[&e].as_slice() else {
                return Err(format!("{name} contains a non-boundary edge"));
            };
            next.insert(h.a, h.b);
        }
        let first = *next.keys().next().unwrap();
        let mut a = first;
        let mut ring = Vec::new();
        while let Some(b) = next.remove(&a) {
            ring.push(a);
            a = b;
        }
        if a != first || !next.is_empty() || ring.len() < 3 {
            return Err(format!(
                "{name} must contain exactly one closed boundary loop"
            ));
        }
        Ok(ring)
    }
    // A cap retains its identity. The new wall and cap rim are available by name.
    fn caps(&mut self, p: &Poly, name: &str, selected: &Set<usize>) -> Result<(), String> {
        let next = Index::build(p)?;
        self.created(p, name, Domain::Face);
        self.save(
            &format!("{name}.cap"),
            Domain::Face,
            selected.iter().copied().map(F),
        );
        self.save(
            &format!("{name}.rim"),
            Domain::Edge,
            query::rim(&next, selected).into_iter().map(E),
        );
        Ok(())
    }
    fn inherit_split(&mut self, mids: &BTreeMap<Edge, Id>) {
        self.relabel(|i| {
            if let E(e) = i {
                if let Some(&v) = mids.get(&e) {
                    return vec![E(edge(e.0, v)), E(edge(e.1, v))];
                }
                vec![i]
            } else {
                vec![i]
            }
        })
    }
    fn remove_faces(
        &mut self,
        p: &mut Poly,
        remove: &Set<usize>,
        replace: &BTreeMap<usize, usize>,
    ) -> Result<(), String> {
        if remove.len() >= p.f.len() {
            return Err("deletion would remove every polygon".into());
        }
        let mut map = BTreeMap::new();
        let mut faces = Vec::new();
        let mut ids = Vec::new();
        for (i, (face, label)) in std::mem::take(&mut p.f)
            .into_iter()
            .zip(std::mem::take(&mut self.faces))
            .enumerate()
        {
            if !remove.contains(&i) {
                map.insert(i, faces.len());
                faces.push(face);
                ids.push(label);
            }
        }
        self.faces = ids;
        p.f = faces;
        p.retain_sharp();
        self.relabel(|i| {
            if let F(fi) = i {
                let key = replace.get(&fi).unwrap_or(&fi);
                map.get(key).copied().map(F).into_iter().collect()
            } else {
                vec![i]
            }
        });
        Ok(())
    }
    fn dissolve(&mut self, p: &mut Poly, idx: &Index, seams: &Set<Edge>) -> Result<(), String> {
        let mut replace = BTreeMap::new();
        let mut seen = Set::new();
        for &e in seams {
            let [a, b] = idx.edges[&e].as_slice() else {
                return Err("dissolve needs two faces per edge".into());
            };
            if !seen.insert(a.face) || !seen.insert(b.face) {
                return Err(
                    "dissolve needs disjoint face pairs. Split this into multiple steps".into(),
                );
            }
            if p.sharp.contains(&e) {
                return Err("clear the crease before dissolving it".into());
            }
            let (l, r) = (&p.f[a.face], &p.f[b.face]);
            if dot(unit(p.normal(l)), unit(p.normal(r))) < 1. - 1e-6 {
                return Err("dissolve needs a coplanar pair".into());
            }
            let mut f = Vec::with_capacity(l.len() + r.len() - 2);
            for j in 1..=l.len() {
                f.push(l[(a.slot + j) % l.len()]);
            }
            for j in 2..r.len() {
                f.push(r[(b.slot + j) % r.len()]);
            }
            p.f[a.face] = f;
            replace.insert(b.face, a.face);
        }
        self.remove_faces(p, &replace.keys().copied().collect(), &replace)
    }
}

impl Poly {
    fn retain_sharp(&mut self) {
        if self.sharp.is_empty() {
            return;
        }
        let mut sharp = Set::new();
        for f in &self.f {
            for (i, c) in f.iter().enumerate() {
                let e = edge(c.id, f[(i + 1) % f.len()].id);
                if self.sharp.contains(&e) {
                    sharp.insert(e);
                }
            }
        }
        self.sharp = sharp;
    }
    fn split_edges(&mut self, chosen: &Set<Edge>, t: f64) -> Result<BTreeMap<Edge, Id>, String> {
        if !(0. < t && t < 1.) {
            return Err("split needs 0 < at < 1".into());
        }
        budget(
            self.p.len() + chosen.len(),
            self.triangles() + 2 * chosen.len(),
            self.weights.len(),
        )?;
        let mut mids = BTreeMap::new();
        for &(a, b) in chosen {
            let p = add(mul(self.p[a as usize], 1. - t), mul(self.p[b as usize], t));
            let id = self.fresh(p, &[(a, 1. - t), (b, t)]);
            if self.sharp.remove(&(a, b)) {
                self.sharp.extend([edge(a, id), edge(b, id)])
            }
            mids.insert((a, b), id);
        }
        for f in &mut self.f {
            let old = std::mem::take(f);
            for (i, &a) in old.iter().enumerate() {
                let b = old[(i + 1) % old.len()];
                f.push(a);
                if let Some(&id) = mids.get(&edge(a.id, b.id)) {
                    f.push(Corner {
                        id,
                        uv: uv_mix(a.uv, b.uv, if a.id < b.id { t } else { 1. - t }),
                    })
                }
            }
        }
        Ok(mids)
    }
    fn extrude_region(&mut self, idx: &Index, selected: &Set<usize>, by: V3) -> Result<(), String> {
        let boundary = query::rim(idx, selected);
        if length(by) < 1e-10 || boundary.is_empty() {
            return Err("extrude needs a nonzero displacement and a region with an open rim".into());
        }
        let vs: Set<_> = selected
            .iter()
            .flat_map(|&i| self.f[i].iter().map(|c| c.id))
            .collect();
        budget(
            self.p.len() + vs.len(),
            self.triangles() + 2 * boundary.len(),
            self.weights.len(),
        )?;
        let mut top = BTreeMap::new();
        for v in vs {
            let point = add(self.p[v as usize], by);
            let id = self.fresh(point, &[(v, 1.)]);
            top.insert(v, id);
        }
        for &i in selected {
            for c in &mut self.f[i] {
                c.id = top[&c.id];
            }
        }
        for e in boundary {
            let h = idx.edges[&e]
                .iter()
                .find(|h| selected.contains(&h.face))
                .unwrap();
            self.f.push(quad(h.a, h.b, top[&h.b], top[&h.a]));
        }
        for (a, b) in self.sharp.clone() {
            if idx.edges[&(a, b)]
                .iter()
                .any(|h| selected.contains(&h.face))
            {
                self.sharp.insert(edge(top[&a], top[&b]));
            }
        }
        self.retain_sharp();
        Ok(())
    }
    fn weld(&mut self, selected: &Set<Id>, tol: f64) -> Result<BTreeMap<Id, Id>, String> {
        if tol < 0. {
            return Err("weld tolerance must be nonnegative".into());
        }
        let mut points = selected.iter().copied().collect::<Vec<_>>();
        points.sort_by(|a, b| self.p[*a as usize][0].total_cmp(&self.p[*b as usize][0]));
        let mut map = BTreeMap::new();
        let mut reads = 0usize;
        for (i, &a) in points.iter().enumerate() {
            if map.contains_key(&a) {
                continue;
            }
            let p = self.p[a as usize];
            let mut group = vec![a];
            for &b in &points[i + 1..] {
                let q = self.p[b as usize];
                if q[0] - p[0] > tol {
                    break;
                }
                reads += 1;
                if reads > 8_000_000 {
                    return Err(
                        "weld exceeds eight million candidate pairs. Narrow the selection".into(),
                    );
                }
                if !map.contains_key(&b) && length(sub(p, q)) <= tol {
                    group.push(b);
                    map.insert(b, a);
                }
            }
            if group.len() > 1 {
                self.p[a as usize] = avg(group.iter().map(|&i| self.p[i as usize]), group.len());
                for w in self.weights.values_mut() {
                    w[a as usize] =
                        group.iter().map(|&i| w[i as usize]).sum::<f64>() / group.len() as f64;
                }
            }
        }
        let id = |v| map.get(&v).copied().unwrap_or(v);
        for f in &mut self.f {
            for c in &mut *f {
                c.id = id(c.id)
            }
            f.dedup_by_key(|c| c.id);
            if f.len() > 1 && f.first().unwrap().id == f.last().unwrap().id {
                f.pop();
            }
            if f.len() < 3 {
                return Err("weld would collapse a polygon. Choose a smaller tolerance or dissolve it first".into());
            }
        }
        self.sharp = self
            .sharp
            .iter()
            .filter_map(|&(a, b)| {
                let e = edge(id(a), id(b));
                (e.0 != e.1).then_some(e)
            })
            .collect();
        Ok(map)
    }
}
