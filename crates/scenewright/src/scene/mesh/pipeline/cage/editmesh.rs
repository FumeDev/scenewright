//! Named control-cage edits. The file stores a recipe, not mutable topology.
//! Face/vertex labels outlive renumbering. Sets are updated on topology edits,
//! while predicates are deliberately evaluated only when their step runs.
use super::*;
use serde_json::json;
use std::collections::BTreeSet as Set;

mod bevel;
mod operations;
mod preview;
mod query;

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
enum Domain {
    #[default]
    Face,
    Edge,
    Vertex,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
enum Item {
    F(usize),
    E(Edge),
    V(Id),
}
use Item::*;

#[derive(Debug, Clone)]
struct Selection {
    domain: Domain,
    items: Set<Item>,
}
impl Selection {
    fn new(domain: Domain, items: impl IntoIterator<Item = Item>) -> Self {
        Self {
            domain,
            items: items.into_iter().collect(),
        }
    }
    fn faces(&self) -> Set<usize> {
        self.items
            .iter()
            .filter_map(|i| if let F(f) = i { Some(*f) } else { None })
            .collect()
    }
    fn edges(&self) -> Set<Edge> {
        self.items
            .iter()
            .filter_map(|i| if let E(e) = i { Some(*e) } else { None })
            .collect()
    }
    fn vertices(&self, p: &Poly) -> Set<Id> {
        let mut out = Set::new();
        for &item in &self.items {
            match item {
                F(i) => out.extend(p.f[i].iter().map(|c| c.id)),
                E((a, b)) => out.extend([a, b]),
                V(i) => {
                    out.insert(i);
                }
            }
        }
        out
    }
    fn require(&self, expect: Option<&Count>, name: &str) -> Result<(), String> {
        let (lo, hi) = match expect {
            None => (1, usize::MAX),
            Some(Count::N(n)) => (*n, *n),
            Some(Count::Range([a, b])) => (*a, *b),
        };
        if !(lo..=hi).contains(&self.items.len()) {
            let n = if lo == hi {
                lo.to_string()
            } else if hi == usize::MAX {
                format!("at least {lo}")
            } else {
                format!("{lo}–{hi}")
            };
            return Err(format!("{name}: expected {n} {:?} elements, matched {}. Inspect the selection with sw mesh before editing",self.domain,self.items.len()));
        }
        Ok(())
    }
}
#[derive(Debug, Deserialize)]
#[serde(untagged)]
enum Count {
    N(usize),
    Range([usize; 2]),
}

#[derive(Deserialize)]
#[serde(tag = "op", rename_all = "camelCase", deny_unknown_fields)]
enum Step {
    Select {
        name: String,
        #[serde(default)]
        domain: Domain,
        #[serde(default, rename = "where")]
        filter: query::Filter,
        expect: Option<Count>,
    },
    Extrude {
        from: String,
        #[serde(rename = "as")]
        name: String,
        by: Option<V3>,
        distance: Option<f64>,
    },
    Inset {
        from: String,
        #[serde(rename = "as")]
        name: String,
        width: f64,
        #[serde(default)]
        depth: f64,
    },
    Delete {
        from: String,
    },
    Dissolve {
        from: String,
    },
    Transform {
        from: String,
        #[serde(default)]
        by: V3,
        #[serde(default)]
        rotation: V3,
        #[serde(default = "ones")]
        scale: V3,
        pivot: Option<V3>,
    },
    Crease {
        from: String,
        #[serde(default)]
        clear: bool,
    },
    Mask {
        from: String,
        name: String,
    },
    Split {
        from: String,
        #[serde(rename = "as")]
        name: String,
        #[serde(default = "half")]
        at: f64,
    },
    LoopCut {
        from: String,
        #[serde(rename = "as")]
        name: String,
        #[serde(default = "half")]
        at: f64,
        direction: Option<V3>,
    },
    Bevel {
        from: String,
        #[serde(rename = "as")]
        name: String,
        width: f64,
        #[serde(default = "four")]
        segments: u32,
    },
    Weld {
        from: String,
        #[serde(default = "weld_distance")]
        tolerance: f64,
        expect: Option<Count>,
    },
    Bridge {
        from: String,
        to: String,
        #[serde(rename = "as")]
        name: String,
        #[serde(default = "one_level")]
        steps: u32,
        #[serde(default)]
        twist: i32,
    },
    Fill {
        from: String,
        #[serde(rename = "as")]
        name: String,
    },
    Check {
        from: Option<String>,
        expect: Option<Count>,
        closed: Option<bool>,
        #[serde(rename = "minLength")]
        min_length: Option<f64>,
        #[serde(rename = "minArea")]
        min_area: Option<f64>,
    },
}

fn ones() -> V3 {
    [1.; 3]
}

pub(super) struct Book {
    vertices: Vec<String>,
    faces: Vec<String>,
    sets: BTreeMap<String, Selection>,
}
impl Book {
    fn new(p: &Poly) -> Self {
        Self {
            vertices: (0..p.p.len()).map(|i| format!("v{i}")).collect(),
            faces: (0..p.f.len()).map(|i| format!("f{i}")).collect(),
            sets: BTreeMap::new(),
        }
    }
    fn id(&self, item: Item) -> String {
        match item {
            F(i) => self.faces[i].clone(),
            V(i) => self.vertices[i as usize].clone(),
            E((a, b)) => {
                let (u, v) = (&self.vertices[a as usize], &self.vertices[b as usize]);
                format!("e({},{})", u.min(v), u.max(v))
            }
        }
    }
    fn name(&self, name: &str) -> Result<(), String> {
        if name.is_empty()
            || name.len() > 64
            || !name
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
        {
            return Err(
                "feature names need 1–64 letters (ASCII), digits, underscores or hyphens".into(),
            );
        }
        if self.sets.contains_key(name) {
            return Err(format!("feature {name:?} already exists"));
        }
        Ok(())
    }
    fn get(&self, name: &str, domain: Option<Domain>) -> Result<&Selection, String> {
        let s = self.sets.get(name).ok_or_else(|| {
            format!(
                "no feature {name:?}. Defined so far: {}",
                self.sets
                    .keys()
                    .take(24)
                    .cloned()
                    .collect::<Vec<_>>()
                    .join(", ")
            )
        })?;
        if let Some(d) = domain {
            if s.domain != d {
                return Err(format!("{name:?} is a {:?} set, expected {d:?}", s.domain));
            }
        }
        Ok(s)
    }
    fn need(&self, name: &str, domain: Option<Domain>) -> Result<&Selection, String> {
        let s = self.get(name, domain)?;
        s.require(None, name)?;
        Ok(s)
    }
    fn save(&mut self, name: &str, d: Domain, items: impl IntoIterator<Item = Item>) {
        self.sets.insert(name.to_owned(), Selection::new(d, items));
    }
    // New elements are labeled relative to the creating step. An unrelated earlier
    // append or deletion cannot shift the public names via a global counter.
    fn created(&mut self, p: &Poly, name: &str, d: Domain) {
        let nv = self.vertices.len();
        let nf = self.faces.len();
        self.vertices
            .extend((0..p.p.len() - nv).map(|i| format!("{name}:v{i}")));
        self.faces
            .extend((0..p.f.len() - nf).map(|i| format!("{name}:f{i}")));
        let faces = (nf..p.f.len()).map(F);
        self.save(&format!("{name}.faces"), Domain::Face, faces.clone());
        let vertices = (nv..p.p.len()).map(|i| V(i as Id));
        self.save(
            &format!("{name}.vertices"),
            Domain::Vertex,
            vertices.clone(),
        );
        match d {
            Domain::Face => self.save(name, d, faces),
            Domain::Vertex => self.save(name, d, vertices),
            Domain::Edge => {}
        }
    }
    fn retain(&mut self, idx: &Index) {
        for s in self.sets.values_mut() {
            s.items.retain(|item| match *item {
                F(_) => true,
                E(e) => idx.edges.contains_key(&e),
                V(id) => !idx.around[id as usize].is_empty(),
            });
        }
    }
    fn relabel(&mut self, mut map: impl FnMut(Item) -> Vec<Item>) {
        for s in self.sets.values_mut() {
            s.items = std::mem::take(&mut s.items)
                .into_iter()
                .flat_map(&mut map)
                .collect();
        }
    }
    fn check(
        &self,
        p: &Poly,
        idx: &Index,
        from: Option<&str>,
        expect: Option<&Count>,
        closed: Option<bool>,
        min_length: Option<f64>,
        min_area: Option<f64>,
    ) -> Result<(), String> {
        match (from, expect) {
            (Some(n), Some(count)) => self.get(n, None)?.require(Some(count), n)?,
            (None, None) => {}
            _ => return Err("check needs both from and expect for a feature count".into()),
        }
        if expect.is_none() && closed.is_none() && min_area.is_none() && min_length.is_none() {
            return Err("check needs a condition".into());
        }
        if let Some(want) = closed {
            let boundary = idx.edges.values().filter(|s| s.len() == 1).count();
            if (boundary == 0) != want {
                return Err(format!(
                    "expected closed={want}, found {boundary} boundary edges"
                ));
            }
        }
        if let Some(m) = min_length {
            if m < 0. {
                return Err("minLength must be nonnegative".into());
            }
            for &(a, b) in idx.edges.keys() {
                let len = length(sub(p.p[a as usize], p.p[b as usize]));
                if len < m {
                    return Err(format!(
                        "{} has length {len} m, below {m} m",
                        self.id(E((a, b)))
                    ));
                }
            }
        }
        if let Some(m) = min_area {
            if m < 0. {
                return Err("minArea must be nonnegative".into());
            }
            for (i, f) in p.f.iter().enumerate() {
                let area = 0.5 * length(p.normal(f));
                if area < m {
                    return Err(format!(
                        "{} has projected area {area} m², below {m} m²",
                        self.faces[i]
                    ));
                }
            }
        }
        Ok(())
    }
}
enum State<'a> {
    Initial(&'a Index),
    Updated(Index),
}
impl State<'_> {
    fn index(&self) -> &Index {
        match self {
            Self::Initial(i) => i,
            Self::Updated(i) => i,
        }
    }
}
pub(super) fn replay(p: &mut Poly, idx: &Index, steps: &[Value]) -> Result<Book, String> {
    if steps.is_empty() || steps.len() > 256 {
        return Err("editMesh needs 1–256 steps".into());
    }
    let mut state = State::Initial(idx);
    let mut book = Book::new(p);
    let mut visits = 0usize;
    for (i, step) in steps.iter().enumerate() {
        let result = (|| {
            let ix = state.index();
            visits += ix.edges.len()
                + p.p.len()
                + p.f.len()
                + book.sets.values().map(|s| s.items.len()).sum::<usize>();
            if visits > 64_000_000 {
                return Err("editMesh exceeds 64 million element visits, use subdivision after the edit block".to_owned());
            }
            let step: Step = serde_json::from_value(step.clone()).map_err(|e| e.to_string())?;
            if book.apply(p, ix, step)? {
                let next = p.check()?;
                book.retain(&next);
                if book.faces.len() != p.f.len() || book.vertices.len() != p.p.len() {
                    return Err("editMesh lost an element label".into());
                }
                state = State::Updated(next);
            }
            Ok(())
        })();
        if let Err(e) = result {
            return Err(format!(
                "editMesh step {} ({} {}): {e}",
                i + 1,
                step.get("op").and_then(Value::as_str).unwrap_or("?"),
                step.get("name")
                    .or(step.get("as"))
                    .or(step.get("from"))
                    .and_then(Value::as_str)
                    .unwrap_or("")
            ));
        }
    }
    Ok(book)
}

fn feature(step: &Value) -> Option<&str> {
    if step.get("op").and_then(Value::as_str) == Some("select") {
        step.get("name")?.as_str()
    } else {
        step.get("as")?.as_str()
    }
}
fn position(steps: &[Value], name: &str) -> Result<usize, String> {
    steps
        .iter()
        .position(|s| feature(s) == Some(name))
        .ok_or_else(|| format!("no step creating feature {name:?}"))
}
impl Cage {
    /// Revision of this cage recipe, independent of scene paths, poses and cameras.
    pub fn mesh_revision(&self) -> String {
        // FNV-1a over deterministic JSON. This is a stale-edit guard, not authentication.
        let hash = serde_json::to_vec(self)
            .expect("serializable cage")
            .iter()
            .fold(0xcbf29ce484222325u64, |h, &b| {
                (h ^ b as u64).wrapping_mul(0x100000001b3)
            });
        format!("cage-{hash:016x}")
    }
    pub(crate) fn patch_steps(&mut self, patch: Value) -> Result<(), String> {
        let Some(map) = patch.as_object().filter(|m| !m.is_empty()) else {
            return Err(
                "patch expects a nonempty object mapping feature names to changed fields".into(),
            );
        };
        let Some(Edit::EditMesh { steps }) = self
            .ops
            .iter_mut()
            .find(|op| matches!(op, Edit::EditMesh { .. }))
        else {
            return Err("patch needs an existing editMesh block".into());
        };
        for (name, changes) in map {
            let i = position(steps, name)?;
            let Some(fields) = changes.as_object().filter(|m| !m.is_empty()) else {
                return Err(format!("patch {name:?} needs changed fields"));
            };
            let target = steps[i].as_object_mut().unwrap();
            for (key, val) in fields {
                if matches!(key.as_str(), "name" | "op" | "as") {
                    return Err(format!(
                        "cannot patch the identity field {key:?} in {name:?}"
                    ));
                }
                if val.is_null() {
                    if target.remove(key).is_none() {
                        return Err(format!("cannot clear unknown field {key:?} in {name:?}"));
                    }
                } else {
                    target.insert(key.clone(), val.clone());
                }
            }
        }
        Ok(())
    }

    pub(crate) fn append_steps(
        &mut self,
        steps: Vec<Value>,
        before: Option<&str>,
    ) -> Result<(), String> {
        if steps.is_empty() {
            return Err("editMesh needs at least one step".into());
        }
        if let Some(Edit::EditMesh { steps: existing }) = self
            .ops
            .iter_mut()
            .find(|op| matches!(op, Edit::EditMesh { .. }))
        {
            let at = match before {
                None => existing.len(),
                Some(id) => position(existing, id)?,
            };
            existing.splice(at..at, steps);
        } else {
            if before.is_some() {
                return Err("before requires an existing editMesh block".into());
            }
            self.ops.push(Edit::EditMesh { steps })
        }
        Ok(())
    }
    pub fn inspect_mesh(&self, selector: Option<&Value>, limit: usize) -> Result<Value, String> {
        self.inspect_with_preview(selector, limit, false)
            .map(|q| q.0)
    }
    pub(crate) fn inspect_with_preview(
        &self,
        selector: Option<&Value>,
        limit: usize,
        draw: bool,
    ) -> Result<(Value, Option<image::RgbImage>), String> {
        if limit > 128 {
            return Err("mesh limit must be between 0 and 128".into());
        }
        let anchor = self
            .ops
            .iter()
            .position(|op| matches!(op, Edit::EditMesh { .. }))
            .unwrap_or(self.ops.len());
        let mut p = self.poly()?;
        let start = p.run(&self.ops[..anchor])?;
        let selector: query::Query =
            serde_json::from_value(selector.cloned().unwrap_or_else(|| json!({})))
                .map_err(|e| e.to_string())?;
        let (steps, tail) = match self.ops.get(anchor) {
            Some(Edit::EditMesh { steps }) => (steps.as_slice(), self.ops.len() - anchor - 1),
            _ => (&[][..], 0),
        };
        let n = match &selector.before {
            Some(id) => position(steps, id)?,
            None => steps.len(),
        };
        let book = if n == 0 {
            Book::new(&p)
        } else {
            replay(&mut p, &start, &steps[..n])?
        };
        drop(start);
        let idx = p.check()?;
        let selector_recipe = selector.recipe;
        let (mut report, selection) = book.inspect(&p, &idx, selector, limit)?;
        report["revision"] = json!(self.mesh_revision());
        report["steps"] = json!(n);
        report["totalSteps"] = json!(steps.len());
        if selector_recipe {
            report["recipe"] = json!(steps);
        }
        report["finishingOps"] = json!(tail);
        let preview = if draw {
            Some(preview::draw(p, idx, selection)?)
        } else {
            None
        };
        Ok((report, preview))
    }
}
