//! CPU-only selection diagnostic. Replay and triangulation are shared with
//! normal mesh lowering. The line overlay uses only original polygon edges.
use super::*;
use image::{Rgb, RgbImage};

const W: usize = 960;
const H: usize = 540;
const INK: Rgb<u8> = Rgb([30, 43, 53]);
const HOT: Rgb<u8> = Rgb([255, 108, 30]);

struct Panel {
    depth: Vec<f64>,
    pixels: RgbImage,
}

fn area2(a: V3, b: V3, p: V3) -> f64 {
    (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])
}
impl Panel {
    fn fill(&mut self, [a, b, c]: [V3; 3], selected: bool, work: &mut usize) -> Result<(), String> {
        let det = area2(a, b, c);
        if det.abs() < 1e-7 {
            return Ok(());
        }
        let range = |i: usize, end: usize| {
            let low = a[i].min(b[i]).min(c[i]).floor() as usize;
            let high = a[i].max(b[i]).max(c[i]).ceil() as usize;
            low..high.min(end)
        };
        let xr = range(0, W);
        let yr = range(1, H);
        *work = work
            .checked_sub(xr.len() * yr.len())
            .ok_or("preview exceeds the raster budget. Inspect an earlier step with before")?;
        let n = unit(cross(sub(b, a), sub(c, a)));
        let k = 0.64 + 0.36 * dot(n, [-0.4, -0.55, 0.73]).abs();
        let base = if selected {
            [255., 160., 62.]
        } else {
            [175., 195., 207.]
        };
        let color = Rgb(base.map(|x| (x * k) as u8));
        for y in yr {
            for x in xr.clone() {
                let p = [x as f64 + 0.5, y as f64 + 0.5, 0.];
                let v = area2(c, a, p) / det;
                let w = area2(a, b, p) / det;
                let u = 1. - v - w;
                if u.min(v).min(w) < -1e-8 {
                    continue;
                }
                let z = u * a[2] + v * b[2] + w * c[2];
                let slot = &mut self.depth[y * W + x];
                if z > *slot {
                    *slot = z;
                    self.pixels.put_pixel(x as u32, y as u32, color);
                }
            }
        }
        Ok(())
    }
    fn stroke(&mut self, a: V3, b: V3, r: f64, highlight: bool) {
        let length = (b[0] - a[0]).hypot(b[1] - a[1]).ceil() as i32;
        let steps = length.max(1);
        let pad = r.ceil() as i32;
        for i in 0..=steps {
            let p = add(a, mul(sub(b, a), i as f64 / steps as f64));
            let (x, y) = (p[0].round() as i32, p[1].round() as i32);
            if !(0..W as i32).contains(&x) || !(0..H as i32).contains(&y) {
                continue;
            }
            let hidden = p[2] + 2.5 < self.depth[y as usize * W + x as usize];
            if hidden && (!highlight || i % 17 < 10 && length > 0) {
                continue;
            }
            for dx in -pad..=pad {
                for dy in -pad..=pad {
                    if (dx * dx + dy * dy) as f64 > r * r {
                        continue;
                    }
                    if let Some(pixel) = self
                        .pixels
                        .get_pixel_mut_checked((x + dx) as u32, (y + dy) as u32)
                    {
                        if *pixel != HOT || !hidden {
                            *pixel = if hidden {
                                Rgb([174, 101, 78])
                            } else if highlight {
                                HOT
                            } else {
                                INK
                            };
                        }
                    }
                }
            }
        }
    }
}

pub(super) fn draw(mut p: Poly, idx: Index, selection: Selection) -> Result<RgbImage, String> {
    if p.triangles() > 100_000 || p.f.is_empty() {
        return Err("preview needs 1–100000 triangles. Try an earlier edit step".into());
    }
    p.flat = true; // The normal triangulator stores the source face index in groups.
    let data = p.into_data(&idx)?;
    let mut result = RgbImage::new(2 * W as u32, 2 * H as u32);
    let faces = selection.faces();
    let edges = selection.edges();
    let mut work = 90_000_000;
    for (n, (view, up)) in [
        ([0., 0., 1.], [0., 1., 0.]),
        ([1., 0., 0.], [0., 1., 0.]),
        ([0., 1., 0.], [0., 0., -1.]),
        ([1., 1., 1.], [0., 1., 0.]),
    ]
    .into_iter()
    .enumerate()
    {
        let forward = unit(view);
        let right = unit(cross(up, forward));
        let vertical = cross(right, forward);
        let mut pts: Vec<_> = data
            .points
            .iter()
            .map(|&v| [dot(right, v), dot(vertical, v), dot(forward, v)])
            .collect();
        let mut min = [f64::INFINITY; 3];
        let mut max = [f64::NEG_INFINITY; 3];
        for (_, v) in pts
            .iter()
            .enumerate()
            .filter(|(i, _)| !idx.around[*i].is_empty())
        {
            for k in 0..3 {
                min[k] = min[k].min(v[k]);
                max[k] = max[k].max(v[k]);
            }
        }
        let d = sub(max, min);
        let scale = 0.83 * (W as f64 / d[0].max(1e-12)).min(H as f64 / d[1].max(1e-12));
        let center = mul(add(max, min), 0.5);
        for v in &mut pts {
            *v = add(
                mul(sub(*v, center), scale),
                [W as f64 / 2., H as f64 / 2., 0.],
            );
        }
        let mut panel = Panel {
            depth: vec![f64::NEG_INFINITY; W * H],
            pixels: RgbImage::from_pixel(W as u32, H as u32, Rgb([243, 246, 247])),
        };
        for (tri, g) in data.triangles.iter().zip(&data.groups) {
            panel.fill(tri.map(|j| pts[j as usize]), faces.contains(g), &mut work)?;
        }
        for &(a, b) in idx.edges.keys() {
            let v = sub(pts[a as usize], pts[b as usize]);
            let charge = if edges.contains(&(a, b)) { 48 } else { 4 };
            work = work
                .checked_sub(charge * (1 + v[0].hypot(v[1]) as usize))
                .ok_or("preview exceeds the line budget. Inspect an earlier step with before")?;
            panel.stroke(pts[a as usize], pts[b as usize], 1., false);
        }
        for (a, b) in &edges {
            panel.stroke(pts[*a as usize], pts[*b as usize], 3.6, true);
        }
        for s in &selection.items {
            if let V(i) = s {
                let x = pts[*i as usize];
                panel.stroke(x, x, 8., true);
            }
        }
        // Small axis tripod. X red, Y green, Z blue.
        for (j, color) in [[217, 78, 63], [30, 150, 94], [58, 128, 212]]
            .into_iter()
            .enumerate()
        {
            for k in 0..=26 {
                let x = (47. + right[j] * k as f64).round() as u32;
                let y = (47. + vertical[j] * k as f64).round() as u32;
                for i in 0..4 {
                    for l in 0..4 {
                        panel.pixels.put_pixel(x + i, y + l, Rgb(color))
                    }
                }
            }
        }
        image::imageops::replace(
            &mut result,
            &panel.pixels,
            ((n % 2) * W) as i64,
            ((n / 2) * H) as i64,
        );
    }
    for y in 0..H * 2 {
        for x in W - 1..=W {
            result.put_pixel(x as u32, y as u32, Rgb([187, 199, 205]))
        }
    }
    for x in 0..W * 2 {
        for y in H - 1..=H {
            result.put_pixel(x as u32, y as u32, Rgb([187, 199, 205]))
        }
    }
    Ok(image::imageops::resize(
        &result,
        W as u32,
        H as u32,
        image::imageops::FilterType::Triangle,
    ))
}
