use super::*;

#[derive(Default, Deserialize)]
#[serde(default, rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct Query {
    domain: Domain,
    #[serde(rename = "where")]
    filter: Filter,
    expect: Option<Count>,
    offset: usize,
    pub(super) before: Option<String>,
    pub(super) recipe: bool,
}

#[derive(Default, Deserialize)]
#[serde(default, rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct Filter {
    ids: Option<Vec<String>>,
    feature: Option<String>,
    any: Option<Vec<String>>,
    without: Option<Vec<String>>,
    adjacent: Option<String>,
    touches: Option<String>,
    rim_of: Option<String>,
    ring: Option<String>,
    #[serde(rename = "loop")]
    edge_loop: Option<String>,
    normal: Option<V3>,
    direction: Option<V3>,
    angle: Option<f64>,
    x: Option<[f64; 2]>,
    y: Option<[f64; 2]>,
    z: Option<[f64; 2]>,
    length: Option<[f64; 2]>,
    area: Option<[f64; 2]>,
    dihedral: Option<[f64; 2]>,
    valence: Option<usize>,
    sides: Option<usize>,
    boundary: Option<bool>,
    crease: Option<bool>,
    grow: Option<usize>,
    connected: bool,
    nearest: Option<V3>,
}

fn edges(face: &Face) -> impl Iterator<Item = Edge> + '_ {
    face.iter()
        .enumerate()
        .map(|(i, c)| edge(c.id, face[(i + 1) % face.len()].id))
}
pub(super) fn rim(idx: &Index, faces: &Set<usize>) -> Set<Edge> {
    idx.edges
        .iter()
        .filter_map(|(&e, sides)| {
            (sides.iter().filter(|h| faces.contains(&h.face)).count() == 1).then_some(e)
        })
        .collect()
}
fn incident(p: &Poly, idx: &Index, id: Id) -> Set<Edge> {
    let mut result = Set::new();
    for h in &idx.around[id as usize] {
        let f = &p.f[h.face];
        result.insert(edge(id, h.b));
        result.insert(edge(id, f[(h.slot + f.len() - 1) % f.len()].id));
    }
    result
}
fn other(e: Edge, v: Id) -> Id {
    if e.0 == v {
        e.1
    } else {
        e.0
    }
}
fn adjacent(p: &Poly, idx: &Index, it: Item) -> Set<Item> {
    let mut result = Set::new();
    match it {
        F(i) => {
            for e in edges(&p.f[i]) {
                result.extend(idx.edges[&e].iter().map(|h| F(h.face)));
            }
        }
        E((a, b)) => {
            for v in [a, b] {
                result.extend(incident(p, idx, v).into_iter().map(E));
            }
        }
        V(i) => result.extend(incident(p, idx, i).into_iter().map(|e| V(other(e, i)))),
    }
    result.remove(&it);
    result
}
// An edge ring travels across opposite sides of quads. A loop travels across
// opposite edges in an ordered vertex fan. Stop at poles and triangles.
fn walk(p: &Poly, idx: &Index, seeds: &Selection, ring: bool) -> Set<Item> {
    let mut out = seeds.items.clone();
    let mut queue = VecDeque::from_iter(seeds.edges());
    while let Some(e) = queue.pop_front() {
        let mut push = |next| {
            if out.insert(E(next)) {
                queue.push_back(next)
            }
        };
        if ring {
            for h in &idx.edges[&e] {
                let f = &p.f[h.face];
                if f.len() == 4 {
                    push(edge(f[(h.slot + 2) % 4].id, f[(h.slot + 3) % 4].id));
                }
            }
        } else {
            for v in [e.0, e.1] {
                let star = incident(p, idx, v);
                if idx.edges[&e].len() == 1 {
                    for &next in &star {
                        if idx.edges[&next].len() == 1 {
                            push(next);
                        }
                    }
                } else if star.len() == 4 && star.iter().all(|x| idx.edges[x].len() == 2) {
                    for &next in &star {
                        if idx.edges[&next]
                            .iter()
                            .all(|n| idx.edges[&e].iter().all(|h| h.face != n.face))
                        {
                            push(next);
                        }
                    }
                }
            }
        }
    }
    out
}
fn center(p: &Poly, it: Item) -> V3 {
    match it {
        F(i) => avg(p.f[i].iter().map(|c| p.p[c.id as usize]), p.f[i].len()),
        E((a, b)) => mul(add(p.p[a as usize], p.p[b as usize]), 0.5),
        V(i) => p.p[i as usize],
    }
}
fn normal(p: &Poly, idx: &Index, it: Item) -> V3 {
    let ns = |hs: &[Half]| hs.iter().map(|h| p.normal(&p.f[h.face])).fold([0.; 3], add);
    unit(match it {
        F(i) => p.normal(&p.f[i]),
        E(e) => ns(&idx.edges[&e]),
        V(v) => ns(&idx.around[v as usize]),
    })
}
fn angle(p: &Poly, idx: &Index, e: Edge) -> Option<f64> {
    let [a, b] = idx.edges[&e].as_slice() else {
        return None;
    };
    Some(
        dot(unit(p.normal(&p.f[a.face])), unit(p.normal(&p.f[b.face])))
            .clamp(-1., 1.)
            .acos()
            .to_degrees(),
    )
}
fn in_range(test: Option<[f64; 2]>, x: f64) -> bool {
    test.is_none_or(|[a, b]| (a..=b).contains(&x))
}
fn boundary(p: &Poly, idx: &Index, it: Item) -> bool {
    let is = |e| idx.edges[&e].len() == 1;
    match it {
        F(i) => edges(&p.f[i]).any(is),
        E(e) => is(e),
        V(i) => incident(p, idx, i).into_iter().any(is),
    }
}

impl Book {
    pub(super) fn select(
        &self,
        p: &Poly,
        idx: &Index,
        d: Domain,
        f: Filter,
    ) -> Result<Selection, String> {
        if d != Domain::Edge
            && (f.rim_of.is_some()
                || f.ring.is_some()
                || f.edge_loop.is_some()
                || f.direction.is_some()
                || f.dihedral.is_some()
                || f.crease.is_some()
                || f.length.is_some())
        {
            return Err(
                "rimOf, ring, loop, direction, dihedral, crease and length are edge predicates"
                    .into(),
            );
        }
        if d != Domain::Face && (f.sides.is_some() || f.area.is_some()) {
            return Err("area and sides require domain face".into());
        }
        if d != Domain::Vertex && f.valence.is_some() {
            return Err("valence requires domain vertex".into());
        }
        for range in [f.x, f.y, f.z, f.length, f.area, f.dihedral]
            .into_iter()
            .flatten()
        {
            if range[0] > range[1] {
                return Err("selection ranges use [minimum,maximum]".into());
            }
        }
        if f.angle.is_some() && f.normal.is_none() && f.direction.is_none() {
            return Err("angle needs normal or direction".into());
        }
        let degrees = f.angle.unwrap_or(5.);
        if !(0.0..=180.).contains(&degrees)
            || [f.normal, f.direction]
                .into_iter()
                .flatten()
                .any(|v| length(v) < 1e-10)
        {
            return Err("use a nonzero direction and an angle from 0 to 180 degrees".into());
        }
        let cosine = degrees.to_radians().cos() - 1e-12;
        let mut candidates: Set<Item> = match d {
            Domain::Face => (0..p.f.len()).map(F).collect(),
            Domain::Edge => idx.edges.keys().copied().map(E).collect(),
            Domain::Vertex => idx
                .around
                .iter()
                .enumerate()
                .filter_map(|(i, a)| (!a.is_empty()).then_some(V(i as Id)))
                .collect(),
        };
        if let Some(ids) = f.ids {
            let mut wanted = ids.into_iter().collect::<Set<_>>();
            candidates.retain(|&i| wanted.remove(&self.id(i)));
            if let Some(id) = wanted.first() {
                return Err(format!("no live {d:?} with id {id:?}"));
            }
        }
        if let Some(n) = f.feature {
            let keep = &self.get(&n, Some(d))?.items;
            candidates.retain(|i| keep.contains(i));
        }
        if let Some(ns) = f.any {
            let mut union = Set::<Item>::new();
            for n in ns {
                union.extend(self.get(&n, Some(d))?.items.iter().copied())
            }
            candidates.retain(|i| union.contains(i));
        }
        if let Some(n) = f.adjacent {
            let seeds = &self.get(&n, Some(d))?.items;
            let mut near = Set::new();
            for &seed in seeds {
                near.extend(adjacent(p, idx, seed));
            }
            candidates.retain(|i| !seeds.contains(i) && near.contains(i));
        }
        if let Some(n) = f.touches {
            let seed = self.get(&n, None)?.vertices(p);
            candidates.retain(|&i| match i {
                F(i) => p.f[i].iter().any(|c| seed.contains(&c.id)),
                E((a, b)) => seed.contains(&a) || seed.contains(&b),
                V(v) => seed.contains(&v),
            });
        }
        if let Some(n) = f.rim_of {
            let r = rim(idx, &self.get(&n, Some(Domain::Face))?.faces());
            candidates.retain(|&i| matches!(i,E(e) if r.contains(&e)));
        }
        for (name, ring) in [(f.ring, true), (f.edge_loop, false)] {
            if let Some(n) = name {
                let group = walk(p, idx, self.get(&n, Some(Domain::Edge))?, ring);
                candidates.retain(|i| group.contains(i));
            }
        }
        let mut omit = Set::new();
        for n in f.without.unwrap_or_default() {
            omit.extend(self.get(&n, Some(d))?.items.iter().copied())
        }
        candidates.retain(|&i| {
            let [x, y, z] = center(p, i);
            if omit.contains(&i) || !in_range(f.x, x) || !in_range(f.y, y) || !in_range(f.z, z) {
                return false;
            }
            if f.boundary.is_some_and(|b| b != boundary(p, idx, i))
                || f.normal
                    .is_some_and(|a| dot(normal(p, idx, i), unit(a)) < cosine)
            {
                return false;
            }
            match i {
                F(fi) => {
                    f.sides.is_none_or(|n| p.f[fi].len() == n)
                        && in_range(f.area, length(p.normal(&p.f[fi])) * 0.5)
                }
                V(v) => f.valence.is_none_or(|n| incident(p, idx, v).len() == n),
                E(e) => {
                    let v = sub(p.p[e.1 as usize], p.p[e.0 as usize]);
                    in_range(f.length, length(v))
                        && f.crease.is_none_or(|b| b == p.sharp.contains(&e))
                        && f.direction
                            .is_none_or(|a| dot(unit(a), unit(v)).abs() >= cosine)
                        && (f.dihedral.is_none()
                            || angle(p, idx, e).is_some_and(|a| in_range(f.dihedral, a)))
                }
            }
        });
        if let Some(q) = f.nearest {
            let dist = |i: Item| length(sub(center(p, i), q));
            if let Some(&i) = candidates.iter().min_by(|&&a, &&b| {
                dist(a)
                    .total_cmp(&dist(b))
                    .then_with(|| self.id(a).cmp(&self.id(b)))
            }) {
                candidates = Set::from([i]);
            }
        }
        if f.connected && f.grow.is_some() {
            return Err("choose grow or connected".into());
        }
        if f.connected || f.grow.is_some() {
            let max = f.grow.unwrap_or(usize::MAX);
            let mut queue = VecDeque::from_iter(candidates.iter().map(|i| (*i, 0usize)));
            while let Some((it, depth)) = queue.pop_front() {
                if depth == max {
                    continue;
                }
                for n in adjacent(p, idx, it) {
                    if !omit.contains(&n) && candidates.insert(n) {
                        queue.push_back((n, depth + 1))
                    }
                }
            }
        }
        Ok(Selection {
            domain: d,
            items: candidates,
        })
    }

    fn describe(&self, p: &Poly, idx: &Index, it: Item) -> Value {
        let mut row = json!({"id":self.id(it),"center":center(p,it),"normal":normal(p,idx,it),
             "boundary":boundary(p,idx,it),
             "features":self.sets.iter().filter_map(|(n,s)|s.items.contains(&it).then_some(n)).take(32).collect::<Vec<_>>()});
        let near = adjacent(p, idx, it);
        row["neighborCount"] = json!(near.len());
        row["neighbors"] = json!(near
            .iter()
            .take(32)
            .map(|i| self.id(*i))
            .collect::<Vec<_>>());
        match it {
            F(i) => {
                let f = &p.f[i];
                row["area"] = json!(length(p.normal(f)) * 0.5);
                row["sides"] = json!(f.len());
                row["vertices"] = json!(f
                    .iter()
                    .take(32)
                    .map(|c| self.id(V(c.id)))
                    .collect::<Vec<_>>());
                row["edges"] = json!(edges(f).take(32).map(|e| self.id(E(e))).collect::<Vec<_>>());
            }
            E(e) => {
                row["vertices"] = json!([self.id(V(e.0)), self.id(V(e.1))]);
                row["length"] = json!(length(sub(p.p[e.1 as usize], p.p[e.0 as usize])));
                row["faces"] = json!(idx.edges[&e]
                    .iter()
                    .map(|h| self.id(F(h.face)))
                    .collect::<Vec<_>>());
                row["crease"] = json!(p.sharp.contains(&e));
                row["dihedral"] = json!(angle(p, idx, e));
            }
            V(v) => {
                row["valence"] = json!(near.len());
                row["faces"] = json!(idx.around[v as usize]
                    .iter()
                    .take(32)
                    .map(|h| self.id(F(h.face)))
                    .collect::<Vec<_>>());
            }
        }
        row
    }
    pub(super) fn inspect(
        &self,
        p: &Poly,
        idx: &Index,
        query: Query,
        limit: usize,
    ) -> Result<(Value, Selection), String> {
        let chosen = self.select(p, idx, query.domain, query.filter)?;
        if query.expect.is_some() {
            chosen.require(query.expect.as_ref(), "query")?
        }
        let end = query.offset.saturating_add(limit).min(chosen.items.len());
        let boundary = idx.edges.values().filter(|s| s.len() == 1).count();
        let mut features = serde_json::Map::new();
        for (n, s) in &self.sets {
            features.insert(n.clone(), json!({"domain":s.domain,"count":s.items.len()}));
        }
        let items: Vec<_> = chosen
            .items
            .iter()
            .skip(query.offset)
            .take(limit)
            .map(|&e| self.describe(p, idx, e))
            .collect();
        Ok((
            json!({
                "space":"cage","domain":query.domain,"matched":chosen.items.len(),
                "nextOffset":(end<chosen.items.len()&&limit>0).then_some(end),
                "items":items,"features":features,
                "topology":{"faces":p.f.len(),"vertices":idx.around.iter().filter(|v|!v.is_empty()).count(),
                "edges":idx.edges.len(),"boundaryEdges":boundary,"closed":boundary==0}
            }),
            chosen,
        ))
    }
}
