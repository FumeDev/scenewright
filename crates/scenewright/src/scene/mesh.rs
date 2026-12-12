//! Shapes that are surfaces rather than solids, built here: a thin sheet cut to an outline and
//! bent (a leaf, a petal, a blade, a page), and a mesh given point by point.
//!
//! These are the first shapes whose triangles are made by the document's own arithmetic and
//! handed to the renderers ready-made, so the size the document reports is the size that is drawn.

use std::collections::HashMap;
use std::sync::Arc;

use super::{Shape, V3};
mod pipeline;
pub(super) mod query;
pub use query::{closest, SurfaceQuery};
pub use pipeline::{sample_shape, Cage, CageEdit, Continuation, Curve, Interpolation, Modifier, Patch, Project, Section, SurfaceSample, SurfaceTarget};
pub use pipeline::{Repeat, RepeatMode, Transform};
pub(super) use pipeline::primitive_for_relief;
pub(crate) use pipeline::{CurveExpr, CurveQuery, Lookup, LookupExpr, MeasuredCurve, Prepared};

/// Triangles as the renderers take them: 8 numbers per vertex (x, y, z, u, nx, ny, nz, v), centered on the middle of their box.
pub struct Built {
    pub vertices: Vec<f32>,
    pub indices: Vec<u32>,
    pub size: V3,
    /// Where the middle of its box was in the coordinates it was described in.
    pub center: V3,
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
    Ok(Built { vertices, indices: tris.into_iter().flatten().collect(), size: [hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]], center: c, key })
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

fn add(a: V3, b: V3) -> V3 {
    [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
}
fn mul(a: V3, k: f64) -> V3 {
    [a[0] * k, a[1] * k, a[2] * k]
}
fn dot(a: V3, b: V3) -> f64 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}

/// A round tube along a path: the path smoothed through its points, a ring of vertices at each
/// step, the rings carried along without twisting, and a cap at each end.
fn tube(path: &[V3], radii: &[f64], smooth: bool, sides: usize, key: String) -> Result<Built, String> {
    // The center line: through every point, curving between them.
    let mut line: Vec<(V3, f64)> = Vec::new();
    if smooth && path.len() > 2 {
        let at = |k: isize| path[k.clamp(0, path.len() as isize - 1) as usize];
        for k in 0..path.len() - 1 {
            let (p0, p1, p2, p3) = (at(k as isize - 1), at(k as isize), at(k as isize + 1), at(k as isize + 2));
            for step in 0..8 {
                let t = step as f64 / 8.0;
                // Catmull–Rom: passes through p1 and p2.
                let a = mul(p1, 2.0);
                let b = mul(sub(p2, p0), t);
                let c = mul(add(add(mul(p0, 2.0), mul(p1, -5.0)), add(mul(p2, 4.0), mul(p3, -1.0))), t * t);
                let d = mul(add(add(mul(p0, -1.0), mul(p1, 3.0)), add(mul(p2, -3.0), p3)), t * t * t);
                line.push((mul(add(add(a, b), add(c, d)), 0.5), radii[k] + (radii[k + 1] - radii[k]) * t));
            }
        }
        line.push((path[path.len() - 1], radii[path.len() - 1]));
    } else {
        line = path.iter().copied().zip(radii.iter().copied()).collect();
    }
    line.dedup_by(|a, b| dot(sub(a.0, b.0), sub(a.0, b.0)) < 1e-18);
    if line.len() < 2 {
        return Err("`path` needs at least two different points".into());
    }
    let n = line.len();
    let tangent = |k: usize| unit(sub(line[(k + 1).min(n - 1)].0, line[k.saturating_sub(1)].0));
    // A direction across the tube, carried from ring to ring so the tube does not twist.
    let t0 = tangent(0);
    let mut side = unit(cross(t0, if t0[1].abs() < 0.9 { [0.0, 1.0, 0.0] } else { [1.0, 0.0, 0.0] }));
    let total: f64 = (1..n).map(|k| dot(sub(line[k].0, line[k - 1].0), sub(line[k].0, line[k - 1].0)).sqrt()).sum();
    let (mut points, mut ns, mut uvs, mut tris) = (Vec::new(), Vec::new(), Vec::new(), Vec::new());
    let mut along = 0.0;
    for k in 0..n {
        let t = tangent(k);
        side = unit(sub(side, mul(t, dot(side, t))));
        let other = cross(t, side);
        if k > 0 {
            along += dot(sub(line[k].0, line[k - 1].0), sub(line[k].0, line[k - 1].0)).sqrt();
        }
        for i in 0..=sides {
            let a = i as f64 / sides as f64 * std::f64::consts::TAU;
            let out = add(mul(side, a.cos()), mul(other, a.sin()));
            points.push(add(line[k].0, mul(out, line[k].1)));
            ns.push(out);
            uvs.push([i as f64 / sides as f64, along / total]);
        }
    }
    let at = |i: usize, k: usize| (k * (sides + 1) + i) as u32;
    for k in 0..n - 1 {
        for i in 0..sides {
            tris.push([at(i, k), at(i + 1, k), at(i + 1, k + 1)]);
            tris.push([at(i, k), at(i + 1, k + 1), at(i, k + 1)]);
        }
    }
    // Caps: a fan about each end's center, facing out along the path.
    for (k, facing) in [(0usize, -1.0), (n - 1, 1.0)] {
        if line[k].1 <= 1e-9 {
            continue;
        }
        let out = mul(tangent(k), facing);
        let center = points.len() as u32;
        points.push(line[k].0);
        ns.push(out);
        uvs.push([0.5, if k == 0 { 0.0 } else { 1.0 }]);
        for i in 0..sides {
            let (a, b) = (points.len() as u32, points.len() as u32 + 1);
            points.push(points[at(i, k) as usize]);
            points.push(points[at(i + 1, k) as usize]);
            ns.extend([out, out]);
            uvs.extend([[0.5, 0.0], [0.5, 0.0]]);
            tris.push(if facing > 0.0 { [center, a, b] } else { [center, b, a] });
        }
    }
    finish(points, ns, uvs, tris, key)
}

/// The triangles of a sheet or mesh shape (`None` for every other kind). Built once per description.
pub fn build(shape: &Shape) -> Result<Option<Arc<Built>>, String> {
    if !matches!(shape, Shape::Sheet { .. } | Shape::Mesh { .. } | Shape::Tube { .. } | Shape::Isosurface { .. } | Shape::Loft { .. } | Shape::Cage(_) | Shape::Patch(_) | Shape::Sweep { .. } | Shape::Geometry { .. }) {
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
        Shape::Tube { path, radius, straight, sides } => {
            if path.len() < 2 {
                return Err("`path` needs at least two [x, y, z] points".into());
            }
            if path.iter().flatten().any(|v| !v.is_finite()) {
                return Err("`path` has a value that is not a finite number".into());
            }
            let radii: Vec<f64> = match radius {
                super::Radius::One(r) => vec![*r; path.len()],
                super::Radius::Each(rs) if rs.len() == path.len() => rs.clone(),
                super::Radius::Each(rs) => return Err(format!("`radius` is one number, or one per point of `path` ({} points, {} radii)", path.len(), rs.len())),
            };
            if radii.iter().any(|r| !(*r >= 0.0 && r.is_finite())) || !radii.iter().any(|r| *r > 0.0) {
                return Err("`radius` is meters, 0 or more, and above 0 somewhere (0 at an end makes a point)".into());
            }
            tube(path, &radii, !*straight, sides.unwrap_or(12).clamp(3, 64) as usize, key)?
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
        Shape::Isosurface { .. } | Shape::Loft { .. } | Shape::Cage(_) | Shape::Patch(_) | Shape::Sweep { .. } | Shape::Geometry { .. } => pipeline::compile(shape, key)?,
        _ => unreachable!(),
    };
    let built = Arc::new(built);
    BUILT.with(|m| m.borrow_mut().insert(text, built.clone()));
    Ok(Some(built))
}

/// A subdivision level halves the maximum edge length of a linear triangle.
/// Use the projected diameter as a conservative initial edge estimate. Fall back
/// to the full mesh if fewer samples miss a feature entirely or change bounds.
pub(super) fn for_view(shape: &Shape, pixels: f64, full: Arc<Built>) -> Arc<Built> {
    let Shape::Geometry { modifiers, source } = shape else { return full };
    let mut coarse = modifiers.clone();
    for m in &mut coarse {
        if let Modifier::Subdivide { levels, pixel_size: Some(size), .. } = m {
            *levels = (*levels).min((pixels / *size).log2().ceil().max(1.) as u32);
        }
    }
    if &coarse == modifiers { return full; }
    let shape = Shape::Geometry { modifiers: coarse, source: source.clone() };
    let Ok(Some(reduced)) = build(&shape) else { return full };
    if (0..3).any(|i| (full.size[i] - reduced.size[i]).abs() > full.size[i] * 1e-6 + 1e-7) {
        return full;
    }
    reduced
}
