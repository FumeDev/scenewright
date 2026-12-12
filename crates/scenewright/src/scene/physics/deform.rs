//! Shared bridge for fixed-topology motion. The mesh (including UV seams)
//! crosses once. Only one xyz track per simulated point is uploaded.
use crate::scene::{err, Result};
use base64::Engine as _;
use serde_json::{json, Value};

pub(super) const MAX_FLOATS: usize = 16_777_216; // 64 MiB, prior to base64 encoding.

/// Pack centered object-local xyz samples, frame-major. A map entry per
/// rendered vertex selects which sampled point to use. Duplicate seam or
/// hard-normal vertices may reference the same point.
pub fn deformation(positions: &[f32], map: &[u32], rate: f64) -> Result<Value> {
    if !(rate.is_finite() && rate > 0.) || map.is_empty() || positions.is_empty() {
        return err("deform needs nonempty positions, a vertex map and a positive sample rate");
    }
    if positions.len() > MAX_FLOATS || map.len() > 1_000_000 {
        return err("deform exceeds 64 MiB of xyz samples or one million rendered vertices. Reduce the point count, sample rate or duration");
    }
    let points = map.iter().copied().max().unwrap_or_default() as usize + 1;
    if points > 1_000_000 || positions.len() % (3 * points) != 0 {
        return err(format!("deform expects complete xyz frames of {points} points from its vertex map"));
    }
    let frames = positions.len() / (3 * points);
    let mut lo = [f32::INFINITY; 3];
    let mut hi = [f32::NEG_INFINITY; 3];
    for xyz in positions.chunks_exact(3) {
        for a in 0..3 {
            if !xyz[a].is_finite() {
                return err("deform contains a non-finite point");
            }
            lo[a] = lo[a].min(xyz[a]);
            hi[a] = hi[a].max(xyz[a]);
        }
    }
    let encode = |bytes: Vec<u8>| base64::engine::general_purpose::STANDARD.encode(bytes);
    Ok(json!({
        "frames": frames, "rate":rate,"points":points,"vertices":map.len(),"bounds":[lo,hi],
        "positions":encode(positions.iter().flat_map(|x|x.to_le_bytes()).collect()),
        "map":encode(map.iter().flat_map(|i|i.to_le_bytes()).collect())
    }))
}
