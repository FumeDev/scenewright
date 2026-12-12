//! Optional continuous detection for round parts. Conservative advancement
//! along the relative velocity stops at the first approaching surface. Then
//! contacts, joints and friction all run on the same shortened time interval.
//! Bounded work, linearized trajectories. No hidden correction to a pose.
use super::*;

fn advance(c: V3, v: V3, r: f64, h: f64, distance: impl Fn(V3) -> f64) -> Option<f64> {
    let speed = len(v);
    if speed < 1e-9 {
        return None;
    }
    let epsilon = (r * 1e-5).clamp(1e-10, 1e-6);
    let mut t = 0.;
    for _ in 0..32 {
        let gap = distance(add(c, mul(v, t))) - r;
        if gap <= epsilon {
            // Already inside the current contact manifold. If approaching
            // from outside, include a few micrometers to trigger restitution.
            return (t > 0.).then_some(t + 2. * epsilon / speed);
        }
        t += gap / speed;
        if t >= h {
            break;
        }
    }
    None
}

impl Sim<'_> {
    fn predict(&self, b: &Body, t: f64, h: f64, at: V3) -> V3 {
        if b.asleep || b.lost || (!b.started && t + 1e-9 < b.start) {
            return [0.; 3];
        }
        let (v, w) = if b.started { (b.v, b.w) } else { b.kick };
        let force = b.external.force.as_ref().map_or([0.; 3], |s| {
            let f = s.eval(t);
            [f[0], f[1], f[2]]
        });
        let a = add(self.gravity, mul(force, b.inv_mass));
        add(add(v, mul(a, h)), cross(w, sub(at, b.x)))
    }

    pub(super) fn swept_interval(&mut self, t: f64, h: f64) -> f64 {
        let mut first = h;
        let mut who = None;
        for (i, b) in self.bodies.iter().enumerate() {
            if b.external.ccd != Some(true) || b.lost {
                continue;
            }
            let mut consider = |hit: Option<f64>| {
                if let Some(dt) = hit {
                    if dt > 1e-10 && dt < first - 1e-10 {
                        first = dt;
                        who = Some(i);
                    }
                }
            };
            for &(at, r) in &self.solids[b.solid].balls {
                let c = add(b.x, mv(&b.r, sub(at, b.com0)));
                let v = self.predict(b, t, h, c);
                if self.ground.is_some() && self.can_hit(b.solid, GROUND) && v[1] < 0. {
                    consider(advance(c, v, r, h, |p| p[1]));
                }
                for (s, other) in self.solids.iter().enumerate() {
                    if b.solid == s || !self.can_hit(b.solid, s) {
                        continue;
                    }
                    match &other.kind {
                        Kind::Moving(path, undo) => {
                            let at =
                                |time| super::super::eval::world_at(self.scene, self.resolved, path, time).then(undo);
                            let Some(back) = at(t).inverse() else { continue };
                            let drift = mul(sub(at(t + h).apply(back.apply(c)), c), 1. / h);
                            consider(advance(c, sub(v, drift), r, h, |p| {
                                let p = back.apply(p);
                                other
                                    .parts
                                    .iter()
                                    .map(|part| part.field.at(part.back.apply(p)) * part.scale)
                                    .fold(f64::INFINITY, f64::min)
                            }));
                        }
                        Kind::Body(j) => {
                            if !self.bodies[*j].lost {
                                let drift = self.predict(&self.bodies[*j], t, h, c);
                                consider(advance(c, sub(v, drift), r, h, |p| self.dist(s, p)));
                            }
                        }
                        Kind::Fixed => consider(advance(c, v, r, h, |p| self.dist(s, p))),
                    }
                }
            }
        }
        if let Some(i) = who {
            self.bodies[i].splits += 1;
        }
        first
    }
}
