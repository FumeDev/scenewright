//! glTF / GLB import: geometry and base material factors, flattened to world space.
//!
//! Textures, skins and animations are not read yet; a model arrives as one mesh per material.

use std::path::Path;

use anyhow::{anyhow, Context, Result};
use serde::Serialize;

#[derive(Debug, Serialize)]
pub struct ModelPart {
    pub name: String,
    /// 8 numbers per vertex: x, y, z, u, nx, ny, nz, v.
    pub vertices: Vec<f32>,
    pub indices: Vec<u32>,
    /// Linear RGB base color factor.
    pub color: [f32; 3],
    pub metallic: f32,
    pub roughness: f32,
    pub emissive: [f32; 3],
}

#[derive(Debug, Serialize)]
pub struct Model {
    pub parts: Vec<ModelPart>,
    /// Bounding box [min, max] of everything.
    pub bounds: [[f32; 3]; 2],
    pub triangles: usize,
}

type M4 = [[f32; 4]; 4]; // column-major, as glTF gives it

fn mul(a: &M4, b: &M4) -> M4 {
    let mut out = [[0f32; 4]; 4];
    for c in 0..4 {
        for r in 0..4 {
            out[c][r] = (0..4).map(|k| a[k][r] * b[c][k]).sum();
        }
    }
    out
}

fn point(m: &M4, p: [f32; 3]) -> [f32; 3] {
    [0, 1, 2].map(|r| m[0][r] * p[0] + m[1][r] * p[1] + m[2][r] * p[2] + m[3][r])
}

fn direction(m: &M4, d: [f32; 3]) -> [f32; 3] {
    let v = [0, 1, 2].map(|r| m[0][r] * d[0] + m[1][r] * d[1] + m[2][r] * d[2]);
    let l = (v[0] * v[0] + v[1] * v[1] + v[2] * v[2]).sqrt().max(1e-12);
    [v[0] / l, v[1] / l, v[2] / l]
}

struct Building {
    positions: Vec<[f32; 3]>,
    normals: Vec<[f32; 3]>,
    uvs: Vec<[f32; 2]>,
    indices: Vec<u32>,
    material: Option<usize>,
}

fn visit(node: gltf::Node, parent: &M4, buffers: &[Vec<u8>], parts: &mut Vec<Building>) {
    let world = mul(parent, &node.transform().matrix());
    if let Some(mesh) = node.mesh() {
        for prim in mesh.primitives() {
            if prim.mode() != gltf::mesh::Mode::Triangles {
                continue;
            }
            let reader = prim.reader(|b| buffers.get(b.index()).map(Vec::as_slice));
            let Some(positions) = reader.read_positions() else { continue };
            let positions: Vec<[f32; 3]> = positions.map(|p| point(&world, p)).collect();
            let indices: Vec<u32> = match reader.read_indices() {
                Some(i) => i.into_u32().collect(),
                None => (0..positions.len() as u32).collect(),
            };
            let normals: Vec<[f32; 3]> = match reader.read_normals() {
                Some(n) => n.map(|d| direction(&world, d)).collect(),
                None => {
                    // Smooth normals from the triangles.
                    let mut acc = vec![[0f32; 3]; positions.len()];
                    for t in indices.chunks_exact(3) {
                        let (a, b, c) = (positions[t[0] as usize], positions[t[1] as usize], positions[t[2] as usize]);
                        let (u, w) = ([b[0] - a[0], b[1] - a[1], b[2] - a[2]], [c[0] - a[0], c[1] - a[1], c[2] - a[2]]);
                        let n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
                        for &i in t {
                            for k in 0..3 {
                                acc[i as usize][k] += n[k];
                            }
                        }
                    }
                    acc.into_iter()
                        .map(|n| {
                            let l = (n[0] * n[0] + n[1] * n[1] + n[2] * n[2]).sqrt().max(1e-12);
                            [n[0] / l, n[1] / l, n[2] / l]
                        })
                        .collect()
                }
            };
            let uvs: Vec<[f32; 2]> = match reader.read_tex_coords(0) {
                Some(t) => t.into_f32().collect(),
                None => vec![[0.0, 0.0]; positions.len()],
            };
            let material = prim.material().index();
            // One part per material: append to an existing part with the same material.
            let slot = match parts.iter().position(|p| p.material == material) {
                Some(i) => i,
                None => {
                    parts.push(Building { positions: vec![], normals: vec![], uvs: vec![], indices: vec![], material });
                    parts.len() - 1
                }
            };
            let part = &mut parts[slot];
            let base = part.positions.len() as u32;
            part.indices.extend(indices.iter().map(|i| i + base));
            part.positions.extend(positions);
            part.normals.extend(normals);
            part.uvs.extend(uvs);
        }
    }
    for child in node.children() {
        visit(child, &world, buffers, parts);
    }
}

/// Load a .glb or .gltf file.
pub fn load_model(path: &Path) -> Result<Model> {
    let gltf = gltf::Gltf::open(path).map_err(|e| anyhow!("cannot read {} as glTF: {e}", path.display()))?;
    let dir = path.parent().unwrap_or(Path::new("."));
    let mut buffers: Vec<Vec<u8>> = Vec::new();
    for buffer in gltf.document.buffers() {
        let data = match buffer.source() {
            gltf::buffer::Source::Bin => gltf.blob.clone().ok_or_else(|| anyhow!("{}: the GLB has no binary chunk", path.display()))?,
            gltf::buffer::Source::Uri(uri) if uri.starts_with("data:") => {
                return Err(anyhow!("{}: buffers embedded as base64 are not supported; export the model as .glb", path.display()))
            }
            gltf::buffer::Source::Uri(uri) => std::fs::read(dir.join(uri)).with_context(|| format!("{}: cannot read its buffer file {uri}", path.display()))?,
        };
        buffers.push(data);
    }
    let identity: M4 = [[1.0, 0.0, 0.0, 0.0], [0.0, 1.0, 0.0, 0.0], [0.0, 0.0, 1.0, 0.0], [0.0, 0.0, 0.0, 1.0]];
    let mut building = Vec::new();
    let scenes: Vec<_> = match gltf.document.default_scene() {
        Some(s) => vec![s],
        None => gltf.document.scenes().collect(),
    };
    for scene in scenes {
        for node in scene.nodes() {
            visit(node, &identity, &buffers, &mut building);
        }
    }
    anyhow::ensure!(!building.is_empty(), "{}: no triangle meshes found", path.display());

    let materials: Vec<gltf::Material> = gltf.document.materials().collect();
    let (mut min, mut max) = ([f32::MAX; 3], [f32::MIN; 3]);
    let mut triangles = 0;
    let parts = building
        .into_iter()
        .map(|b| {
            let mut vertices = Vec::with_capacity(b.positions.len() * 8);
            for i in 0..b.positions.len() {
                let (p, n, t) = (b.positions[i], b.normals[i], b.uvs[i]);
                vertices.extend_from_slice(&[p[0], p[1], p[2], t[0], n[0], n[1], n[2], t[1]]);
                for k in 0..3 {
                    min[k] = min[k].min(p[k]);
                    max[k] = max[k].max(p[k]);
                }
            }
            triangles += b.indices.len() / 3;
            let (name, color, metallic, roughness, emissive) = match b.material.and_then(|i| materials.get(i)) {
                Some(m) => {
                    let pbr = m.pbr_metallic_roughness();
                    let c = pbr.base_color_factor();
                    let k = m.emissive_strength().unwrap_or(1.0);
                    let e = m.emissive_factor();
                    (m.name().unwrap_or("material").to_string(), [c[0], c[1], c[2]], pbr.metallic_factor(), pbr.roughness_factor(), [e[0] * k, e[1] * k, e[2] * k])
                }
                None => ("default".to_string(), [0.8, 0.8, 0.8], 0.0, 0.5, [0.0; 3]),
            };
            ModelPart { name, vertices, indices: b.indices, color, metallic, roughness, emissive }
        })
        .collect();
    Ok(Model { parts, bounds: [min, max], triangles })
}
