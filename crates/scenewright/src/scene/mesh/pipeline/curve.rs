//! Arc-length sampling and nearest-segment queries use the same polyline.
//! Adjacent spans are grouped into a hierarchy of conservative bounding boxes.
use super::*;
use serde_json::Value;

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(untagged, deny_unknown_fields)]
pub enum Curve {
    Path(Vec<V3>),
    Spline {
        points: Vec<V3>,
        #[serde(default)]
        interpolation: Interpolation,
        #[serde(default)]
        closed: bool,
        #[serde(default = "steps")]
        steps: usize,
    },
}
fn steps() -> usize {
    24
}
#[derive(Clone, Debug)]
struct Node {
    lo: V3,
    hi: V3,
    start: usize,
    end: usize,
    children: Option<[usize; 2]>,
}
impl Node {
    fn lower_bound(&self, p: V3) -> f64 {
        let d = [0, 1, 2].map(|k| (self.lo[k] - p[k]).max(p[k] - self.hi[k]).max(0.));
        dot(d, d)
    }
}
#[derive(Debug)]
pub(crate) struct MeasuredCurve {
    source: Curve,
    points: Vec<V3>,
    lengths: Vec<f64>,
    nodes: Vec<Node>,
    pub closed: bool,
}
#[derive(Clone, Copy)]
pub(crate) struct Frame {
    pub position: V3,
    pub tangent: V3,
    pub along: f64,
}
impl MeasuredCurve {
    pub(crate) fn new(source: Curve) -> Result<Self, String> {
        let (p, closed, n) = match &source {
            Curve::Path(p) => (p, false, 1),
            Curve::Spline {
                points,
                closed,
                steps,
                interpolation,
            } => {
                if !(1..=256).contains(steps) {
                    return Err("curve steps must be 1–256".into());
                }
                (
                    points,
                    *closed,
                    if *interpolation == Interpolation::Cubic {
                        *steps
                    } else {
                        1
                    },
                )
            }
        };
        if p.len() < if closed { 3 } else { 2 }
            || p.len().saturating_mul(n) > LIMIT
            || p.iter().flatten().any(|v| !(*v as f32).is_finite())
        {
            return Err("curve needs finite points (at least two, three when closed), up to a million samples".into());
        }
        let spans = p.len() - usize::from(!closed);
        let mut points = vec![p[0]];
        let mut lengths = vec![0.];
        for i in 0..spans {
            let b = p[i];
            let c = p[(i + 1) % p.len()];
            if length(sub(c, b)) < 1e-10 {
                return Err(format!("zero-length curve segment {i}"));
            }
            let a = if i == 0 && !closed {
                sub(mul(b, 2.), c)
            } else {
                p[(i + p.len() - 1) % p.len()]
            };
            let d = if i + 2 == p.len() && !closed {
                sub(mul(c, 2.), b)
            } else {
                p[(i + 2) % p.len()]
            };
            for k in 1..=n {
                let t = k as f64 / n as f64;
                // Hermite form of a uniform Catmull–Rom span. Extrapolated
                // endpoints preserve the end tangent of an open path.
                let q = if k == n {
                    c
                } else {
                    let u = t * t * (3. - 2. * t);
                    add(
                        add(mul(b, 1. - u), mul(c, u)),
                        add(
                            mul(sub(c, a), 0.5 * t * (1. - t).powi(2)),
                            mul(sub(d, b), 0.5 * t * t * (t - 1.)),
                        ),
                    )
                };
                let distance = length(sub(q, *points.last().unwrap()));
                if distance > 1e-12 {
                    points.push(q);
                    lengths.push(*lengths.last().unwrap() + distance);
                }
            }
        }
        let mut path = Self {
            source,
            points,
            lengths,
            nodes: vec![],
            closed,
        };
        path.index(0, path.points.len() - 1);
        Ok(path)
    }
    fn index(&mut self, start: usize, end: usize) -> usize {
        let id = self.nodes.len();
        self.nodes.push(Node {
            lo: [0.; 3],
            hi: [0.; 3],
            start,
            end,
            children: None,
        });
        if end - start <= 8 {
            let mut lo = self.points[start];
            let mut hi = lo;
            for p in &self.points[start + 1..=end] {
                for k in 0..3 {
                    lo[k] = lo[k].min(p[k]);
                    hi[k] = hi[k].max(p[k]);
                }
            }
            self.nodes[id].lo = lo;
            self.nodes[id].hi = hi;
        } else {
            let mid = (start + end) / 2;
            let i = self.index(start, mid);
            let j = self.index(mid, end);
            self.nodes[id].lo = [0, 1, 2].map(|k| self.nodes[i].lo[k].min(self.nodes[j].lo[k]));
            self.nodes[id].hi = [0, 1, 2].map(|k| self.nodes[i].hi[k].max(self.nodes[j].hi[k]));
            self.nodes[id].children = Some([i, j]);
        }
        id
    }
    pub(crate) fn length(&self) -> f64 {
        *self.lengths.last().unwrap()
    }
    fn frame(&self, i: usize, t: f64) -> Frame {
        let d = sub(self.points[i + 1], self.points[i]);
        Frame {
            position: add(self.points[i], mul(d, t)),
            tangent: unit(d),
            along: self.lengths[i] + t * (self.lengths[i + 1] - self.lengths[i]),
        }
    }
    pub(crate) fn at(&self, fraction: f64) -> Frame {
        let u = if self.closed {
            fraction.rem_euclid(1.)
        } else {
            fraction.clamp(0., 1.)
        };
        let s = u * self.length();
        let i = self
            .lengths
            .partition_point(|&v| v <= s)
            .saturating_sub(1)
            .min(self.lengths.len() - 2);
        self.frame(i, (s - self.lengths[i]) / (self.lengths[i + 1] - self.lengths[i]))
    }
    fn nearest(&self, p: V3) -> Frame {
        let mut ids = vec![0];
        let mut best = f64::INFINITY;
        let mut result = self.frame(0, 0.);
        while let Some(i) = ids.pop() {
            let node = &self.nodes[i];
            if node.lower_bound(p) > best {
                continue;
            }
            if let Some([l, r]) = node.children {
                if self.nodes[l].lower_bound(p) <= self.nodes[r].lower_bound(p) {
                    ids.extend([r, l]);
                } else {
                    ids.extend([l, r]);
                }
            } else {
                for j in node.start..node.end {
                    let ab = sub(self.points[j + 1], self.points[j]);
                    let t = (dot(ab, sub(p, self.points[j])) / dot(ab, ab)).clamp(0., 1.);
                    let q = self.frame(j, t);
                    let delta = sub(p, q.position);
                    let d2 = dot(delta, delta);
                    if d2 < best || d2 == best && q.along < result.along {
                        best = d2;
                        result = q;
                    }
                }
            }
        }
        result
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct CurveExpr {
    target: Curve,
    channel: Channel,
    #[serde(default)]
    pub at: Option<Value>,
    #[serde(default)]
    pub fraction: Option<Value>,
}
#[derive(Clone, Debug, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase")]
enum Channel {
    Position,
    Tangent,
    Fraction,
    Along,
    Distance,
}
#[derive(Clone, Debug, PartialEq)]
pub(crate) struct CurveQuery {
    curve: usize,
    channel: Channel,
    parameter: bool,
}
impl CurveExpr {
    pub(crate) fn prepare(self, curves: &mut Vec<MeasuredCurve>) -> Result<(CurveQuery, bool), String> {
        let parameter = self.fraction.is_some();
        if parameter && (self.at.is_some() || self.channel == Channel::Distance) {
            return Err("curve fraction cannot be combined with at or distance".into());
        }
        let curve = match curves.iter().position(|c| c.source == self.target) {
            Some(id) => id,
            None => {
                let c = MeasuredCurve::new(self.target)?;
                if curves.len() >= 64
                    || curves.iter().map(|v| v.points.len()).sum::<usize>() + c.points.len() > LIMIT + 64
                {
                    return Err("at most 64 curves and a million spans per field".into());
                }
                curves.push(c);
                curves.len() - 1
            }
        };
        let vector = matches!(self.channel, Channel::Position | Channel::Tangent);
        Ok((
            CurveQuery {
                curve,
                channel: self.channel,
                parameter,
            },
            vector,
        ))
    }
}
impl CurveQuery {
    pub(crate) fn sample(&self, curves: &[MeasuredCurve], v: V3) -> V3 {
        let path = &curves[self.curve];
        let f = if self.parameter { path.at(v[0]) } else { path.nearest(v) };
        match self.channel {
            Channel::Position => f.position,
            Channel::Tangent => f.tangent,
            Channel::Fraction => [f.along / path.length(); 3],
            Channel::Along => [f.along; 3],
            Channel::Distance => [length(sub(v, f.position)); 3],
        }
    }
}
