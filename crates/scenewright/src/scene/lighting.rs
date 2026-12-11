//! Light in direction space, a participating medium and a dielectric layer.
//! The compiler evaluates fields here, without naming any real-world material.
use super::{err, field, Result, Scene, SceneError, V3};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

/// Thin dielectric layer over an opaque material, evaluated separately from
/// the underlying microfacet distribution.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Coat {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub weight: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub roughness: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ior: Option<f64>,
}

impl Coat {
    pub(super) fn validate(&self, what: &str) -> Result<()> {
        for (name, value, min, max) in [
            ("weight", self.weight, 0., 1.),
            ("roughness", self.roughness, 0., 1.),
            ("ior", self.ior, 1., 4.),
        ] {
            if value.is_some_and(|v| !(min..=max).contains(&v)) {
                return err(format!("{what}.coat.{name} must be {min} to {max}"));
            }
        }
        Ok(())
    }
}

/// One equirectangular texture, programmable directional function or field.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Environment {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub image: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub shader: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub field: Option<Value>,
    /// Yaw of the source in degrees, positive from +Z towards +X.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub rotation: Option<f64>,
    /// Multiply incoming linear RGB.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub intensity: Option<f64>,
    /// Angular rasterization width. Height is half the width.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub width: Option<u32>,
    /// Show the initial camera ray the same environment as reflected rays.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub backdrop: Option<bool>,
}

/// A spherical region with extinction in inverse metres. An optional shared
/// density function scales both coefficients.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Volume {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub scattering: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub absorption: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub anisotropy: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub radius: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub center: Option<V3>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub shader: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub field: Option<Value>,
}

pub(super) fn environment(scene: &Scene) -> Result<Value> {
    let Some(env) = &scene.world.environment else {
        return Ok(Value::Null);
    };
    if [
        env.image.is_some(),
        env.field.is_some(),
        env.shader.is_some(),
    ]
    .iter()
    .filter(|x| **x)
    .count()
        != 1
    {
        return err("world.environment needs exactly one of image, shader or field");
    }
    if env
        .width
        .is_some_and(|w| !(64..=8192).contains(&w) || !w.is_multiple_of(64))
    {
        return err("world.environment.width must be a multiple of 64, from 64 to 8192");
    }
    if env.intensity.is_some_and(|v| !(0.0..=65504.0).contains(&v)) {
        return err("world.environment.intensity must be 0 to 65504");
    }
    let mut result = json!(env);
    if let Some(source) = &env.image {
        let path = scene.dir.join(source);
        if !path.is_file() {
            return err(format!(
                "world.environment.image: file not found: {}",
                path.display()
            ));
        }
        result["image"] = json!(path.canonicalize().unwrap_or(path).to_string_lossy());
    }
    if let Some(expr) = &env.field {
        result["shader"] = json!(field::radiance(scene, expr)
            .map_err(|e| SceneError(format!("world.environment.field: {e}")))?);
        result.as_object_mut().unwrap().remove("field");
    }
    if env.shader.as_ref().is_some_and(|s| !s.contains("radiance")) {
        return err(
            "world.environment.shader needs fn radiance(direction: vec3f, time: f32) -> vec3f",
        );
    }
    Ok(result)
}

pub(super) fn medium(scene: &Scene) -> Result<Value> {
    let (mut fog, path) = match (&scene.world.volume, &scene.world.fog) {
        (None, None) => return Ok(Value::Null),
        (Some(_), Some(_)) => return err("use either world.volume or world.fog, not both"),
        (None, Some(legacy)) => (legacy.clone(), "world.fog"),
        (Some(vol), None) => {
            let s = vol.scattering.unwrap_or(0.);
            let a = vol.absorption.unwrap_or(0.);
            let extinction = s + a;
            if s < 0. || a < 0. || !extinction.is_finite() || extinction <= 0. {
                return err("world.volume needs nonnegative scattering and absorption with a positive sum (inverse metres)");
            }
            if vol.radius.is_some_and(|r| r <= 0.) {
                return err("world.volume.radius must be positive");
            }
            if vol.anisotropy.is_some_and(|g| g.abs() >= 1.) {
                return err("world.volume.anisotropy must be strictly between -1 and 1");
            }
            let mut fog = json!(vol);
            let obj = fog.as_object_mut().unwrap();
            obj.remove("scattering");
            obj.remove("absorption");
            obj.insert("density".into(), json!(extinction));
            obj.insert(
                "color".into(),
                json!([s / extinction, s / extinction, s / extinction]),
            );
            obj.entry("anisotropy").or_insert(json!(0.));
            (fog, "world.volume")
        }
    };
    if let Some(expr) = fog.as_object_mut().and_then(|obj| obj.remove("field")) {
        if fog.get("shader").is_some() {
            return err(format!("{path}: use either shader or field"));
        }
        fog["shader"] =
            json!(field::density(scene, &expr)
                .map_err(|e| SceneError(format!("{path}.field: {e}")))?);
    }
    if let Some(shader) = fog.get("shader") {
        let source = shader
            .as_str()
            .or_else(|| shader.get("code").and_then(Value::as_str));
        if !source.is_some_and(|s| s.contains("fog_density")) {
            return err(format!(
                "{path}.shader needs fn fog_density(p: vec3f, t: f32) -> f32"
            ));
        }
        if shader.is_string() {
            fog["shader"] = json!({"code": shader});
        }
    }
    Ok(fog)
}
