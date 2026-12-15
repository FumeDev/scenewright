//! Scheduled contacts, evaluated independently of the animation that produced them.
use super::{
    err,
    eval::{self, world_at, Resolved},
    sequence::{self, Rig},
    settle::{add, cross, dot, len, mul, sub},
    Result, Scene, SceneError, Shape, V3,
};
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Contact {
    pub target: String,
    pub at: f64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tolerance: Option<f64>,
}
impl Contact {
    pub(super) fn validate(&self, s: &Scene, path: &str) -> Result<()> {
        if self.target == path
            || !(0.0..=s.render.duration()).contains(&self.at)
            || self.tolerance.is_some_and(|v| !v.is_finite() || v < 0.)
        {
            return err(format!("{path}: contact needs a different target, a time within the render and nonnegative tolerance"));
        }
        size(s, path)?;
        size(s, &self.target)?;
        Ok(())
    }
}
fn size(s: &Scene, path: &str) -> Result<V3> {
    let obj = s.object(path)?;
    match &obj.shape {
        Some(Shape::Box { size, radius, soft })
            if *radius == 0.
                && *soft == 0.
                && obj.deform.is_none()
                && obj.skin.is_none()
                && obj.cloth.is_none() =>
        {
            Ok(*size)
        }
        _ => err(format!(
            "{path}: contactGap requires a rigid box with radius and soft both zero"
        )),
    }
}

struct Slab {
    center: V3,
    half: [V3; 3],
}
fn slab(s: &Scene, r: &Resolved, path: &str, t: f64) -> Result<Slab> {
    let size = size(s, path)?;
    let a = world_at(s, r, path, t);
    let half = [0, 1, 2].map(|i| mul([a.m[0][i], a.m[1][i], a.m[2][i]], size[i] / 2.));
    if half.iter().any(|v| len(*v) <= 0.) {
        return err(format!("{path}: degenerate contact geometry"));
    }
    Ok(Slab { center: a.t, half })
}

// Separating axis test, including all edge pairs. Positive is a separating
// projection (a lower bound on diagonal distance), negative is penetration.
fn separation(a: &Slab, b: &Slab) -> f64 {
    let mut best = f64::NEG_INFINITY;
    let mut test = |u: V3, v: V3| {
        let n = cross(u, v);
        let l = len(n);
        if l <= 1e-14 * len(u) * len(v) {
            return;
        }
        let axis = mul(n, 1. / l);
        let radii: f64 = a
            .half
            .iter()
            .chain(&b.half)
            .map(|d| dot(*d, axis).abs())
            .sum();
        best = best.max(dot(sub(b.center, a.center), axis).abs() - radii);
    };
    for i in 0..3 {
        for h in [&a.half, &b.half] {
            test(h[i], h[(i + 1) % 3]);
        }
        for j in 0..3 {
            test(a.half[i], b.half[j]);
        }
    }
    best
}
pub fn gap(s: &Scene, r: &Resolved, path: &str, target: &str, t: f64) -> Result<f64> {
    Ok(separation(&slab(s, r, path, t)?, &slab(s, r, target, t)?))
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Impact {
    pub path: String,
    pub target: String,
    pub at: f64,
    pub gap_meters: f64,
    pub tolerance: f64,
    pub passed: bool,
    pub diagnosis: String,
    pub angle_degrees: Option<f64>,
    pub required_degrees: Option<f64>,
}
pub fn impacts(s: &Scene, r: &Resolved) -> Result<Vec<Impact>> {
    let mut events = vec![];
    for (path, obj) in &s.objects {
        for c in &obj.contacts {
            let a = slab(s, r, path, c.at)?;
            let b = slab(s, r, &c.target, c.at)?;
            let gap_meters = separation(&a, &b);
            let tolerance = c.tolerance.unwrap_or(1e-5);
            let passed = gap_meters.abs() <= tolerance;
            let (mut angle_degrees, mut required_degrees) = (None, None);
            // Only suggest a pivot correction for coplanar +X domino geometry.
            let pivot = sub(add(a.center, a.half[0]), a.half[1]);
            let rear = sub(sub(b.center, b.half[0]), b.half[1]);
            let h = 2. * len(a.half[1]);
            let reach = (rear[0] - pivot[0]) / h;
            if (rear[1] - pivot[1]).abs() < h * 1e-6
                && (rear[2] - pivot[2]).abs() < h * 1e-6
                && b.half[0][0] > 0.
                && b.half[1][1] > 0.
                && b.half[1][0].abs() < h * 1e-6
                && a.half[1][2].abs() < h * 1e-6
                && (0.0..=1.).contains(&reach)
            {
                angle_degrees = Some(a.half[1][0].atan2(a.half[1][1]).to_degrees());
                required_degrees = Some(reach.asin().to_degrees());
            }
            let diagnosis = if passed {
                "touching"
            } else if gap_meters > 0. {
                "separated: increase reach or reduce spacing before the handoff"
            } else {
                "penetrating: reduce travel or advance the handoff"
            };
            events.push(Impact {
                path: path.clone(),
                target: c.target.clone(),
                at: c.at,
                gap_meters,
                tolerance,
                passed,
                diagnosis: diagnosis.into(),
                angle_degrees,
                required_degrees,
            });
        }
    }
    events.sort_by(|a, b| a.at.total_cmp(&b.at));
    Ok(events)
}

/// Aim the inspection crop at the supporting edge towards the target's rear face.
pub fn crop_center(s: &Scene, r: &Resolved, event: &Impact) -> Result<[f64; 2]> {
    let t = event.at;
    let a = slab(s, r, &event.path, t)?;
    let b = slab(s, r, &event.target, t)?;
    let mut point = a.center;
    for v in a.half {
        let d = dot(v, b.half[0]);
        if d.abs() > len(v) * len(b.half[0]) * 1e-8 {
            point = add(point, mul(v, d.signum()));
        }
    }
    let name = s
        .render
        .shots
        .iter()
        .rev()
        .find(|x| x.at <= t)
        .map(|x| x.camera.as_str())
        .or_else(|| s.active_camera())
        .ok_or_else(|| SceneError("impact crops need a scene camera".into()))?;
    let size = s.render.size();
    let aspect = size[0] as f64 / size[1] as f64;
    let rate = s.render.fps();
    let n = (rate * s.render.duration()).ceil() as usize;
    let rig = Rig::read(sequence::compiled(
        s,
        r,
        &s.cameras[name],
        aspect,
        n + 1,
        rate,
    )?)?;
    let (x, y, z) = eval::project(&rig.pose(t), aspect, point);
    if z <= 0. {
        return err("impact is behind the camera");
    }
    Ok([(1. + x) / 2., (1. - y) / 2.])
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::scene::ops::apply;
    use serde_json::json;

    #[test]
    fn benchmark_miss_correct_contact_and_penetration() {
        for reach in [0.54_f64, 0.9, 0.96] {
            let ops = [
                json!({"op":"add","path":"row/pivot","position":[0,0,0],"rotation":[0,0,-reach.asin().to_degrees()]}),
                json!({"op":"add","path":"row/pivot/tile","position":[-0.0003,0.0025,0],
                    "shape":{"kind":"box","size":[0.0006,0.005,0.002]},
                    "contacts":[{"target":"row/next","at":0.0,"tolerance":0.000001}]}),
                json!({"op":"add","path":"row/next","position":[0.00495,0.00375,0],
                    "shape":{"kind":"box","size":[0.0009,0.0075,0.003]}}),
            ];
            let batch = apply(&Scene::default(), &ops).unwrap();
            let events = impacts(&batch.scene, &batch.resolved).unwrap();
            let e = &events[0];
            assert_eq!(e.passed, reach == 0.9);
            assert!((e.required_degrees.unwrap() - 64.158067).abs() < 1e-5);
            assert!((e.angle_degrees.unwrap() - reach.asin().to_degrees()).abs() < 1e-5);
            if reach == 0.54 {
                assert!((e.gap_meters - 0.0018).abs() < 1e-9);
            }
            if reach > 0.9 {
                assert!(e.gap_meters < 0.);
            }
            let copied = apply(
                &batch.scene,
                &[json!({"op":"copy","path":"row","to":"other"})],
            )
            .unwrap();
            assert_eq!(
                copied.scene.objects["other/pivot/tile"].contacts[0].target,
                "other/next"
            );
        }
    }

    #[test]
    fn rotated_parallel_slabs_with_overlapping_aabbs() {
        let a = Slab {
            center: [0.; 3],
            half: [[1., 1., 0.], [-0.1, 0.1, 0.], [0., 0., 0.1]],
        };
        let b = Slab {
            center: [-0.3, 0.3, 0.],
            half: a.half,
        };
        assert!((separation(&a, &b) - 0.1 * 2_f64.sqrt()).abs() < 1e-12);
    }
}
