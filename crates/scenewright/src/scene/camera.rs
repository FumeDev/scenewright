//! Compile a camera rig into view samples, independently of the lens and exposure.
use super::eval::{shape_box, world_at, Aabb, Pose, Resolved};
use super::lower::sampled;
use super::{check_signal, err, Camera, Focus, Result, Scene, Target, V3};
use crate::graph::Signal;
use serde_json::{json, Value};

/// Check endpoints of every authored key. Guard the interpolated values again at
/// evaluation since overshooting easing functions can leave the physical range.
fn positive(s: &Signal) -> bool {
    match s {
        Signal::Keys { keys, .. } => keys.iter().all(|k| k.1.get(0) > 0.0),
        Signal::Sampled { sampled, .. } => !sampled.is_empty() && sampled.iter().all(|&x| x.is_finite() && x > 0.0),
        Signal::Const(v) => v.get(0) > 0.0,
    }
}

pub(super) fn validate(c: &Camera, fps: f64, what: &impl Fn(&str) -> String) -> Result<()> {
    if c.frame_fill.is_some_and(|f| !(0.01..=1.0).contains(&f) || !matches!(c.target.as_ref().or(c.look_at.as_ref()),Some(Target::Path(_) | Target::Paths(_)))) {
        return err(format!("{} requires 0.01 to 1 and an object target",what("frameFill")));
    }
    if c.zoom_rate.is_some_and(|v| v<=0. || c.frame_fill.is_none()) {
        return err(format!("{} needs frameFill and positive degrees per second",what("zoomRate")));
    }
    if c.cuts.windows(2).any(|w| w[0] >= w[1]) || c.cuts.iter().any(|&t| {
        t <= 0.0 || !t.is_finite() || (t * fps - (t * fps).round()).abs() > 1e-6
    }) {
        return err(format!("{} needs increasing, positive cut times on frame boundaries at {fps} fps", what("cuts")));
    }
    if let Some(s) = &c.focal_length_mm {
        if c.fov.is_some() {
            return err(format!("{} and focalLengthMm are alternatives", what("fov")));
        }
        check_signal(&what("focalLengthMm"), s, &[1])?;
        if !positive(s) {
            return err(format!("{} needs positive millimeters", what("focalLengthMm")));
        }
    }
    if let Some(s) = &c.travel {
        if c.position.is_none() {
            return err(format!(
                "{} moves the eye relative to position, so give position and lookAt",
                what("travel")
            ));
        }
        check_signal(&what("travel"), s, &[3])?;
    }
    if let Some(Focus::Pull(s)) = &c.focus {
        check_signal(&what("focus"), s, &[1])?;
        if !positive(s) {
            return err(format!("{} needs positive distances in meters", what("focus")));
        }
    }
    if c.sensor_mm.is_some_and(|[w, h]| w <= 0.0 || h <= 0.0) {
        return err(format!("{} needs positive width and height in millimeters", what("sensorMm")));
    }
    if c.aperture_blades.is_some_and(|v| !(3..=64).contains(&v)) {
        return err(format!("{} needs 3 to 64 sides", what("apertureBlades")));
    }
    if c.shutter_seconds.is_some_and(|v| v <= 0.0 || v * fps > 1.0 + 1e-9) {
        return err(format!(
            "{} must be positive and no longer than a frame ({} s)",
            what("shutterSeconds"),
            1.0 / fps
        ));
    }
    if c.rolling_readout_seconds.is_some_and(|v| v < 0.0 || v * fps > 1.0 + 1e-9) {
        return err(format!("{} must be between zero and one frame ({} s)", what("rollingReadoutSeconds"), 1.0 / fps));
    }
    if c.readout_bands.is_some_and(|v| !(2..=8192).contains(&v)) {
        return err(format!("{} must be between 2 and 8192", what("readoutBands")));
    }
    if c.iso.is_some_and(|iso| iso <= 0.0 || c.aperture.is_none() || c.shutter_seconds.is_none()) {
        return err(format!("{} requires a positive speed, aperture and shutterSeconds", what("iso")));
    }
    if c.damping.is_some_and(|v| v < 0.0) {
        return err(format!("{} must be nonnegative seconds", what("damping")));
    }
    if c.aperture.is_some_and(|v| v <= 0.0) {
        return err(format!("{} must be a positive f-number", what("aperture")));
    }
    Ok(())
}

impl Camera {
    /// Preserve the classic 24 mm high gate when neither a sensor nor a focal
    /// length is specified. Physical lenses default to a 36 × 24 mm gate.
    fn gate_height(&self, aspect: f64) -> f64 {
        if self.sensor_mm.is_none() && self.focal_length_mm.is_none() {
            return 24.0;
        }
        let [w, h] = self.sensor_mm.unwrap_or([36.0, 24.0]);
        h.min(w / aspect)
    }

    pub(super) fn vertical_fov(&self, aspect: f64, t: f64) -> f64 {
        match &self.focal_length_mm {
            Some(f) => 2.0 * (self.gate_height(aspect) / (2.0 * f.scalar(t).max(1e-6))).atan().to_degrees(),
            None => self.fov.as_ref().map(|f| f.scalar(t)).unwrap_or(35.0),
        }
    }

    pub(super) fn offset_target(&self, target: V3) -> V3 {
        let offset = self.target_offset.unwrap_or([0.0; 3]);
        [0, 1, 2].map(|i| target[i] + offset[i])
    }

    pub(super) fn eye_at(&self, start: V3, t: f64) -> V3 {
        let Some(travel) = &self.travel else {
            return start;
        };
        let d = travel.eval(t);
        [0, 1, 2].map(|i| start[i] + d[i])
    }

    pub(super) fn moves(&self, r: &Resolved) -> bool {
        let moving = |p: &str| r.nodes.iter().any(|(path, n)| n.moves && super::within(path, p));
        [
            &self.azimuth,
            &self.elevation,
            &self.distance,
            &self.fov,
            &self.focal_length_mm,
            &self.travel,
        ]
        .iter()
        .any(|s| s.as_ref().is_some_and(Signal::is_animated))
            || match self.target.as_ref().or(self.look_at.as_ref()) {
                Some(Target::Animated(s)) => s.is_animated(),
                Some(Target::Path(p)) => moving(p),
                Some(Target::Paths(ps)) => ps.iter().any(|p| moving(p)),
                _ => false,
            }
    }

    /// Relative radiometry. 100 ISO, 1/64 s and f/4 give a gain of one (EV100 = 10).
    pub(super) fn exposure(&self, gain: Option<f64>) -> Option<f64> {
        match (self.iso, self.shutter_seconds, self.aperture) {
            (Some(iso), Some(dt), Some(f)) => Some(gain.unwrap_or(1.0) * (iso / 100.0) * dt * 1024.0 / (f * f)),
            _ => gain,
        }
    }
}

// Avoid repeating full scene scans at every subframe. Static bounds are shared
// across evaluations, moving descendants are measured at the requested time.
pub(super) struct Subject<'a> {
    fixed: Option<Aabb>,
    dynamic: Vec<&'a str>,
}
impl<'a> Subject<'a> {
    pub(super) fn new(s: &'a Scene, r: &Resolved, paths: &[&str]) -> Self {
        let mut fixed: Option<Aabb> = None;
        let mut dynamic = vec![];
        for (p, obj) in &s.objects {
            if obj.shape.is_none() || !paths.iter().any(|root| super::within(p, root)) {
                continue;
            }
            let n = &r.nodes[p];
            if n.moves {
                dynamic.push(p.as_str());
            } else if let Some(b) = n.own {
                fixed = Some(fixed.map_or(b, |prev| prev.join(&b)));
            }
        }
        Self { fixed, dynamic }
    }
    fn point(&self, s: &Scene, r: &Resolved, t: f64) -> Option<V3> {
        self.bounds(s,r,t).map(|b| b.center())
    }
    pub(super) fn bounds(&self, s:&Scene,r:&Resolved,t:f64)->Option<Aabb>{
        let mut bounds = self.fixed;
        for &path in &self.dynamic {
            let shape = s.objects[path].shape.as_ref()?;
            let w = world_at(s, r, path, t);
            let b = match (&s.objects[path].deform, &s.objects[path].skin) {
                (deform, Some(skin)) => skin.bounds(shape, r.nodes[path].shape_size?, &w, t, deform.as_ref())?,
                (Some(d), None) => d.bounds(shape, &w, t)?,
                _ => shape_box(shape, r.nodes[path].shape_size?, &w),
            };
            bounds = Some(bounds.map_or(b, |prev| prev.join(&b)));
        }
        bounds
    }
}

pub(super) fn lower(s: &Scene, r: &Resolved, c: &Camera, p: &Pose, aspect: f64, count: usize, rate: f64) -> Value {
    let signal = |slot: &Option<Signal>, def: f64| match slot {
        Some(v) if count > 1 && v.is_animated() => json!(v),
        _ => json!(def),
    };
    let mut camera = json!({
        "target":p.target,
        "distance":signal(&c.distance,p.distance),
        "azimuth":signal(&c.azimuth,p.azimuth),
        "elevation":signal(&c.elevation,p.elevation),
        "fov":signal(&c.fov,p.fov),
        "sensorHeightMm":c.gate_height(aspect)
    });
    if count > 1 && !c.cuts.is_empty() {
        camera["cuts"] = json!(c.cuts);
    }
    if let Some(blades) = c.aperture_blades {
        camera["apertureBlades"] = json!(blades);
    }
    if let Some(blur) = c.blur {
        camera["blur"] = json!(blur);
    }
    if let Some(f) = c.aperture {
        camera["aperture"] = json!(f);
    }
    if count > 1 && c.focal_length_mm.as_ref().is_some_and(Signal::is_animated) {
        let fov: Vec<f32> = (0..count).map(|k| c.vertical_fov(aspect, k as f64 / rate) as f32).collect();
        camera["fov"] = sampled(&fov, 1, rate);
    }
    if let Some(focus) = &c.focus {
        match focus {
            Focus::Distance(v) => camera["focus"] = json!(v),
            Focus::Pull(v) => camera["focus"] = if count > 1 { json!(v) } else { json!(v.scalar(0.0)) },
            Focus::Path(path) => {
                let subject = Subject::new(s, r, &[path]);
                let point = |t| subject.point(s, r, t).unwrap_or_else(|| world_at(s, r, path, t).t);
                let fixed = subject.dynamic.is_empty() && !r.nodes[path].moves;
                // Classic static cameras use a scalar range. Physical lenses and
                // tracking shots project the world point onto the current axis.
                if c.sensor_mm.is_none() && c.focal_length_mm.is_none() && (count == 1 || (fixed && !c.moves(r))) {
                    let at = point(0.0);
                    let distance = (0..3).map(|i| (at[i] - p.eye[i]).powi(2)).sum::<f64>().sqrt();
                    camera["focus"] = json!(distance);
                } else {
                    let n = if fixed { 1 } else { count };
                    let points: Vec<f32> = (0..n).flat_map(|k| point(k as f64 / rate).map(|x| x as f32)).collect();
                    camera["focus"] = sampled(&points, 3, rate);
                }
            }
        }
    }
    if count == 1 || !c.moves(r) {
        return camera;
    }
    let aim = c.target.as_ref().or(c.look_at.as_ref());
    let subject = match aim {
        Some(Target::Path(path)) => Some(Subject::new(s, r, &[path])),
        Some(Target::Paths(ps)) => Some(Subject::new(s, r, &ps.iter().map(String::as_str).collect::<Vec<_>>())),
        _ => None,
    };
    let mut target = p.target;
    let mut azimuth = p.azimuth;
    let alpha = match c.damping {
        Some(dt) if dt > 0.0 => -(-1.0 / (rate * dt)).exp_m1(),
        _ => 1.0,
    };
    let mut cuts = c.cuts.iter().copied().peekable();
    let mut points = Vec::with_capacity(3 * count);
    let mut az = vec![];
    let mut el = vec![];
    let mut distance = vec![];
    for k in 0..count {
        let t = k as f64 / rate;
        let desired = match aim {
            Some(Target::Animated(sig)) => {
                let v = sig.eval(t);
                c.offset_target([v[0], v[1], v[2]])
            }
            Some(Target::Path(path)) if r.nodes[path].tree.is_none() => c.offset_target(world_at(s, r, path, t).t),
            _ => subject
                .as_ref()
                .and_then(|v| v.point(s, r, t))
                .map(|v| c.offset_target(v))
                .unwrap_or(p.target),
        };
        if cuts.next_if(|&cut| cut <= t + 1e-7).is_some() {
            target = desired;
        } else {
            target = [0, 1, 2].map(|i| target[i] + (desired[i] - target[i]) * alpha);
        }
        points.extend(target.map(|v| v as f32));
        if let Some(start) = c.position {
            let eye = c.eye_at(start, t);
            let [x, y, z] = [0, 1, 2].map(|i| eye[i] - target[i]);
            let d = x.hypot(y).hypot(z).max(1e-6);
            let a = x.atan2(z).to_degrees();
            azimuth = a + 360.0 * ((azimuth - a) / 360.0).round();
            az.push(azimuth as f32);
            el.push((y / d).clamp(-1.0, 1.0).asin().to_degrees() as f32);
            distance.push(d as f32);
        }
    }
    camera["target"] = sampled(&points, 3, rate);
    if c.position.is_some() {
        camera["azimuth"] = sampled(&az, 1, rate);
        camera["elevation"] = sampled(&el, 1, rate);
        camera["distance"] = sampled(&distance, 1, rate);
    }
    camera
}
