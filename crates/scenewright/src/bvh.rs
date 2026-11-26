//! Ray-tracing acceleration: a bounding volume hierarchy per mesh, built with binned SAH.
//!
//! The engine does not trace rays itself. This module only prepares two tables that a kernel
//! can walk — the path tracer in `lib/scenewright/trace.ts` is ordinary library WGSL:
//!
//!   struct BvhNode { lo: vec3f, a: u32, hi: vec3f, b: u32 }      // 32 bytes
//!       inner node: b == 0, children at a and a + 1
//!       leaf:       b  > 0, triangles a .. a + b
//!   struct BvhTri { v0: vec4f, e1: vec4f, e2: vec4f, n0: vec4f, n1: vec4f, n2: vec4f }   // 96 bytes
//!       v0.xyz, e1 = v1 - v0, e2 = v2 - v0; n0..n2 vertex normals;
//!       texture coordinates ride in the w components: (v0.w, n0.w), (e1.w, n1.w), (e2.w, n2.w)
//!
//! Node and triangle indices are relative to the mesh, so several meshes can share two buffers.

pub const NODE_BYTES: usize = 32;
pub const TRI_BYTES: usize = 96;
/// Deepest tree a kernel with a 32-entry stack can walk.
const MAX_DEPTH: usize = 28;
const BINS: usize = 12;

type V3 = [f32; 3];

#[derive(Clone, Copy)]
struct Node {
    lo: V3,
    hi: V3,
    a: u32,
    b: u32,
}

#[derive(Clone, Copy)]
struct Aabb {
    lo: V3,
    hi: V3,
}

impl Aabb {
    const EMPTY: Aabb = Aabb { lo: [f32::MAX; 3], hi: [f32::MIN; 3] };
    fn grow(&mut self, p: V3) {
        for a in 0..3 {
            self.lo[a] = self.lo[a].min(p[a]);
            self.hi[a] = self.hi[a].max(p[a]);
        }
    }
    fn join(&mut self, o: &Aabb) {
        self.grow(o.lo);
        self.grow(o.hi);
    }
    fn area(&self) -> f32 {
        let d = [self.hi[0] - self.lo[0], self.hi[1] - self.lo[1], self.hi[2] - self.lo[2]];
        if d[0] < 0.0 {
            return 0.0;
        }
        2.0 * (d[0] * d[1] + d[1] * d[2] + d[2] * d[0])
    }
}

pub struct Bvh {
    pub nodes: Vec<u8>,
    pub tris: Vec<u8>,
    /// One u32 per triangle, in the hierarchy's triangle order: the caller's tag for it
    /// (e.g. which object it belongs to, when several are merged into one mesh). Zero if none given.
    pub tags: Vec<u8>,
    pub node_count: usize,
    pub tri_count: usize,
    pub depth: usize,
}

/// `vertices`: 8 numbers per vertex (x, y, z, u, nx, ny, nz, v). `indices`: 3 per triangle.
pub fn build(vertices: &[f32], indices: &[u32]) -> Result<Bvh, String> {
    build_tagged(vertices, indices, &[])
}

/// As `build`, with one tag per input triangle carried through the reordering.
pub fn build_tagged(vertices: &[f32], indices: &[u32], tags: &[u32]) -> Result<Bvh, String> {
    let nv = vertices.len() / 8;
    let nt = indices.len() / 3;
    if !tags.is_empty() && tags.len() != nt {
        return Err(format!("{} tags for {nt} triangles", tags.len()));
    }
    if nt == 0 {
        return Err("the mesh has no triangles".into());
    }
    if let Some(bad) = indices.iter().find(|i| **i as usize >= nv) {
        return Err(format!("the mesh's indices refer to vertex {bad}, but it has {nv} vertices"));
    }
    let pos = |i: u32| -> V3 { let o = i as usize * 8; [vertices[o], vertices[o + 1], vertices[o + 2]] };
    let boxes: Vec<Aabb> = (0..nt)
        .map(|t| {
            let mut b = Aabb::EMPTY;
            for k in 0..3 {
                b.grow(pos(indices[t * 3 + k]));
            }
            b
        })
        .collect();
    let centers: Vec<V3> = boxes.iter().map(|b| [(b.lo[0] + b.hi[0]) * 0.5, (b.lo[1] + b.hi[1]) * 0.5, (b.lo[2] + b.hi[2]) * 0.5]).collect();
    let mut order: Vec<u32> = (0..nt as u32).collect();
    let mut nodes = vec![Node { lo: [0.0; 3], hi: [0.0; 3], a: 0, b: 0 }];
    let mut deepest = 0;
    // (node, first, count, depth)
    let mut todo = vec![(0usize, 0usize, nt, 0usize)];
    while let Some((n, first, count, depth)) = todo.pop() {
        deepest = deepest.max(depth);
        let mut bounds = Aabb::EMPTY;
        let mut cb = Aabb::EMPTY;
        for &t in &order[first..first + count] {
            bounds.join(&boxes[t as usize]);
            cb.grow(centers[t as usize]);
        }
        nodes[n].lo = bounds.lo;
        nodes[n].hi = bounds.hi;
        let leaf = |nodes: &mut Vec<Node>| {
            nodes[n].a = first as u32;
            nodes[n].b = count as u32;
        };
        if count <= 2 || depth >= MAX_DEPTH {
            leaf(&mut nodes);
            continue;
        }
        // Binned surface-area heuristic over all three axes.
        let mut best = (f32::MAX, 0usize, 0usize);
        for axis in 0..3 {
            let (lo, extent) = (cb.lo[axis], cb.hi[axis] - cb.lo[axis]);
            if extent <= 1e-9 {
                continue;
            }
            let mut bin_box = [Aabb::EMPTY; BINS];
            let mut bin_n = [0usize; BINS];
            for &t in &order[first..first + count] {
                let b = (((centers[t as usize][axis] - lo) / extent * BINS as f32) as usize).min(BINS - 1);
                bin_box[b].join(&boxes[t as usize]);
                bin_n[b] += 1;
            }
            let mut right_area = [0f32; BINS];
            let mut acc = Aabb::EMPTY;
            for b in (1..BINS).rev() {
                acc.join(&bin_box[b]);
                right_area[b] = acc.area();
            }
            let mut acc = Aabb::EMPTY;
            let mut left_n = 0;
            for b in 0..BINS - 1 {
                acc.join(&bin_box[b]);
                left_n += bin_n[b];
                if left_n == 0 || left_n == count {
                    continue;
                }
                let cost = acc.area() * left_n as f32 + right_area[b + 1] * (count - left_n) as f32;
                if cost < best.0 {
                    best = (cost, axis, b);
                }
            }
        }
        let leaf_cost = bounds.area() * count as f32;
        let mut mid = first;
        if best.0 < f32::MAX && (best.0 < leaf_cost || count > 4) {
            let (_, axis, split) = best;
            let (lo, extent) = (cb.lo[axis], cb.hi[axis] - cb.lo[axis]);
            let slice = &mut order[first..first + count];
            let mut i = 0;
            let mut j = slice.len();
            while i < j {
                let b = (((centers[slice[i] as usize][axis] - lo) / extent * BINS as f32) as usize).min(BINS - 1);
                if b <= split {
                    i += 1;
                } else {
                    j -= 1;
                    slice.swap(i, j);
                }
            }
            mid = first + i;
        } else if count <= 4 {
            leaf(&mut nodes);
            continue;
        }
        if mid == first || mid == first + count {
            // All centers coincide (or the split failed): cut the list in half.
            mid = first + count / 2;
        }
        let left = nodes.len();
        nodes.push(Node { lo: [0.0; 3], hi: [0.0; 3], a: 0, b: 0 });
        nodes.push(Node { lo: [0.0; 3], hi: [0.0; 3], a: 0, b: 0 });
        nodes[n].a = left as u32;
        nodes[n].b = 0;
        todo.push((left, first, mid - first, depth + 1));
        todo.push((left + 1, mid, first + count - mid, depth + 1));
    }

    let mut node_bytes = Vec::with_capacity(nodes.len() * NODE_BYTES);
    for n in &nodes {
        for v in n.lo {
            node_bytes.extend_from_slice(&v.to_le_bytes());
        }
        node_bytes.extend_from_slice(&n.a.to_le_bytes());
        for v in n.hi {
            node_bytes.extend_from_slice(&v.to_le_bytes());
        }
        node_bytes.extend_from_slice(&n.b.to_le_bytes());
    }
    let mut tri_bytes = Vec::with_capacity(nt * TRI_BYTES);
    for &t in &order {
        let ix = [indices[t as usize * 3] as usize * 8, indices[t as usize * 3 + 1] as usize * 8, indices[t as usize * 3 + 2] as usize * 8];
        let v = |k: usize, c: usize| vertices[ix[k] + c];
        let mut put = |x: f32| tri_bytes.extend_from_slice(&x.to_le_bytes());
        // v0, e1, e2 with u in w.
        for c in 0..3 {
            put(v(0, c));
        }
        put(v(0, 3));
        for k in 1..3 {
            for c in 0..3 {
                put(v(k, c) - v(0, c));
            }
            put(v(k, 3));
        }
        // Normals with v in w.
        for k in 0..3 {
            for c in 4..7 {
                put(v(k, c));
            }
            put(v(k, 7));
        }
    }
    let tag_bytes = order.iter().flat_map(|&t| tags.get(t as usize).copied().unwrap_or(0).to_le_bytes()).collect();
    Ok(Bvh { node_count: nodes.len(), tri_count: nt, nodes: node_bytes, tris: tri_bytes, tags: tag_bytes, depth: deepest })
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Walk the tree exactly as a kernel would and compare with testing every triangle.
    #[test]
    fn traversal_finds_the_same_hits_as_brute_force() {
        // A bumpy grid of triangles.
        let n = 24;
        let mut vertices = Vec::new();
        for z in 0..=n {
            for x in 0..=n {
                let (fx, fz) = (x as f32 / n as f32 * 4.0 - 2.0, z as f32 / n as f32 * 4.0 - 2.0);
                vertices.extend_from_slice(&[fx, (fx * 3.0).sin() * (fz * 2.0).cos() * 0.3, fz, 0.0, 0.0, 1.0, 0.0, 0.0]);
            }
        }
        let mut indices = Vec::new();
        for z in 0..n {
            for x in 0..n {
                let a = (z * (n + 1) + x) as u32;
                indices.extend_from_slice(&[a, a + n as u32 + 1, a + 1, a + 1, a + n as u32 + 1, a + n as u32 + 2]);
            }
        }
        let bvh = build(&vertices, &indices).unwrap();
        assert_eq!(bvh.tri_count, n * n * 2);
        assert!(bvh.depth <= MAX_DEPTH);
        let f = |bytes: &[u8], o: usize| f32::from_le_bytes(bytes[o..o + 4].try_into().unwrap());
        let u = |bytes: &[u8], o: usize| u32::from_le_bytes(bytes[o..o + 4].try_into().unwrap());
        let tri_hit = |t: usize, o: V3, d: V3| -> Option<f32> {
            let b = &bvh.tris[t * TRI_BYTES..];
            let v0 = [f(b, 0), f(b, 4), f(b, 8)];
            let e1 = [f(b, 16), f(b, 20), f(b, 24)];
            let e2 = [f(b, 32), f(b, 36), f(b, 40)];
            let cross = |a: V3, b: V3| [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
            let dot = |a: V3, b: V3| a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
            let p = cross(d, e2);
            let det = dot(e1, p);
            if det.abs() < 1e-12 {
                return None;
            }
            let s = [o[0] - v0[0], o[1] - v0[1], o[2] - v0[2]];
            let uu = dot(s, p) / det;
            let q = cross(s, e1);
            let vv = dot(d, q) / det;
            let t = dot(e2, q) / det;
            (uu >= 0.0 && vv >= 0.0 && uu + vv <= 1.0 && t > 1e-4).then_some(t)
        };
        let mut seed = 12345u32;
        let mut rnd = || {
            seed = seed.wrapping_mul(747796405).wrapping_add(2891336453);
            ((seed >> 8) as f32) / 16777216.0
        };
        let mut hits = 0;
        for _ in 0..400 {
            let o = [rnd() * 4.0 - 2.0, 2.0, rnd() * 4.0 - 2.0];
            let d = [rnd() - 0.5, -1.0, rnd() - 0.5];
            let brute = (0..bvh.tri_count).filter_map(|t| tri_hit(t, o, d)).fold(f32::MAX, f32::min);
            let mut best = f32::MAX;
            let mut stack = vec![0usize];
            while let Some(n) = stack.pop() {
                let b = &bvh.nodes[n * NODE_BYTES..];
                let (lo, hi) = ([f(b, 0), f(b, 4), f(b, 8)], [f(b, 16), f(b, 20), f(b, 24)]);
                let (mut t0, mut t1) = (0f32, best);
                for a in 0..3 {
                    let (x0, x1) = ((lo[a] - o[a]) / d[a], (hi[a] - o[a]) / d[a]);
                    t0 = t0.max(x0.min(x1));
                    t1 = t1.min(x0.max(x1));
                }
                if t0 > t1 {
                    continue;
                }
                let (a, c) = (u(b, 12) as usize, u(b, 28) as usize);
                if c > 0 {
                    for t in a..a + c {
                        if let Some(x) = tri_hit(t, o, d) {
                            best = best.min(x);
                        }
                    }
                } else {
                    stack.push(a);
                    stack.push(a + 1);
                }
            }
            assert_eq!(best, brute);
            if best < f32::MAX {
                hits += 1;
            }
        }
        assert!(hits > 300, "most rays hit the grid: {hits}");
    }
}
