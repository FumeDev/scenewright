//! Acyclic graphs of opaque surface parameters. Inputs evaluate in one local
//! frame. A shared input is emitted once, even when both sides reference it.
use super::{err, field, Material, Result, Scene, SceneError, V3};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::BTreeMap;

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Mix {
    pub a: String,
    pub b: String,
    /// Weight of b in linear parameter space. Scalar field, clamped to 0..1.
    pub weight: Value,
    #[serde(default,skip_serializing_if="Option::is_none")]
    pub mode: Option<Mode>,
}
#[derive(Clone,Copy,Debug,PartialEq,Serialize,Deserialize)]
#[serde(rename_all="camelCase")]
pub enum Mode {
    Parameters,
    Lobes,
}

#[derive(Default)]
struct Graph {
    stack: Vec<String>,
    done: BTreeMap<String, usize>,
    body: String,
    emits: bool,
}

fn literal(x: f64) -> String {
    format!("{:?}", x as f32)
}
fn triple([x, y, z]: V3) -> String {
    format!("vec3f({}, {}, {})", literal(x), literal(y), literal(z))
}

fn linear(color: &Value) -> Result<V3> {
    super::check_color("mix input", color)?;
    let rgb: V3 = match color {
        Value::String(s) => {
            let hex = s.trim().trim_start_matches('#');
            let width = hex.len() / 3;
            std::array::from_fn(|i| {
                let v = u8::from_str_radix(&hex[i * width..(i + 1) * width], 16).unwrap();
                f64::from(v) / if width == 1 { 15. } else { 255. }
            })
        }
        Value::Array(a) => std::array::from_fn(|i| a[i].as_f64().unwrap()),
        _ => return err("use a time field in channels.color to animate a material mix"),
    };
    Ok(rgb.map(|v| {
        if v <= 0.04045 {
            v / 12.92
        } else {
            ((v + 0.055) / 1.055).powf(2.4)
        }
    }))
}

impl Graph {
    fn child(&mut self, scene: &Scene, name: &str) -> Result<usize> {
        if let Some(&slot) = self.done.get(name) {
            return Ok(slot);
        }
        if self.stack.iter().any(|k| k == name) {
            return err(format!(
                "material mix cycle {} -> {name}",
                self.stack.join(" -> ")
            ));
        }
        if self.stack.len() >= 32 || self.done.len() >= 128 {
            return err("material mix exceeds 32 levels or 128 inputs");
        }
        let m = scene
            .materials
            .get(name)
            .ok_or_else(|| SceneError(format!("unknown mix material {name:?}")))?;
        self.stack.push(name.to_owned());
        let slot = self
            .emit(scene, m)
            .map_err(|e| SceneError(format!("mix input {name:?}: {e}")))?;
        self.stack.pop();
        self.done.insert(name.to_owned(), slot);
        Ok(slot)
    }
    fn emit(&mut self, scene: &Scene, m: &Material) -> Result<usize> {
        if m.shader.is_some()
            || m.displacement.is_some()
            || m.image.is_some()
            || m.textures.is_some()
            || m.scatter.is_some()
            || m.channels.contains_key("scattering")
            || m.channels.contains_key("scatterAnisotropy")
            || m.base.as_deref() == Some("glass")
            || m.transmission.is_some()
            || m.translucency.is_some()
            || m.channels.contains_key("transmission")
            || m.channels.contains_key("opacity")
        {
            return err("mix requires opaque materials with fields or constants, without images, custom shaders, transmission, translucency or scattering");
        }
        let inputs = if let Some(mix) = &m.mix {
            Some((
                self.child(scene, &mix.a)?,
                self.child(scene, &mix.b)?,
                &mix.weight,
            ))
        } else {
            None
        };
        let slot = self.done.len();
        let out = format!("swLayer{slot}");
        self.body += &format!("    var {out} = base;\n");
        if let Some((a, b, weight)) = inputs {
            let mask = field::Program::compile(weight, &scene.fields)?;
            if mask.vector() {
                return err("mix.weight needs a scalar field");
            }
            let (code, v) = mask.wgsl(&format!("swWeight{slot}n"), false)?;
            self.body += &code;
            let mask=format!("clamp({v}, 0.0, 1.0)");
            let amount=if matches!(m.mix.as_ref().and_then(|m|m.mode),Some(Mode::Lobes)) {
                format!("sw_lobe_weight({mask}, {slot}u)")
            } else {mask};
            self.body += &format!("    let amount{slot} = {amount};\n");
            for k in [
                "color",
                "metallic",
                "roughness",
                "ior",
                "emissive",
                "coat",
                "coatRoughness",
                "coatIor",
                "normal",
                "anisotropy",
                "tangent",
                "conductorEta",
                "conductorK",
                "absorption",
                "abbe",
                "filmNm",
                "filmIor",
            ] {
                self.body += &format!(
                    "    {out}.{k} = mix(swLayer{a}.{k}, swLayer{b}.{k}, amount{slot});\n"
                );
            }
            self.body+=&format!("    if (length({out}.normal) < 1e-6) {{ {out}.normal = pt.normal; }} else {{ {out}.normal = normalize({out}.normal); }}\n");
        }
        if m.mix.is_some() && m.base.is_some() {
            return err("mix and base both choose the starting surface");
        }
        let (metal, rough, _) = super::preset(m.base.as_deref().unwrap_or("plastic"));
        if m.mix.is_none() || m.color.is_some() {
            let c = m
                .color
                .as_ref()
                .map(linear)
                .transpose()?
                .unwrap_or([0.6; 3]);
            self.body += &format!("    {out}.color = {};\n", triple(c));
        }
        for (k, s, default) in [
            ("metallic", &m.metallic, metal),
            ("roughness", &m.roughness, rough),
        ] {
            if m.mix.is_some() && s.is_none() {
                continue;
            }
            if s.as_ref().is_some_and(|v| !v.is_constant()) {
                return err(format!("use a time field in channels.{k} to animate a mix"));
            }
            let x = s.as_ref().map(|s| s.scalar(0.)).unwrap_or(default);
            self.body += &format!("    {out}.{k} = {};\n", literal(x));
        }
        if m.mix.is_none() || m.ior.is_some() {
            self.body += &format!("    {out}.ior = {};\n", literal(m.ior.unwrap_or(1.5)));
        }
        if m.mix.is_none() || m.emissive.is_some() {
            let emission = if let Some(s) = &m.emissive {
                if !s.is_constant() {
                    return err("use a time field in channels.emissive to animate a mix");
                }
                s.eval(0.)
                    .try_into()
                    .map_err(|_| SceneError("mix emissive needs three components".into()))?
            } else {
                [0.; 3]
            };
            self.emits |= emission.iter().any(|&v| v > 0.);
            self.body += &format!("    {out}.emissive = {};\n", triple(emission));
        }
        if m.mix.is_none() || m.coat.is_some() {
            let c = m.coat.clone().unwrap_or_default();
            let w = c.weight.unwrap_or(if m.coat.is_some() { 1. } else { 0. });
            self.body += &format!(
                "    {out}.coat = {};\n    {out}.coatRoughness = {};\n    {out}.coatIor = {};\n",
                literal(w),
                literal(c.roughness.unwrap_or(0.1)),
                literal(c.ior.unwrap_or(1.5))
            );
        }
        self.emits |= m.channels.contains_key("emissive");
        self.body += &field::assign_channels(scene, m, &out)?;
        if self.body.len() > 256 * 1024 {
            return err("material mix exceeds 256 KiB of generated shading code");
        }
        Ok(slot)
    }
}

/// The shader and any explicit direct-light sampling decision.
pub(super) fn compile(scene: &Scene, m: &Material) -> Result<(Option<String>, Option<bool>)> {
    if m.mix.is_none() {
        return Ok((
            field::shader(scene, m)?,
            m.sample_emission
                .or_else(|| m.channels.contains_key("emissive").then_some(true)),
        ));
    }
    let mut graph = Graph::default();
    let slot = graph.emit(scene, m)?;
    let source=format!("fn surface(pt: SurfacePoint, base: Surface) -> Surface {{\n{}    return swLayer{slot};\n}}",graph.body);
    Ok((Some(source), m.sample_emission.or(Some(graph.emits))))
}
