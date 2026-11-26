//! A scene as a .glb file: the standard way 3D leaves one tool and enters another.
//!
//! One mesh per object, where it stands at rest, with its base color, metalness, roughness and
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
}

#[derive(Deserialize)]
struct Parts {
    parts: Vec<Part>,
}

/// Build the file from what the scene's meshing wrote: a list of parts and one block of numbers.
pub fn glb(parts_json: &str, bin: &[u8]) -> Result<(Vec<u8>, usize, usize), String> {
    let parts: Parts = serde_json::from_str(parts_json).map_err(|e| format!("export: {e}"))?;
    if parts.parts.is_empty() {
        return Err("the scene has nothing to export: no object has a shape".into());
    }
    let (mut views, mut accessors, mut meshes, mut materials, mut nodes) = (Vec::new(), Vec::new(), Vec::new(), Vec::new(), Vec::new());
    let mut triangles = 0;
    for (k, p) in parts.parts.iter().enumerate() {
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
        let (metal, rough, clear) = super::preset(p.base.as_deref().unwrap_or("plastic"));
        let color = p.color.clone().unwrap_or(vec![0.6, 0.6, 0.6]);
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
        materials.push(material);
        meshes.push(json!({ "name": p.name, "primitives": [{ "attributes": { "POSITION": k * 4, "NORMAL": k * 4 + 1, "TEXCOORD_0": k * 4 + 2 }, "indices": k * 4 + 3, "material": k }] }));
        nodes.push(json!({ "name": p.name, "mesh": k }));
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
    Ok((out, parts.parts.len(), triangles))
}
