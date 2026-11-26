//! Easing curves. Each maps progress in [0,1] to eased progress.

use serde::{Deserialize, Serialize};

/// An easing: a named curve or a CSS-style cubic-bezier `[x1, y1, x2, y2]`.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum Ease {
    Named(String),
    Bezier([f64; 4]),
}

impl Default for Ease {
    fn default() -> Self {
        Ease::Named("linear".into())
    }
}

pub const EASE_NAMES: &[&str] = &[
    "linear", "step", "spring",
    "inQuad", "outQuad", "inOutQuad", "inCubic", "outCubic", "inOutCubic",
    "inQuart", "outQuart", "inOutQuart", "inQuint", "outQuint", "inOutQuint",
    "inSine", "outSine", "inOutSine", "inExpo", "outExpo", "inOutExpo",
    "inCirc", "outCirc", "inOutCirc", "inBack", "outBack", "inOutBack",
    "inElastic", "outElastic", "inOutElastic", "inBounce", "outBounce", "inOutBounce",
];

impl Ease {
    pub fn is_known(&self) -> bool {
        match self {
            Ease::Named(n) => EASE_NAMES.contains(&n.as_str()),
            Ease::Bezier(_) => true,
        }
    }

    pub fn apply(&self, p: f64) -> f64 {
        let p = p.clamp(0.0, 1.0);
        match self {
            Ease::Bezier([x1, y1, x2, y2]) => cubic_bezier(*x1, *y1, *x2, *y2, p),
            Ease::Named(n) => named(n, p),
        }
    }
}

fn out_bounce(mut x: f64) -> f64 {
    const N: f64 = 7.5625;
    const D: f64 = 2.75;
    if x < 1.0 / D {
        N * x * x
    } else if x < 2.0 / D {
        x -= 1.5 / D;
        N * x * x + 0.75
    } else if x < 2.5 / D {
        x -= 2.25 / D;
        N * x * x + 0.9375
    } else {
        x -= 2.625 / D;
        N * x * x + 0.984375
    }
}

fn pow_in(x: f64, n: i32) -> f64 {
    x.powi(n)
}
fn pow_out(x: f64, n: i32) -> f64 {
    1.0 - (1.0 - x).powi(n)
}
fn pow_in_out(x: f64, n: i32) -> f64 {
    if x < 0.5 {
        2f64.powi(n - 1) * x.powi(n)
    } else {
        1.0 - (-2.0 * x + 2.0).powi(n) / 2.0
    }
}

fn named(name: &str, x: f64) -> f64 {
    use std::f64::consts::PI;
    const C1: f64 = 1.70158;
    const C2: f64 = C1 * 1.525;
    const C3: f64 = C1 + 1.0;
    const C4: f64 = 2.0 * PI / 3.0;
    const C5: f64 = 2.0 * PI / 4.5;
    match name {
        "step" => {
            if x >= 1.0 {
                1.0
            } else {
                0.0
            }
        }
        "spring" => {
            if x >= 1.0 {
                1.0
            } else {
                let v = 1.0 - (-6.5 * x).exp() * (9.0 * x).cos();
                v / (1.0 - (-6.5f64).exp() * 9f64.cos())
            }
        }
        "inQuad" => pow_in(x, 2),
        "outQuad" => pow_out(x, 2),
        "inOutQuad" => pow_in_out(x, 2),
        "inCubic" => pow_in(x, 3),
        "outCubic" => pow_out(x, 3),
        "inOutCubic" => pow_in_out(x, 3),
        "inQuart" => pow_in(x, 4),
        "outQuart" => pow_out(x, 4),
        "inOutQuart" => pow_in_out(x, 4),
        "inQuint" => pow_in(x, 5),
        "outQuint" => pow_out(x, 5),
        "inOutQuint" => pow_in_out(x, 5),
        "inSine" => 1.0 - (x * PI / 2.0).cos(),
        "outSine" => (x * PI / 2.0).sin(),
        "inOutSine" => -((PI * x).cos() - 1.0) / 2.0,
        "inExpo" => {
            if x == 0.0 {
                0.0
            } else {
                2f64.powf(10.0 * x - 10.0)
            }
        }
        "outExpo" => {
            if x == 1.0 {
                1.0
            } else {
                1.0 - 2f64.powf(-10.0 * x)
            }
        }
        "inOutExpo" => {
            if x == 0.0 {
                0.0
            } else if x == 1.0 {
                1.0
            } else if x < 0.5 {
                2f64.powf(20.0 * x - 10.0) / 2.0
            } else {
                (2.0 - 2f64.powf(-20.0 * x + 10.0)) / 2.0
            }
        }
        "inCirc" => 1.0 - (1.0 - x * x).sqrt(),
        "outCirc" => (1.0 - (x - 1.0) * (x - 1.0)).sqrt(),
        "inOutCirc" => {
            if x < 0.5 {
                (1.0 - (1.0 - 4.0 * x * x).sqrt()) / 2.0
            } else {
                ((1.0 - (-2.0 * x + 2.0).powi(2)).sqrt() + 1.0) / 2.0
            }
        }
        "inBack" => C3 * x * x * x - C1 * x * x,
        "outBack" => 1.0 + C3 * (x - 1.0).powi(3) + C1 * (x - 1.0).powi(2),
        "inOutBack" => {
            if x < 0.5 {
                ((2.0 * x).powi(2) * ((C2 + 1.0) * 2.0 * x - C2)) / 2.0
            } else {
                ((2.0 * x - 2.0).powi(2) * ((C2 + 1.0) * (x * 2.0 - 2.0) + C2) + 2.0) / 2.0
            }
        }
        "inElastic" => {
            if x == 0.0 || x == 1.0 {
                x
            } else {
                -(2f64.powf(10.0 * x - 10.0)) * ((x * 10.0 - 10.75) * C4).sin()
            }
        }
        "outElastic" => {
            if x == 0.0 || x == 1.0 {
                x
            } else {
                2f64.powf(-10.0 * x) * ((x * 10.0 - 0.75) * C4).sin() + 1.0
            }
        }
        "inOutElastic" => {
            if x == 0.0 || x == 1.0 {
                x
            } else if x < 0.5 {
                -(2f64.powf(20.0 * x - 10.0) * ((20.0 * x - 11.125) * C5).sin()) / 2.0
            } else {
                (2f64.powf(-20.0 * x + 10.0) * ((20.0 * x - 11.125) * C5).sin()) / 2.0 + 1.0
            }
        }
        "inBounce" => 1.0 - out_bounce(1.0 - x),
        "outBounce" => out_bounce(x),
        "inOutBounce" => {
            if x < 0.5 {
                (1.0 - out_bounce(1.0 - 2.0 * x)) / 2.0
            } else {
                (1.0 + out_bounce(2.0 * x - 1.0)) / 2.0
            }
        }
        _ => x,
    }
}

fn cubic_bezier(x1: f64, y1: f64, x2: f64, y2: f64, x: f64) -> f64 {
    let (cx, cy) = (3.0 * x1, 3.0 * y1);
    let (bx, by) = (3.0 * (x2 - x1) - cx, 3.0 * (y2 - y1) - cy);
    let (ax, ay) = (1.0 - cx - bx, 1.0 - cy - by);
    let fx = |t: f64| ((ax * t + bx) * t + cx) * t;
    let dfx = |t: f64| (3.0 * ax * t + 2.0 * bx) * t + cx;
    let mut t = x;
    for _ in 0..8 {
        let err = fx(t) - x;
        if err.abs() < 1e-7 {
            break;
        }
        let d = dfx(t);
        if d.abs() < 1e-7 {
            break;
        }
        t -= err / d;
    }
    let t = t.clamp(0.0, 1.0);
    ((ay * t + by) * t + cy) * t
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn endpoints_are_exact() {
        for name in EASE_NAMES {
            let e = Ease::Named(name.to_string());
            assert!(e.apply(0.0).abs() < 1e-9, "{name} at 0");
            assert!((e.apply(1.0) - 1.0).abs() < 1e-9, "{name} at 1");
        }
        let b = Ease::Bezier([0.25, 0.1, 0.25, 1.0]);
        assert!(b.apply(0.0).abs() < 1e-6 && (b.apply(1.0) - 1.0).abs() < 1e-6);
    }
}
