//! Data files that fill buffers: raw numbers and Gaussian splat captures.
//!
//! A graph names the file and its format; the bytes are read here when the graph is compiled,
//! and kept for the life of the process so a script that is re-run does not read them again.

use std::collections::HashMap;
use std::path::Path;
use std::sync::{Arc, Mutex, OnceLock};

use anyhow::{bail, ensure, Context, Result};

/// A data file as the bytes a buffer holds.
pub struct Asset {
    pub bytes: Vec<u8>,
    /// How many elements the file holds.
    pub count: u64,
    /// Bytes per element.
    pub stride: u32,
    /// Axis-aligned box around the content, if the format has positions.
    pub bounds: Option<[[f32; 3]; 2]>,
}

/// Bytes of one packed splat: `struct Splat { pos_opacity: vec4f, cov_a: vec4f, cov_b: vec4f, color: vec4f }`.
pub const SPLAT_BYTES: u32 = 64;

type Key = (String, String, std::time::SystemTime);

fn cache() -> &'static Mutex<HashMap<Key, Arc<Asset>>> {
    static CACHE: OnceLock<Mutex<HashMap<Key, Arc<Asset>>>> = OnceLock::new();
    CACHE.get_or_init(Default::default)
}

/// Read `path` as `format`: "f32" / "u32" (raw little-endian numbers) or "splats" (a Gaussian
/// splat capture: the .ply written by 3D Gaussian Splatting trainers, or a .splat file).
pub fn load(format: &str, path: &Path) -> Result<Arc<Asset>> {
    let modified = crate::files::modified(path)?;
    let key = (format.to_string(), path.to_string_lossy().into_owned(), modified);
    if let Some(hit) = cache().lock().unwrap().get(&key) {
        return Ok(hit.clone());
    }
    let data = crate::files::read(path)?;
    let asset = match format {
        "f32" | "u32" => {
            ensure!(data.len() % 4 == 0, "{} holds {} bytes, which is not a whole number of 4-byte values", path.display(), data.len());
            Asset { count: data.len() as u64 / 4, bytes: data, stride: 4, bounds: None }
        }
        "splats" => {
            if data.starts_with(b"ply") {
                splats_from_ply(&data).with_context(|| format!("{}", path.display()))?
            } else {
                splats_from_splat(&data).with_context(|| format!("{}", path.display()))?
            }
        }
        other => bail!("unknown data format {other:?}; formats: f32, u32, splats"),
    };
    let asset = Arc::new(asset);
    cache().lock().unwrap().insert(key, asset.clone());
    Ok(asset)
}

fn srgb_to_linear(v: f32) -> f32 {
    let v = v.clamp(0.0, 1.0);
    if v <= 0.04045 {
        v / 12.92
    } else {
        ((v + 0.055) / 1.055).powf(2.4)
    }
}

/// One splat → 64 bytes. `rot` is a quaternion (w, x, y, z); `scale` the three standard deviations.
fn pack(out: &mut Vec<u8>, pos: [f32; 3], opacity: f32, scale: [f32; 3], rot: [f32; 4], srgb: [f32; 3]) {
    let n = (rot[0] * rot[0] + rot[1] * rot[1] + rot[2] * rot[2] + rot[3] * rot[3]).sqrt().max(1e-12);
    let (w, x, y, z) = (rot[0] / n, rot[1] / n, rot[2] / n, rot[3] / n);
    // Rotation matrix columns scaled by the deviations: M = R·S, covariance = M·Mᵀ.
    let r = [
        [1.0 - 2.0 * (y * y + z * z), 2.0 * (x * y - w * z), 2.0 * (x * z + w * y)],
        [2.0 * (x * y + w * z), 1.0 - 2.0 * (x * x + z * z), 2.0 * (y * z - w * x)],
        [2.0 * (x * z - w * y), 2.0 * (y * z + w * x), 1.0 - 2.0 * (x * x + y * y)],
    ];
    let m = |i: usize, j: usize| r[i][j] * scale[j];
    let cov = |i: usize, j: usize| m(i, 0) * m(j, 0) + m(i, 1) * m(j, 1) + m(i, 2) * m(j, 2);
    let row = [
        pos[0], pos[1], pos[2], opacity,
        cov(0, 0), cov(0, 1), cov(0, 2), 0.0,
        cov(1, 1), cov(1, 2), cov(2, 2), 0.0,
        srgb_to_linear(srgb[0]), srgb_to_linear(srgb[1]), srgb_to_linear(srgb[2]), 0.0,
    ];
    for v in row {
        out.extend_from_slice(&v.to_le_bytes());
    }
}

fn grow(bounds: &mut [[f32; 3]; 2], p: [f32; 3]) {
    for k in 0..3 {
        bounds[0][k] = bounds[0][k].min(p[k]);
        bounds[1][k] = bounds[1][k].max(p[k]);
    }
}

const EMPTY: [[f32; 3]; 2] = [[f32::INFINITY; 3], [f32::NEG_INFINITY; 3]];

/// The .ply a 3D Gaussian Splatting trainer writes: per splat a position, a color as the
/// constant spherical-harmonic term, an opacity before its sigmoid, log-scales and a quaternion.
fn splats_from_ply(data: &[u8]) -> Result<Asset> {
    let end = data.windows(11).position(|w| w == b"end_header\n").context("not a PLY file: no end_header")?;
    let header = std::str::from_utf8(&data[..end]).context("the PLY header is not text")?;
    let body = &data[end + 11..];
    ensure!(header.lines().any(|l| l.trim() == "format binary_little_endian 1.0"), "only binary little-endian PLY files are read (this one is {:?})", header.lines().find(|l| l.starts_with("format")).unwrap_or("of an unknown format"));
    let mut count = 0usize;
    let mut in_vertex = false;
    let mut props: Vec<(String, usize, &str)> = Vec::new(); // name, offset, type
    let mut stride = 0usize;
    for line in header.lines() {
        let parts: Vec<&str> = line.split_whitespace().collect();
        match parts.as_slice() {
            ["element", "vertex", n] => {
                count = n.parse().context("bad vertex count")?;
                in_vertex = true;
            }
            ["element", ..] => in_vertex = false,
            ["property", ty, name] if in_vertex => {
                let size = match *ty {
                    "float" | "float32" | "int" | "int32" | "uint" | "uint32" => 4,
                    "double" | "float64" => 8,
                    "uchar" | "uint8" | "char" | "int8" => 1,
                    "short" | "int16" | "ushort" | "uint16" => 2,
                    other => bail!("PLY property type {other:?} is not supported"),
                };
                props.push((name.to_string(), stride, ty));
                stride += size;
            }
            ["property", "list", ..] if in_vertex => bail!("list properties on vertices are not supported"),
            _ => {}
        }
    }
    ensure!(count > 0, "the PLY file has no vertices");
    ensure!(body.len() >= count * stride, "the PLY file is cut short: {count} splats of {stride} bytes need {} bytes, the file has {}", count * stride, body.len());
    let find = |name: &str| -> Result<usize> {
        let (_, offset, ty) = props.iter().find(|p| p.0 == name).with_context(|| {
            format!("this PLY has no `{name}` property, so it is not a Gaussian splat capture (it has: {})", props.iter().map(|p| p.0.as_str()).take(24).collect::<Vec<_>>().join(", "))
        })?;
        ensure!(matches!(*ty, "float" | "float32"), "PLY property `{name}` is {ty}, expected float");
        Ok(*offset)
    };
    let at = [
        find("x")?, find("y")?, find("z")?, find("f_dc_0")?, find("f_dc_1")?, find("f_dc_2")?, find("opacity")?,
        find("scale_0")?, find("scale_1")?, find("scale_2")?, find("rot_0")?, find("rot_1")?, find("rot_2")?, find("rot_3")?,
    ];
    let mut bytes = Vec::with_capacity(count * SPLAT_BYTES as usize);
    let mut bounds = EMPTY;
    const SH_C0: f32 = 0.282_094_8;
    for i in 0..count {
        let row = &body[i * stride..(i + 1) * stride];
        let f = |k: usize| f32::from_le_bytes([row[at[k]], row[at[k] + 1], row[at[k] + 2], row[at[k] + 3]]);
        let pos = [f(0), f(1), f(2)];
        grow(&mut bounds, pos);
        pack(
            &mut bytes,
            pos,
            1.0 / (1.0 + (-f(6)).exp()),
            [f(7).exp(), f(8).exp(), f(9).exp()],
            [f(10), f(11), f(12), f(13)],
            [0.5 + SH_C0 * f(3), 0.5 + SH_C0 * f(4), 0.5 + SH_C0 * f(5)],
        );
    }
    Ok(Asset { bytes, count: count as u64, stride: SPLAT_BYTES, bounds: Some(bounds) })
}

/// The compact .splat format: 32 bytes per splat — position and scale as floats, color and
/// opacity as four bytes, the quaternion as four bytes.
fn splats_from_splat(data: &[u8]) -> Result<Asset> {
    ensure!(!data.is_empty() && data.len() % 32 == 0, "not a splat file: expected a .ply from a Gaussian splatting trainer, or a .splat file (32 bytes per splat)");
    let count = data.len() / 32;
    let mut bytes = Vec::with_capacity(count * SPLAT_BYTES as usize);
    let mut bounds = EMPTY;
    for row in data.chunks_exact(32) {
        let f = |k: usize| f32::from_le_bytes([row[k * 4], row[k * 4 + 1], row[k * 4 + 2], row[k * 4 + 3]]);
        let pos = [f(0), f(1), f(2)];
        grow(&mut bounds, pos);
        let q = |k: usize| (row[28 + k] as f32 - 128.0) / 128.0;
        pack(&mut bytes, pos, row[27] as f32 / 255.0, [f(3), f(4), f(5)], [q(0), q(1), q(2), q(3)], [row[24] as f32 / 255.0, row[25] as f32 / 255.0, row[26] as f32 / 255.0]);
    }
    Ok(Asset { bytes, count: count as u64, stride: SPLAT_BYTES, bounds: Some(bounds) })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_trainer_ply_becomes_packed_splats() {
        // Two splats, with the properties in an unusual order and one the loader must skip.
        let mut ply = b"ply\nformat binary_little_endian 1.0\nelement vertex 2\nproperty float x\nproperty float y\nproperty float z\nproperty uchar skip\nproperty float opacity\nproperty float f_dc_0\nproperty float f_dc_1\nproperty float f_dc_2\nproperty float scale_0\nproperty float scale_1\nproperty float scale_2\nproperty float rot_0\nproperty float rot_1\nproperty float rot_2\nproperty float rot_3\nend_header\n".to_vec();
        for k in 0..2 {
            let x = k as f32 * 2.0;
            for v in [x, 1.0, -3.0] {
                ply.extend_from_slice(&v.to_le_bytes());
            }
            ply.push(7);
            // opacity 0 before the sigmoid = 0.5; color term 0 = mid grey; scales e^0, e^1, e^-1; no rotation.
            for v in [0.0f32, 0.0, 0.0, 0.0, 0.0, 1.0, -1.0, 1.0, 0.0, 0.0, 0.0] {
                ply.extend_from_slice(&v.to_le_bytes());
            }
        }
        let a = splats_from_ply(&ply).unwrap();
        assert_eq!((a.count, a.bytes.len()), (2, 128));
        let f: Vec<f32> = a.bytes.chunks_exact(4).map(|c| f32::from_le_bytes([c[0], c[1], c[2], c[3]])).collect();
        assert_eq!(&f[16..20], &[2.0, 1.0, -3.0, 0.5]);
        // Unrotated: the covariance is diagonal, the squares of the deviations.
        let e = std::f32::consts::E;
        assert!((f[4] - 1.0).abs() < 1e-6 && f[5] == 0.0 && f[6] == 0.0);
        assert!((f[8] - e * e).abs() < 1e-4 && f[9] == 0.0 && (f[10] - 1.0 / (e * e)).abs() < 1e-6);
        assert!((f[12] - srgb_to_linear(0.5)).abs() < 1e-6);
        assert_eq!(a.bounds, Some([[0.0, 1.0, -3.0], [2.0, 1.0, -3.0]]));
    }
}
