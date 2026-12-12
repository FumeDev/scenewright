//! Loop subdivision as a fixed sparse map from the original simulated points.
//! Render edges and UV seams are split independently. Geometric neighbors
//! and all stencils are instead computed on the welded topology.
use super::*;
use base64::Engine as _;
use serde_json::{json, Value};
use std::collections::{BTreeMap, BTreeSet};

type Row = BTreeMap<u32, f64>;
type Edge = (usize, usize);
fn edge(a: usize, b: usize) -> Edge {
    (a.min(b), a.max(b))
}
fn accumulate(row: &mut Row, source: &Row, w: f64) {
    for (&i, &v) in source {
        *row.entry(i).or_default() += v * w;
    }
}

impl ClothBake {
    /// Refine static topology and compile GPU stencils once for the full
    /// duration. Original sampled tracks remain unchanged.
    pub(in crate::scene) fn refine(&self, m: &mesh::Built, levels: u8) -> Result<(mesh::Built, Value)> {
        if !(1..=2).contains(&levels) || self.map.len() * 8 != m.vertices.len() {
            return err("cloth: invalid post-solve subdivision or vertex map");
        }
        let mut original = vec![[0f32; 3]; self.stats.particles];
        let mut ids: Vec<usize> = self.map.iter().map(|&id| id as usize).collect();
        for (p, &id) in m.vertices.chunks_exact(8).zip(&ids) {
            original[id] = [p[0], p[1], p[2]];
        }
        let mut rows: Vec<Row> = (0..original.len()).map(|i| Row::from([(i as u32, 1.)])).collect();
        let mut vertices = m.vertices.clone();
        let mut indices = m.indices.clone();
        for _ in 0..levels {
            let mut sides = BTreeMap::<Edge, Vec<usize>>::new();
            let mut around = vec![BTreeSet::new(); rows.len()];
            let mut boundary = vec![vec![]; rows.len()];
            for tri in indices.chunks_exact(3) {
                let [a, b, c] = [tri[0], tri[1], tri[2]].map(|i| ids[i as usize]);
                if a == b || a == c || b == c {
                    return err("cloth.subdivision needs nondegenerate triangle edges");
                }
                for (x, y, opposite) in [(a, b, c), (b, c, a), (c, a, b)] {
                    sides.entry(edge(x, y)).or_default().push(opposite);
                    around[x].insert(y);
                    around[y].insert(x);
                }
            }
            let mut next = vec![Row::new(); rows.len()];
            let mut midpoints = BTreeMap::new();
            for (&(i, j), across) in &sides {
                let mut center = Row::new();
                if across.len() == 2 {
                    for p in [i, j] {
                        accumulate(&mut center, &rows[p], 3. / 8.);
                    }
                    for &p in across {
                        accumulate(&mut center, &rows[p], 1. / 8.);
                    }
                } else {
                    boundary[i].push(j);
                    boundary[j].push(i);
                    for p in [i, j] {
                        accumulate(&mut center, &rows[p], 0.5);
                    }
                }
                midpoints.insert((i, j), next.len());
                next.push(center);
            }
            for (i, ring) in around.iter().enumerate() {
                if ring.len() > 128 {
                    return err("cloth.subdivision supports at most 128 neighbors per point");
                }
                if boundary[i].len() == 2 {
                    accumulate(&mut next[i], &rows[i], 0.75);
                    for &j in &boundary[i] {
                        accumulate(&mut next[i], &rows[j], 0.125);
                    }
                } else if !boundary[i].is_empty() || ring.is_empty() {
                    next[i] = rows[i].clone();
                } else {
                    let n = ring.len() as f64;
                    let beta = (5. / 8. - (3. / 8. + (std::f64::consts::TAU / n).cos() / 4.).powi(2)) / n;
                    accumulate(&mut next[i], &rows[i], 1. - n * beta);
                    for &j in ring {
                        accumulate(&mut next[i], &rows[j], beta);
                    }
                }
            }
            let mut new = Vec::with_capacity(indices.len() * 4);
            let mut inserted = BTreeMap::<Edge, u32>::new();
            for tri in indices.chunks_exact(3) {
                let (a, b, c) = (tri[0], tri[1], tri[2]);
                let [ab, bc, ca] = [(a, b), (b, c), (c, a)].map(|(a, b)| {
                    let (i, j) = edge(a as usize, b as usize);
                    *inserted.entry((i, j)).or_insert_with(|| {
                        let id = ids.len() as u32;
                        ids.push(midpoints[&edge(ids[i], ids[j])]);
                        for k in 0..8 {
                            vertices.push((vertices[8 * i + k] + vertices[8 * j + k]) * 0.5);
                        }
                        id
                    })
                });
                new.extend_from_slice(&[a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca]);
            }
            rows = next;
            indices = new;
        }
        let mut starts = Vec::with_capacity((ids.len() + 1) * 4);
        let mut weights = vec![];
        for (v, &id) in vertices.chunks_exact_mut(8).zip(&ids) {
            starts.extend(((weights.len() / 8) as u32).to_le_bytes());
            let mut p = [0.; 3];
            for (&i, &coefficient) in &rows[id] {
                let weight = coefficient as f32;
                weights.extend(i.to_le_bytes());
                weights.extend(weight.to_le_bytes());
                for a in 0..3 {
                    p[a] += weight * original[i as usize][a];
                }
            }
            if weights.len() > 64 * 1024 * 1024 {
                return err("cloth.subdivision exceeds 64 MiB of interpolation weights. Reduce detail or subdivision");
            }
            v[..3].copy_from_slice(&p);
        }
        let total = weights.len() / 8;
        starts.extend((total as u32).to_le_bytes());
        let encode = base64::engine::general_purpose::STANDARD;
        let payload =
            json!({"vertices":ids.len(),"total":total,"starts":encode.encode(starts),"weights":encode.encode(weights)});
        Ok((
            mesh::Built { vertices, indices, size: m.size, center: m.center, key: format!("{}-cloth-{levels}", m.key) },
            payload,
        ))
    }
}
