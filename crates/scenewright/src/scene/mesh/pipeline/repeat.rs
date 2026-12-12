//! Bounded control flow for mesh programs. Each body operates on shared points,
//! preserving corner attributes. Specialize fields one pass at a time so neither
//! the document nor compilation holds an expanded copy of the modifier tree.

use super::{add, dot, mul, sub, unit, CageEdit, Data, Modifier, LIMIT, V3};
use crate::scene::{self, eval::Affine, field::Program, program, SceneError};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::{BTreeMap, BTreeSet};

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Transform {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub by: Option<Value>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub rotation: Option<Value>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub scale: Option<Value>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pivot: Option<Value>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub selection: Option<String>,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum RepeatMode {
    #[default]
    Iterate,
    Copies,
    Trail,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Repeat {
    pub count: u32,
    pub body: Vec<Modifier>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    #[serde(default)]
    pub mode: RepeatMode,
    #[serde(default)]
    pub keep_source: bool,
}

#[derive(Clone, Default)]
struct Step {
    name: Option<String>,
    index: u32,
    count: u32,
}
impl Step {
    fn new(spec: &Repeat, stack: &[Self]) -> Result<Self, String> {
        if !(1..=4096).contains(&spec.count) || spec.body.is_empty() {
            return Err("repeat needs a count of 1 to 4096 and a nonempty body".into());
        }
        if let Some(name) = &spec.name {
            if name.trim().is_empty()
                || name.contains('.')
                || stack.iter().any(|s| s.name.as_ref() == Some(name))
            {
                return Err(format!(
                    "repeat name {name:?} must be unique in scope, nonempty and without dots"
                ));
            }
        }
        Ok(Self {
            name: spec.name.clone(),
            index: 0,
            count: spec.count,
        })
    }
    fn value(&self, key: &str) -> Result<f64, String> {
        let i = self.index as f64;
        Ok(match key {
            "index" => i,
            "count" => self.count as f64,
            "fraction" => i / (self.count - 1).max(1) as f64,
            "phase" => i / self.count as f64,
            _ => {
                return Err(format!(
                    "unknown iteration value {key:?}, use index, count, fraction or phase"
                ))
            }
        })
    }
}

/// Restrict substitution to scalar field inputs. Object paths, selection names,
/// operation types and topology parameters are never generated from strings.
fn resolve(expr: &mut Value, stack: &[Step]) -> Result<(), String> {
    match expr {
        Value::Object(map) if map.len() == 1 && map.contains_key("iteration") => {
            let key = map["iteration"]
                .as_str()
                .ok_or("iteration needs a string")?;
            let (frame, key) = if let Some((name, field)) = key.split_once('.') {
                (
                    stack
                        .iter()
                        .rev()
                        .find(|f| f.name.as_deref() == Some(name))
                        .ok_or_else(|| format!("no active repeat named {name:?}"))?,
                    field,
                )
            } else {
                (
                    stack
                        .last()
                        .ok_or("iteration requires a surrounding repeat")?,
                    key,
                )
            };
            *expr = json!(frame.value(key)?);
        }
        Value::Object(map) => {
            for (key, value) in map {
                // Nested geometry targets and named dependency tables are
                // separate field domains with their own iteration scopes.
                if key != "target" && key != "dependencies" {
                    resolve(value, stack)?;
                }
            }
        }
        Value::Array(items) => {
            for v in items {
                resolve(v, stack)?;
            }
        }
        _ => {}
    }
    Ok(())
}

impl Modifier {
    fn fields<E>(&mut self, mut visit: impl FnMut(&mut Value) -> Result<(), E>) -> Result<(), E> {
        match self {
            Self::Transform(t) => {
                for expr in [&mut t.by, &mut t.rotation, &mut t.scale, &mut t.pivot]
                    .into_iter()
                    .flatten()
                {
                    visit(expr)?;
                }
            }
            Self::Select { field, .. }
            | Self::Displace { field, .. }
            | Self::Extrude { field, .. } => visit(field)?,
            Self::Project(spec) => {
                if let Some(ray) = &mut spec.ray {
                    visit(ray)?;
                }
            }
            Self::Topology { ops, .. } => {
                for op in ops {
                    if let CageEdit::Select { field, .. } | CageEdit::MapPoints { field, .. } = op {
                        visit(field)?;
                    }
                }
            }
            Self::Choose { condition, .. } => visit(condition)?,
            _ => {}
        }
        Ok(())
    }

    /// Link named field dependencies once, including in inactive branches.
    /// The first iteration gives the type of each scoped scalar. Restore the
    /// original expression for evaluation on every subsequent iteration.
    pub(in crate::scene) fn bind_fields(
        &mut self,
        fields: &BTreeMap<String, Value>,
    ) -> scene::Result<bool> {
        self.link(fields, &mut Vec::new(), 0)
    }
    fn link(
        &mut self,
        fields: &BTreeMap<String, Value>,
        stack: &mut Vec<Step>,
        depth: usize,
    ) -> scene::Result<bool> {
        if depth > MAX_DEPTH {
            return Err(SceneError(
                "geometry control flow exceeds eight levels".into(),
            ));
        }
        let mut changed = false;
        self.fields(|expr| -> scene::Result<()> {
            if stack.is_empty() {
                changed |= program::bind_expression(expr, fields)?;
            } else {
                let mut sample = expr.clone();
                resolve(&mut sample, stack).map_err(SceneError)?;
                if program::bind_expression(&mut sample, fields)? {
                    sample["expression"] = std::mem::take(expr);
                    *expr = sample;
                    changed = true;
                }
            }
            Ok(())
        })?;
        match self {
            Self::Project(spec) => changed |= program::bind(spec.target.shape_mut(), fields)?,
            Self::Repeat(spec) => {
                stack.push(Step::new(spec, stack).map_err(SceneError)?);
                for child in &mut spec.body {
                    changed |= child.link(fields, stack, depth + 1)?;
                }
                stack.pop();
            }
            Self::Branch { paths } => {
                for child in paths.iter_mut().flatten() {
                    changed |= child.link(fields, stack, depth + 1)?;
                }
            }
            Self::Choose {
                then, otherwise, ..
            } => {
                for child in then.iter_mut().chain(otherwise) {
                    changed |= child.link(fields, stack, depth + 1)?;
                }
            }
            _ => {}
        }
        Ok(changed)
    }
}

const MAX_DEPTH: usize = 8;
#[derive(Default)]
pub(super) struct Run {
    stack: Vec<Step>,
    depth: usize,
    steps: usize,
    visits: usize,
}

impl Run {
    fn charge(&mut self, mesh: &Data, passes: usize) -> Result<(), String> {
        self.steps += 1;
        let elements = mesh.points.len().saturating_add(mesh.triangles.len());
        self.visits = self.visits.saturating_add(elements.saturating_mul(passes));
        if self.steps > 65_536 || self.visits > 128_000_000 {
            return Err(
                "geometry control flow exceeds 65536 steps or 128 million element visits".into(),
            );
        }
        Ok(())
    }

    pub(super) fn sequence(&mut self, mesh: &mut Data, ops: &[Modifier]) -> Result<(), String> {
        if ops.len() > 128 {
            return Err("geometry supports up to 128 modifiers per sequence".into());
        }
        if self.depth > MAX_DEPTH {
            return Err("geometry control flow exceeds eight levels".into());
        }
        self.depth += 1;
        for (i, m) in ops.iter().enumerate() {
            let result = self.operation(mesh, m);
            result.map_err(|e| format!("modifiers[{i}]: {e}"))?;
        }
        self.depth -= 1;
        Ok(())
    }

    fn operation(&mut self, mesh: &mut Data, m: &Modifier) -> Result<(), String> {
        // Preserve the cost model of straight-line legacy pipelines. Bound
        // every pass through a loop or branch, including nested operations.
        if self.depth > 1 {
            self.charge(
                mesh,
                match m {
                    Modifier::Smooth { iterations, .. } => *iterations as usize,
                    _ => 1,
                },
            )?;
        }
        if !self.stack.is_empty()
            && matches!(
                m,
                Modifier::Transform(_)
                    | Modifier::Select { .. }
                    | Modifier::Displace { .. }
                    | Modifier::Extrude { .. }
                    | Modifier::Project(_)
                    | Modifier::Topology { .. }
            )
        {
            let mut specialized = m.clone();
            specialized.fields(|v| resolve(v, &self.stack))?;
            mesh.apply(&specialized, self)
        } else {
            mesh.apply(m, self)
        }
    }

    pub(super) fn branch(
        &mut self,
        mesh: &mut Data,
        paths: &[Vec<Modifier>],
    ) -> Result<(), String> {
        if !(2..=128).contains(&paths.len()) {
            return Err("branch needs 2 to 128 paths".into());
        }
        let mut output = Data::default();
        for (i, path) in paths.iter().enumerate() {
            self.charge(mesh, 1)?;
            let mut copy = mesh.clone();
            self.sequence(&mut copy, path)
                .map_err(|e| format!("paths[{i}]: {e}"))?;
            output.append(copy)?;
        }
        *mesh = output;
        Ok(())
    }

    pub(super) fn choose(
        &mut self,
        mesh: &mut Data,
        condition: &Value,
        yes: &[Modifier],
        no: &[Modifier],
    ) -> Result<(), String> {
        let mut condition = condition.clone();
        resolve(&mut condition, &self.stack)?;
        let program = Program::scalar(&condition).map_err(|e| e.to_string())?;
        let value = program
            .constant()
            .map_err(|_| "choose needs a constant scalar per pass")?
            .as_f64()
            .unwrap();
        let (label, body) = if value >= 0.5 {
            ("then", yes)
        } else {
            ("otherwise", no)
        };
        self.sequence(mesh, body)
            .map_err(|e| format!("{label}: {e}"))
    }

    pub(super) fn repeat(&mut self, mesh: &mut Data, spec: &Repeat) -> Result<(), String> {
        let step = Step::new(spec, &self.stack)?;
        self.stack.push(step);
        let mut output = Data::default();
        if spec.keep_source {
            output.append(mesh.clone())?;
        }
        let inherited: BTreeSet<_> = mesh.weights.keys().cloned().collect();
        for i in 0..spec.count {
            self.stack.last_mut().unwrap().index = i;
            let pass = |state: &mut Self, part: &mut Data| {
                state
                    .sequence(part, &spec.body)
                    .map_err(|e| format!("repeat iteration {i}: {e}"))
            };
            if spec.mode == RepeatMode::Copies {
                self.charge(mesh, 1)?;
                let mut copy = mesh.clone();
                pass(self, &mut copy)?;
                output.append(copy)?;
            } else {
                // An iteration's local selections can be declared again on the
                // next pass. Keep the final pass's selections for later edits.
                if i > 0 {
                    mesh.weights.retain(|name, _| inherited.contains(name));
                }
                pass(self, mesh)?;
                if spec.mode == RepeatMode::Trail {
                    output.append(mesh.clone())?;
                }
            }
        }
        self.stack.pop();
        if spec.mode == RepeatMode::Iterate {
            if !spec.keep_source {
                return Ok(());
            }
            output.append(std::mem::take(mesh))?;
        }
        *mesh = output;
        Ok(())
    }
}

impl Data {
    /// Join disjoint components without welding coincident points. Domain arrays
    /// stay aligned when paths introduce new selections or analytic normals.
    fn append(&mut self, mut other: Self) -> Result<(), String> {
        if self.points.len() + other.points.len() > LIMIT
            || self.triangles.len() + other.triangles.len() > LIMIT
        {
            return Err(format!(
                "joining geometry would exceed {LIMIT} points or triangles"
            ));
        }
        if self.points.is_empty() {
            *self = other;
            return Ok(());
        }
        if self.shading.is_some() || other.shading.is_some() {
            self.ensure_shading().append(other.ensure_shading());
        }
        let offset = self.points.len();
        for (key, mut values) in other.weights {
            self.weights
                .entry(key)
                .or_insert_with(|| vec![0.; offset])
                .append(&mut values);
        }
        if self.weights.len() > 32 {
            return Err("joining geometry exceeds 32 selections".into());
        }
        self.points.append(&mut other.points);
        for w in self.weights.values_mut() {
            w.resize(self.points.len(), 0.);
        }
        self.uv.append(&mut other.uv);
        self.groups.append(&mut other.groups);
        self.triangles.extend(
            other
                .triangles
                .into_iter()
                .map(|t| t.map(|i| i + offset as u32)),
        );
        Ok(())
    }
}

enum Input {
    Uniform(V3),
    Varying(Program),
}
impl Input {
    fn new(value: &Option<Value>, default: V3, name: &str) -> Result<Self, String> {
        let Some(expr) = value else {
            return Ok(Self::Uniform(default));
        };
        let p = Program::local(expr).map_err(|e| format!("{name}: {e}"))?;
        if !p.vector() && name != "scale" {
            return Err(format!("{name} needs a vector"));
        }
        if p.constant().is_ok() {
            Ok(Self::Uniform(p.evaluate([0.; 3], [0.; 3], [0.; 2], 0.)))
        } else {
            Ok(Self::Varying(p))
        }
    }
    fn at(&self, p: V3, n: V3, uv: [f64; 2]) -> V3 {
        match self {
            Self::Uniform(v) => *v,
            Self::Varying(program) => program.evaluate(p, n, uv, 0.),
        }
    }
}
impl Data {
    pub(super) fn transform(&mut self, spec: &Transform) -> Result<(), String> {
        let fields = [
            Input::new(&spec.by, [0.; 3], "by")?,
            Input::new(&spec.rotation, [0.; 3], "rotation")?,
            Input::new(&spec.scale, [1.; 3], "scale")?,
            Input::new(&spec.pivot, [0.; 3], "pivot")?,
        ];
        let frame = |p, n, uv| {
            let [by, rotation, scale, pivot] = fields.each_ref().map(|f| f.at(p, n, uv));
            if by
                .iter()
                .chain(&rotation)
                .chain(&scale)
                .chain(&pivot)
                .any(|x| !x.is_finite())
                || scale.iter().any(|s| *s <= 0.)
            {
                return Err("transform needs finite values and positive scale");
            }
            Ok((Affine::trs(add(by, pivot), rotation, scale), pivot))
        };
        if spec.selection.is_none() && fields.iter().all(|f| matches!(f, Input::Uniform(_))) {
            let (trs, pivot) = frame([0.; 3], [0.; 3], [0.; 2])?;
            if let Some(rows) = &mut self.shading {
                let inverse = trs.inverse().ok_or("transform is singular")?.m;
                for n in rows.iter_mut().flatten() {
                    *n = unit(
                        [0, 1, 2].map(|j| dot(*n, [inverse[0][j], inverse[1][j], inverse[2][j]])),
                    );
                }
            }
            for p in &mut self.points {
                *p = trs.apply(sub(*p, pivot));
            }
        } else {
            let weights = self.mask(spec.selection.as_deref())?;
            let normals = super::super::normals(&self.points, &self.triangles);
            let mut uvs = vec![[0.; 2]; self.points.len()];
            for (t, uv) in self.triangles.iter().zip(&self.uv).rev() {
                for i in 0..3 {
                    uvs[t[i] as usize] = uv[i];
                }
            }
            self.shading = None;
            for (i, p) in self.points.iter_mut().enumerate() {
                if weights[i] <= 0. {
                    continue;
                }
                let (trs, pivot) =
                    frame(*p, normals[i], uvs[i]).map_err(|e| format!("vertex {i}: {e}"))?;
                let target = trs.apply(sub(*p, pivot));
                *p = add(*p, mul(sub(target, *p), weights[i]));
            }
        }
        if self
            .points
            .iter()
            .flatten()
            .any(|x| !(*x as f32).is_finite())
        {
            return Err("transform produced a non-finite vertex".into());
        }
        Ok(())
    }
}
