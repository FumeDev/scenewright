//! Compare the original light and new world edits in actual rendered previews.
//! Use the same pinhole mask as the camera search, so the sky or a bright
//! backdrop can't conceal an underexposed subject in frame-wide statistics.
use super::{goal_at, probe, Brief, Cache, Goal, Report, Rig, Suggestion};
use crate::scene::{err, ops, Result, Scene};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

#[derive(Clone, Copy, Debug, Default, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub enum Lighting {
    #[default]
    Keep,
    Studio,
    Soft,
    Dramatic,
}

/// Render an RGB8 plate in the native engine chosen by the scene.
#[derive(Clone, Copy, Debug, Serialize)]
pub struct Preview {
    pub at: f64,
    pub size: [u32; 2],
    pub samples: u32,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LightReport {
    pub style: Lighting,
    pub previews: Vec<Preview>,
    pub selected: usize,
    pub trials: Vec<Trial>,
    pub method: &'static str,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Trial {
    pub name: &'static str,
    pub loss: f64,
    pub median_luma: f64,
    pub tonal_span: f64,
    pub edge_contrast: f64,
    pub clipped_fraction: f64,
    pub edit: Option<Value>,
}

#[derive(Clone, Copy)]
struct Setting {
    name: &'static str,
    angle: f64,
    elevation: f64,
    key: f64,
    fill: f64,
}

impl Lighting {
    fn levels(self) -> (f64, f64) {
        match self {
            Self::Soft => (0.60, 0.30),
            Self::Dramatic => (0.38, 0.58),
            _ => (0.52, 0.44),
        }
    }
    fn edit(self, scene: &Scene, az: f64, c: Setting) -> Value {
        // Retain existing authored spectra, tint, and environment assets.
        let mut sun = scene.world.sun.clone().unwrap_or_default();
        sun.azimuth = Some(az + c.angle);
        sun.elevation = Some(c.elevation);
        sun.intensity = Some(c.key);
        sun.size = Some(match self {
            Self::Soft => 18.,
            Self::Dramatic => 2.,
            _ => 8.,
        });
        let mut ambient = scene.world.ambient.clone().unwrap_or_default();
        ambient.intensity = Some(c.fill);
        json!({"op":"world","lighting":if self==Self::Soft{"soft"}else{"studio"},"sun":sun,"ambient":ambient})
    }
}

fn evaluate(style: Lighting, rgb: &[u8], mask: &[bool], w: usize) -> Result<[f64; 5]> {
    if rgb.len() != mask.len() * 3 || w == 0 || mask.is_empty() {
        return err("direct received an incorrectly sized preview");
    }
    let luma = |i: usize| {
        (0.2126 * rgb[3 * i] as f64
            + 0.7152 * rgb[3 * i + 1] as f64
            + 0.0722 * rgb[3 * i + 2] as f64)
            / 255.
    };
    let mut subject = Vec::new();
    let mut clipped = 0;
    let mut contrast = 0.;
    let mut neighbors = 0;
    for (i, &seen) in mask.iter().enumerate() {
        if !seen {
            continue;
        }
        let v = luma(i);
        subject.push(v);
        if !(0.025..=0.975).contains(&v) {
            clipped += 1;
        }
        // Compare across the silhouette, avoiding adjacent antialiased pixels.
        for j in [i.wrapping_sub(2), i + 2, i.wrapping_sub(2 * w), i + 2 * w] {
            if j < mask.len() && !mask[j] && (i % w).abs_diff(j % w) <= 2 {
                contrast += (v - luma(j)).abs();
                neighbors += 1;
            }
        }
    }
    if subject.is_empty() {
        return err("direct cannot meter a hidden subject");
    }
    subject.sort_by(f64::total_cmp);
    let last = subject.len() - 1;
    let median = subject[last / 2];
    let span = subject[last * 9 / 10] - subject[last / 10];
    let edge = contrast / neighbors.max(1) as f64;
    let clipped = clipped as f64 / subject.len() as f64;
    let (tone, target_span) = style.levels();
    let loss = 1.5 * (median - tone).abs()
        + 0.7 * (span - target_span).abs()
        + 1.2 * (0.23 - edge).max(0.)
        + 3. * clipped;
    Ok([loss, median, span, edge, clipped])
}

fn size(scene: &Scene) -> [u32; 2] {
    let [w, h] = scene.render.size();
    let scale = 160. / w.max(h) as f64;
    [
        (w as f64 * scale / 4.).round().max(1.) as u32 * 4,
        (h as f64 * scale / 2.).round().max(1.) as u32 * 2,
    ]
}

pub(super) fn optimize(
    applied: &ops::Applied,
    b: &Brief,
    goals: &[Goal],
    camera: &Rig,
    cache: &mut Cache,
    mut render: impl FnMut(&Scene, Preview) -> Result<Vec<u8>>,
    result: &mut Report,
) -> Result<()> {
    let scene = &applied.scene;
    let r = &applied.resolved;
    let duration = scene.render.duration();
    let count = if duration <= 0. {
        1
    } else {
        b.light_frames.unwrap_or(2)
    };
    let size = size(scene);
    let grid = size.map(|x| x as usize);
    let mut frames = Vec::new();
    for k in 0..count {
        let t = (k as f64 + 0.5) * duration / count as f64;
        let g = goal_at(goals, t);
        let mut mask = Vec::new();
        probe(scene, r, &g.subject, grid, count, cache)?.trace(
            scene,
            r,
            &camera.pose(t),
            t,
            Some(&mut mask),
        )?;
        if !mask.iter().any(|b| *b) {
            result.passed = false;
            result.suggestions.push(Suggestion {
                code: "noLightMeter",
                at: t,
                subject: g.subject,
                action: "Make the subject visible here before metering the lights.".into(),
            });
            continue;
        }
        frames.push((
            Preview {
                at: t,
                size,
                samples: b.light_samples.unwrap_or(4),
            },
            mask,
        ));
    }
    if frames.is_empty() {
        result
            .diagnostics
            .push("Lighting skipped because the subject was hidden at all light probes.".into());
        return Ok(());
    }
    let az = camera.pose(duration * 0.5).azimuth;
    let style = b.lighting;
    let fill = match style {
        Lighting::Soft => 1.55,
        Lighting::Dramatic => 0.32,
        _ => 0.85,
    };
    let mut setups = vec![
        Setting {
            name: "original",
            angle: 0.,
            elevation: 0.,
            key: 1.,
            fill: 1.,
        },
        Setting {
            name: "left",
            angle: -48.,
            elevation: 38.,
            key: 1.1,
            fill,
        },
        Setting {
            name: "right",
            angle: 48.,
            elevation: 38.,
            key: 1.1,
            fill,
        },
        Setting {
            name: "high",
            angle: -20.,
            elevation: 65.,
            key: 1.45,
            fill: fill * 1.35,
        },
        Setting {
            name: "rim",
            angle: 125.,
            elevation: 30.,
            key: 1.5,
            fill: fill * 1.75,
        },
    ];
    let mut trials = Vec::new();
    let mut best = 0;
    let mut i = 0;
    while i < setups.len() {
        let c = setups[i];
        let edit = (i != 0).then(|| style.edit(scene, az, c));
        let variant;
        let current = if let Some(op) = &edit {
            variant = ops::apply(scene, std::slice::from_ref(op))?;
            &variant.scene
        } else {
            scene
        };
        let mut averages = [0.; 5];
        for (request, mask) in &frames {
            let rgb = render(current, *request)?;
            for (v, x) in averages
                .iter_mut()
                .zip(evaluate(style, &rgb, mask, grid[0])?)
            {
                *v += x / frames.len() as f64;
            }
        }
        let [loss, median_luma, tonal_span, edge_contrast, clipped_fraction] = averages;
        trials.push(Trial {
            name: c.name,
            loss,
            median_luma,
            tonal_span,
            edge_contrast,
            clipped_fraction,
            edit,
        });
        if loss < trials[best].loss {
            best = i;
        }
        if i == 4 {
            // One data-dependent exposure correction of the best new key.
            let j = (1..=4)
                .min_by(|&a, &b| trials[a].loss.total_cmp(&trials[b].loss))
                .unwrap();
            let gain = (style.levels().0 / trials[j].median_luma.max(0.05))
                .powi(2)
                .clamp(0.35, 3.);
            if (gain - 1.).abs() > 0.05 {
                let setting = setups[j];
                setups.push(Setting {
                    name: "metered",
                    key: setting.key * gain,
                    fill: setting.fill * gain,
                    ..setting
                });
            }
        }
        i += 1;
    }
    if let Some(edit) = &trials[best].edit {
        result.ops.push(edit.clone());
    }
    if trials[best].clipped_fraction > 0.1 {
        result.diagnostics.push("Over 10% of the visible subject is nearly black or white in the selected setup. Inspect exposure, albedo and emissive materials.".into());
    }
    result.lighting=Some(LightReport{style,previews:frames.into_iter().map(|(p,_)|p).collect(),selected:best,trials,
        method:"Lower loss favors target subject luminance and tonal span, silhouette separation and fewer clipped pixels. RGB8 previews use an opaque pinhole subject mask."});
    Ok(())
}
