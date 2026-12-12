//! Deterministic CPU acceptance checks for scene dynamics.
use scenewright::scene::{
    eval::resolve,
    ops::apply,
    physics::{self, Baked},
    report::describe_json,
    Scene,
};
use serde_json::{json, Value};

fn scene(ops: Value) -> Scene {
    apply(&Scene::default(), ops.as_array().unwrap()).unwrap().scene
}

fn solve(s: &Scene, time: f64) -> Baked {
    physics::run(s, &resolve(s).unwrap(), time)
}

fn close(actual: f64, want: f64, epsilon: f64) {
    assert!((actual - want).abs() <= epsilon, "{actual} differs from {want} by more than {epsilon}");
}

#[test]
fn hinge_accelerates_with_a_cap_and_stops_at_both_limits() {
    let s = scene(json!([
        {"op":"add","path":"lever","shape":{"kind":"box","size":[1.0,0.1,0.1]},"position":[0.5,2,0],"physics":{"mass":1,"angularDamping":0}},
        {"op":"world","physics":{"gravity":[0,0,0],"joints":[
            {"kind":"hinge","a":"lever","anchor":[0,2,0],"axis":[0,0,1],"limits":[-25,60],
                "motor":{"speed":{"keys":[[0,90],[1,90],[1.1,-90]]},"maxEffort":20}}
        ]}}
    ]));
    let run = solve(&s, 2.8);
    let f = &run.joints[0];
    close(f.coordinate, -25., 0.01);
    close(f.peak_motor_effort, 20., 1e-6);
    assert!(f.peak_error < 0.0001, "{f:?}");
    let tip = run.about("lever", 0.95).unwrap().apply([1., 2., 0.]);
    close(tip[0], 0.5, 0.0001);
    close(tip[1], 2. + 3f64.sqrt() * 0.5, 0.0001);
    let pin = run.about("lever", 2.8).unwrap().apply([0., 2., 0.]);
    close(pin[0], 0., 1e-5);
    close(pin[1], 2., 1e-5);
}

#[test]
fn slider_reacts_against_other_body_and_preserves_total_momentum() {
    let s = scene(json!([
        {"op":"add","path":"a","shape":{"kind":"sphere","radius":0.1},"position":[0,2,0],"physics":{"mass":1,"linearDamping":0}},
        {"op":"add","path":"b","shape":{"kind":"sphere","radius":0.1},"position":[-1,2,0],"physics":{"mass":2,"linearDamping":0}},
        {"op":"world","physics":{"gravity":[0,0,0],"joints":[
            {"kind":"slider","a":"a","b":"b","axis":[1,0,0],"limits":[0,1.5],"motor":{"speed":2,"maxEffort":8}}
        ]}}
    ]));
    let run = solve(&s, 1.5);
    close(run.facts[0].to[0], 1., 1e-6);
    close(run.facts[1].to[0], -1.5, 1e-6);
    close(run.joints[0].peak_motor_effort, 8., 1e-6);
    close(run.joints[0].coordinate, 1.5, 1e-6);
    close(run.facts[0].end_speed, 0., 1e-6);
}

#[test]
fn spring_load_extension_is_independent_of_step_size() {
    for substeps in [1, 4, 14] {
        let s = scene(json!([
            {"op":"add","path":"bob","shape":{"kind":"sphere","radius":0.1},"position":[0,2,0],"physics":{"mass":2}},
            {"op":"world","physics":{"substeps":substeps,"gravity":[0,-10,0],"joints":[
                {"kind":"spring","a":"bob","anchorB":[0,3,0],"stiffness":100,"damping":25}
            ]}}
        ]));
        let run = solve(&s, 3.);
        close(run.facts[0].to[1], 1.8, 1e-5);
        close(run.joints[0].coordinate, 1.2, 1e-5);
        assert!(run.joints[0].peak_force >= 20.);
    }
}

#[test]
fn slack_rope_does_not_push_and_taut_rope_stops_extension() {
    let s = scene(json!([
        {"op":"add","path":"bob","shape":{"kind":"sphere","radius":0.1},"position":[0,2,0],"physics":{"mass":1,"linearDamping":0}},
        {"op":"world","physics":{"gravity":[0,-10,0],"joints":[
            {"kind":"rope","a":"bob","anchorB":[0,3,0],"length":1.5}
        ]}}
    ]));
    let run = solve(&s, 1.5);
    let y = run.about("bob", 0.2).unwrap().apply([0., 2., 0.])[1];
    close(y, 1.8, 0.003);
    close(run.facts[0].to[1], 1.5, 1e-5);
    close(run.joints[0].peak_error, 0., 1e-5);
}

#[test]
fn ball_and_weld_can_follow_an_animated_target() {
    for kind in ["weld", "ball"] {
        let s = scene(json!([
            {"op":"add","path":"magnet","position":{"keys":[[0,[0,2,0]],[1,[2,2,0]]]},"rotation":{"keys":[[0,[0,0,0]],[1,[0,0,90]]]}},
            {"op":"add","path":"weight","shape":{"kind":"box","size":[0.1,0.1,0.1]},"position":[1,2,0],"physics":{"mass":1}},
            {"op":"world","physics":{"joints":[{"kind":kind,"a":"weight","b":"magnet","anchor":[1,2,0]}]}}
        ]));
        let run = solve(&s, 1.);
        close(run.facts[0].to[0], 2., 1e-5);
        close(run.facts[0].to[1], 3., 1e-5);
        close(run.facts[0].turned, if kind == "weld" { 90. } else { 0. }, 1e-3);
    }
}

#[test]
fn force_and_torque_use_si_units_and_report_energy() {
    let s = scene(json!([
        {"op":"add","path":"body","shape":{"kind":"box","size":[1,1,1]},"position":[0,2,0],"physics":{
            "mass":2,"force":{"keys":[[0,[0,0,0]],[1,[4,0,0]]]},"torque":[0,1,0],"linearDamping":0,"angularDamping":0}},
        {"op":"world","physics":{"gravity":[0,0,0]}},
        {"op":"render","duration":1}
    ]));
    let result = describe_json(&s, &resolve(&s).unwrap());
    let f = &result["physics"]["bodies"][0];
    close(f["end_velocity"][0].as_f64().unwrap(), 1., 0.003);
    close(f["end_spin_deg"][1].as_f64().unwrap(), 3f64.to_degrees(), 1e-4);
    close(f["end_kinetic_j"].as_f64().unwrap(), 2.5, 0.006);
}

#[test]
fn swept_sphere_rebounds_from_a_submillimeter_barrier() {
    let s = scene(json!([
        {"op":"add","path":"wall","shape":{"kind":"box","size":[0.0005,0.5,0.5]},"position":[0.04,1,0]},
        {"op":"add","path":"bead","shape":{"kind":"sphere","radius":0.001},"position":[0,1,0],
            "physics":{"velocity":[100,0,0],"ccd":true,"bounce":1,"linearDamping":0,"mass":0.01}},
        {"op":"world","physics":{"gravity":[0,0,0]}}
    ]));
    let run = solve(&s, 0.02);
    let f = &run.facts[0];
    assert!(f.to[0] < 0. && f.ccd_splits >= 1, "{f:?}");
    close(f.peak_impulse_ns, 2., 1e-4);
    close(f.first_hit.as_ref().unwrap().0, 0.0003875, 1e-7);
    close(f.end_velocity[0], -100., 1e-3);
    assert!(f.peak_penetration_m < 1e-6, "{f:?}");
}

#[test]
fn copy_move_remove_bake_preserve_joint_ownership() {
    let mut s = scene(json!([
        {"op":"add","path":"pair/a","shape":{"kind":"sphere","radius":0.1},"position":[0,2,0],"physics":{"mass":1}},
        {"op":"add","path":"pair/b","shape":{"kind":"sphere","radius":0.1},"position":[1,2,0],"physics":{"mass":1}},
        {"op":"world","physics":{"joints":[{"kind":"ball","a":"pair/a","b":"pair/b","anchor":[0.5,2,0]}]}},
        {"op":"copy","path":"pair","to":"other","step":[3,0,0]},
        {"op":"move","path":"other","to":"renamed"},
        {"op":"remove","path":"pair/a"}
    ]));
    let joints = &s.world.physics.as_ref().unwrap().joints;
    assert_eq!(joints.len(), 1);
    assert_eq!(joints[0].a, "renamed/a");
    assert_eq!(joints[0].b.as_deref(), Some("renamed/b"));
    assert_eq!(joints[0].anchor, Some([3.5, 2., 0.]));
    s = apply(&s, &[json!({"op":"bake","paths":["renamed/b"],"at":0.25})]).unwrap().scene;
    assert!(s.world.physics.as_ref().unwrap().joints.is_empty());
    assert!(s.objects["renamed/a"].physics.is_some());
}

#[test]
fn invalid_constraints_and_drives_are_rejected_before_solving() {
    let s = scene(json!([{"op":"add","path":"a","shape":{"kind":"sphere","radius":0.1},"physics":{}}]));
    for joint in [
        json!({"kind":"hinge","a":"a","axis":[0,0,0]}),
        json!({"kind":"weld","a":"a","b":"a"}),
        json!({"kind":"rope","a":"a"}),
        json!({"kind":"spring","a":"a","anchorB":[0,1,0]}),
        json!({"kind":"ball","a":"a","axis":[1,0,0]}),
        json!({"kind":"slider","a":"a","axis":[1,0,0],"limits":[2,1]}),
        json!({"kind":"slider","a":"a","axis":[1,0,0],"motor":{"speed":1,"maxEffort":0}}),
        json!({"kind":"distance","a":"a","b":"absent"}),
    ] {
        assert!(apply(&s, &[json!({"op":"world","physics":{"joints":[joint]}})]).is_err(), "{joint}");
    }
    for op in [
        json!({"op":"set","path":"a","physics":{"force":[1,2]}}),
        json!({"op":"set","path":"a","physics":{"torque":[1,2,3],"body":"fixed"}}),
        json!({"op":"world","physics":{"iterations":0}}),
        json!({"op":"world","physics":{"checkpointSeconds":-1}}),
    ] {
        assert!(apply(&s, &[op.clone()]).is_err(), "{op}");
    }
}

#[test]
fn replay_is_exact_after_duration_and_curve_edits() {
    let make = |speed: f64, mass: f64| {
        scene(json!([
            {"op":"add","path":"rotor","shape":{"kind":"box","size":[0.3,0.1,0.1]},"position":[0,1,0],"physics":{"mass":mass}},
            {"op":"add","path":"crate","shape":{"kind":"box","size":[0.3,0.3,0.3]},"position":[1.5,0.5,0],"physics":{"mass":1}},
            {"op":"add","path":"pusher","shape":{"kind":"box","size":[0.1,0.2,0.3]},"position":{"keys":[[0,[2,0.1,0]],[2,[1.1,0.1,0]]]}},
            {"op":"world","physics":{"checkpointSeconds":0.25,"joints":[{"kind":"hinge","a":"rotor","axis":[0,0,1],
                "motor":{"speed":{"keys":[[0,450],[1,450],[2,speed]]},"maxEffort":0.1}}]}}
        ]))
    };
    let a = make(450., 1.);
    let old = solve(&a, 1.75);
    let stored: Baked = serde_json::from_slice(&serde_json::to_vec(&old).unwrap()).unwrap();
    for (s, resumed) in [(a, 1.75), (make(-90., 1.), 1.), (make(450., 1.5), 0.)] {
        let new = stored.resume(&s, &resolve(&s).unwrap(), 2.5);
        let cold = solve(&s, 2.5);
        assert_eq!(new.resumed_at, resumed);
        assert_eq!(new.steps, cold.steps);
        assert_eq!(json!(new.facts), json!(cold.facts));
        assert_eq!(json!(new.joints), json!(cold.joints));
        for i in 0..=300 {
            for name in ["rotor", "crate"] {
                assert_eq!(new.about(name, i as f64 / 120.), cold.about(name, i as f64 / 120.));
            }
        }
    }
}

#[test]
fn drape_and_joint_examples_lower_as_document_motion() {
    use scenewright::scene::lower::{lower, View};
    for (name, text) in [
        ("drape", include_str!("../../../examples/scenes/drape.ops.json")),
        ("joints", include_str!("../../../examples/scenes/joints.ops.json")),
    ] {
        let s = scene(serde_json::from_str(text).unwrap());
        let low = lower(&s, &View::default()).unwrap();
        let objects = low["objects"].as_array().unwrap();
        if name == "drape" {
            let fabric = objects.iter().find(|o| o["id"] == "/fabric").unwrap();
            assert!(fabric["clothStats"]["contactCorrections"].as_u64().unwrap() > 0);
            assert_eq!(fabric["deform"]["frames"], 49);
            assert!(fabric["deform"]["bounds"][0][1].as_f64().unwrap() < -0.5);
            assert!(fabric["clothStats"]["peakStrain"].as_f64().unwrap() < 0.5, "{}", fabric["clothStats"]);
        } else {
            let run = solve(&s, 4.);
            assert_eq!(run.joints.len(), 3);
            for j in run.joints {
                assert!(j.peak_error < 0.005, "{j:?}");
            }
            assert!(objects.iter().any(|o| o["motion"]["offset"]["sampled"].is_string()));
        }
    }
}

#[test]
fn fixed_clock_cloth_follows_a_releasable_pin_and_is_independent_of_output_rate() {
    let s = scene(json!([
        {"op":"add","path":"hook","position":{"keys":[[0,[0,0,0]],[0.5,[0.1,0.4,0]],[1,[0.1,0.4,0]]]}},
        {"op":"add","path":"flag","position":[0,2,0],"shape":{"kind":"mesh","positions":[[-0.5,0,-0.5],[0.5,0,-0.5],[-0.5,0,0.5],[0.5,0,0.5]],
            "triangles":[[0,2,3],[0,3,1]],"flat":true},
          "cloth":{"pins":[{"edge":"zMin","target":"hook","release":0.55}],"wind":[0.1,0,0.1],"areaCompliance":0.0001,"selfCollision":true}},
        {"op":"move","path":"hook","to":"handle"}
    ]));
    let r = resolve(&s).unwrap();
    let a = physics::cloth_track(&s, &r, "flag", 25, 24.).unwrap();
    let b = physics::cloth_track(&s, &r, "flag", 61, 60.).unwrap();
    assert_eq!(a.stats, b.stats);
    assert_eq!(a.stats.particles, 4);
    assert_eq!(a.map.len(), 6);
    assert_eq!(a.stats.steps, 120);
    close(a.stats.total_mass, 0.25, 1e-6);
    assert_eq!(a.stats.bend_edges, 1);
    for k in 0..=12 {
        assert_eq!(&a.positions[k * 24..k * 24 + 12], &b.positions[k * 60..k * 60 + 12]);
    }
    close(a.positions[12 * 12] as f64, -0.4, 1e-6);
    close(a.positions[12 * 12 + 1] as f64, 0.4, 1e-6);
    assert!(a.positions[24 * 12 + 1] < 0.3);
}

#[test]
fn closed_pressure_shell_expands_and_volume_preservation_resists_it() {
    let make = |compliance: Value| {
        scene(json!([
            {"op":"world","physics":{"gravity":[0,0,0]}},
            {"op":"add","path":"pillow","position":[0,1,0],"shape":{"kind":"mesh",
                "positions":[[0,0,0],[0.4,0,0],[0,0.4,0],[0,0,0.4]],"triangles":[[0,2,1],[0,1,3],[0,3,2],[1,2,3]]},
             "cloth":{"stretchCompliance":0.02,"bendCompliance":1000,"pressure":20,"volumeCompliance":compliance,"substeps":2,"damping":4}}
        ]))
    };
    let stats = |s: &Scene| physics::cloth_track(s, &resolve(s).unwrap(), "pillow", 31, 30.).unwrap().stats;
    let a = stats(&make(Value::Null));
    let b = stats(&make(json!(0.)));
    let start = a.start_volume.unwrap();
    assert!(a.end_volume.unwrap() > start * 1.01, "{a:?}");
    close(b.end_volume.unwrap(), start, 1e-7);
}

#[test]
fn invalid_simulation_topologies_and_samples_fail_early() {
    let s = scene(json!([
        {"op":"add","path":"panel","shape":{"kind":"mesh","positions":[[0,0,0],[1,0,0],[0,0,1]],"triangles":[[0,2,1]]}}
    ]));
    for c in [
        json!({"pins":[{"vertices":[3]}]}),
        json!({"pins":[{"edge":"yMax"},{"edge":"xMin"}]}),
        json!({"pins":[{"edge":"xMax","target":"missing"}]}),
        json!({"wind":[1,2]}),
        json!({"pressure":10}),
        json!({"density":0}),
        json!({"volumeCompliance":0.1}),
        json!({"substeps":0}),
        json!({"iterations":65}),
        json!({"bendCompliance":-1.}),
    ] {
        assert!(apply(&s, &[json!({"op":"set","path":"panel","cloth":c})]).is_err(), "{c}");
    }
    assert!(physics::deformation(&[0.; 6], &[0, 2], 24.).is_err());
    assert!(physics::deformation(&[0.; 6], &[0, 1], 0.).is_err());
    assert!(physics::deformation(&[f32::NAN; 6], &[0, 1], 24.).is_err());
}

#[test]
fn rigid_collider_lifts_cloth_without_receiving_a_phantom_rest_pose_collision() {
    let s = scene(json!([
        {"op":"world","physics":{"gravity":[0,0,0]}},
        {"op":"add","path":"platform","shape":{"kind":"box","size":[2,0.2,2]},"position":[0,0.4,0],"physics":{"mass":1,"velocity":[0,0.5,0],"linearDamping":0}},
        {"op":"add","path":"panel","position":[0,0.6,0],"shape":{"kind":"mesh","positions":[[0,0,0],[1,0,0],[0,0,1]],"triangles":[[0,2,1]]},
            "cloth":{"colliders":["platform"],"drag":0}}
    ]));
    let run = solve(&s, 1.);
    close(run.facts[0].to[1], 0.9, 1e-6);
    assert!(run.facts[0].first_hit.is_none());
    let cloth = physics::cloth_track(&s, &resolve(&s).unwrap(), "panel", 25, 24.).unwrap();
    assert!(cloth.stats.contact_corrections > 0);
    close(cloth.positions[24 * 9 + 1] as f64, 0.405, 0.001);
}

#[test]
fn loop_refinement_is_after_physics_and_all_weights_are_affine() {
    use base64::Engine as _;
    use scenewright::scene::lower::{lower, View};
    let make = |level: u8| {
        let s = scene(json!([
            {"op":"add","path":"cloth","position":[0,2,0],"shape":{"kind":"mesh",
                "positions":[[-1,0,-1],[1,0,-1],[-1,0,1],[1,0,1]],"triangles":[[0,2,1],[1,2,3]],"flat":true},
                "cloth":{"subdivision":level}},
            {"op":"render","fps":24,"duration":0.2}
        ]));
        let data = lower(&s, &View::default()).unwrap();
        data["objects"][0].clone()
    };
    let coarse = make(0);
    let fine = make(2);
    assert_eq!(coarse["clothStats"], fine["clothStats"]);
    assert_eq!(coarse["deform"]["positions"], fine["deform"]["positions"]);
    assert_eq!(coarse["deform"]["map"], fine["deform"]["map"]);
    let fine = &fine["deform"]["refine"];
    assert_eq!(fine["vertices"], 30);
    let decode = |name: &str| base64::engine::general_purpose::STANDARD.decode(fine[name].as_str().unwrap()).unwrap();
    let starts: Vec<usize> =
        decode("starts").chunks_exact(4).map(|v| u32::from_le_bytes(v.try_into().unwrap()) as usize).collect();
    let w = decode("weights");
    assert_eq!(starts.len(), 31);
    assert_eq!(*starts.last().unwrap() * 8, w.len());
    for range in starts.windows(2) {
        let mut sum = 0.;
        for pair in w[range[0] * 8..range[1] * 8].chunks_exact(8) {
            let i = u32::from_le_bytes(pair[..4].try_into().unwrap());
            let weight = f32::from_le_bytes(pair[4..].try_into().unwrap());
            assert!(i < 4 && weight > 0.);
            sum += weight as f64;
        }
        close(sum, 1., 1e-6);
    }
}

#[test]
fn speed_limited_servo_tracks_a_position_and_replays_a_key_edit() {
    let make = |target: f64| {
        scene(json!([
            {"op":"add","path":"rotor","position":[0,2,0],"shape":{"kind":"box","size":[1,0.2,0.2]},"physics":{"mass":1,"angularDamping":0}},
            {"op":"world","physics":{"checkpointSeconds":0.25,"joints":[{"kind":"hinge","a":"rotor","axis":[0,0,1],
                "motor":{"position":{"keys":[[0,90],[1.5,90],[2.5,target]]},"gain":16,"maxSpeed":90,"maxEffort":100}}]}}
        ]))
    };
    let s = make(90.);
    let old = solve(&s, 2.);
    let q = old.about("rotor", 0.5).unwrap().apply([1., 2., 0.]);
    close(q[0], 0.5f64.sqrt(), 1e-5);
    close(old.joints[0].coordinate, 90., 1e-3);
    let edited = make(0.);
    let new = old.resume(&edited, &resolve(&edited).unwrap(), 3.5);
    close(new.resumed_at, 1.5, 1e-8);
    close(new.joints[0].coordinate, 0., 1e-3);
    assert_eq!(json!(new.joints), json!(solve(&edited, 3.5).joints));
}

#[test]
fn releasing_links_restores_pair_collision_after_checkpoint() {
    let s = scene(json!([
        {"op":"add","path":"ball","position":[0,2,0],"shape":{"kind":"sphere","radius":0.1},"physics":{"mass":1}},
        {"op":"add","path":"shelf","position":[0,0.95,0],"shape":{"kind":"box","size":[2,0.1,2]}},
        {"op":"world","physics":{"checkpointSeconds":0.1,"joints":[
            {"kind":"ball","a":"ball","b":"shelf","release":0.253},
            {"kind":"ball","a":"ball","b":"shelf","release":0.379}
        ]}}
    ]));
    let old = solve(&s, 0.5);
    close(old.joints[0].detached_at.unwrap(), 0.253, 1e-9);
    close(old.joints[1].detached_at.unwrap(), 0.379, 1e-9);
    assert_eq!(old.joints[1].detached_by.as_deref(), Some("release"));
    let continued = old.resume(&s, &resolve(&s).unwrap(), 2.);
    let cold = solve(&s, 2.);
    assert_eq!(continued.resumed_at, 0.5);
    assert_eq!(json!(continued.facts), json!(cold.facts));
    let hit = continued.facts[0].first_hit.as_ref().unwrap();
    assert_eq!(hit.1, "shelf");
    close(hit.0, 0.379 + (1.8f64 / 9.81).sqrt(), 0.01);
    close(continued.facts[0].to[1], 1.1, 0.002);
}

#[test]
fn excessive_load_breaks_linear_and_angular_links() {
    let s = scene(json!([
        {"op":"add","path":"weight","position":[-1,2,0],"shape":{"kind":"sphere","radius":0.1},"physics":{"mass":2}},
        {"op":"add","path":"arm","position":[1,2,0],"shape":{"kind":"box","size":[1,0.2,0.1]},"physics":{"mass":1,"torque":[0,0,4]}},
        {"op":"world","physics":{"joints":[{"kind":"ball","a":"weight","breakForce":15},{"kind":"weld","a":"arm","breakTorque":3}]}}
    ]));
    let run = solve(&s, 0.3);
    assert_eq!(run.joints[0].detached_by.as_deref(), Some("force"));
    assert_eq!(run.joints[1].detached_by.as_deref(), Some("torque"));
    close(run.joints[0].peak_force, 19.62, 1e-6);
    close(run.joints[1].peak_torque, 4., 1e-6);
    assert!(run.facts.iter().all(|f| f.to[1] < 1.7));
    let resumed = run.resume(&s, &resolve(&s).unwrap(), 1.);
    let cold = solve(&s, 1.);
    assert_eq!(json!(resumed.facts), json!(cold.facts));
    assert_eq!(json!(resumed.joints), json!(cold.joints));
}

#[test]
fn collision_filters_are_symmetric_and_include_ccd_and_ground() {
    let make = |ccd: bool| {
        scene(json!([
            {"op":"add","path":"drop","shape":{"kind":"sphere","radius":0.05},"position":[0,1.5,0],"physics":{"layer":3,"mask":4,"ccd":ccd}},
            {"op":"add","path":"wrongLayer","position":[0,1.2,0],"shape":{"kind":"box","size":[2,0.1,2]},"physics":{"body":"fixed","layer":4}},
            {"op":"add","path":"wrongMask","position":[0,0.8,0],"shape":{"kind":"box","size":[2,0.1,2]},"physics":{"body":"fixed","layer":2,"mask":1}},
            {"op":"add","path":"target","position":[0,-0.5,0],"shape":{"kind":"box","size":[2,0.1,2]},"physics":{"body":"fixed","layer":2,"mask":8}}
        ]))
    };
    for ccd in [true, false] {
        let run = solve(&make(ccd), 2.);
        let f = &run.facts[0];
        assert_eq!(f.first_hit.as_ref().unwrap().1, "target");
        close(f.to[1], -0.4, 0.002);
    }
}
