//! Perception: the model's eyes. Any texture of any frame, as pixels or as numbers.

use anyhow::{Context, Result};
use serde::Serialize;

use crate::exec::{Engine, Program};
use crate::sink::Present;

/// A texture read back to CPU memory.
pub struct Capture {
    pub node: String,
    pub width: u32,
    pub height: u32,
    /// Logical size in video pixels (differs from width/height under preview scale).
    pub logical: (f64, f64),
    /// Scene-linear premultiplied RGBA, row-major.
    pub linear: Vec<[f32; 4]>,
    /// Display-ready sRGB RGBA8 (over black).
    pub display: Vec<u8>,
}

fn srgb_decode(v: f32) -> f32 {
    if v <= 0.04045 {
        v / 12.92
    } else {
        ((v + 0.055) / 1.055).powf(2.4)
    }
}

fn srgb_encode(v: f32) -> f32 {
    let v = v.clamp(0.0, 1.0);
    if v <= 0.0031308 {
        v * 12.92
    } else {
        1.055 * v.powf(1.0 / 2.4) - 0.055
    }
}

/// Read back a node's texture (the graph output if `node` is None). The frame must already be rendered.
pub fn capture(engine: &Engine, program: &Program, node: Option<&str>) -> Result<Capture> {
    let id = node.unwrap_or(&program.graph.output).to_string();
    let info = program.texture(&id).with_context(|| {
        let textures: Vec<&str> = program
            .active_nodes()
            .into_iter()
            .filter(|n| program.texture(n).is_some())
            .collect();
        format!("no texture node {id:?}. Texture nodes in this graph: {}", textures.join(", "))
    })?;
    let (w, h) = (info.texture.width(), info.texture.height());
    let linear: Vec<[f32; 4]> = if info.float {
        let raw = engine.gpu.read_texture(info.texture, 8)?;
        raw.chunks_exact(8)
            .map(|p| {
                let f = |i: usize| half::f16::from_le_bytes([p[i], p[i + 1]]).to_f32();
                [f(0), f(2), f(4), f(6)]
            })
            .collect()
    } else {
        let raw = engine.gpu.read_texture(info.texture, 4)?;
        raw.chunks_exact(4)
            .map(|p| [srgb_decode(p[0] as f32 / 255.0), srgb_decode(p[1] as f32 / 255.0), srgb_decode(p[2] as f32 / 255.0), p[3] as f32 / 255.0])
            .collect()
    };
    let present = Present::new(&engine.gpu, w, h);
    present.draw(&engine.gpu, info.view);
    let display = engine.gpu.read_texture(&present.target, 4)?;
    Ok(Capture { node: id, width: w, height: h, logical: info.logical, linear, display })
}

/// Read a picture file as (width, height, RGBA8 exactly as stored).
pub fn read_rgba(path: &std::path::Path) -> Result<(u32, u32, Vec<u8>)> {
    let img = image::open(path).map_err(|e| anyhow::anyhow!("cannot read {}: {e}", path.display()))?.to_rgba8();
    let (w, h) = img.dimensions();
    Ok((w, h, img.into_raw()))
}

/// RGBA8 → PNG bytes.
pub fn encode_png(width: u32, height: u32, rgba: &[u8]) -> Result<Vec<u8>> {
    let mut out = Vec::new();
    let mut enc = png::Encoder::new(&mut out, width, height);
    enc.set_color(png::ColorType::Rgba);
    enc.set_depth(png::BitDepth::Eight);
    enc.set_compression(png::Compression::Fast);
    enc.write_header()?.write_image_data(rgba)?;
    Ok(out)
}

/// RGBA8 → JPEG bytes (alpha dropped), quality 1–100.
pub fn encode_jpeg(width: u32, height: u32, rgba: &[u8], quality: u8) -> Result<Vec<u8>> {
    let rgb: Vec<u8> = rgba.chunks_exact(4).flat_map(|p| [p[0], p[1], p[2]]).collect();
    let mut out = Vec::new();
    image::codecs::jpeg::JpegEncoder::new_with_quality(&mut out, quality.clamp(1, 100))
        .encode(&rgb, width, height, image::ExtendedColorType::Rgb8)
        .map_err(|e| anyhow::anyhow!("cannot encode JPEG: {e}"))?;
    Ok(out)
}

pub fn write_png(path: &str, width: u32, height: u32, rgba: &[u8]) -> Result<()> {
    if let Some(dir) = std::path::Path::new(path).parent() {
        if !dir.as_os_str().is_empty() {
            std::fs::create_dir_all(dir)?;
        }
    }
    let file = std::io::BufWriter::new(std::fs::File::create(path).with_context(|| format!("cannot write {path}"))?);
    let mut enc = png::Encoder::new(file, width, height);
    enc.set_color(png::ColorType::Rgba);
    enc.set_depth(png::BitDepth::Eight);
    enc.set_compression(png::Compression::Fast);
    enc.write_header()?.write_image_data(rgba)?;
    Ok(())
}

/// A rectangle in the capture's own pixels.
#[derive(Clone, Copy, Debug, Serialize)]
pub struct Region {
    pub x: u32,
    pub y: u32,
    pub w: u32,
    pub h: u32,
}

#[derive(Debug, Serialize)]
pub struct Stats {
    pub node: String,
    pub size: [u32; 2],
    pub region: Region,
    /// Linear RGBA.
    pub mean: [f32; 4],
    pub min: [f32; 4],
    pub max: [f32; 4],
    /// Mean display brightness 0–1 (what a viewer perceives; sRGB-encoded luma).
    pub brightness: f32,
    /// Standard deviation of display brightness: 0 = flat, >0.2 = high contrast.
    pub contrast: f32,
    /// Mean absolute Laplacian of display brightness: higher = more fine detail / sharper.
    pub sharpness: f32,
    /// Share of pixels per display-brightness bucket, dark → bright (8 buckets).
    pub histogram: [f32; 8],
    /// Fractions of the region, 0–1.
    pub black: f32,
    pub white: f32,
    /// Linear value above 1.0 in some channel: will clip unless tone-mapped.
    pub over_range: f32,
    pub transparent: f32,
    pub nan_or_inf: f32,
    /// Bounding box [x0, y0, x1, y1] of pixels that differ from the region's border color.
    pub content_bounds: Option<[u32; 4]>,
    /// Center of mass of that content.
    pub content_center: Option<[f32; 2]>,
    /// Fraction of the region covered by content.
    pub content_coverage: f32,
}

fn display_luma(p: &[f32; 4]) -> f32 {
    let l = 0.2126 * p[0].max(0.0) + 0.7152 * p[1].max(0.0) + 0.0722 * p[2].max(0.0);
    srgb_encode(l)
}

pub fn stats(cap: &Capture, region: Option<Region>) -> Result<Stats> {
    let r = region.unwrap_or(Region { x: 0, y: 0, w: cap.width, h: cap.height });
    anyhow::ensure!(
        r.w > 0 && r.h > 0 && r.x + r.w <= cap.width && r.y + r.h <= cap.height,
        "region {},{} {}x{} is outside the {}x{} texture",
        r.x, r.y, r.w, r.h, cap.width, cap.height
    );
    let n = (r.w * r.h) as f64;
    let at = |x: u32, y: u32| &cap.linear[(y * cap.width + x) as usize];

    let mut sum = [0f64; 4];
    let (mut min, mut max) = ([f32::MAX; 4], [f32::MIN; 4]);
    let (mut lsum, mut lsq) = (0f64, 0f64);
    let mut hist = [0u64; 8];
    let (mut black, mut white, mut over, mut transparent, mut bad) = (0u64, 0u64, 0u64, 0u64, 0u64);
    let mut luma = vec![0f32; (r.w * r.h) as usize];

    // Border color: the reference for "what is content".
    let mut border = [0f64; 3];
    let mut border_n = 0f64;
    for y in r.y..r.y + r.h {
        for x in r.x..r.x + r.w {
            let p = at(x, y);
            if p.iter().any(|v| !v.is_finite()) {
                bad += 1;
                continue;
            }
            for c in 0..4 {
                sum[c] += p[c] as f64;
                min[c] = min[c].min(p[c]);
                max[c] = max[c].max(p[c]);
            }
            let l = display_luma(p);
            luma[((y - r.y) * r.w + (x - r.x)) as usize] = l;
            lsum += l as f64;
            lsq += (l as f64) * (l as f64);
            hist[((l * 8.0) as usize).min(7)] += 1;
            black += (l < 0.02) as u64;
            white += (l > 0.98) as u64;
            over += (p[0] > 1.004 || p[1] > 1.004 || p[2] > 1.004) as u64;
            transparent += (p[3] < 0.01) as u64;
            if x == r.x || y == r.y || x == r.x + r.w - 1 || y == r.y + r.h - 1 {
                for c in 0..3 {
                    border[c] += srgb_encode(p[c]) as f64;
                }
                border_n += 1.0;
            }
        }
    }
    let good = (n - bad as f64).max(1.0);
    let mean_l = lsum / good;
    let contrast = (lsq / good - mean_l * mean_l).max(0.0).sqrt();

    let mut lap = 0f64;
    if r.w > 2 && r.h > 2 {
        for y in 1..r.h - 1 {
            for x in 1..r.w - 1 {
                let i = (y * r.w + x) as usize;
                let v = 4.0 * luma[i] - luma[i - 1] - luma[i + 1] - luma[i - r.w as usize] - luma[i + r.w as usize];
                lap += v.abs() as f64;
            }
        }
        lap /= ((r.w - 2) * (r.h - 2)) as f64;
    }

    let b = border.map(|v| (v / border_n.max(1.0)) as f32);
    let (mut x0, mut y0, mut x1, mut y1) = (u32::MAX, u32::MAX, 0u32, 0u32);
    let (mut cx, mut cy, mut cn) = (0f64, 0f64, 0f64);
    for y in r.y..r.y + r.h {
        for x in r.x..r.x + r.w {
            let p = at(x, y);
            if p.iter().any(|v| !v.is_finite()) {
                continue;
            }
            let d = (srgb_encode(p[0]) - b[0]).abs().max((srgb_encode(p[1]) - b[1]).abs()).max((srgb_encode(p[2]) - b[2]).abs());
            if d > 0.08 {
                x0 = x0.min(x);
                y0 = y0.min(y);
                x1 = x1.max(x);
                y1 = y1.max(y);
                cx += x as f64;
                cy += y as f64;
                cn += 1.0;
            }
        }
    }

    let f = |v: u64| (v as f64 / n) as f32;
    Ok(Stats {
        node: cap.node.clone(),
        size: [cap.width, cap.height],
        region: r,
        mean: sum.map(|s| (s / good) as f32),
        min,
        max,
        brightness: mean_l as f32,
        contrast: contrast as f32,
        sharpness: lap as f32,
        histogram: hist.map(|h| (h as f64 / good) as f32),
        black: f(black),
        white: f(white),
        over_range: f(over),
        transparent: f(transparent),
        nan_or_inf: f(bad),
        content_bounds: (cn > 0.0).then_some([x0, y0, x1 + 1, y1 + 1]),
        content_center: (cn > 0.0).then(|| [(cx / cn) as f32, (cy / cn) as f32]),
        content_coverage: (cn / n) as f32,
    })
}

impl std::fmt::Display for Stats {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        let pct = |v: f32| format!("{:.1}%", v * 100.0);
        writeln!(f, "node {:?}  {}x{}  region {},{} {}x{}", self.node, self.size[0], self.size[1], self.region.x, self.region.y, self.region.w, self.region.h)?;
        writeln!(f, "brightness {:.3}   contrast {:.3}   sharpness {:.4}   (brightness is as displayed, 0–1: sRGB-encoded, not linear)", self.brightness, self.contrast, self.sharpness)?;
        writeln!(f, "linear mean  rgba({:.3}, {:.3}, {:.3}, {:.3})", self.mean[0], self.mean[1], self.mean[2], self.mean[3])?;
        writeln!(f, "linear range r {:.3}..{:.3}  g {:.3}..{:.3}  b {:.3}..{:.3}  a {:.3}..{:.3}", self.min[0], self.max[0], self.min[1], self.max[1], self.min[2], self.max[2], self.min[3], self.max[3])?;
        let bars: Vec<String> = self.histogram.iter().map(|v| format!("{:>3.0}", v * 100.0)).collect();
        writeln!(f, "histogram    dark [{}] bright   (% of pixels per brightness bucket)", bars.join(" "))?;
        writeln!(f, "black {}   white {}   over-range {}   transparent {}   nan/inf {}", pct(self.black), pct(self.white), pct(self.over_range), pct(self.transparent), pct(self.nan_or_inf))?;
        match (self.content_bounds, self.content_center) {
            (Some(b), Some(c)) => writeln!(
                f,
                "content      x {}..{}  y {}..{}  center ({:.0}, {:.0})  covers {}   (pixels that differ from the border color)",
                b[0], b[2], b[1], b[3], c[0], c[1], pct(self.content_coverage)
            )?,
            _ => writeln!(f, "content      none — the region is one flat color")?,
        }
        let mut flags = Vec::new();
        if self.nan_or_inf > 0.0 {
            flags.push("NaN/Inf pixels: a kernel divides by zero or takes sqrt/log/pow of a negative");
        }
        if self.black > 0.98 {
            flags.push("almost entirely black");
        }
        if self.over_range > 0.02 {
            flags.push("values above 1.0 will clip on output: tone-map (e.g. aces()) or lower the intensity");
        }
        if self.contrast < 0.01 && self.black <= 0.98 {
            flags.push("flat: no visible detail");
        }
        for fl in flags {
            writeln!(f, "⚠ {fl}")?;
        }
        Ok(())
    }
}

/// One labelled frame of a contact sheet.
pub struct Tile {
    pub label: String,
    pub width: u32,
    pub height: u32,
    /// sRGB RGBA8.
    pub rgba: Vec<u8>,
}

/// Lay frames out in a grid with a caption under each: many moments of a video in one image.
pub fn contact_sheet(engine: &mut Engine, tiles: Vec<Tile>, columns: u32) -> Result<(u32, u32, Vec<u8>)> {
    use crate::vector::{TextLayout, TextStyle};
    use vello::kurbo::{Affine, Rect};
    use vello::peniko::{Blob, Color, Fill, ImageAlphaType, ImageBrush, ImageData, ImageFormat};

    anyhow::ensure!(!tiles.is_empty(), "no frames to put on the sheet");
    let (tw, th) = (tiles[0].width, tiles[0].height);
    let columns = columns.clamp(1, tiles.len() as u32);
    let rows = (tiles.len() as u32).div_ceil(columns);
    let (gap, caption) = (12u32, 34u32);
    let width = columns * tw + (columns + 1) * gap;
    let height = rows * (th + caption) + (rows + 1) * gap;

    let mut scene = vello::Scene::new();
    scene.fill(Fill::NonZero, Affine::IDENTITY, Color::from_rgb8(18, 18, 22), None, &Rect::new(0.0, 0.0, width as f64, height as f64));
    for (i, tile) in tiles.into_iter().enumerate() {
        let (col, row) = (i as u32 % columns, i as u32 / columns);
        let x = (gap + col * (tw + gap)) as f64;
        let y = (gap + row * (th + caption + gap)) as f64;
        let image = ImageData {
            data: Blob::new(std::sync::Arc::new(tile.rgba)),
            format: ImageFormat::Rgba8,
            alpha_type: ImageAlphaType::Alpha,
            width: tile.width,
            height: tile.height,
        };
        scene.draw_image(&ImageBrush::new(image), Affine::translate((x, y)));
        let style = TextStyle { size: 20.0, weight: 600.0, font: None, max_width: None, line_height: 1.2, letter_spacing: 0.0, align: parley::Alignment::Start };
        TextLayout::new(&mut engine.fonts, &tile.label, &style).draw(&mut scene, Affine::translate((x + 2.0, y + th as f64 + 6.0)), Color::from_rgb8(225, 225, 232));
    }
    let rgba = engine.render_scene(&scene, width, height)?;
    Ok((width, height, rgba))
}
