//! A cut list references the original rigs. Track values remain in scene time.
//! Evaluation is also used by the CPU verifier and lens fitter.
use super::{
    camera, err,
    eval::{self, Pose, Resolved},
    Camera, Result, Scene, SceneError, V3,
};
use crate::graph::{Key, Signal, Value as Number};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::BTreeMap;
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct Shot {
    pub at: f64,
    pub camera: String,
}

pub fn validate(s: &Scene) -> Result<()> {
    let r = &s.render;
    if r.shots.is_empty() {
        return Ok(());
    }
    if r.camera.is_some() || r.shots[0].at != 0. {
        return err("render.shots starts at 0 and replaces render.camera");
    }
    let mut previous = -1.;
    for shot in &r.shots {
        let t = shot.at;
        let k = t * r.fps();
        if t >= r.duration() || (k - k.round()).abs() > 1e-6 || k.round() <= previous {
            return err("render.shots must be increasing, on distinct frame boundaries inside render.duration");
        }
        previous = k.round();
        let name = &shot.camera;
        let c = s
            .cameras
            .get(name)
            .ok_or_else(|| SceneError(format!("render.shots: no camera {name:?}")))?;
        if !c.cuts.is_empty() {
            return err(format!(
                "camera {name}: use either cuts or a named shot sequence"
            ));
        }
        let first = &s.cameras[&r.shots[0].camera];
        let shutter = |c: &Camera| {
            c.shutter_seconds
                .map(|v| v * r.fps())
                .or(r.shutter)
                .unwrap_or_default()
        };
        if (shutter(c) - shutter(first)).abs() > 1e-8
            || c.rolling_readout_seconds != first.rolling_readout_seconds
            || c.readout_bands != first.readout_bands
        {
            return err("render.shots requires a common shutter and rolling readout");
        }
        if shutter(c) + c.rolling_readout_seconds.unwrap_or_default() * r.fps() > 1. + 1e-9 {
            return err("render.shots cannot expose across a cut; shorten the shutter or readout");
        }
    }
    Ok(())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Rig {
    target: Signal,
    azimuth: Signal,
    elevation: Signal,
    distance: Signal,
    fov: Signal,
    focus: Option<Signal>,
    aperture: Option<f64>,
    blur: Option<f64>,
    sensor_height_mm: f64,
    aperture_blades: Option<u32>,
}
impl Rig {
    pub(super) fn read(data: Value) -> Result<Self> {
        serde_json::from_value(data).map_err(|e| SceneError(format!("compiled camera: {e}")))
    }
    pub(super) fn pose(&self, t: f64) -> Pose {
        let target = self.target.eval(t);
        let target = [target[0], target[1], target[2]];
        let azimuth = self.azimuth.scalar(t);
        let elevation = self.elevation.scalar(t);
        let a = azimuth.to_radians();
        let e = elevation.to_radians();
        let distance = self.distance.scalar(t);
        let eye = [
            target[0] + distance * a.sin() * e.cos(),
            target[1] + distance * e.sin(),
            target[2] + distance * a.cos() * e.cos(),
        ];
        Pose {
            target,
            eye,
            azimuth,
            elevation,
            distance,
            fov: self.fov.scalar(t),
            subject: None,
        }
    }
    pub(super) fn focus_distance(&self, p: &Pose, t: f64) -> f64 {
        match &self.focus {
            None => p.distance,
            Some(f) if f.arity() == 3 => {
                let v = f.eval(t);
                (0..3)
                    .map(|i| (v[i] - p.eye[i]) * (p.target[i] - p.eye[i]) / p.distance.max(1e-9))
                    .sum::<f64>()
                    .max(0.01)
            }
            Some(f) => f.scalar(t),
        }
    }
}
/// FOV lower bound for a box at this exact pose, including off-axis targets.
pub(super) fn needed(p: &Pose, aspect: f64, b: eval::Aabb, fill: f64) -> f64 {
    let mut limit: f64 = 0.;
    for i in 0..8 {
        let point: V3 = [0, 1, 2].map(|j| {
            if i & (1 << j) == 0 {
                b.min[j]
            } else {
                b.max[j]
            }
        });
        let (x, y, z) = eval::project(p, aspect, point);
        if z <= 1e-6 {
            return 175.;
        }
        limit = limit.max(x.abs().max(y.abs()));
    }
    (2. * ((p.fov.to_radians() * 0.5).tan() * limit / fill)
        .atan()
        .to_degrees())
    .min(175.)
}

pub(super) fn compiled(
    s: &Scene,
    r: &Resolved,
    c: &Camera,
    aspect: f64,
    n: usize,
    rate: f64,
) -> Result<Value> {
    let p = eval::pose(s, r, Some(c), aspect);
    let mut data = camera::lower(s, r, c, &p, aspect, n, rate);
    if let Some(fill) = c.frame_fill {
        let rig = Rig::read(data.clone())?;
        let names = match c.target.as_ref().or(c.look_at.as_ref()) {
            Some(super::Target::Path(x)) => vec![x.as_str()],
            Some(super::Target::Paths(xs)) => xs.iter().map(String::as_str).collect(),
            _ => return err("frameFill requires an object path or list as the target"),
        };
        let subject = camera::Subject::new(s, r, &names);
        let mut values = Vec::with_capacity(n);
        for k in 0..n {
            let t = k as f64 / rate;
            let p = rig.pose(t);
            let b = subject
                .bounds(s, r, t)
                .ok_or_else(|| SceneError("frameFill needs drawable targets".into()))?;
            values.push(p.fov.max(needed(&p, aspect, b, fill)) as f32);
        }
        if let Some(speed) = c.zoom_rate {
            // Minimal envelope above all required angles subject to a velocity cap.
            let step = (speed / rate) as f32;
            let crosses = |k: usize| c.cuts.iter().any(|t| (*t * rate).round() as usize == k);
            for k in 1..n {
                if !crosses(k) {
                    values[k] = values[k].max(values[k - 1] - step);
                }
            }
            for k in (1..n).rev() {
                if !crosses(k) {
                    values[k - 1] = values[k - 1].max(values[k] - step);
                }
            }
        }
        data["fov"] = if n == 1 {
            json!(values[0])
        } else {
            super::lower::sampled(&values, 1, rate)
        };
    }
    Ok(data)
}

pub(super) fn lower(
    s: &Scene,
    r: &Resolved,
    aspect: f64,
    n: usize,
    rate: f64,
    fps: f64,
) -> Result<(Value, Value)> {
    let mut tracks: BTreeMap<&str, Vec<Key>> = BTreeMap::new();
    let mut cuts = Vec::new();
    let mut rigs = BTreeMap::new();
    let shots = &s.render.shots;
    for (index, shot) in shots.iter().enumerate() {
        let c = &s.cameras[&shot.camera];
        camera::validate(c, fps, &|k| format!("{}.{k}", shot.camera))?;
        if (shot.at * fps - (shot.at * fps).round()).abs() > 1e-6 {
            return err("shot must be aligned to the output frame rate");
        }
        let start = (shot.at * rate).round() as usize;
        if start >= n {
            break;
        }
        let end = shots
            .get(index + 1)
            .map_or(n, |sh| ((sh.at * rate).round() as usize).min(n));
        if index > 0 {
            cuts.push(shot.at);
        }
        if !rigs.contains_key(&shot.camera) {
            rigs.insert(
                shot.camera.clone(),
                Rig::read(compiled(s, r, c, aspect, n, rate)?)?,
            );
        }
        let rig = &rigs[&shot.camera];
        let mut append = |t: f64| {
            let p = rig.pose(t);
            tracks.entry("target").or_default().push(Key(
                t,
                Number::Vec(p.target.to_vec()),
                Default::default(),
            ));
            for (key, x) in [
                ("azimuth", p.azimuth),
                ("elevation", p.elevation),
                ("distance", p.distance),
                ("fov", p.fov),
                ("focus", rig.focus_distance(&p, t)),
                ("aperture", rig.aperture.unwrap_or(0.)),
                ("blur", rig.blur.unwrap_or(0.)),
                ("apertureBlades", rig.aperture_blades.unwrap_or(0) as f64),
                ("sensorHeightMm", rig.sensor_height_mm),
                ("exposure", c.exposure(s.render.exposure).unwrap_or(1.)),
            ] {
                tracks
                    .entry(key)
                    .or_default()
                    .push(Key(t, Number::Num(x), Default::default()));
            }
        };
        for k in start..end {
            append(k as f64 / rate);
        }
        // Prevent linear interpolation into the next camera during the outgoing exposure.
        if end < n {
            append(end as f64 / rate - 1e-7);
        }
    }
    let mut data = json!({"cuts":cuts});
    for (name, keys) in tracks {
        data[name] = if keys.iter().all(|k| k.1 == keys[0].1) {
            json!(keys[0].1)
        } else {
            json!(Signal::Keys {
                keys,
                r#loop: Default::default()
            })
        };
    }
    let gain = data.as_object_mut().unwrap().remove("exposure").unwrap();
    Ok((data, gain))
}
