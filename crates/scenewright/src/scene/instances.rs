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
#[serde(untagged)]
pub enum Instances {
    Rows(Vec<Row>),
    Scatter(Box<Scatter>),
}

fn rng(seed: &mut u64) -> f64 {
    *seed = seed.wrapping_add(0x9e3779b97f4a7c15);
    let mut x = *seed;
    x = (x ^ (x >> 30)).wrapping_mul(0xbf58476d1ce4e5b9);
    x = (x ^ (x >> 27)).wrapping_mul(0x94d049bb133111eb);
    ((x ^ (x >> 31)) >> 11) as f64 / (1u64 << 53) as f64
}
fn scatter(spec: &Scatter, fields: &BTreeMap<String, Value>) -> Result<Vec<Row>> {
    let [lo, hi] = spec.scale.unwrap_or([1., 1.]);
    let [left, right] = spec.yaw.unwrap_or([0., 360.]);
    if !(1..=200000).contains(&spec.count)
        || lo <= 0.
        || hi < lo
        || right < left
        || spec.spacing < 0.
    {
        return err("instances need count 1–200000, nonnegative spacing, ordered yaw and positive ordered scale");
    }
    let mut surface = spec.surface.clone();
    super::program::bind(&mut surface, fields)?;
    super::validate_shape("instances.surface", &surface)?;
    let density = spec
        .density
        .as_ref()
        .map(|v| Program::compile(v, fields))
        .transpose()?;
    let tint = spec
        .tint
        .as_ref()
        .map(|v| Program::compile(v, fields))
        .transpose()?;
    if density.as_ref().is_some_and(Program::vector) || tint.as_ref().is_some_and(|p| !p.vector()) {
        return err("instances density must be scalar, tint a linear RGB vector");
    }
    for program in density.iter().chain(&tint) {
        program.require_local()?;
    }
    let samples = mesh::sample_shape(&surface, spec.count, spec.seed).map_err(SceneError)?;
    // Surface sampling also takes three SplitMix draws per candidate. Reusing its
    // stream would reject whole triangles instead of uniformly thinning the surface.
    let mut seed = spec.seed ^ 0xd1b54a32d192ed03;
    let mut rows = vec![];
    let mut occupied: HashMap<[i64; 3], Vec<V3>> = HashMap::new();
    'point: for sample in samples {
        let eval = |p: &Program| p.evaluate(sample.position, sample.normal, sample.uv, 0.);
        let probability = density.as_ref().map_or(1., |p| eval(p)[0]);
        if !probability.is_finite() {
            return err("non-finite scatter density");
        }
        let chance = rng(&mut seed);
        let scale = lo + (hi - lo) * rng(&mut seed);
        let yaw = left + (right - left) * rng(&mut seed);
        if chance >= probability {
            continue;
        }
        let pos: V3 = std::array::from_fn(|i| sample.position[i] + sample.normal[i] * spec.offset);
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
                            if neighbors.iter().any(|q| {
                                (0..3).map(|a| (q[a] - pos[a]).powi(2)).sum::<f64>() < r * r
                            }) {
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
