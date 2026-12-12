//! Native render primitives have their own chart conventions in stage.ts.
//! Keep those when displacement moves tessellation onto the CPU. Geometry
//! programs retain their existing authoring charts and crease behavior.
use super::{cuboid, source_data, unit, Built, Data, Shape, TAU};

pub(in crate::scene) fn primitive_for_relief(shape: &Shape) -> Result<Built, String> {
    let mut data = match shape {
        Shape::Box { size, radius, soft } => cuboid(*size, *radius, *soft, true),
        _ => source_data(shape)?,
    };
    match shape {
        Shape::Cylinder {
            radius,
            height,
            top_radius,
        } => cylinder(&mut data, *radius, top_radius.unwrap_or(*radius), *height),
        Shape::Cone { radius, height } => cylinder(&mut data, *radius, 0., *height),
        Shape::Sphere { .. } => {
            let mut ns = Vec::with_capacity(data.triangles.len());
            for (tri, uv) in data.triangles.iter().zip(&mut data.uv) {
                let p = tri.map(|i| data.points[i as usize]);
                // Stage sweeps north to south. At each pole the nondegenerate
                // triangle uses the opposite end of its longitude interval.
                for i in 0..3 {
                    if p[i][0] == 0. && p[i][2] == 0. {
                        let a = uv[(i + 1) % 3][0];
                        let b = uv[(i + 2) % 3][0];
                        uv[i][0] = if p[i][1] > 0. { a.min(b) } else { a.max(b) };
                    }
                }
                ns.push(p.map(unit));
            }
            data.shading = Some(ns);
        }
        Shape::Torus { radius, .. } => {
            // stage.ts measures V in the direction of increasing tube angle.
            for uv in data.uv.iter_mut().flatten() {
                uv[1] = 1. - uv[1];
            }
            let ns: Vec<_> = data
                .points
                .iter()
                .map(|&[x, y, z]| {
                    let r = x.hypot(z);
                    unit([x - radius * x / r, y, z - radius * z / r])
                })
                .collect();
            data.shading = Some(
                data.triangles
                    .iter()
                    .map(|tri| tri.map(|i| ns[i as usize]))
                    .collect(),
            );
        }
        _ => {}
    }
    // This mesh is temporary. Its displaced output has a content-derived key.
    data.pack(String::new())
}

fn cylinder(data: &mut Data, bottom: f64, top: f64, height: f64) {
    let mut ns = Vec::with_capacity(data.triangles.len());
    for (tri, uv) in data.triangles.iter().zip(&mut data.uv) {
        let p = tri.map(|i| data.points[i as usize]);
        let y = p[0][1];
        if p[1][1] == y && p[2][1] == y {
            // Caps have separate planar charts, including a single center UV.
            let r = if y > 0. { top } else { bottom };
            *uv = p.map(|[x, _, z]| [0.5 + 0.5 * x / r, 0.5 + 0.5 * z / r]);
            ns.push([[0., y.signum(), 0.]; 3]);
        } else {
            // The side uses the full V interval irrespective of cap count.
            ns.push([0, 1, 2].map(|i| {
                uv[i][1] = if p[i][1] > 0. { 0. } else { 1. };
                let (s, c) = (uv[i][0].fract() * TAU).sin_cos();
                unit([s, (bottom - top) / height, c])
            }));
        }
    }
    data.shading = Some(ns);
}
