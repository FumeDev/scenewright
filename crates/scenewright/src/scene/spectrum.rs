//! Tabulated optical data at nonuniform wavelength intervals in nanometers.
use super::{err, Material, Result, SceneError};
use serde::{Deserialize, Serialize};
use serde_json::Value;

pub type Spectrum = Vec<[f64; 2]>;

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SensorResponse {
    pub red: Spectrum,
    pub green: Spectrum,
    pub blue: Spectrum,
}

pub(super) fn check(
    name: &str,
    points: &Spectrum,
    min: f64,
    max: f64,
    positive: bool,
) -> Result<()> {
    if !(2..=512).contains(&points.len()) {
        return err(format!("{name} needs 2 to 512 [wavelengthNm, value] pairs"));
    }
    let mut last = 0f32;
    let mut peak = 0f32;
    for (i, &[nm, v]) in points.iter().enumerate() {
        if !(250.0..=2500.0).contains(&nm) || nm as f32 <= last {
            return err(format!(
                "{name}[{i}] wavelengths must strictly increase in 250..2500 nm at f32 precision"
            ));
        }
        if !(min..=max).contains(&v) {
            return err(format!("{name}[{i}] value must be finite in {min}..{max}"));
        }
        peak = peak.max(v as f32);
        last = nm as f32;
    }
    if positive && peak < 1e-20 {
        return err(format!(
            "{name} needs a nonzero response (peak at least 1e-20)"
        ));
    }
    Ok(())
}

impl SensorResponse {
    pub(super) fn validate(&self) -> Result<()> {
        for (channel, samples) in [
            ("red", &self.red),
            ("green", &self.green),
            ("blue", &self.blue),
        ] {
            check(
                &format!("render.sensorResponse.{channel}"),
                samples,
                0.,
                1e9,
                true,
            )?;
        }
        Ok(())
    }
}

/// A spectrum is a complete channel input. It has no single position-only
/// value, so never compile one into a field used by CPU geometry.
pub(super) fn channel(
    material: &Material,
    key: &str,
    value: &Value,
    target: &str,
) -> Result<String> {
    let name = format!("channels.{key}.spectrum");
    if !value.as_object().is_some_and(|o| o.len() == 1) {
        return err(format!("use {name} by itself"));
    }
    let (min, max, scalar) = match key {
        "color" => (0., 1., false),
        "scattering" => (0., 1e6, false),
        "emissive" | "absorption" => (0., 1e9, false),
        "conductorEta" | "conductorK" => (0., 1000., false),
        "ior" if material.channels.contains_key("abbe") => {
            return err("a measured ior spectrum already sets dispersion. Remove channels.abbe")
        }
        "ior" | "coatIor" | "filmIor" => (1., 16., true),
        _ => return err(format!("spectra are not supported on channels.{key}")),
    };
    let points: Spectrum = serde_json::from_value(value["spectrum"].clone())
        .map_err(|e| SceneError(format!("{name} needs [wavelengthNm, value] pairs ({e})")))?;
    check(&name, &points, min, max, false)?;
    // All emitted identifiers are fixed or validated channel names. WGSL's
    // lexical block scopes the table so different inputs can use the same names.
    let count = points.len();
    let knots = points
        .iter()
        .map(|&[x, y]| format!("vec2f({:?},{:?})", x as f32, y as f32))
        .collect::<Vec<_>>()
        .join(",");
    let (nm, bands, result) = if scalar {
        ("vec3f(sw_wavelength())", 1, "reading.x")
    } else {
        ("sw_wavelengths()", 3, "reading")
    };
    Ok(format!(
        "    {{\n        let knots = array<vec2f, {count}>({knots});
        let wavelengths = {nm};
        var reading = vec3f(0.);
        for (var band = 0u; band < {bands}u; band++) {{
            var left = 0u;
            var right = {end}u;
            while (right - left > 1u) {{
                let mid = (left + right) / 2u;
                if (wavelengths[band] < knots[mid].x) {{ right = mid; }} else {{ left = mid; }}
            }}
            let a = knots[left];
            let b = knots[right];
            let t = clamp((wavelengths[band]-a.x)/(b.x-a.x), 0., 1.);
            reading[band] = mix(a.y,b.y,t);
        }}
        {target}.{key} = {result};
    }}\n",
        end = count - 1
    ))
}
