//! Single part uncompressed scanline OpenEXR, 32-bit float channels.
//! Write scanlines directly, without constructing an interleaved copy of every pass.
use anyhow::{ensure, Result};
use scenewright::perceive::Capture;
use std::{
    fs,
    io::{BufWriter, Write},
    path::Path,
};
fn attribute(header: &mut Vec<u8>, name: &str, ty: &str, data: &[u8]) {
    for s in [name, ty] {
        header.extend(s.as_bytes());
        header.push(0);
    }
    header.extend((data.len() as u32).to_le_bytes());
    header.extend(data);
}
pub fn write(
    file: &Path,
    main: &Capture,
    aux: Option<(&Capture, &Capture, &Capture, &Capture)>,
) -> Result<()> {
    let w = main.width;
    let h = main.height;
    let mut layers = vec![
        ("A", main, 3),
        ("B", main, 2),
        ("G", main, 1),
        ("R", main, 0),
    ];
    if let Some((guide, tint, motion, properties)) = aux {
        layers.extend([
            ("N.X", guide, 0),
            ("N.Y", guide, 1),
            ("N.Z", guide, 2),
            ("Z", guide, 3),
            ("material.roughness", properties, 0),
            ("material.metallic", properties, 1),
            ("material.transmission", properties, 2),
            ("material.ior", properties, 3),
            ("motion.X", motion, 0),
            ("motion.Y", motion, 1),
            ("motion.valid", motion, 2),
            ("albedo.R", tint, 0),
            ("albedo.G", tint, 1),
            ("albedo.B", tint, 2),
            ("objectID", tint, 3),
        ]);
    }
    layers.sort_by_key(|&(name, _, _)| name);
    let mut ch = vec![];
    for &(name, capture, _) in &layers {
        ensure!(
            capture.width == w && capture.height == h,
            "EXR pass {name} resolution mismatch"
        );
        ch.extend(name.as_bytes());
        ch.push(0);
        ch.extend(2u32.to_le_bytes());
        ch.extend([0; 4]);
        ch.extend(1u32.to_le_bytes());
        ch.extend(1u32.to_le_bytes());
    }
    ch.push(0);
    let mut header = vec![];
    header.extend(20000630u32.to_le_bytes());
    header.extend(2u32.to_le_bytes());
    attribute(&mut header, "channels", "chlist", &ch);
    attribute(&mut header, "compression", "compression", &[0]);
    let rect: Vec<_> = [0, 0, w - 1, h - 1]
        .into_iter()
        .flat_map(u32::to_le_bytes)
        .collect();
    for key in ["dataWindow", "displayWindow"] {
        attribute(&mut header, key, "box2i", &rect);
    }
    attribute(&mut header, "lineOrder", "lineOrder", &[0]);
    attribute(
        &mut header,
        "pixelAspectRatio",
        "float",
        &1f32.to_le_bytes(),
    );
    attribute(&mut header, "screenWindowCenter", "v2f", &[0; 8]);
    attribute(
        &mut header,
        "screenWindowWidth",
        "float",
        &1f32.to_le_bytes(),
    );
    let primaries: Vec<_> = [0.64f32, 0.33, 0.30, 0.60, 0.15, 0.06, 0.3127, 0.3290]
        .into_iter()
        .flat_map(f32::to_le_bytes)
        .collect();
    attribute(&mut header, "chromaticities", "chromaticities", &primaries);
    attribute(&mut header, "software", "string", b"Scenewright");
    header.push(0);
    let bytes = w * 4 * layers.len() as u32;
    let base = header.len() as u64 + 8 * h as u64;
    if let Some(dir) = file.parent().filter(|d| !d.as_os_str().is_empty()) {
        fs::create_dir_all(dir)?;
    }
    let mut out = BufWriter::with_capacity(1024 * 1024, fs::File::create(file)?);
    out.write_all(&header)?;
    for y in 0..h {
        out.write_all(&(base + y as u64 * (8 + bytes as u64)).to_le_bytes())?;
    }
    for y in 0..h {
        out.write_all(&y.to_le_bytes())?;
        out.write_all(&bytes.to_le_bytes())?;
        for &(_, capture, k) in &layers {
            for pixel in &capture.linear[(y * w) as usize..((y + 1) * w) as usize] {
                out.write_all(&pixel[k].to_le_bytes())?;
            }
        }
    }
    out.flush()?;
    Ok(())
}
