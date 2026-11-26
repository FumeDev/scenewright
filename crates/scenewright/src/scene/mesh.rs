//! Shapes that are surfaces rather than solids, built here: a thin sheet cut to an outline and
//! bent (a leaf, a petal, a blade, a page), and a mesh given point by point.
//!
//! These are the first shapes whose triangles are made by the document's own arithmetic and
//! handed to the renderers ready-made, so the size the document reports is the size that is drawn.

use std::collections::HashMap;
use std::sync::Arc;

use super::{Shape, V3};

/// Triangles as the renderers take them: 8 numbers per vertex (x, y, z, u, nx, ny, nz, v), centered on the middle of their box.
pub struct Built {
    pub vertices: Vec<f32>,
    pub indices: Vec<u32>,
    pub size: V3,
    /// A name for what was built, for the renderers' own caches.
    pub key: String,
}

thread_local! {
    static BUILT: std::cell::RefCell<HashMap<String, Arc<Built>>> = std::cell::RefCell::new(HashMap::new());
}

fn sub(a: V3, b: V3) -> V3 {
    [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}
fn cross(a: V3, b: V3) -> V3 {
    [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
}
fn unit(a: V3) -> V3 {
    let l = (a[0] * a[0] + a[1] * a[1] + a[2] * a[2]).sqrt();
    if l > 1e-20 { [a[0] / l, a[1] / l, a[2] / l] } else { [0.0, 1.0, 0.0] }
}

/// Smooth normals: each vertex gets the average of its triangles' normals, weighted by their area.
fn normals(points: &[V3], tris: &[[u32; 3]]) -> Vec<V3> {
    let mut out = vec![[0.0; 3]; points.len()];
    for t in tris {
        let n = cross(sub(points[t[1] as usize], points[t[0] as usize]), sub(points[t[2] as usize], points[t[0] as usize]));
        for k in t {
            for a in 0..3 {
                out[*k as usize][a] += n[a];
            }
        }
    }
    out.into_iter().map(unit).collect()
}

fn finish(points: Vec<V3>, normals: Vec<V3>, uvs: Vec<[f64; 2]>, tris: Vec<[u32; 3]>, key: String) -> Result<Built, String> {
    if points.is_empty() || tris.is_empty() {
        return Err("it has no triangles".into());
    }
    let (mut lo, mut hi) = ([f64::INFINITY; 3], [f64::NEG_INFINITY; 3]);
    for p in &points {
        for a in 0..3 {
            lo[a] = lo[a].min(p[a]);
            hi[a] = hi[a].max(p[a]);
        }
    }
    let c = [(lo[0] + hi[0]) / 2.0, (lo[1] + hi[1]) / 2.0, (lo[2] + hi[2]) / 2.0];
    let mut vertices = Vec::with_capacity(points.len() * 8);
    for ((p, n), uv) in points.iter().zip(&normals).zip(&uvs) {
        vertices.extend_from_slice(&[(p[0] - c[0]) as f32, (p[1] - c[1]) as f32, (p[2] - c[2]) as f32, uv[0] as f32, n[0] as f32, n[1] as f32, n[2] as f32, uv[1] as f32]);
    }
    Ok(Built { vertices, indices: tris.into_iter().flatten().collect(), size: [hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]], key })
}

/// Where a horizontal line at this z crosses the outline: its leftmost and rightmost x.
fn span(outline: &[[f64; 2]], z: f64) -> Option<(f64, f64)> {
    let (mut lo, mut hi) = (f64::INFINITY, f64::NEG_INFINITY);
    for k in 0..outline.len() {
        let (a, b) = (outline[k], outline[(k + 1) % outline.len()]);
        if (a[1] - z) * (b[1] - z) <= 0.0 && (a[1] - b[1]).abs() > 1e-15 {
            let x = a[0] + (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1]);
            lo = lo.min(x);
            hi = hi.max(x);
        } else if (a[1] - z).abs() < 1e-15 && (b[1] - z).abs() < 1e-15 {
            lo = lo.min(a[0].min(b[0]));
            hi = hi.max(a[0].max(b[0]));
        }
    }
    (lo <= hi).then_some((lo, hi))
}

#[allow(clippy::too_many_arguments)]
fn sheet(outline: &[[f64; 2]], curl: f64, fold: f64, twist: f64, thickness: f64, detail: Option<u32>, key: String) -> Result<Built, String> {
    let z0 = outline.iter().map(|p| p[1]).fold(f64::INFINITY, f64::min);
    let z1 = outline.iter().map(|p| p[1]).fold(f64::NEG_INFINITY, f64::max);
    let length = z1 - z0;
    let rows = detail.unwrap_or(if curl.abs() > 1.0 || twist.abs() > 1.0 { 20 } else { 10 }).clamp(2, 200) as usize;
    let half = (rows / 3).clamp(2, 24);
    let cols = half * 2;
    // Bend: fold along the length (a shallow V about x = 0), twist about the length, then curl the length into an arc.
    let bend = |x: f64, z: f64| -> V3 {
        let s = z - z0;
        let lift = x.abs() * (fold.to_radians() / 2.0).tan();
        let a = twist.to_radians() * s / length;
        let (x, y) = (x * a.cos() - lift * a.sin(), x * a.sin() + lift * a.cos());
        let c = curl.to_radians();
        if c.abs() < 1e-9 {
            return [x, y, z];
        }
        let r = length / c;
        let t = s / r;
        [x, r * (1.0 - t.cos()) + y * t.cos(), z0 + r * t.sin() - y * t.sin()]
    };
    let (mut points, mut uvs) = (Vec::new(), Vec::new());
    for j in 0..=rows {
        // The ends are taken a hair inside, where the outline still has some width.
        let v = j as f64 / rows as f64;
        let z = z0 + length * v.clamp(0.002, 0.998);
        let (lo, hi) = span(outline, z).ok_or("the outline does not close")?;
        for i in 0..=cols {
            // Columns meet at x = 0 when the outline spans it, so a fold creases there.
            let x = if lo < 0.0 && hi > 0.0 {
                if i <= half { lo * (1.0 - i as f64 / half as f64) } else { hi * ((i - half) as f64 / half as f64) }
            } else {
                lo + (hi - lo) * i as f64 / cols as f64
            };
            points.push(bend(x, z));
            uvs.push([i as f64 / cols as f64, v]);
        }
    }
    let at = |i: usize, j: usize| (j * (cols + 1) + i) as u32;
    let mut tris = Vec::new();
    for j in 0..rows {
        for i in 0..cols {
            // Wound so the flat sheet faces up.
            tris.push([at(i, j), at(i, j + 1), at(i + 1, j + 1)]);
            tris.push([at(i, j), at(i + 1, j + 1), at(i + 1, j)]);
        }
    }
    let mut ns = normals(&points, &tris);
    if thickness > 0.0 {
        // A slab: the sheet moved half the thickness each way along its normals, and a rim.
        let n = points.len();
        let top: Vec<V3> = points.iter().zip(&ns).map(|(p, m)| [p[0] + m[0] * thickness / 2.0, p[1] + m[1] * thickness / 2.0, p[2] + m[2] * thickness / 2.0]).collect();
        let bottom: Vec<V3> = points.iter().zip(&ns).map(|(p, m)| [p[0] - m[0] * thickness / 2.0, p[1] - m[1] * thickness / 2.0, p[2] - m[2] * thickness / 2.0]).collect();
        let under: Vec<[u32; 3]> = tris.iter().map(|t| [t[0] + n as u32, t[2] + n as u32, t[1] + n as u32]).collect();
        let mut all = top.clone();
        all.extend(bottom.iter().copied());
        let mut all_n = ns.clone();
        all_n.extend(ns.iter().map(|m| [-m[0], -m[1], -m[2]]));
        let mut all_uv = uvs.clone();
        all_uv.extend(uvs.iter().copied());
        tris.extend(under);
        // The rim, going once around the grid's edge.
        let mut edge: Vec<usize> = (0..=cols).map(|i| at(i, 0) as usize).collect();
        edge.extend((1..=rows).map(|j| at(cols, j) as usize));
        edge.extend((0..cols).rev().map(|i| at(i, rows) as usize));
        edge.extend((1..rows).rev().map(|j| at(0, j) as usize));
        for k in 0..edge.len() {
            let (a, b) = (edge[k], edge[(k + 1) % edge.len()]);
            let quad = [top[a], top[b], bottom[b], bottom[a]];
            let m = unit(cross(sub(quad[3], quad[0]), sub(quad[1], quad[0])));
            let base = all.len() as u32;
            for q in quad {
                all.push(q);
                all_n.push(m);
                all_uv.push(uvs[a]);
            }
            tris.push([base, base + 3, base + 2]);
            tris.push([base, base + 2, base + 1]);
        }
        points = all;
        ns = all_n;
        uvs = all_uv;
    }
    finish(points, ns, uvs, tris, key)
}

/// The triangles of a sheet or mesh shape (`None` for every other kind). Built once per description.
pub fn build(shape: &Shape) -> Result<Option<Arc<Built>>, String> {
    if !matches!(shape, Shape::Sheet { .. } | Shape::Mesh { .. }) {
        return Ok(None);
    }
    use std::hash::{Hash, Hasher};
    let text = serde_json::to_string(shape).map_err(|e| e.to_string())?;
    if let Some(hit) = BUILT.with(|m| m.borrow().get(&text).cloned()) {
        return Ok(Some(hit));
    }
    let mut h = std::collections::hash_map::DefaultHasher::new();
    text.hash(&mut h);
    let key = format!("{:016x}", h.finish());
    let built = match shape {
        Shape::Sheet { outline, curl, fold, twist, thickness, detail } => {
            if outline.len() < 3 {
                return Err("`outline` needs at least three [x, z] points".into());
            }
            if outline.iter().flatten().any(|v| !v.is_finite()) {
                return Err("`outline` has a point that is not a finite number".into());
            }
            let length = outline.iter().map(|p| p[1]).fold(f64::NEG_INFINITY, f64::max) - outline.iter().map(|p| p[1]).fold(f64::INFINITY, f64::min);
            let width = outline.iter().map(|p| p[0]).fold(f64::NEG_INFINITY, f64::max) - outline.iter().map(|p| p[0]).fold(f64::INFINITY, f64::min);
            if !(length > 0.0 && width > 0.0) {
                return Err("`outline` has no area: its points are [x, z], x across and z along its length".into());
            }
            if curl.abs() > 360.0 || fold.abs() >= 170.0 || twist.abs() > 720.0 {
                return Err("`curl` is degrees the length bends through (up to 360), `fold` the angle of the V along it (under 170), `twist` up to 720".into());
            }
            if *thickness < 0.0 {
                return Err("`thickness` is meters, 0 (a surface) or more".into());
            }
            sheet(outline, *curl, *fold, *twist, *thickness, *detail, key)?
        }
        Shape::Mesh { positions, triangles, uvs, flat } => {
            if positions.len() < 3 || triangles.is_empty() {
                return Err("needs `positions` ([[x, y, z], …], at least three) and `triangles` ([[a, b, c], …], indices into positions)".into());
            }
            if positions.iter().flatten().any(|v| !v.is_finite()) {
                return Err("`positions` has a value that is not a finite number".into());
            }
            if let Some(bad) = triangles.iter().flatten().find(|i| **i as usize >= positions.len()) {
                return Err(format!("a triangle names point {bad}, but there are {} points (indices start at 0)", positions.len()));
            }
            if uvs.as_ref().is_some_and(|u| u.len() != positions.len()) {
                return Err("`uvs` needs one [u, v] per point".into());
            }
            let uv = |k: usize| uvs.as_ref().map(|u| u[k]).unwrap_or([0.0, 0.0]);
            if *flat {
                // Every triangle its own three points, so each face is one flat facet.
                let (mut p, mut n, mut u, mut t) = (Vec::new(), Vec::new(), Vec::new(), Vec::new());
                for tri in triangles {
                    let m = unit(cross(sub(positions[tri[1] as usize], positions[tri[0] as usize]), sub(positions[tri[2] as usize], positions[tri[0] as usize])));
                    let base = p.len() as u32;
                    for k in tri {
                        p.push(positions[*k as usize]);
                        n.push(m);
                        u.push(uv(*k as usize));
                    }
                    t.push([base, base + 1, base + 2]);
                }
                finish(p, n, u, t, key)?
            } else {
                let n = normals(positions, triangles);
                finish(positions.clone(), n, (0..positions.len()).map(uv).collect(), triangles.clone(), key)?
            }
        }
        _ => unreachable!(),
    };
    let built = Arc::new(built);
    BUILT.with(|m| m.borrow_mut().insert(text, built.clone()));
    Ok(Some(built))
}
