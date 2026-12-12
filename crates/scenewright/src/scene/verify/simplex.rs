//! Bounded derivative-free optimization on a unit hypercube. Reflections,
//! contractions and shrink steps move related parameters in the same proposal.
use super::Result;
type Point = (Vec<f64>, f64);

pub(super) fn search(
    start: Vec<f64>,
    initial: f64,
    iterations: usize,
    mut evaluate: impl FnMut(&[f64]) -> Result<Option<f64>>,
) -> Result<()> {
    let n = start.len();
    let mut points = vec![(start.clone(), initial)];
    macro_rules! sample {
        ($x:expr) => {{
            let x: Vec<f64> = $x;
            let Some(score) = evaluate(&x)? else {
                return Ok(());
            };
            (x, score)
        }};
    }
    for i in 0..n {
        let mut x = start.clone();
        x[i] += if x[i] >= 0.5 { -0.2 } else { 0.2 };
        let mut p = sample!(x);
        // Avoid a simplex whose initial vertices are all on the invalid
        // side of a geometric boundary such as a collapsing bevel.
        if !p.1.is_finite() {
            let mut y = start.clone();
            y[i] += (0.5 - y[i]).signum() * -0.15;
            y[i] = y[i].clamp(0., 1.);
            if y[i] != start[i] {
                p = sample!(y);
            }
        }
        points.push(p);
    }
    for _ in 0..iterations {
        points.sort_by(|a, b| a.1.total_cmp(&b.1));
        let mut center = vec![0.; n];
        for (x, _) in &points[..n] {
            for (c, v) in center.iter_mut().zip(x) {
                *c += v / n as f64;
            }
        }
        let worst = &points[n];
        let step = |k: f64| -> Vec<f64> {
            center
                .iter()
                .zip(&worst.0)
                .map(|(a, b)| (a + k * (a - b)).clamp(0., 1.))
                .collect()
        };
        let reflected = sample!(step(1.));
        let next: Option<Point> = if reflected.1 < points[0].1 {
            let expanded = sample!(step(2.));
            Some(if expanded.1 < reflected.1 {
                expanded
            } else {
                reflected
            })
        } else if reflected.1 < points[n - 1].1 {
            Some(reflected)
        } else {
            let outside = reflected.1 < worst.1;
            let contracted = sample!(step(if outside { 0.5 } else { -0.5 }));
            if contracted.1 < reflected.1.min(worst.1) {
                Some(contracted)
            } else {
                None
            }
        };
        if let Some(p) = next {
            points[n] = p;
        } else {
            let base = points[0].0.clone();
            for point in points.iter_mut().skip(1) {
                let x = point
                    .0
                    .iter()
                    .zip(&base)
                    .map(|(a, b)| 0.5 * (a + b))
                    .collect();
                *point = sample!(x);
            }
        }
        if points[1..].iter().all(|p| {
            p.0.iter()
                .zip(&points[0].0)
                .all(|(x, y)| (x - y).abs() < 1e-10)
        }) {
            break;
        }
    }
    Ok(())
}
