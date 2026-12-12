//! Masked multiscale weighted RGB error. At coarser scales normalize with
//! the mask, so unselected pixels cannot influence the score.
use anyhow::{ensure, Context, Result};
use image::RgbImage;
use scenewright::scene::verify::Reference;
use std::path::Path;
type Rgb = [f32; 3];
#[derive(Clone, Copy, Default)]
struct Pixel {
    delta: Rgb,
    weight: f32,
}
pub struct Target {
    width: usize,
    height: usize,
    pixels: Vec<Pixel>,
    edge: f64,
    levels: u32,
    linear: bool,
}
fn color(px: [u8; 3], linear: bool) -> Rgb {
    px.map(|v| {
        let x = v as f32 / 255.;
        if !linear {
            x
        } else if x <= 0.04045 {
            x / 12.92
        } else {
            ((x + 0.055) / 1.055).powf(2.4)
        }
    })
}
fn scale(p: &[Pixel], w: usize, h: usize) -> Vec<Pixel> {
    let next = w.div_ceil(2);
    let mut q = vec![Pixel::default(); next * h.div_ceil(2)];
    for (i, s) in p.iter().enumerate() {
        let t = &mut q[(i / w / 2) * next + (i % w / 2)];
        t.weight += s.weight;
        for c in 0..3 {
            t.delta[c] += s.weight * s.delta[c];
        }
    }
    for s in &mut q {
        if s.weight > 0. {
            for v in &mut s.delta {
                *v /= s.weight;
            }
        }
    }
    q
}

impl Target {
    pub fn new(r: &Reference, dir: &Path, src: &RgbImage) -> Result<Self> {
        let (w, h) = src.dimensions();
        let edge = r.edge_weight.unwrap_or(0.);
        let levels = r.pyramid_levels.unwrap_or(1);
        ensure!(
            (0.0..=1.).contains(&edge) && (1..=8).contains(&levels),
            "edgeWeight must be in 0..1 and pyramidLevels in 1..8"
        );
        let [x, y, width, height] = r.region.unwrap_or([0., 0., 1., 1.]);
        ensure!(
            x >= 0.
                && y >= 0.
                && width > 0.
                && height > 0.
                && x + width <= 1.00000001
                && y + height <= 1.00000001,
            "region expects normalized [left,top,width,height] inside the image"
        );
        let mask = if let Some(name) = &r.mask {
            let img =
                image::open(dir.join(name)).with_context(|| format!("reference mask {name}"))?;
            ensure!(
                img.width() as u64 * h as u64 == img.height() as u64 * w as u64,
                "mask aspect ratio must match the reference"
            );
            Some(
                img.resize_exact(w, h, image::imageops::FilterType::Triangle)
                    .to_luma8(),
            )
        } else {
            None
        };
        let mut pixels = Vec::with_capacity(w as usize * h as usize);
        for (i, j, p) in src.enumerate_pixels() {
            let (a, b) = ((i as f64 + 0.5) / w as f64, (j as f64 + 0.5) / h as f64);
            let selected = a >= x && a < x + width && b >= y && b < y + height;
            let weight = if selected {
                mask.as_ref()
                    .map_or(1., |m| m.get_pixel(i, j)[0] as f32 / 255.)
            } else {
                0.
            };
            pixels.push(Pixel {
                delta: color(p.0, r.linear),
                weight,
            });
        }
        ensure!(
            pixels.iter().any(|p| p.weight > 0.),
            "no pixels selected by region and mask"
        );
        Ok(Self {
            pixels,
            width: w as usize,
            height: h as usize,
            levels,
            edge,
            linear: r.linear,
        })
    }
    pub fn compare(mut self, actual: &RgbImage) -> Result<f64> {
        let (mut w, mut h) = (self.width, self.height);
        ensure!(
            actual.dimensions() == (w as u32, h as u32),
            "unexpected render size"
        );
        for (p, q) in self.pixels.iter_mut().zip(actual.pixels()) {
            let b = color(q.0, self.linear);
            for c in 0..3 {
                p.delta[c] -= b[c];
            }
        }
        let mut total = 0.;
        let mut scales = 0;
        let mut p = self.pixels;
        for level in 0..self.levels {
            let (mut sum, mut mass, mut ds, mut dm) = (0., 0., 0., 0.);
            for (i, px) in p.iter().enumerate() {
                if px.weight == 0. {
                    continue;
                }
                mass += px.weight as f64;
                sum += px.weight as f64 * px.delta.iter().map(|v| (*v as f64).powi(2)).sum::<f64>();
                if self.edge > 0. {
                    for neighbor in [(i % w > 0).then(|| i - 1), (i >= w).then(|| i - w)]
                        .into_iter()
                        .flatten()
                    {
                        let q = p[neighbor];
                        let m = q.weight.min(px.weight) as f64;
                        dm += m;
                        ds += m
                            * (0..3)
                                .map(|c| ((px.delta[c] - q.delta[c]) as f64).powi(2))
                                .sum::<f64>();
                    }
                }
            }
            let mse = sum / (3. * mass);
            let grad = if dm > 0. { ds / (12. * dm) } else { mse };
            total += (1. - self.edge) * mse + self.edge * grad;
            scales += 1;
            if level + 1 == self.levels || w == 1 && h == 1 {
                break;
            }
            p = scale(&p, w, h);
            w = w.div_ceil(2);
            h = h.div_ceil(2);
        }
        Ok((total / scales as f64).sqrt())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn coarse_filter_excludes_outside_changes() {
        let mut frame = RgbImage::from_pixel(20, 12, image::Rgb([90, 90, 90]));
        let spec:Reference=serde_json::from_value(json!({"image":"test.png","maxRmse":0.01,"region":[0,0,0.5,1],"edgeWeight":0.7,"pyramidLevels":4,"linear":true})).unwrap();
        let target = frame.clone();
        let compare = |actual: &RgbImage| {
            Target::new(&spec, Path::new("."), &target)
                .unwrap()
                .compare(actual)
                .unwrap()
        };
        frame.put_pixel(10, 2, image::Rgb([0, 240, 255]));
        assert_eq!(compare(&frame), 0.);
        frame.put_pixel(9, 2, image::Rgb([0, 240, 255]));
        assert!(compare(&frame) > 0.01);
    }
}
