//! Mass-aware cloth reactions are measured from the same tracks used at render time.
use scenewright::scene::{
    eval::{resolve, world_at},
    lower::{lower, View},
    ops::apply,
    physics::{self, Baked},
    Scene,
};
use serde_json::{json, Value};
use std::sync::Arc;
fn make(v: Value) -> Scene {
    apply(&Scene::default(), v.as_array().unwrap())
        .unwrap()
        .scene
}
fn platform(two_way: bool, density: f64, x: f64) -> Scene {
    make(json!([
        {"op":"world","ground":false,"physics":{"gravity":[0,0,0]}},
        {"op":"add","path":"plate","shape":{"kind":"box","size":[2,0.2,2]},
            "position":[0,0.4,0],"physics":{"mass":1,"velocity":[0,0.5,0],"linearDamping":0,"angularDamping":0}},
        {"op":"add","path":"cloth","position":[x,0.6,0],"shape":{"kind":"mesh",
            "positions":[[-0.4,0,-0.4],[0.4,0,-0.4],[-0.4,0,0.4],[0.4,0,0.4]],
            "triangles":[[0,2,1],[1,2,3]]},
            "cloth":{"twoWay":two_way,"colliders":["plate"],"density":density,"drag":0,"friction":0,"damping":0}},
        {"op":"render","duration":1,"fps":24}
    ]))
}
fn close(a: f64, b: f64, tol: f64) {
    assert!((a - b).abs() < tol, "{a} vs {b}");
}

#[test]
fn contact_reaction_slows_body_conserves_momentum_and_respects_density() {
    let mut before = 0.5;
    for d in [0.3, 1., 3.] {
        let s = platform(true, d, 0.);
        let r = resolve(&s).unwrap();
        let cloth = physics::cloth_track(&s, &r, "cloth", 121, 120.).unwrap();
        let run = physics::baked(&s, &r, 1.).unwrap();
        let f = &run.facts[0];
        assert!(f.end_velocity[1] < before, "{f:?}");
        before = f.end_velocity[1];
        assert!(cloth.stats.two_way && cloth.stats.contact_impulse_ns > 0.);
        close(
            f.end_velocity[1] - 0.5,
            cloth.stats.rigid_impulse_ns[1],
            1e-7,
        );
        assert_eq!(f.first_hit.as_ref().unwrap().1, "cloth");
        // Lumped weights are 1:2:2:1 on a two-triangle quad.
        let y = |k: usize| {
            [1., 2., 2., 1.]
                .iter()
                .enumerate()
                .map(|(i, w)| w * cloth.positions[k * 12 + 3 * i + 1] as f64)
                .sum::<f64>()
                / 6.
        };
        close(
            f.end_velocity[1] + (y(120) - y(108)) * 10. * cloth.stats.total_mass,
            0.5,
            2e-5,
        );
        close(f.end_velocity[1], 0.5 / (1. + d * 0.64), 0.003);
        assert!(run.notes.is_empty(), "{:?}", run.notes);
    }
    let uncoupled = platform(false, 3., 0.);
    let old = physics::run(&uncoupled, &resolve(&uncoupled).unwrap(), 1.);
    close(old.facts[0].end_velocity[1], 0.5, 1e-8);
}
#[test]
fn torque_and_replay_on_a_shared_clock() {
    let s = platform(true, 0.55, 0.48);
    let r = resolve(&s).unwrap();
    let first = physics::baked(&s, &r, 1.).unwrap();
    assert!(
        first.facts[0].end_spin_deg[2] < -0.2,
        "{:?}",
        first.facts[0]
    );
    let a = physics::cloth_track(&s, &r, "cloth", 25, 24.).unwrap();
    let b = physics::cloth_track(&s, &r, "cloth", 61, 60.).unwrap();
    let again = physics::baked(&s, &r, 1.).unwrap();
    assert!(Arc::ptr_eq(&first, &again));
    assert_eq!(
        &a.positions[12 * 12..13 * 12],
        &b.positions[30 * 12..31 * 12]
    );
    let longer: Baked = first.resume(&s, &r, 1.5);
    close(longer.resumed_at, 0., 1e-12);
    let cold = physics::run(&s, &r, 1.5);
    assert_eq!(longer.facts[0].to, cold.facts[0].to);
    for (x, y) in world_at(&s, &r, "plate", 1.)
        .t
        .into_iter()
        .zip(first.facts[0].to)
    {
        close(x, y, 1e-12)
    }
    let data = lower(&s, &View::default()).unwrap();
    assert!(data["objects"]
        .as_array()
        .unwrap()
        .iter()
        .any(|v| v["clothStats"]["twoWay"] == true));
}
#[test]
fn hanging_fabric_supports_live_pin_body_until_release() {
    let s = make(json!([
        {"op":"world","ground":false},
        {"op":"add","path":"bar","shape":{"kind":"box","size":[1.1,0.04,0.05]},"position":[0,1,0],"physics":{"mass":0.1,"linearDamping":0}},
        {"op":"add","path":"bar/end","position":[0,0.02,0]},
        {"op":"add","path":"drape","position":[0,1.5,0],"shape":{"kind":"mesh",
            "positions":[[-0.5,-0.5,0],[0.5,-0.5,0],[-0.5,0.5,0],[0.5,0.5,0]],"triangles":[[0,1,2],[1,3,2]]},
            "cloth":{"twoWay":true,"density":0.15,"drag":0,"colliders":[],"iterations":8,"stretchCompliance":0,
                "pins":[{"edge":"yMax"},{"edge":"yMin","target":"bar/end","release":0.4}]}},
        {"op":"render","duration":0.8}
    ]));
    let r = resolve(&s).unwrap();
    let track = physics::cloth_track(&s, &r, "drape", 25, 30.).unwrap();
    assert!(track.stats.pin_impulse_ns > 0.1, "{:?}", track.stats);
    let early = world_at(&s, &r, "bar", 0.35).t[1];
    let late = world_at(&s, &r, "bar", 0.8).t[1];
    close(early, 1., 0.004);
    assert!(late < 0.35, "{late}");
    let report = physics::baked(&s, &r, 0.8).unwrap();
    assert!(report.facts[0].end_velocity[1] < -3.);
}

#[test]
fn opted_out_colliders_keep_their_trajectory() {
    let old = platform(true, 1., 0.);
    let s = apply(
        &old,
        &[json!({"op":"set","path":"cloth","cloth":{"twoWay":true,"colliders":[],"drag":0}})],
    )
    .unwrap()
    .scene;
    let r = resolve(&s).unwrap();
    let t = physics::cloth_track(&s, &r, "cloth", 25, 24.).unwrap();
    assert_eq!(t.stats.contact_corrections, 0);
    assert_eq!(t.stats.rigid_impulse_ns, [0.; 3]);
    close(world_at(&s, &r, "plate", 1.).t[1], 0.9, 1e-7);
}

#[test]
fn suspended_sling_catches_falling_rigid_ball() {
    let s = make(
        serde_json::from_str(include_str!("../../../examples/scenes/sling.ops.json")).unwrap(),
    );
    let r = resolve(&s).unwrap();
    let b = physics::baked(&s, &r, 1.6).unwrap();
    let f = &b.facts[0];
    assert_eq!(
        f.first_hit.as_ref().map(|v| v.1.as_str()),
        Some("sling"),
        "{f:?}"
    );
    assert!(f.to[1] > 0.4 && f.to[1] < 0.82, "{f:?}");
    let t = physics::cloth_track(&s, &r, "sling", 39, 24.).unwrap();
    assert!(t.stats.contact_impulse_ns > 0.8, "{:?}", t.stats);
    assert!(t.stats.peak_strain < 0.45, "{:?}", t.stats);
    let mut deepest = 1.;
    for k in 0..=38 {
        let y = world_at(&s, &r, "ball", k as f64 / 24.).t[1];
        if y < deepest {
            deepest = y;
        }
    }
    eprintln!(
        "final ball {:?}, lowest {deepest}, strain {}, impulse {}",
        f.to, t.stats.peak_strain, t.stats.contact_impulse_ns
    );
    assert!(deepest > 0.25);
}
