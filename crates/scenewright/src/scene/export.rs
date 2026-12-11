//! A scene as a .glb file: the standard way 3D leaves one tool and enters another.
//!
//! Shared geometry for static instances, with their base color, metalness, roughness and
//! glow. The hierarchy is flattened and keyframes are not written.

use serde::Deserialize;
use serde_json::json;

#[derive(Deserialize)]
struct Span {
    offset: usize,
    length: usize,
}

#[derive(Deserialize)]
struct Part {
    name: String,
    base: Option<String>,
    color: Option<Vec<f64>>,
    metallic: Option<f64>,
    roughness: Option<f64>,
    emissive: Option<Vec<f64>>,
    transmission: Option<f64>,
    position: Span,
    normal: Span,
    uv: Span,
    index: Span,
    instances: Option<Vec<super::instances::Row>>,
    #[serde(rename = "instanceScale")]
    instance_scale: Option<[f64; 3]>,
}

#[derive(Deserialize)]
struct Parts {
    parts: Vec<Part>,
}

fn material(p: &Part, tint: [f64; 3]) -> serde_json::Value {
    let (metal, rough, clear) = super::preset(p.base.as_deref().unwrap_or("plastic"));
    let base = p.color.as_deref().unwrap_or(&[0.6; 3]);
    let color = [0, 1, 2].map(|i| (base[i] * tint[i]).clamp(0., 1.));
    let mut material = json!({
        "name": p.name,
        "pbrMetallicRoughness": {
            "baseColorFactor": [color[0], color[1], color[2], 1.0],
            "metallicFactor": p.metallic.unwrap_or(metal),
            "roughnessFactor": p.roughness.unwrap_or(rough),
        },
        // Thin surfaces are seen from both sides.
        "doubleSided": true,
    });
    if let Some(e) = p.emissive.as_ref().filter(|e| e.iter().any(|v| *v > 0.0)) {
        let e = [0, 1, 2].map(|i| e[i] * tint[i]);
        // The format keeps glow in 0–1 and its strength beside it.
        let strength = e.iter().cloned().fold(1.0, f64::max);
        material["emissiveFactor"] = json!([e[0] / strength, e[1] / strength, e[2] / strength]);
        if strength > 1.0 {
            material["extensions"] = json!({ "KHR_materials_emissive_strength": { "emissiveStrength": strength } });
        }
    }
    if p.transmission.unwrap_or(clear) > 0.0 {
        let ext = material.as_object_mut().expect("an object").entry("extensions").or_insert(json!({}));
        ext["KHR_materials_transmission"] = json!({ "transmissionFactor": p.transmission.unwrap_or(clear) });
    }
    material
}

/// Build the file from what the scene's meshing wrote: a list of parts and one block of numbers.
pub fn glb(parts_json: &str, bin: &[u8]) -> Result<(Vec<u8>, usize, usize), String> {
    let parts: Parts = serde_json::from_str(parts_json).map_err(|e| format!("export: {e}"))?;
    if parts.parts.is_empty() {
        return Err("the scene has nothing to export: no object has a shape".into());
    }
    let (mut views, mut accessors, mut meshes, mut materials, mut nodes) = (Vec::new(), Vec::new(), Vec::new(), Vec::new(), Vec::new());
    let mut triangles = 0;
    for p in &parts.parts {
        let floats = |s: &Span| -> Result<&[u8], String> { bin.get(s.offset..s.offset + s.length * 4).ok_or_else(|| "export: a mesh runs past the end of its data".to_string()) };
        let pos: Vec<f32> = floats(&p.position)?.chunks_exact(4).map(|c| f32::from_le_bytes([c[0], c[1], c[2], c[3]])).collect();
        floats(&p.normal)?;
        floats(&p.uv)?;
        floats(&p.index)?;
        let (mut lo, mut hi) = ([f32::MAX; 3], [f32::MIN; 3]);
        for v in pos.chunks_exact(3) {
            for a in 0..3 {
                lo[a] = lo[a].min(v[a]);
                hi[a] = hi[a].max(v[a]);
            }
        }
        let base = views.len();
        // 34962 = vertex data, 34963 = indices; 5126 = float, 5125 = unsigned int.
        for (span, target) in [(&p.position, 34962), (&p.normal, 34962), (&p.uv, 34962), (&p.index, 34963)] {
            views.push(json!({ "buffer": 0, "byteOffset": span.offset, "byteLength": span.length * 4, "target": target }));
        }
        let count = p.position.length / 3;
        accessors.push(json!({ "bufferView": base, "componentType": 5126, "count": count, "type": "VEC3", "min": lo, "max": hi }));
        accessors.push(json!({ "bufferView": base + 1, "componentType": 5126, "count": count, "type": "VEC3" }));
        accessors.push(json!({ "bufferView": base + 2, "componentType": 5126, "count": count, "type": "VEC2" }));
        accessors.push(json!({ "bufferView": base + 3, "componentType": 5125, "count": p.index.length, "type": "SCALAR" }));
        triangles += p.index.length / 3;
        // Core glTF binds materials to primitives, not nodes. A different tint needs
        // a new material and mesh descriptor, but references the same four accessors.
        let mut variants = std::collections::HashMap::new();
        let mut mesh_for = |tint: [f64; 3]| {
            *variants.entry(tint.map(f64::to_bits)).or_insert_with(|| {
                let id = meshes.len();
                materials.push(material(p, tint));
                meshes.push(json!({ "name": p.name, "primitives": [{
                    "attributes": { "POSITION": base, "NORMAL": base + 1, "TEXCOORD_0": base + 2 },
                    "indices": base + 3, "material": id
                }] }));
                id
            })
        };
        if let Some(rows) = &p.instances {
            let scale = p.instance_scale.unwrap_or([1.; 3]);
            for (i, row) in rows.iter().enumerate() {
                let (sin, cos) = (0.5 * row.yaw.to_radians()).sin_cos();
                nodes.push(json!({
                    "name": format!("{}[{}]", p.name, i),
                    "mesh": mesh_for(row.tint),
                    "translation": row.pos,
                    "rotation": [0., sin, 0., cos],
                    "scale": scale.map(|s| s * row.scale),
                }));
            }
        } else {
            nodes.push(json!({ "name": p.name, "mesh": mesh_for([1.; 3]) }));
        }
    }
    let used: Vec<&str> = [("KHR_materials_emissive_strength", materials.iter().any(|m| m["extensions"]["KHR_materials_emissive_strength"].is_object())), ("KHR_materials_transmission", materials.iter().any(|m| m["extensions"]["KHR_materials_transmission"].is_object()))].iter().filter(|u| u.1).map(|u| u.0).collect();
    let mut doc = json!({
        "asset": { "version": "2.0", "generator": "scenewright" },
        "scene": 0,
        "scenes": [{ "nodes": (0..nodes.len()).collect::<Vec<_>>() }],
        "nodes": nodes, "meshes": meshes, "materials": materials, "accessors": accessors, "bufferViews": views,
        "buffers": [{ "byteLength": bin.len() }],
    });
    if !used.is_empty() {
        doc["extensionsUsed"] = json!(used);
    }
    let mut text = doc.to_string().into_bytes();
    while text.len() % 4 != 0 {
        text.push(b' ');
    }
    let mut data = bin.to_vec();
    while data.len() % 4 != 0 {
        data.push(0);
    }
    let total = 12 + 8 + text.len() + 8 + data.len();
    let mut out = Vec::with_capacity(total);
    out.extend_from_slice(b"glTF");
    out.extend_from_slice(&2u32.to_le_bytes());
    out.extend_from_slice(&(total as u32).to_le_bytes());
    out.extend_from_slice(&(text.len() as u32).to_le_bytes());
    out.extend_from_slice(b"JSON");
    out.extend_from_slice(&text);
    out.extend_from_slice(&(data.len() as u32).to_le_bytes());
    out.extend_from_slice(b"BIN\0");
    out.extend_from_slice(&data);
    Ok((out, meshes.len(), triangles))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn static_instances_share_geometry_and_preserve_transforms_and_tint() {
        let vertices = [
            0_f32, 0., 0., 1., 0., 0., 0., 1., 0., // position
            0., 0., 1., 0., 0., 1., 0., 0., 1., // normal
            0., 0., 1., 0., 0., 1., // uv
        ];
        let mut bin: Vec<_> = vertices.into_iter().flat_map(f32::to_le_bytes).collect();
        bin.extend([0_u32, 1, 2].into_iter().flat_map(u32::to_le_bytes));
        let mut part = json!({
            "name": "copies", "color": [0.5, 1, 0.75], "emissive": [0.5, 0.5, 0],
            "position": {"offset": 0, "length": 9}, "normal": {"offset": 36, "length": 9},
            "uv": {"offset": 72, "length": 6}, "index": {"offset": 96, "length": 3}
        });
        let plain = part.clone();
        part["instanceScale"] = json!([2, 3, 2]);
        part["instances"] = json!([
            {"pos": [1, 2, 3], "scale": 0.5, "yaw": 90},
            {"pos": [0, 0, 0]},
            {"pos": [1, 0, 0], "tint": [0.5, 0.25, 1]}
        ]);
        let source = json!({"parts": [part, plain]}).to_string();
        let (bytes, meshes, triangles) = glb(&source, &bin).unwrap();
        assert_eq!((meshes, triangles), (3, 2));
        let file = gltf::Gltf::from_slice(&bytes).unwrap();
        assert_eq!(file.blob.as_deref(), Some(bin.as_slice()));
        assert_eq!(file.accessors().count(), 8);
        let nodes: Vec<_> = file.nodes().collect();
        assert_eq!(nodes.len(), 4);
        let mesh = |i: usize| nodes[i].mesh().unwrap();
        assert_eq!(mesh(0).index(), mesh(1).index());
        assert_ne!(mesh(0).index(), mesh(2).index());
        assert_eq!(mesh(3).index(), 2);
        let primitive = |i: usize| mesh(i).primitives().next().unwrap();
        assert_eq!(primitive(0).indices().unwrap().index(), primitive(2).indices().unwrap().index());
        assert_eq!(primitive(3).indices().unwrap().index(), 7);
        let (pos, rot, scale) = nodes[0].transform().decomposed();
        assert_eq!(pos, [1., 2., 3.]);
        assert_eq!(scale, [1., 1.5, 1.]);
        assert!((rot[1] - std::f32::consts::FRAC_1_SQRT_2).abs() < 1e-6);
        let tinted = primitive(2).material();
        assert_eq!(tinted.pbr_metallic_roughness().base_color_factor(), [0.25, 0.25, 0.75, 1.]);
        assert_eq!(tinted.emissive_factor(), [0.25, 0.125, 0.]);
    }
}
