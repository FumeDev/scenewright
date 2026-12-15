//! Timed, quantitative scene assertions and non-destructive fitting of ordinary edits.
use super::{
    camera::Subject,
    err,
    eval::{self, world_at, Resolved},
    ops::apply,
    sequence::{self, Rig},
    Result, Scene, SceneError, V3,
};
mod simplex;
pub(super) mod visibility;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::BTreeMap;
pub use visibility::Visibility;

#[derive(Deserialize, Debug, Clone, Copy, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Metric {
    X,
    Y,
    Z,
    Distance,
    Clearance,
    ContactGap,
    Speed,
    Acceleration,
    ScreenX,
    ScreenY,
    Depth,
    FrameExtent,
    InFrame,
    VisibleFraction,
    ProjectedPixels,
    VisiblePixels,
    FocusError,
    Fov,
}

#[derive(Deserialize, Debug)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct Rule {
    pub metric: Metric,
    pub path: String,
    pub grid: Option<[usize; 2]>,
    pub blockers: Option<Vec<String>>,
    pub target: Option<String>,
    pub during: Option<[f64; 2]>,
    pub camera: Option<String>,
    pub min: Option<f64>,
    pub max: Option<f64>,
    pub weight: Option<f64>,
}
#[derive(Deserialize, Debug)]
#[serde(deny_unknown_fields)]
pub struct Variable {
    pub pointer: String,
    pub min: f64,
    pub max: f64,
}
#[derive(Deserialize, Debug)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct Reference {
    pub image: String,
    pub camera: Option<String>,
    pub at: Option<f64>,
    pub size: Option<[u32; 2]>,
    pub samples: Option<u32>,
    pub weight: Option<f64>,
    pub max_rmse: f64,
    /// Normalized top-left x, y, width, height.
    pub region: Option<[f64; 4]>,
    pub mask: Option<String>,
    pub edge_weight: Option<f64>,
    pub pyramid_levels: Option<u32>,
    #[serde(default)]
    pub linear: bool,
}
#[derive(Deserialize, Debug, Default)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct Spec {
    #[serde(default)]
    pub rules: Vec<Rule>,
    #[serde(default)]
    pub references: Vec<Reference>,
    pub samples_per_frame: Option<usize>,
    #[serde(default)]
    pub ops: Vec<Value>,
    #[serde(default)]
    pub variables: Vec<Variable>,
    pub iterations: Option<usize>,
    pub method: Option<Method>,
    pub max_evaluations: Option<usize>,
}
#[derive(Clone, Copy, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Method {
    Coordinate,
    Simplex,
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Measurement {
    pub metric: Metric,
    pub path: String,
    pub samples: usize,
    pub low: f64,
    pub high: f64,
    pub worst_error: f64,
    pub worst_at: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub visibility: Option<Visibility>,
}
#[derive(Serialize, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct Report {
    pub passed: bool,
    pub loss: f64,
    pub measurements: Vec<Measurement>,
    pub image_rmse: Vec<f64>,
}
fn length(a: V3) -> f64 {
    a.iter().map(|x| x * x).sum::<f64>().sqrt()
}
fn delta(a: V3, b: V3) -> V3 {
    [0, 1, 2].map(|i| a[i] - b[i])
}

/// All distances in meters. Clip coordinates range from -1 to 1, screen Y points up.
pub fn verify(
    s: &Scene,
    r: &Resolved,
    spec: &Spec,
    mut compare: impl FnMut(&Scene, &Reference) -> Result<f64>,
) -> Result<Report> {
    use Metric::*;
    let mut result = Report {
        passed: true,
        ..Report::default()
    };
    let fps = s.render.fps();
    let duration = s.render.duration();
    let step = spec.samples_per_frame.unwrap_or(1);
    if !(1..=64).contains(&step) || (spec.rules.is_empty() && spec.references.is_empty()) {
        return err("give at least one rule or image reference and samplesPerFrame from 1 to 64");
    }
    let rate = fps * step as f64;
    let n = (rate * duration).ceil() as usize;
    if n > 2_000_000 {
        return err("more than 2 million time samples, lower the sampling rate or duration");
    }
    let size = s.render.size();
    let aspect = size[0] as f64 / size[1] as f64;
    let mut rigs = BTreeMap::new();
    let mut meshes = visibility::Cache::default();
    for rule in &spec.rules {
        let path = rule.path.as_str();
        s.object(path)?;
        if let Some(t) = &rule.target {
            s.object(t)?;
        }
        let [start, end] = rule.during.unwrap_or([0., duration]);
        let lo = rule.min.unwrap_or(f64::NEG_INFINITY);
        let hi = rule.max.unwrap_or(f64::INFINITY);
        let weight = rule.weight.unwrap_or(1.);
        if start < 0.
            || start > end
            || end > duration + 1e-8
            || lo > hi
            || weight <= 0.
            || (rule.min.is_none() && rule.max.is_none())
        {
            return err(format!(
                "{path}: invalid time range, bounds or weight, give min or max"
            ));
        }
        let pair = matches!(rule.metric, Clearance | ContactGap | Distance);
        if pair != rule.target.is_some() {
            return err(format!(
                "{path}: distance, clearance and contactGap require target. Omit target for other metrics"
            ));
        }
        let rays = matches!(
            rule.metric,
            VisibleFraction | VisiblePixels | ProjectedPixels
        );
        if !rays && (rule.grid.is_some() || rule.blockers.is_some()) {
            return err(format!(
                "{path}: grid and blockers require a visibility metric"
            ));
        }
        let subject = Subject::new(s, r, &[path]);
        let other = rule.target.as_ref().map(|name| Subject::new(s, r, &[name]));
        let point = |t| world_at(s, r, path, t).t;
        let mut m = Measurement {
            metric: rule.metric,
            path: path.into(),
            samples: 0,
            low: f64::INFINITY,
            high: f64::NEG_INFINITY,
            worst_error: 0.,
            worst_at: start,
            visibility: None,
        };
        let mut sum = 0.;
        let intervals = ((end - start) * rate - 1e-9).ceil().max(0.) as usize;
        let probe = rays
            .then(|| visibility::Probe::new(s, r, rule, intervals + 1, &mut meshes))
            .transpose()?;
        for k in 0..=intervals {
            let mut hit = None;
            let t = if k == intervals {
                end
            } else {
                start + k as f64 / rate
            };
            let no_box = || SceneError(format!("{path}: measurement requires geometry"));
            let v = match rule.metric {
                X => point(t)[0],
                Y => point(t)[1],
                Z => point(t)[2],
                Distance => length(delta(
                    point(t),
                    world_at(s, r, rule.target.as_ref().unwrap(), t).t,
                )),
                ContactGap => super::contact::gap(s, r, path, rule.target.as_deref().unwrap(), t)?,
                Clearance => {
                    let a = subject.bounds(s, r, t).ok_or_else(no_box)?;
                    let b = other.as_ref().unwrap().bounds(s, r, t).ok_or_else(no_box)?;
                    let gaps = a.gaps(&b);
                    length(gaps.map(|g| g.max(0.)))
                        + gaps.into_iter().fold(f64::NEG_INFINITY, f64::max).min(0.)
                }
                Speed | Acceleration => {
                    let h = (1. / rate).min(duration / 2.);
                    if h <= 0. {
                        return err("motion measurements need a positive duration");
                    }
                    if matches!(rule.metric, Speed) {
                        let a = (t - h * 0.5).clamp(0., duration - h);
                        length(delta(point(a + h), point(a))) / h
                    } else {
                        let b = t.clamp(h, duration - h);
                        length(delta(
                            delta(point(b + h), point(b)),
                            delta(point(b), point(b - h)),
                        )) / (h * h)
                    }
                }
                _ => {
                    let name = rule
                        .camera
                        .as_deref()
                        .or_else(|| {
                            s.render
                                .shots
                                .iter()
                                .rev()
                                .find(|a| a.at <= t)
                                .map(|a| a.camera.as_str())
                        })
                        .or_else(|| s.active_camera())
                        .ok_or_else(|| SceneError("screen metric needs a camera".into()))?;
                    if !rigs.contains_key(name) {
                        let c = s
                            .cameras
                            .get(name)
                            .ok_or_else(|| SceneError(format!("unknown camera {name}")))?;
                        rigs.insert(
                            name.to_string(),
                            Rig::read(sequence::compiled(s, r, c, aspect, n + 1, rate)?)?,
                        );
                    }
                    let rig = &rigs[name];
                    let p = rig.pose(t);
                    let b = if rays { None } else { subject.bounds(s, r, t) };
                    let center = b.map(|bb| bb.center()).unwrap_or_else(|| point(t));
                    let (x, y, z) = eval::project(&p, aspect, center);
                    match rule.metric {
                        VisibleFraction | ProjectedPixels | VisiblePixels => {
                            let sample = probe.as_ref().unwrap().measure(s, r, &p, t)?;
                            let value = match rule.metric {
                                ProjectedPixels => sample.projected_pixels,
                                VisiblePixels => sample.visible_pixels,
                                _ => sample.visible_fraction,
                            };
                            hit = Some(sample);
                            value
                        }
                        ScreenX => x,
                        ScreenY => y,
                        Depth => z,
                        Fov => p.fov,
                        FocusError => (z - rig.focus_distance(&p, t)).abs(),
                        InFrame => eval::in_frame(&p, aspect, &b.ok_or_else(no_box)?),
                        FrameExtent => {
                            let b = b.ok_or_else(no_box)?;
                            let mut peak = 0f64;
                            for j in 0..8 {
                                let (u, v, d) = eval::project(
                                    &p,
                                    aspect,
                                    [0, 1, 2].map(|i| {
                                        if j & (1 << i) == 0 {
                                            b.min[i]
                                        } else {
                                            b.max[i]
                                        }
                                    }),
                                );
                                peak = peak.max(if d > 0. {
                                    u.abs().max(v.abs())
                                } else {
                                    1. + d.abs()
                                });
                            }
                            peak
                        }
                        _ => unreachable!(),
                    }
                }
            };
            if !v.is_finite() {
                return err(format!("{path} nonfinite measurement at {t}"));
            }
            let residual = (lo - v).max(v - hi).max(0.);
            m.low = m.low.min(v);
            m.high = m.high.max(v);
            m.samples += 1;
            if residual > m.worst_error || k == 0 {
                m.visibility = hit;
                m.worst_error = residual;
                m.worst_at = t;
            }
            sum += residual * residual;
        }
        result.passed &= m.worst_error <= 1e-8;
        result.loss += weight * sum / m.samples as f64;
        result.measurements.push(m);
    }
    for reference in &spec.references {
        let w = reference.weight.unwrap_or(1.);
        if w <= 0.
            || reference.max_rmse < 0.
            || reference.at.is_some_and(|t| t < 0. || t > duration)
        {
            return err("image reference needs a positive weight, nonnegative maxRmse and time within the shot");
        }
        let e = compare(s, reference)?;
        if !e.is_finite() || e < 0. {
            return err("invalid image comparison");
        }
        result.image_rmse.push(e);
        result.passed &= e <= reference.max_rmse;
        result.loss += w * (e - reference.max_rmse).max(0.).powi(2);
    }
    if !result.loss.is_finite() {
        return err("objective overflow");
    }
    Ok(result)
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Fit {
    pub initial_loss: f64,
    pub evaluations: usize,
    pub rejected: usize,
    pub ops: Value,
    pub report: Report,
}
/// Bounded coordinate pattern search. Each candidate is applied atomically to the same source.
pub fn fit(
    s: &Scene,
    spec: &Spec,
    mut compare: impl FnMut(&Scene, &Reference) -> Result<f64>,
) -> Result<Fit> {
    let evaluations = spec.max_evaluations.unwrap_or(usize::MAX);
    if evaluations == 0 {
        return err("maxEvaluations must be at least 1");
    }
    let iterations = spec
        .iterations
        .unwrap_or(if matches!(spec.method, Some(Method::Simplex)) {
            64
        } else {
            16
        });
    if !(1..=512).contains(&iterations) || spec.variables.is_empty() || spec.variables.len() > 128 {
        return err("fit needs 1 to 128 variables and 1 to 512 iterations");
    }
    let ops = Value::Array(spec.ops.clone());
    let mut steps = vec![];
    let mut seen = std::collections::HashSet::new();
    for var in &spec.variables {
        if !seen.insert(&var.pointer)
            || var.max <= var.min
            || !(var.max - var.min).is_finite()
            || !ops
                .pointer(&var.pointer)
                .and_then(Value::as_f64)
                .is_some_and(|x| x >= var.min && x <= var.max)
        {
            return err(format!(
                "{} must point to a unique numeric value inside ops, within [min,max]",
                var.pointer
            ));
        }
        steps.push((var.max - var.min) * 0.25);
    }
    let initial = apply(s, ops.as_array().unwrap())?;
    let report = verify(&initial.scene, &initial.resolved, spec, &mut compare)?;
    let mut best = Fit {
        initial_loss: report.loss,
        evaluations: 1,
        rejected: 0,
        ops,
        report,
    };
    if matches!(spec.method, Some(Method::Simplex)) {
        let vars = &spec.variables;
        let start: Vec<_> = vars
            .iter()
            .map(|v| {
                (best.ops.pointer(&v.pointer).unwrap().as_f64().unwrap() - v.min) / (v.max - v.min)
            })
            .collect();
        let mut cache = std::collections::HashMap::<Vec<u64>, f64>::new();
        cache.insert(
            start.iter().map(|x| x.to_bits()).collect(),
            best.initial_loss,
        );
        simplex::search(start, best.initial_loss, iterations, |values| {
            if best.report.passed || best.evaluations + best.rejected >= evaluations {
                return Ok(None);
            }
            let key: Vec<_> = values.iter().map(|v| v.to_bits()).collect();
            if let Some(score) = cache.get(&key) {
                return Ok(Some(*score));
            }
            let mut candidate = best.ops.clone();
            for (v, x) in vars.iter().zip(values) {
                let value = (v.min + x * (v.max - v.min)).clamp(v.min, v.max);
                *candidate.pointer_mut(&v.pointer).unwrap() = Value::from(value);
            }
            let Ok(a) = apply(s, candidate.as_array().unwrap()) else {
                best.rejected += 1;
                cache.insert(key, f64::INFINITY);
                return Ok(Some(f64::INFINITY));
            };
            best.evaluations += 1;
            let m = verify(&a.scene, &a.resolved, spec, &mut compare)?;
            let loss = m.loss;
            cache.insert(key, loss);
            if loss < best.report.loss {
                best.ops = candidate;
                best.report = m;
            }
            Ok(Some(loss))
        })?;
        return Ok(best);
    }
    for _ in 0..iterations {
        for (var, step) in spec.variables.iter().zip(&mut steps) {
            if best.report.passed {
                return Ok(best);
            }
            let x = best.ops.pointer(&var.pointer).unwrap().as_f64().unwrap();
            let loss = best.report.loss;
            for sign in [-1., 1.] {
                if best.evaluations + best.rejected >= evaluations {
                    return Ok(best);
                }
                let next = (x + sign * *step).clamp(var.min, var.max);
                if next == x {
                    continue;
                }
                let mut candidate = best.ops.clone();
                *candidate.pointer_mut(&var.pointer).unwrap() = Value::from(next);
                let Ok(a) = apply(s, candidate.as_array().unwrap()) else {
                    best.rejected += 1;
                    continue;
                };
                best.evaluations += 1;
                let m = verify(&a.scene, &a.resolved, spec, &mut compare)?;
                if m.loss < best.report.loss {
                    best.ops = candidate;
                    best.report = m;
                    if best.report.passed {
                        return Ok(best);
                    }
                }
            }
            if best.report.loss >= loss {
                *step *= 0.5
            }
        }
    }
    Ok(best)
}
