//! Virtual material images. Each source owns a complete pyramid in its own pixel
//! coordinates. The indirection table and the resident pages share one GPU binding.
//! Every physical page has a 1-texel border so hardware bilinear filtering works
//! across page boundaries. Small mip tails share physical pages.
use crate::{graph::PictureNode, media::PictureTexture};
use anyhow::{ensure, Context, Result};
use half::f16;
use image::ImageDecoder;
use serde::{Deserialize, Serialize};
use std::path::Path;

const BLOCK: u32 = 128;
const CORE: u32 = BLOCK - 2;
const RECORD: u32 = 18;
const MIB: u64 = 1 << 20;
const MAX_PIXELS: u64 = 128 * MIB;
const MAX_EDGE: u32 = 65535;

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Source {
    pub src: String,
    pub data: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub udim: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub max_size: Option<u32>,
    /// Maps with no priority are pinned at full author-requested resolution.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub priority: Option<f32>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MapInfo {
    pub file: String,
    pub data: bool,
    pub udim: Option<u32>,
    pub source: [u32; 2],
    pub resident: [u32; 2],
    pub levels: u32,
    pub priority: Option<f32>,
    pub pages: u32,
}
struct Level {
    width: u32,
    height: u32,
    table: u32,
}
#[derive(Clone, Copy)]
struct Slot {
    block: u32,
    x: u32,
    y: u32,
}
#[derive(Default)]
struct Pool {
    blocks: u32,
    // (block number, next available slot), indexed by log2(side).
    tails: [(u32, u32); 8],
    slots: Vec<Slot>,
}
impl Pool {
    fn add(&mut self, w: u32, h: u32) {
        let side = (w.max(h) + 2).max(8).next_power_of_two();
        let per = BLOCK / side;
        let (block, i) = &mut self.tails[side.ilog2() as usize];
        if *i == 0 {
            *block = self.blocks;
            self.blocks += 1;
        }
        self.slots.push(Slot {
            block: *block,
            x: (*i % per) * side,
            y: (*i / per) * side,
        });
        *i = (*i + 1) % (per * per);
    }
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Layout {
    pub width: u32,
    pub height: u32,
    pub bytes: u64,
    #[serde(rename = "budgetMiB")]
    pub budget_mib: u32,
    pub maps: Vec<MapInfo>,
    #[serde(skip)]
    levels: Vec<Vec<Level>>,
    #[serde(skip)]
    pool: Pool,
    #[serde(skip)]
    header: u32,
}
/// One header and allocation check for planning, residency and displacement.
/// Reserve the decoded output before any pixel allocation, just as ImageReader
/// does, but allow the full advertised pixel count for 16-bit RGBA maps.
fn checked_decoder(path: &Path) -> Result<impl ImageDecoder> {
    #[cfg(not(target_arch = "wasm32"))]
    let stream = std::io::BufReader::new(std::fs::File::open(path)?);
    #[cfg(target_arch = "wasm32")]
    let stream = std::io::Cursor::new(crate::files::read(path)?);
    let mut reader = image::ImageReader::new(stream).with_guessed_format()?;
    let mut limits = image::Limits::default();
    limits.max_alloc = Some(MAX_PIXELS * 8);
    reader.limits(limits.clone());
    let mut decoder = reader.into_decoder()?;
    let (w, h) = decoder.dimensions();
    let pixels = w as u64 * h as u64;
    ensure!(
        pixels > 0 && w.max(h) <= MAX_EDGE && pixels <= MAX_PIXELS,
        "image dimensions {w}x{h} outside decoding budget (128 megapixels, longest edge {MAX_EDGE})"
    );
    ensure!(
        pixels <= (isize::MAX as u64) / 16,
        "image dimensions {w}x{h} exceed this platform's float image capacity"
    );
    limits
        .reserve(decoder.total_bytes())
        .context("decoded material image exceeds 1024 MiB")?;
    decoder.set_limits(limits)?;
    Ok(decoder)
}

/// Perform caller-specific checks on this exact header. In particular a file
/// replaced after planning cannot cause a larger image to be decoded first.
pub(crate) fn decode_image(
    path: &Path,
    validate: impl FnOnce(u32, u32) -> Result<()>,
) -> Result<image::DynamicImage> {
    let decoder = checked_decoder(path)?;
    let (w, h) = decoder.dimensions();
    validate(w, h)?;
    Ok(image::DynamicImage::from_decoder(decoder)?)
}

pub fn layout(sources: &[Source], budget: Option<u32>, max_dimension: u32) -> Result<Layout> {
    let budget = budget.unwrap_or(1024);
    ensure!(
        (1..=2048).contains(&budget),
        "textureBudgetMiB expects 1..2048"
    );
    ensure!(
        !sources.is_empty() && sources.len() <= 32768,
        "a page table needs 1 to 32768 map sources"
    );
    let sizes: Vec<_> = sources
        .iter()
        .map(|s| {
            ensure!(
                s.priority.is_none_or(|v| (0.0625..=16.).contains(&v)),
                "texture priority must be in 0.0625..16"
            );
            checked_decoder(Path::new(&s.src))
                .map(|reader| reader.dimensions())
                .with_context(|| format!("reading material map {}", s.src))
        })
        .collect::<Result<_>>()?;
    let plan = |ceiling| place(sources, &sizes, budget, max_dimension, ceiling);
    let initial = plan(None);
    if initial.is_ok() || !sources.iter().any(|s| s.priority.is_some()) {
        return initial;
    }
    // Find the highest common priority-adjusted texel density that fits
    // without altering any pinned source. Keep mip dimensions discrete.
    let mut best = plan(Some(0))
        .context("even the coarsest permitted mip levels do not fit. Check pinned maps")?;
    let (mut lo, mut hi) = (0u32, 65535 * 16 + 1);
    while hi - lo > 1 {
        let mid = lo + (hi - lo) / 2;
        match plan(Some(mid)) {
            Ok(candidate) => {
                lo = mid;
                best = candidate;
            }
            Err(_) => hi = mid,
        }
    }
    Ok(best)
}

fn place(
    sources: &[Source],
    sizes: &[(u32, u32)],
    budget: u32,
    max_dimension: u32,
    ceiling: Option<u32>,
) -> Result<Layout> {
    let mut pool = Pool::default();
    let mut maps = Vec::new();
    let mut levels = Vec::new();
    let base = sources.len() as u32 * RECORD;
    for (source, &(w, h)) in sources.iter().zip(sizes) {
        let path = &source.src;
        let max = source.max_size.unwrap_or(MAX_EDGE);
        ensure!(
            (1..=MAX_EDGE).contains(&max),
            "{path}: maxSize must be in 1..65535"
        );
        ensure!(
            source.udim.is_none_or(|v| (1001..=1999).contains(&v)),
            "{path}: invalid UDIM number"
        );
        let max = match (ceiling, source.priority) {
            (Some(cap), Some(priority)) => max.min(((cap as f32 * priority) as u32).max(1)),
            _ => max,
        };
        let mut width = w;
        let mut height = h;
        while width.max(height) > max {
            width = (width / 2).max(1);
            height = (height / 2).max(1);
        }
        let resident = [width, height];
        let mut chain = Vec::new();
        let start = pool.slots.len();
        loop {
            let table = base + pool.slots.len() as u32;
            chain.push(Level {
                width,
                height,
                table,
            });
            for y in (0..height).step_by(CORE as usize) {
                for x in (0..width).step_by(CORE as usize) {
                    pool.add((width - x).min(CORE), (height - y).min(CORE));
                }
            }
            ensure!(pool.blocks<=131072 && pool.slots.len() <= 1_450_000,
                "texture pages exceed device address capacity near {path}. Limit individual maps with textures.maxSize");
            if width == 1 && height == 1 {
                break;
            }
            width = (width / 2).max(1);
            height = (height / 2).max(1);
        }
        maps.push(MapInfo {
            file: source.src.clone(),
            data: source.data,
            udim: source.udim,
            source: [w, h],
            resident,
            priority: source.priority,
            levels: chain.len() as u32,
            pages: (pool.slots.len() - start) as u32,
        });
        levels.push(chain);
    }
    let max = max_dimension.min(16384);
    let texels = base + pool.slots.len() as u32;
    let (width,height,header)=(1..=max/BLOCK).filter_map(|cols|{
        let width=cols*BLOCK;
        let header=texels.div_ceil(width).next_multiple_of(8);
        let height=header+pool.blocks.div_ceil(cols)*BLOCK;
        (height<=max).then_some((width,height,header))
    }).min_by_key(|&(w,h,_)|(w*h,w.abs_diff(h))).context("resident texture set exceeds the GPU dimension limit. Use textures.maxSize on lower priority maps")?;
    let bytes = width as u64 * height as u64 * 8;
    ensure!(bytes<=budget as u64*MIB,
        "material pages require {} MiB (render.textureBudgetMiB is {budget}). Set textures.maxSize on selected materials or raise the budget. No source was silently resized",bytes.div_ceil(MIB));
    Ok(Layout {
        width,
        height,
        bytes,
        budget_mib: budget,
        maps,
        levels,
        pool,
        header,
    })
}
type Pixel = [f32; 4];

fn decode(map: &MapInfo) -> Result<Vec<f32>> {
    let img = decode_image(Path::new(&map.file), |w, h| {
        ensure!(
            [w, h] == map.source,
            "material image changed while loading {}",
            map.file
        );
        Ok(())
    })?;
    let hdr = matches!(
        img.color(),
        image::ColorType::Rgb32F | image::ColorType::Rgba32F
    );
    let mut floats = img.into_rgba32f().into_raw();
    if !map.data {
        for px in floats.chunks_exact_mut(4) {
            let a = px[3];
            for v in &mut px[..3] {
                let x = *v;
                *v = a * if hdr {
                    x
                } else if x <= 0.04045 {
                    x / 12.92
                } else {
                    ((x + 0.055) / 1.055).powf(2.4)
                };
            }
        }
    }
    Ok(floats)
}

/// Exact box integral. Odd trailing rows and columns contribute their proper
/// weight even for a panoramic image whose short axis has reached 1 texel.
fn reduce(src: &[Pixel], w: u32, h: u32) -> Vec<Pixel> {
    let (tw, th) = ((w / 2).max(1), (h / 2).max(1));
    let mut dst = Vec::with_capacity((tw * th) as usize);
    for y in 0..th {
        for x in 0..tw {
            let mut v = [0.; 4];
            let (x0, x1, y0, y1) = (x * w, (x + 1) * w, y * h, (y + 1) * h);
            for sy in y0 / th..y1.div_ceil(th) {
                let wy = (y1.min((sy + 1) * th) - y0.max(sy * th)) as f32;
                for sx in x0 / tw..x1.div_ceil(tw) {
                    let wx = (x1.min((sx + 1) * tw) - x0.max(sx * tw)) as f32;
                    let a = wx * wy / ((w * h) as f32);
                    let p = src[(sy * w + sx) as usize];
                    for i in 0..4 {
                        v[i] += p[i] * a;
                    }
                }
            }
            dst.push(v);
        }
    }
    dst
}

fn write(bytes: &mut [u8], pixel: u32, value: Pixel) {
    let i = pixel as usize * 8;
    for (out, channel) in bytes[i..i + 8].chunks_exact_mut(2).zip(value) {
        out.copy_from_slice(&f16::from_f32(channel.clamp(-65504., 65504.)).to_le_bytes());
    }
}

impl Layout {
    fn origin(&self, i: usize) -> (u32, u32) {
        let slot = self.pool.slots[i];
        let cols = self.width / BLOCK;
        (
            (slot.block % cols) * BLOCK + slot.x,
            self.header + (slot.block / cols) * BLOCK + slot.y,
        )
    }
    fn pack(&self) -> Result<Vec<u8>> {
        let mut out = vec![0; self.bytes as usize];
        let base = self.maps.len() as u32 * RECORD;
        for (i, (map, levels)) in self.maps.iter().zip(&self.levels).enumerate() {
            let [mut w, mut h] = map.source;
            let mut pixels = decode(map).with_context(|| format!("decoding {}", map.file))?;
            while [w, h] != map.resident {
                pixels = reduce(pixels.as_chunks::<4>().0, w, h).into_flattened();
                w = (w / 2).max(1);
                h = (h / 2).max(1);
            }
            let record = i as u32 * RECORD;
            write(
                &mut out,
                record,
                [
                    (w % 1024) as f32,
                    (w / 1024) as f32,
                    (h % 1024) as f32,
                    (h / 1024) as f32,
                ],
            );
            for (k, level) in levels.iter().enumerate() {
                if k != 0 {
                    pixels = reduce(pixels.as_chunks::<4>().0, w, h).into_flattened();
                    w = level.width;
                    h = level.height;
                }
                let mut at = level.table;
                write(
                    &mut out,
                    record + 1 + k as u32,
                    [
                        (at % 1024) as f32,
                        (at / 1024) as f32,
                        (map.levels - 1) as f32,
                        map.udim.unwrap_or(0) as f32,
                    ],
                );
                let index = |i: i32, len: u32| {
                    if map.udim.is_some() {
                        i.clamp(0, len as i32 - 1) as u32
                    } else {
                        i.rem_euclid(len as i32) as u32
                    }
                };
                for y in (0..h).step_by(CORE as usize) {
                    for x in (0..w).step_by(CORE as usize) {
                        let (ox, oy) = self.origin((at - base) as usize);
                        write(&mut out, at, [(ox / 8) as f32, (oy / 8) as f32, 0., 0.]);
                        at += 1;
                        for v in 0..(h - y).min(CORE) + 2 {
                            let sy = index((y + v) as i32 - 1, h);
                            let start = (oy + v) * self.width + ox;
                            for u in 0..(w - x).min(CORE) + 2 {
                                let sx = index((x + u) as i32 - 1, w);
                                write(
                                    &mut out,
                                    start + u,
                                    pixels.as_chunks::<4>().0[(sy * w + sx) as usize],
                                );
                            }
                        }
                    }
                }
            }
        }
        Ok(out)
    }
}

pub(crate) fn load(p: &PictureNode, max_dimension: u32) -> Result<PictureTexture> {
    let plan = layout(&p.pages, p.budget, max_dimension)?;
    Ok(PictureTexture {
        width: plan.width,
        height: plan.height,
        bytes: plan.pack()?,
        hdr: true,
    })
}
/// Used when exporting a WebGPU film. Keep the native table and all data channels.
pub fn web(sources: &[Source], budget: Option<u32>) -> Result<(u32, u32, Vec<u8>)> {
    let plan = layout(sources, budget, 8192)?;
    Ok((plan.width, plan.height, plan.pack()?))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn sixteen_bit_headers_use_the_pixel_budget_before_decoding() {
        let path = std::env::temp_dir().join(format!("sw-page-header-{}.png", std::process::id()));
        // Declare large dimensions without allocating or encoding any pixels.
        let header = |w, h| {
            let mut enc = png::Encoder::new(std::fs::File::create(&path).unwrap(), w, h);
            enc.set_color(png::ColorType::Rgba);
            enc.set_depth(png::BitDepth::Sixteen);
            let mut writer = enc.write_header().unwrap();
            writer.write_chunk(png::chunk::IDAT, &[]).unwrap();
        };
        header(12288, 8192);
        assert_eq!(checked_decoder(&path).unwrap().total_bytes(), 768 * MIB);
        let err = decode_image(&path, |w, h| {
            ensure!([w, h] == [1, 1], "source was replaced");
            Ok(())
        })
        .unwrap_err();
        assert!(err.to_string().contains("source was replaced"));
        header(16385, 8192);
        assert!(checked_decoder(&path).is_err());
        header(65536, 1);
        assert!(checked_decoder(&path).is_err());

        // A real decode keeps the low byte of a 16-bit data channel.
        image::ImageBuffer::from_pixel(1, 1, image::Rgba([12345u16, 34567, 0, 65535]))
            .save(&path)
            .unwrap();
        let image = decode_image(&path, |_, _| Ok(())).unwrap().into_rgba32f();
        assert!((image.get_pixel(0, 0)[1] - 34567. / 65535.).abs() < 1e-6);
        std::fs::remove_file(path).unwrap();
    }

    fn texel(buf: &[u8], i: u32) -> Pixel {
        std::array::from_fn(|k| {
            let j = i as usize * 8 + k * 2;
            f16::from_le_bytes([buf[j], buf[j + 1]]).to_f32()
        })
    }
    #[test]
    fn fixed_and_optional_maps_share_a_hard_budget() {
        let file = std::env::temp_dir().join(format!("sw-pages-fixed-{}.png", std::process::id()));
        image::RgbImage::new(1024, 1024).save(&file).unwrap();
        let mut s = Source {
            src: file.to_string_lossy().into_owned(),
            data: false,
            max_size: None,
            udim: None,
            priority: None,
        };
        let mut maps = vec![s.clone()];
        s.priority = Some(1.);
        maps.push(s.clone());
        s.priority = Some(0.25);
        maps.push(s);
        let full = layout(&maps, None, 8192).unwrap();
        assert!(full.maps.iter().all(|s| s.resident == [1024, 1024]));
        let reduced = layout(&maps, Some(18), 8192).unwrap();
        assert!(reduced.bytes <= 18 * MIB);
        assert_eq!(reduced.maps[0].resident, [1024, 1024]);
        assert!(reduced.maps[1].resident[0] > reduced.maps[2].resident[0]);
        assert!(layout(&maps, Some(3), 8192).is_err());
        std::fs::remove_file(file).unwrap();
    }

    #[test]
    fn borders_and_mip_tails_follow_source_addresses() {
        let p = std::env::temp_dir().join(format!("sw-page-borders-{}.png", std::process::id()));
        image::RgbaImage::from_fn(257, 7, |x, y| {
            image::Rgba([(x % 255) as u8, y as u8, 220, 19])
        })
        .save(&p)
        .unwrap();
        let mut s = Source {
            src: p.to_string_lossy().into_owned(),
            data: true,
            max_size: None,
            priority: None,
            udim: None,
        };
        let mut maps = vec![s.clone(); 39];
        s.udim = Some(1018);
        maps.push(s.clone());
        let l = layout(&maps, None, 8192).unwrap();
        assert_eq!(l.maps.len(), 40);
        let bytes = l.pack().unwrap();
        let read = |id: u32, level: u32, b: u32, x: u32, y: u32| {
            let m = texel(&bytes, id * RECORD + 1 + level);
            let page = texel(&bytes, (m[0] + m[1] * 1024.) as u32 + b);
            texel(
                &bytes,
                page[0] as u32 * 8 + x + (page[1] as u32 * 8 + y) * l.width,
            )
        };
        let u = |v: f32| (v * 255.).round() as u32;
        // First and last real columns plus a halo on each side.
        assert_eq!(u(read(0, 0, 0, 0, 1)[0]), 1);
        assert_eq!(u(read(39, 0, 0, 0, 1)[0]), 0);
        assert_eq!(read(0, 0, 0, 127, 1), read(0, 0, 1, 1, 1));
        assert_eq!(read(0, 0, 1, 0, 1), read(0, 0, 0, 126, 1));
        assert_eq!(u(read(39, 0, 2, 6, 1)[0]), 1);
        let last = read(39, 8, 0, 1, 1);
        assert_eq!(u(last[1]), 3);
        assert_eq!(u(last[3]), 19);
        assert!((last[0] - (254. * 255. / 2. + 1.) / 257. / 255.).abs() < 0.0005);
        assert!(layout(&maps, Some(1), 8192).is_err());
        s.max_size = Some(128);
        let l = layout(&[s], None, 8192).unwrap();
        assert_eq!(l.maps[0].resident, [128, 3]);
        std::fs::remove_file(p).unwrap();
    }

    #[test]
    fn registered_set_keeps_full_size_and_color_decodes_before_filtering() {
        let p = std::env::temp_dir().join(format!("sw-page-map-{}.png", std::process::id()));
        image::RgbaImage::from_fn(4096, 8, |x, _| {
            if x % 2 == 0 {
                image::Rgba([255, 128, 0, 255])
            } else {
                image::Rgba([0, 0, 255, 0])
            }
        })
        .save(&p)
        .unwrap();
        let s = Source {
            src: p.to_string_lossy().into_owned(),
            data: false,
            max_size: None,
            priority: None,
            udim: None,
        };
        let l = layout(&[s], None, 8192).unwrap();
        let out = l.pack().unwrap();
        assert_eq!(l.maps[0].resident, [4096, 8]);
        let (x, y) = l.origin((l.levels[0][1].table - RECORD) as usize);
        let filtered = texel(&out, (y + 1) * l.width + x + 1);
        assert_eq!(filtered[0], 0.5);
        assert!((filtered[1] - 0.10793).abs() < 0.0002);
        assert_eq!(filtered[2], 0.);
        assert_eq!(filtered[3], 0.5);
        std::fs::remove_file(p).unwrap();
    }
}
