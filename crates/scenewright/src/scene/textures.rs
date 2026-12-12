//! Typed PBR inputs. Decode color as sRGB and independent channels as data
//! before building the per-image mip pyramids in the shared material atlas.
use super::{err, Material, Result};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::path::Path;

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Channel {
    R,
    G,
    B,
    A,
}
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum NormalY {
    Up,
    Down,
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(untagged, deny_unknown_fields)]
pub enum Map {
    File(String),
    Scalar { file: String, channel: Channel },
}
impl Map {
    pub(super) fn file(&self) -> &str {
        match self {
            Self::File(s) => s,
            Self::Scalar { file, .. } => file,
        }
    }
}
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct TextureSet {
    /// Optional per-set ceiling. Omission keeps every map at its source resolution.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub max_size: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub priority: Option<f32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub base_color: Option<Map>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub roughness: Option<Map>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub metallic: Option<Map>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub normal: Option<Map>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub height: Option<Map>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub occlusion: Option<Map>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub orm: Option<Map>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub emissive: Option<Map>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub normal_scale: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub normal_y: Option<NormalY>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub occlusion_strength: Option<f64>,
}
impl TextureSet {
    fn maps(&self) -> impl Iterator<Item = (&'static str, &Map)> {
        [
            ("baseColor", &self.base_color),
            ("roughness", &self.roughness),
            ("metallic", &self.metallic),
            ("normal", &self.normal),
            ("height", &self.height),
            ("occlusion", &self.occlusion),
            ("orm", &self.orm),
            ("emissive", &self.emissive),
        ]
        .into_iter()
        .filter_map(|(k, m)| m.as_ref().map(|v| (k, v)))
    }
    pub(super) fn validate(&self, m: &Material, name: &str) -> Result<()> {
        let label = format!("{name}.textures");
        if self.priority.is_some_and(|v| !(0.0625..=16.).contains(&v)) {
            return err(format!(
                "{label}.priority expects a relative resolution in 0.0625..16"
            ));
        }
        if self.max_size.is_some_and(|x| !(1..=65535).contains(&x)) {
            return err(format!("{label}.maxSize expects 1..65535 pixels"));
        }
        if m.image.is_some() {
            return err(format!(
                "{label}: move image to textures.baseColor when supplying several maps"
            ));
        }
        if self.maps().next().is_none() {
            return err(format!("{label} needs at least one texture map"));
        }
        if self.orm.is_some()
            && (self.roughness.is_some() || self.metallic.is_some() || self.occlusion.is_some())
        {
            return err(format!(
                "{label}.orm already supplies occlusion, roughness and metallic"
            ));
        }
        if self.normal.is_none() && (self.normal_scale.is_some() || self.normal_y.is_some())
            || self
                .normal_scale
                .is_some_and(|v| !(0.0..=16.0).contains(&v))
        {
            return err(format!(
                "{label}: normalScale (0–16) and normalY (up/down) require a normal map"
            ));
        }
        if self.occlusion_strength.is_some_and(|v| {
            !(0.0..=1.0).contains(&v) || (self.occlusion.is_none() && self.orm.is_none())
        }) {
            return err(format!(
                "{label}: occlusionStrength (0–1) requires occlusion or orm"
            ));
        }
        if m.image_bump.is_some() && self.height.is_none() {
            return err(format!("{label}: imageBump sets the height map amplitude in meters and requires textures.height"));
        }
        for (k, v) in self.maps() {
            if v.file().contains("<UDIM>") && m.image_map.as_deref() != Some("uv") {
                return err(format!("{label}.{k}: <UDIM> requires imageMap: uv"));
            }
            if matches!(k, "baseColor" | "orm" | "normal" | "emissive")
                && matches!(v, Map::Scalar { .. })
            {
                return err(format!("{label}.{k} needs an RGB image file"));
            }
            if !matches!(
                Path::new(v.file())
                    .extension()
                    .and_then(|s| s.to_str())
                    .map(str::to_lowercase)
                    .as_deref(),
                Some("png" | "jpg" | "jpeg" | "webp")
            ) {
                return err(format!("{label}.{k} must be a PNG, JPEG or WebP file"));
            }
        }
        Ok(())
    }
    pub(super) fn check_files(&self, dir: &Path, name: &str) -> Result<()> {
        for (k, v) in self.maps() {
            let file = dir.join(v.file());
            if v.file().contains("<UDIM>") {
                tiles(&file).map_err(|e| super::SceneError(format!("{name}.textures.{k}: {e}")))?;
            } else if !file.is_file() {
                return err(format!(
                    "{name}.textures.{k}: file not found: {}",
                    file.display()
                ));
            }
        }
        Ok(())
    }
    pub(super) fn lower(&self, m: &Material, dir: &Path, name: &str) -> Result<Value> {
        self.check_files(dir, name)?;
        let mut maps = json!({});
        for (k, v) in self.maps() {
            let full = dir.join(v.file());
            let channel = match v {
                Map::File(_) => Channel::R,
                Map::Scalar { channel, .. } => *channel,
            };
            maps[k] = json!({"file":full.canonicalize().unwrap_or(full).to_string_lossy(),
                "channel":channel,"data":!matches!(k,"baseColor"|"emissive")});
            if let Some(p) = self.priority {
                maps[k]["priority"] = json!(p);
            }
            if let Some(limit) = self.max_size {
                maps[k]["maxSize"] = json!(limit);
            }
            if v.file().contains("<UDIM>") {
                maps[k]["tiles"] = json!(tiles(&dir.join(v.file()))?);
            }
        }
        let size = m
            .image_size
            .as_ref()
            .map(|s| s.to_vec())
            .unwrap_or(vec![1.0]);
        Ok(
            json!({"maps":maps, "map":m.image_map.as_deref().unwrap_or("box"),
            "size":[size[0], *size.last().unwrap_or(&1.)],"bump":m.image_bump.unwrap_or(if m.displacement.as_ref().is_some_and(|v|v.field.is_none()){0.}else{0.001}),
            "normalScale":self.normal_scale.unwrap_or(1.0),"normalY":self.normal_y.unwrap_or(NormalY::Up),
            "occlusionStrength":self.occlusion_strength.unwrap_or(1.0)}),
        )
    }
}

/// Restrict discovery to the named directory. Sort by number, independent of OS order.
pub(super) fn tiles(pattern: &Path) -> Result<Vec<(u32, String)>> {
    let bad = || {
        super::SceneError(format!(
            "use one <UDIM> in the file name, got {}",
            pattern.display()
        ))
    };
    let parent = pattern.parent().ok_or_else(bad)?;
    let parent = if parent.as_os_str().is_empty() {
        Path::new(".")
    } else {
        parent
    };
    let (prefix, suffix) = pattern
        .file_name()
        .and_then(|f| f.to_str())
        .and_then(|s| s.split_once("<UDIM>"))
        .ok_or_else(bad)?;
    if suffix.contains("<UDIM>") || parent.to_string_lossy().contains("<UDIM>") {
        return Err(bad());
    }
    let mut found = Vec::new();
    for item in std::fs::read_dir(parent)
        .map_err(|e| super::SceneError(format!("UDIM directory {}: {e}", parent.display())))?
    {
        let file = item
            .map_err(|e| super::SceneError(format!("UDIM lookup: {e}")))?
            .path();
        let Some(digits) = file
            .file_name()
            .and_then(|v| v.to_str())
            .and_then(|v| v.strip_prefix(prefix))
            .and_then(|v| v.strip_suffix(suffix))
        else {
            continue;
        };
        if digits.len() != 4 || !digits.bytes().all(|b| b.is_ascii_digit()) {
            continue;
        }
        if let Ok(n @ 1001..=1999) = digits.parse::<u32>() {
            if file.is_file() {
                found.push((
                    n,
                    file.canonicalize()
                        .unwrap_or(file)
                        .to_string_lossy()
                        .into_owned(),
                ));
            }
        }
    }
    found.sort_unstable();
    if found.is_empty() {
        return err(format!(
            "no tiles numbered 1001 through 1999 for {}",
            pattern.display()
        ));
    }
    Ok(found)
}
