//! A distribution is part of the source. Generated rows live only in the compiled scene.
use super::{
    err,
    eval::{shape_box, Aabb, Affine},
    field::Program,
    mesh, Object, Result, SceneError, Shape, V3,
};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{BTreeMap, HashMap};
use std::sync::Arc;

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Row {
    pub pos: V3,
    #[serde(default = "one")]
    pub scale: f64,
    #[serde(default)]
    pub yaw: f64,
    #[serde(default = "white")]
    pub tint: V3,
}
fn one() -> f64 {
    1.
}
fn white() -> V3 {
    [1.; 3]
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct Scatter {
    pub surface: Box<Shape>,
    pub count: usize,
    #[serde(default)]
    pub seed: u64,
    #[serde(default)]
    pub spacing: f64,
    #[serde(default)]
    pub offset: f64,
    #[serde(default)]
    pub scale: Option<[f64; 2]>,
    #[serde(default)]
    pub yaw: Option<[f64; 2]>,
    #[serde(default)]
    pub density: Option<Value>,
    #[serde(default)]
    pub tint: Option<Value>,
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct Along {
    pub curve: mesh::Curve,
    pub count: usize,
    #[serde(default)]
    pub seed: u64,
    #[serde(default)]
    pub spacing: f64,
    #[serde(default)]
    pub offset: f64,
    #[serde(default)]
    pub jitter: f64,
    #[serde(default = "aligned")]
    pub align: bool,
    #[serde(default)]
    pub trim: Option<[f64; 2]>,
    #[serde(default)]
    pub scale: Option<[f64; 2]>,
    #[serde(default)]
    pub yaw: Option<[f64; 2]>,
    #[serde(default)]
    pub density: Option<Value>,
    #[serde(default)]
    pub tint: Option<Value>,
    #[serde(default)]
    pub scale_field: Option<Value>,
    #[serde(default)]
    pub warp: Option<Value>,
}
fn aligned() -> bool {
    true
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum Instances {
    Rows(Vec<Row>),
    Scatter(Box<Scatter>),
    Along(Box<Along>),
}

fn rng(seed: &mut u64) -> f64 {
    *seed = seed.wrapping_add(0x9e3779b97f4a7c15);
    let mut x = *seed;
    x = (x ^ (x >> 30)).wrapping_mul(0xbf58476d1ce4e5b9);
    x = (x ^ (x >> 27)).wrapping_mul(0x94d049bb133111eb);
    ((x ^ (x >> 31)) >> 11) as f64 / (1u64 << 53) as f64
}
struct Distribution<'a> {
    seed: u64,
    spacing: f64,
    offset: f64,
    scale: [f64; 2],
    yaw: [f64; 2],
    density: Option<&'a Value>,
    tint: Option<&'a Value>,
    scale_field: Option<&'a Value>,
    warp: Option<&'a Value>,
}

fn scatter(spec: &Scatter, fields: &BTreeMap<String, Value>) -> Result<Vec<Row>> {
    if !(1..=200000).contains(&spec.count) {
        return err("instances need count 1–200000");
    }
    let mut surface = spec.surface.clone();
    super::program::bind(&mut surface, fields)?;
    super::validate_shape("instances.surface", &surface)?;
    let samples = mesh::sample_shape(&surface, spec.count, spec.seed).map_err(SceneError)?;
    let dist = Distribution {
        seed: spec.seed,
        spacing: spec.spacing,
        offset: spec.offset,
        scale: spec.scale.unwrap_or([1., 1.]),
        yaw: spec.yaw.unwrap_or([0., 360.]),
        density: spec.density.as_ref(),
        tint: spec.tint.as_ref(),
        scale_field: None,
        warp: None,
    };
    distribute(dist, samples.into_iter().map(|s| (s, 0.)), fields)
}

fn along(spec: &Along, fields: &BTreeMap<String, Value>) -> Result<Vec<Row>> {
    let [start, end] = spec.trim.unwrap_or([0., 1.]);
    if !(1..=200000).contains(&spec.count)
        || !(0.0..=1.).contains(&spec.jitter)
        || !(0. <= start && start < end && end <= 1.)
    {
        return err("curve instances need count 1–200000, jitter 0–1 and ordered trim fractions in [0,1]");
    }
    let path = mesh::MeasuredCurve::new(spec.curve.clone()).map_err(SceneError)?;
    let mut seed = spec.seed;
    let closed = path.closed && start == 0. && end == 1.;
    let count = spec.count;
    let intervals = if closed { count } else { count.saturating_sub(1).max(1) };
    let samples = (0..count).map(|i| {
        let jitter = (rng(&mut seed) - 0.5) * spec.jitter;
        let t = if count == 1 && !closed {
            0.5 + jitter
        } else {
            (i as f64 + jitter) / intervals as f64
        };
        let fraction = start + (end - start) * if closed { t.rem_euclid(1.) } else { t.clamp(0., 1.) };
        let sample = path.at(fraction);
        let [x, _, z] = sample.tangent;
        let yaw = if x * x + z * z > 1e-18 { x.atan2(z) } else { 0. };
        let normal = [yaw.cos(), 0., -yaw.sin()];
        let s = mesh::SurfaceSample {
            position: sample.position,
            normal,
            uv: [fraction, sample.along],
        };
        (s, if spec.align { yaw.to_degrees() } else { 0. })
    });
    let dist = Distribution {
        seed: spec.seed,
        spacing: spec.spacing,
        offset: spec.offset,
        scale: spec.scale.unwrap_or([1., 1.]),
        yaw: spec.yaw.unwrap_or([0., 0.]),
        density: spec.density.as_ref(),
        tint: spec.tint.as_ref(),
        scale_field: spec.scale_field.as_ref(),
        warp: spec.warp.as_ref(),
    };
    distribute(dist, samples, fields)
}

fn distribute(
    spec: Distribution<'_>,
    samples: impl Iterator<Item = (mesh::SurfaceSample, f64)>,
    fields: &BTreeMap<String, Value>,
) -> Result<Vec<Row>> {
    let [lo, hi] = spec.scale;
    let [left, right] = spec.yaw;
    if lo <= 0. || hi < lo || right < left || spec.spacing < 0. {
        return err("instances need nonnegative spacing, ordered yaw and positive ordered scale");
    }
    let compile = |v: Option<&Value>, vector: bool, name: &str| -> Result<Option<Program>> {
        let Some(value) = v else { return Ok(None) };
        let p = Program::compile(value, fields)?;
        p.require_local()?;
        if p.vector() != vector {
            return err(format!(
                "instances {name} must be a {}",
                if vector { "vector" } else { "scalar" }
            ));
        }
        Ok(Some(p))
    };
    let density = compile(spec.density, false, "density")?;
    let tint = compile(spec.tint, true, "tint")?;
    let scale_field = compile(spec.scale_field, false, "scaleField")?;
    let warp = compile(spec.warp, true, "warp")?;
    // Surface sampling also takes three SplitMix draws per candidate. Reusing its
    // stream would reject whole triangles instead of uniformly thinning the surface.
    let mut seed = spec.seed ^ 0xd1b54a32d192ed03;
    let mut rows = vec![];
    let mut occupied: HashMap<[i64; 3], Vec<V3>> = HashMap::new();
    'point: for (sample, heading) in samples {
        let eval = |p: &Program| p.evaluate(sample.position, sample.normal, sample.uv, 0.);
        let probability = density.as_ref().map_or(1., |p| eval(p)[0]);
        if !probability.is_finite() {
            return err("non-finite scatter density");
        }
        let chance = rng(&mut seed);
        let scale = (lo + (hi - lo) * rng(&mut seed)) * scale_field.as_ref().map_or(1., |p| eval(p)[0]);
        let yaw = heading + left + (right - left) * rng(&mut seed);
        if chance >= probability {
            continue;
        }
        let base = warp.as_ref().map_or(sample.position, eval);
        let pos: V3 = std::array::from_fn(|i| base[i] + sample.normal[i] * spec.offset);
        let r = spec.spacing;
        if r > 0. {
            let cell = pos.map(|x| (x / r).floor() as i64);
            for i in -1..=1 {
                for j in -1..=1 {
                    for k in -1..=1 {
                        let key = [
                            cell[0].saturating_add(i),
                            cell[1].saturating_add(j),
                            cell[2].saturating_add(k),
                        ];
                        if let Some(neighbors) = occupied.get(&key) {
                            if neighbors
                                .iter()
                                .any(|q| (0..3).map(|a| (q[a] - pos[a]).powi(2)).sum::<f64>() < r * r)
                            {
                                continue 'point;
                            }
                        }
                    }
                }
            }
            occupied.entry(cell).or_default().push(pos);
        }
        rows.push(Row {
            pos,
            scale,
            yaw,
            tint: tint.as_ref().map_or_else(white, eval),
        });
    }
    Ok(rows)
}
pub(super) fn compile(obj: &mut Object, fields: &BTreeMap<String, Value>) -> Result<()> {
    let Some(spec) = &obj.instances else {
        obj.rows = None;
        return Ok(());
    };
    if matches!(obj.shape, None | Some(Shape::Model { .. }))
        || obj
            .physics
            .as_ref()
            .is_some_and(|ph| ph.body.as_deref() != Some("none"))
    {
        return err("instances require a single non-model shape and cannot act as physics bodies");
    }
    let rows = match spec {
        Instances::Rows(rows) => rows.clone(),
        Instances::Scatter(s) => scatter(s, fields)?,
        Instances::Along(s) => along(s, fields)?,
    };
    if rows.is_empty() || rows.len() > 200000 {
        return err("expected 1–200000 surviving instances");
    }
    for r in &rows {
        if r.scale <= 0.
            || r.tint.iter().any(|v| *v < 0.)
            || r.pos
                .iter()
                .chain(&r.tint)
                .chain([&r.scale, &r.yaw])
                .any(|&x| !(x as f32).is_finite())
        {
            return err("instances need finite values, positive scales and nonnegative tints");
        }
    }
    obj.rows = Some(Arc::new(rows));
    Ok(())
}

pub(super) fn bounds(obj: &Object, size: V3, space: &Affine) -> Aabb {
    let shape = obj.shape.as_ref().unwrap();
    let Some(rows) = &obj.rows else {
        return shape_box(shape, size, space);
    };
    rows.iter()
        .map(|r| {
            shape_box(
                shape,
                size,
                &space.then(&Affine::trs(r.pos, [0., r.yaw, 0.], [r.scale; 3])),
            )
        })
        .reduce(|a, b| a.join(&b))
        .unwrap()
}
