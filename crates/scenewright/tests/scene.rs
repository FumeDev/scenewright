//! The scene document: operations, placement, checks — and, on the real GPU, that what the
//! document says is what the renderers draw.

use std::path::PathBuf;

use scenewright::exec::{Engine, Program};
use scenewright::perceive::capture;
use scenewright::scene::eval::{pose, project, resolve, world_at, Affine};
use scenewright::scene::lower::{lower, View};
use scenewright::scene::ops::{apply, history_file, parse_ops, record, undo};
use scenewright::scene::report::{describe, issues, measure, DescribeOptions};
use scenewright::scene::Scene;
use scenewright::script::run_script;
use serde_json::{json, Value};

fn scene(ops: Value) -> Scene {
    apply(&Scene::default(), ops.as_array().expect("an array of operations")).unwrap_or_else(|e| panic!("{e}")).scene
}

fn fails(scene: &Scene, op: Value) -> String {
    apply(scene, &[op]).expect_err("should fail").0
}

fn close(a: [f64; 3], b: [f64; 3]) -> bool {
    (0..3).all(|k| (a[k] - b[k]).abs() < 1e-6)
}

fn table() -> Scene {
    scene(json!([
        { "op": "add", "path": "table/top", "shape": { "kind": "box", "size": [1.6, 0.05, 0.8] }, "position": [0, 0.725, 0] },
        { "op": "add", "path": "table/leg.1", "shape": { "kind": "cylinder", "radius": 0.03, "height": 0.7 }, "position": [0.7, 0.35, 0.3] },
        { "op": "add", "path": "table/leg.2", "shape": { "kind": "cylinder", "radius": 0.03, "height": 0.7 }, "position": [-0.7, 0.35, -0.3] },
        { "op": "add", "path": "mug", "shape": { "kind": "cylinder", "radius": 0.04, "height": 0.1 }, "place": { "on": "table", "at": [0.3, 0.1] } },
    ]))
}

#[test]
fn objects_rest_where_relations_put_them() {
    let s = table();
    let r = resolve(&s).unwrap();
    // The group "table" was made in passing and its box is the box of its parts.
    let t = r.nodes["table"].tree.unwrap();
    assert!(close(t.size(), [1.6, 0.75, 0.8]), "{:?}", t.size());
    // The mug stands on the top, shifted from the table's middle.
    let mug = r.nodes["mug"].own.unwrap();
    assert!((mug.min[1] - 0.75).abs() < 1e-9 && close(mug.center(), [0.3, 0.8, 0.1]), "{mug:?}");
    assert_eq!(r.nodes["mug"].rests_on.as_deref(), Some("table"));
    // A top-level object given no place rests on the ground.
    let s2 = apply(&s, &[json!({ "op": "add", "path": "crate", "shape": { "kind": "box", "size": [0.4, 0.4, 0.4] } })]).unwrap();
    assert!((s2.resolved.nodes["crate"].own.unwrap().min[1]).abs() < 1e-9);
    // Beside: on the same level as the other's base, a gap away on the named side.
    let s3 = apply(&s2.scene, &[json!({ "op": "add", "path": "stool", "shape": { "kind": "cylinder", "radius": 0.2, "height": 0.45 }, "place": { "beside": "table", "side": "left", "gap": 0.25 } })]).unwrap();
    let stool = s3.resolved.nodes["stool"].own.unwrap();
    assert!((stool.max[0] - (-0.8 - 0.25)).abs() < 1e-9 && stool.min[1].abs() < 1e-9, "{stool:?}");
}

#[test]
fn on_means_on_what_is_under_it_not_on_the_tallest_part() {
    // A lamp on the table makes the table's box taller; the mug still stands on the table top.
    let s = apply(&table(), &[json!({ "op": "add", "path": "table/lamp", "shape": { "kind": "cylinder", "radius": 0.05, "height": 0.5 }, "position": [-0.5, 1.0, 0] })]).unwrap();
    assert!((s.resolved.nodes["table"].tree.unwrap().max[1] - 1.25).abs() < 1e-9);
    assert!((s.resolved.nodes["mug"].own.unwrap().min[1] - 0.75).abs() < 1e-9);
    // Placing a part on its own parent means: on the rest of the parent.
    let s = apply(&s.scene, &[json!({ "op": "add", "path": "table/vase", "shape": { "kind": "sphere", "radius": 0.1 }, "place": { "on": "table", "at": [0.5, 0] } })]).unwrap();
    assert!((s.resolved.nodes["table/vase"].own.unwrap().min[1] - 0.75).abs() < 1e-9);
}

#[test]
fn children_follow_their_parents() {
    let s = scene(json!([
        { "op": "add", "path": "arm", "shape": { "kind": "box", "size": [1, 0.1, 0.1] }, "position": [0, 1, 0], "rotation": [0, 90, 0] },
        { "op": "add", "path": "arm/hand", "shape": { "kind": "sphere", "radius": 0.1 }, "position": [1, 0, 0] },
    ]));
    let r = resolve(&s).unwrap();
    // Turned 90° about Y, the parent's +X points toward −Z.
    assert!(close(r.nodes["arm/hand"].world.t, [0.0, 1.0, -1.0]), "{:?}", r.nodes["arm/hand"].world.t);
    // Moving it to the top level keeps it where it is in the world.
    let moved = apply(&s, &[json!({ "op": "move", "path": "arm/hand", "to": "hand" })]).unwrap();
    assert!(close(moved.resolved.nodes["hand"].world.t, [0.0, 1.0, -1.0]));
    assert!(!moved.scene.objects.contains_key("arm/hand"));
}

#[test]
fn a_transform_splits_back_into_the_angles_that_made_it() {
    for deg in [[0.0, 0.0, 0.0], [10.0, 20.0, 30.0], [-70.0, 135.0, 5.0], [0.0, -179.0, 0.0], [45.0, 0.0, -90.0]] {
        let a = Affine::trs([1.0, 2.0, 3.0], deg, [2.0, 0.5, 1.5]);
        let (angles, sizes, exact) = a.decompose();
        let again = Affine::trs([1.0, 2.0, 3.0], angles, sizes);
        assert!(exact);
        for i in 0..3 {
            for j in 0..3 {
                assert!((a.m[i][j] - again.m[i][j]).abs() < 1e-9, "{deg:?} → {angles:?} {sizes:?}");
            }
        }
        let inv = a.inverse().unwrap();
        assert!(close(inv.apply(a.apply([0.3, -0.2, 0.9])), [0.3, -0.2, 0.9]));
    }
}

#[test]
fn a_batch_applies_whole_or_not_at_all() {
    let s = table();
    let bad = apply(&s, &[json!({ "op": "set", "path": "mug", "color": "#ff0000" }), json!({ "op": "add", "path": "x", "shape": { "kind": "sphere", "radius": -1 } })]).expect_err("the second is wrong");
    assert!(bad.0.contains("operation 2 of 2") || bad.0.contains("nothing was changed"), "{bad}");
    assert!(s.objects["mug"].color.is_none(), "the scene passed in is never changed");
}

#[test]
fn mistakes_name_the_nearest_right_thing() {
    let s = table();
    assert!(fails(&s, json!({ "op": "set", "path": "tabel/top", "color": "#ffffff" })).contains("did you mean \"table/top\""));
    assert!(fails(&s, json!({ "op": "set", "path": "mug", "colour": "#ffffff" })).contains("did you mean \"color\""));
    assert!(fails(&s, json!({ "op": "set", "path": "mug", "material": "crome" })).contains("did you mean \"chrome\""));
    assert!(fails(&s, json!({ "op": "add", "path": "x", "shape": { "kind": "cube", "size": [1, 1, 1] } })).contains("unknown kind \"cube\""));
    assert!(fails(&s, json!({ "op": "ad", "path": "x" })).contains("did you mean \"add\""));
    assert!(fails(&s, json!({ "op": "set", "path": "mug", "color": "red" })).contains("#rrggbb"));
    assert!(fails(&s, json!({ "op": "set", "path": "mug", "color": [255, 0, 0] })).contains("0 to 1"));
    // Nothing is renamed behind the author's back.
    assert!(fails(&s, json!({ "op": "add", "path": "mug", "shape": { "kind": "sphere", "radius": 1 } })).contains("already exists"));
    // A circle of relations is said as one.
    assert!(fails(&s, json!({ "op": "set", "path": "table", "place": { "on": "mug" } })).contains("circle"));
    assert!(fails(&s, json!({ "op": "camera", "name": "c", "target": "tabl" })).contains("did you mean \"table\""));
}

#[test]
fn set_changes_only_what_it_names() {
    let s = apply(&table(), &[json!({ "op": "set", "path": "table/top", "shape": { "size": [2, 0.05, 1] }, "color": "#553311" })]).unwrap();
    let top = &s.scene.objects["table/top"];
    assert_eq!(serde_json::to_value(&top.shape).unwrap(), json!({ "kind": "box", "size": [2.0, 0.05, 1.0] }));
    assert!(top.position.is_some(), "its position stays");
    // null removes a field; a position replaces a relation.
    let s = apply(&s.scene, &[json!({ "op": "set", "path": "table/top", "color": null }), json!({ "op": "set", "path": "mug", "position": [0, 2, 0] })]).unwrap();
    assert!(s.scene.objects["table/top"].color.is_none());
    assert!(s.scene.objects["mug"].place.is_none());
    assert!(s.notes.iter().any(|n| n.contains("`place` was dropped")));
}

#[test]
fn removing_and_renaming_keep_references_whole() {
    let s = apply(&table(), &[json!({ "op": "camera", "name": "main", "target": "table", "azimuth": 30 })]).unwrap().scene;
    // Renamed: the mug's relation and the camera's target follow.
    let renamed = apply(&s, &[json!({ "op": "move", "path": "table", "to": "desk" })]).unwrap();
    assert_eq!(renamed.scene.objects["mug"].place.as_ref().unwrap().on.as_deref(), Some("desk"));
    assert_eq!(serde_json::to_value(&renamed.scene.cameras["main"].target).unwrap(), json!("desk"));
    assert!(renamed.scene.objects.contains_key("desk/leg.1"));
    // Removed: what stood on it keeps its position and is reported as standing on nothing.
    let removed = apply(&s, &[json!({ "op": "remove", "path": "table" })]).unwrap();
    assert!(removed.scene.objects["mug"].place.is_none());
    assert!(close(removed.resolved.nodes["mug"].world.t, [0.3, 0.8, 0.1]));
    assert!(issues(&removed.scene, &removed.resolved).iter().any(|i| i.about == "mug" && i.message.contains("floats")));
}

#[test]
fn copies_in_rows_and_rings() {
    let s = scene(json!([
        { "op": "add", "path": "chair", "shape": { "kind": "box", "size": [0.4, 0.9, 0.4] }, "place": { "on": "ground", "at": [1, 0] } },
        { "op": "copy", "path": "chair", "to": "chair.#", "count": 3, "around": { "center": [0, 0] } },
        { "op": "add", "path": "post", "shape": { "kind": "cylinder", "radius": 0.05, "height": 1 }, "place": { "on": "ground", "at": [0, 3] } },
        { "op": "copy", "path": "post", "to": "post.#", "count": 2, "step": [0.5, 0, 0] },
    ]));
    let r = resolve(&s).unwrap();
    // Four chairs a quarter turn apart, each turned with its place.
    for (name, at) in [("chair.2", [0.0, 0.45, -1.0]), ("chair.3", [-1.0, 0.45, 0.0]), ("chair.4", [0.0, 0.45, 1.0])] {
        assert!(close(r.nodes[name].world.t, at), "{name}: {:?}", r.nodes[name].world.t);
    }
    assert_eq!(s.objects["chair.3"].rotation.as_ref().unwrap().eval(0.0)[1], 180.0);
    assert!(close(r.nodes["post.3"].world.t, [1.0, 0.5, 3.0]));
}

#[test]
fn the_checks_see_what_a_viewer_would() {
    let s = apply(
        &table(),
        &[
            json!({ "op": "add", "path": "ball", "shape": { "kind": "sphere", "radius": 0.15 }, "position": [2, 0.6, 0] }),
            json!({ "op": "add", "path": "lamp", "shape": { "kind": "sphere", "radius": 0.1 }, "position": [0, 2.2, 0], "check": false }),
            json!({ "op": "add", "path": "crate", "shape": { "kind": "box", "size": [0.5, 0.5, 0.5] }, "position": [0.7, 0.25, 0.3] }),
            json!({ "op": "add", "path": "tower", "shape": { "kind": "box", "size": [900, 2000, 900] }, "position": [5000, 1000, 0] }),
            json!({ "op": "set", "path": "table/leg.2", "rotation": { "keys": [[0, [0, 0, 0]], [2, [0, 90, 0]]] } }),
        ],
    )
    .unwrap();
    let found = issues(&s.scene, &s.resolved);
    let about = |name: &str, word: &str| found.iter().any(|i| i.about == name && i.message.contains(word));
    assert!(about("ball", "floats 45 cm above the ground"), "{found:?}");
    assert!(!found.iter().any(|i| i.about == "lamp"), "check: false is respected");
    assert!(found.iter().any(|i| i.message.contains("passes") && (i.about == "crate" || i.message.contains("\"crate\""))), "a crate pushed through a table leg: {found:?}");
    assert!(about("tower", "Sizes are meters"));
    assert!(about("render", "duration is 0"), "keyframes on a still");
    // The table stands on its legs: no part of it floats.
    assert!(!found.iter().any(|i| i.about.starts_with("table") && i.message.contains("floats")), "{found:?}");
    // Fixing a thing removes its issue.
    let fixed = apply(&s.scene, &[json!({ "op": "set", "path": "ball", "place": { "on": "ground", "at": [2, 0] } })]).unwrap();
    assert!(!issues(&fixed.scene, &fixed.resolved).iter().any(|i| i.about == "ball"));
}

#[test]
fn the_scene_reads_back_as_words_and_numbers() {
    let s = table();
    let r = resolve(&s).unwrap();
    let text = describe(&s, &r, "t.scene.json", &DescribeOptions { under: None, tag: None, depth: None });
    assert!(text.contains("4 objects") || text.contains("5 objects"), "{text}");
    assert!(text.lines().any(|l| l.starts_with("mug") && l.contains("0.08 × 0.1 × 0.08") && l.contains("on table")), "{text}");
    let (words, data) = measure(&r, "table", "mug").unwrap();
    assert!(words.contains("touch"), "{words}");
    assert_eq!(data["touching"], json!(true));
}

#[test]
fn the_file_is_stable_and_small_to_diff() {
    let s = table();
    let text = s.to_text();
    // Loading and saving changes nothing; one object is one line.
    assert_eq!(Scene::parse(&text).unwrap().to_text(), text);
    assert!(text.lines().any(|l| l.trim_start().starts_with("\"mug\": {") && l.contains("\"place\"")), "{text}");
    assert!(!text.contains("0.0,"), "whole numbers are written whole");
    // A change to one object changes one line.
    let changed = apply(&s, &[json!({ "op": "set", "path": "mug", "color": "#aa0000" })]).unwrap().scene.to_text();
    let differing = text.lines().zip(changed.lines()).filter(|(a, b)| a != b).count();
    assert_eq!((differing, text.lines().count()), (1, changed.lines().count()));
}

#[test]
fn steps_can_be_taken_back() {
    let dir = std::env::temp_dir().join(format!("sw-scene-undo-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let file = dir.join("u.scene.json");
    let first = Scene::default();
    first.save(&file).unwrap();
    let ops = parse_ops(r##"{"op":"add","path":"a","shape":{"kind":"sphere","radius":1}}
{"op":"add","path":"b","shape":{"kind":"sphere","radius":1},"place":{"beside":"a"}}"##)
    .unwrap();
    assert_eq!(ops.len(), 2, "one operation per line is read as a batch");
    let done = apply(&first, &ops).unwrap();
    record(&file, &first, &ops).unwrap();
    done.scene.save(&file).unwrap();
    assert_eq!(Scene::load(&file).unwrap().objects.len(), 2);
    let (before, undone, left) = undo(&file).unwrap();
    assert_eq!((before.objects.len(), undone.len(), left), (0, 2, 0));
    assert!(undo(&file).is_err(), "nothing more to undo");
    assert!(history_file(&file).ends_with("u.scene.history.json"));
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn moving_parents_carry_their_children_into_the_renderer() {
    let s = scene(json!([
        { "op": "add", "path": "hub", "shape": { "kind": "sphere", "radius": 0.1 }, "position": [0, 1, 0], "rotation": { "keys": [[0, [0, 0, 0]], [1, [0, 0, 90]]] } },
        { "op": "add", "path": "hub/blade", "shape": { "kind": "box", "size": [0.5, 0.1, 0.02] }, "position": [0.5, 0, 0] },
        { "op": "add", "path": "floor", "shape": { "kind": "plane", "size": [4, 4] } },
        { "op": "render", "duration": 1, "fps": 10 },
    ]));
    let r = resolve(&s).unwrap();
    assert!(r.nodes["hub/blade"].moves && !r.nodes["floor"].moves);
    // After a quarter turn about Z the blade, which was to the right of the hub, is above it.
    assert!(close(world_at(&s, &r, "hub/blade", 1.0).t, [0.0, 1.5, 0.0]));
    let low = lower(&s, &View::default()).unwrap();
    let blade = low["objects"].as_array().unwrap().iter().find(|o| o["id"] == "/hub/blade").unwrap();
    assert!(blade["matrix"].is_null(), "a moving object is sampled, not baked");
    let offset: scenewright::graph::Signal = serde_json::from_value(blade["motion"]["offset"].clone()).unwrap();
    let rotate: scenewright::graph::Signal = serde_json::from_value(blade["motion"]["rotate"].clone()).unwrap();
    let end = offset.eval(1.0);
    assert!((end[0] + 0.5).abs() < 1e-5 && (end[1] - 0.5).abs() < 1e-5, "moved from (0.5, 1) to (0, 1.5): {end:?}");
    assert!((rotate.eval(1.0)[2] - 90.0).abs() < 1e-3);
    // The floor does not move: its whole place is one transform.
    let floor = low["objects"].as_array().unwrap().iter().find(|o| o["id"] == "/floor").unwrap();
    assert_eq!(floor["matrix"].as_array().unwrap().len(), 12);
}

#[test]
fn cameras_frame_what_they_look_at() {
    let s = apply(&table(), &[json!({ "op": "camera", "name": "main", "target": "table", "azimuth": 40, "elevation": 20, "fill": 0.6 }), json!({ "op": "camera", "name": "door", "position": [3, 1.6, 3], "lookAt": "mug" })]).unwrap();
    let aspect = 16.0 / 9.0;
    let p = pose(&s.scene, &s.resolved, Some(&s.scene.cameras["main"]), aspect);
    // Every corner of the table is in the frame, and the widest reaches about `fill` of it.
    let b = s.resolved.nodes["table"].tree.unwrap();
    let mut widest: f64 = 0.0;
    for c in 0..8 {
        let (x, y, depth) = project(&p, aspect, [0, 1, 2].map(|k| if (c >> k) & 1 == 1 { b.max[k] } else { b.min[k] }));
        assert!(depth > 0.0 && x.abs() < 1.0 && y.abs() < 1.0);
        widest = widest.max(x.abs()).max(y.abs());
    }
    assert!(widest > 0.45 && widest < 0.75, "{widest}");
    // A camera standing somewhere: the same camera said as angles and a distance.
    let d = pose(&s.scene, &s.resolved, Some(&s.scene.cameras["door"]), aspect);
    assert!(close(d.eye, [3.0, 1.6, 3.0]));
    let (x, y, _) = project(&d, aspect, s.resolved.nodes["mug"].tree.unwrap().center());
    assert!(x.abs() < 1e-6 && y.abs() < 1e-6, "what it looks at is in the middle of the frame");
    // A camera whose line to its target passes through something else is told so.
    let blocked = apply(&s.scene, &[json!({ "op": "add", "path": "screen", "shape": { "kind": "box", "size": [1, 1, 0.05] }, "position": [1.65, 1.2, 1.55], "rotation": [0, 45, 0], "check": true })]).unwrap();
    assert!(issues(&blocked.scene, &blocked.resolved).iter().any(|i| i.about == "camera door" && i.message.contains("\"screen\" is in the way")), "{:?}", issues(&blocked.scene, &blocked.resolved));
    assert!(!issues(&s.scene, &s.resolved).iter().any(|i| i.message.contains("in the way")));
    // Changing the form of a camera drops the other form's fields.
    let again = apply(&s.scene, &[json!({ "op": "camera", "name": "door", "target": "mug", "azimuth": 10 })]).unwrap();
    assert!(again.scene.cameras["door"].position.is_none());
}

#[test]
fn turned_boxes_are_tested_as_turned() {
    // Two long planks crossed like an X, side by side: the boxes around them overlap, the planks do not.
    let apart = scene(json!([
        { "op": "add", "path": "a", "shape": { "kind": "box", "size": [2, 0.1, 0.1] }, "position": [0, 1, 0], "rotation": [0, 45, 0], "check": true },
        { "op": "add", "path": "b", "shape": { "kind": "box", "size": [2, 0.1, 0.1] }, "position": [0.5, 1, 0.5], "rotation": [0, 45, 0] },
        { "op": "world", "ground": false },
    ]));
    let r = resolve(&apart).unwrap();
    assert!(r.nodes["a"].own.unwrap().overlap(&r.nodes["b"].own.unwrap()) > 0.0, "their boxes do overlap");
    assert!(!issues(&apart, &r).iter().any(|i| i.message.contains("passes")), "{:?}", issues(&apart, &r));
    // Crossed through each other, they do.
    let crossed = apply(&apart, &[json!({ "op": "set", "path": "b", "position": [0, 1, 0], "rotation": [0, -45, 0] })]).unwrap();
    assert!(issues(&crossed.scene, &crossed.resolved).iter().any(|i| i.message.contains("passes 5 cm into")), "{:?}", issues(&crossed.scene, &crossed.resolved));
    // Resting on something is touching, not passing through.
    let resting = scene(json!([
        { "op": "add", "path": "slab", "shape": { "kind": "box", "size": [1, 0.2, 1] } },
        { "op": "add", "path": "ball", "shape": { "kind": "sphere", "radius": 0.2 }, "place": { "on": "slab" } },
    ]));
    assert!(issues(&resting, &resolve(&resting).unwrap()).iter().all(|i| i.level == "note"));
}

#[test]
fn round_things_are_boxed_as_round_and_solids_as_meshed() {
    let s = scene(json!([
        { "op": "add", "path": "slab", "shape": { "kind": "box", "size": [1, 0.1, 1] } },
        // A ball in a group turned every which way is still a ball: it rests on the slab, not above it.
        { "op": "add", "path": "fruit/ball", "shape": { "kind": "sphere", "radius": 0.04 }, "position": [0, 0, 0] },
        { "op": "set", "path": "fruit", "rotation": [40, 200, 65], "place": { "on": "slab" } },
        // A thin cap cut from a big shell: its description allows a box 2 cm tall, its mesh is a few millimeters.
        { "op": "add", "path": "leaf", "place": { "on": "slab", "at": [0.3, 0] }, "shape": { "kind": "solid", "cell": 0.0005, "tree": { "op": "intersect", "items": [
            { "op": "shell", "item": { "op": "sphere", "center": [0, -0.1, 0], "radius": 0.1 }, "thickness": 0.001 },
            { "op": "ellipsoid", "center": [0, 0, 0], "radii": [0.022, 0.01, 0.014] } ] } } },
        { "op": "add", "path": "can", "shape": { "kind": "cylinder", "radius": 0.05, "height": 0.2 }, "rotation": [0, 45, 0], "place": { "on": "slab", "at": [-0.3, 0] } },
    ]));
    let r = resolve(&s).unwrap();
    let ball = r.nodes["fruit"].tree.unwrap();
    assert!(close(ball.size(), [0.08, 0.08, 0.08]) && (ball.min[1] - 0.1).abs() < 1e-9, "{ball:?}");
    let leaf = r.nodes["leaf"].own.unwrap();
    assert!(leaf.size()[1] < 0.006 && (leaf.min[1] - 0.1).abs() < 1e-6, "the leaf is as thin as it is meshed and lies on the slab: {leaf:?}");
    // An upright cylinder turned about its own axis is no wider.
    assert!(close(r.nodes["can"].own.unwrap().size(), [0.1, 0.2, 0.1]));
    assert!(issues(&s, &r).iter().all(|i| i.level == "note"), "{:?}", issues(&s, &r));
    // A wrong field in a solid is answered with every solid's fields.
    assert!(fails(&s, json!({ "op": "add", "path": "x", "shape": { "kind": "solid", "tree": { "op": "shell", "of": { "op": "sphere", "center": [0, 0, 0], "radius": 1 }, "thickness": 0.1 } } })).contains("shell{item,thickness}"));
}

#[test]
fn what_a_photograph_needs_reaches_the_renderer() {
    let s = scene(json!([
        { "op": "material", "name": "oak", "color": "#b08d63", "shader": "fn surface(pt: SurfacePoint, base: Surface) -> Surface { var s = base; s.color = base.color * (0.8 + 0.2 * sin(pt.local.z * 90.0)); return s; }" },
        { "op": "add", "path": "board", "shape": { "kind": "box", "size": [0.4, 0.03, 0.3] }, "rotation": [0, 25, 0], "material": "oak" },
        { "op": "add", "path": "glass", "shape": { "kind": "cylinder", "radius": 0.035, "height": 0.1 }, "place": { "beside": "board" }, "material": "glass" },
        { "op": "camera", "name": "main", "position": [0, 0.5, 2], "lookAt": "board", "blur": 0.02, "focus": "glass" },
    ]));
    let low = lower(&s, &View { engine: Some("pathtrace".into()), ..View::default() }).unwrap();
    // Glass: more bounces than the usual six, without being asked.
    assert_eq!(low["bounces"], json!(16));
    // Focus on an object is the distance to it.
    let r = resolve(&s).unwrap();
    let g = r.nodes["glass"].own.unwrap().center();
    let want = ((g[0]).powi(2) + (g[1] - 0.5).powi(2) + (g[2] - 2.0).powi(2)).sqrt();
    assert!((low["camera"]["focus"].as_f64().unwrap() - want).abs() < 1e-9);
    // A patterned object keeps its own space (so the pattern turns with it); a plain one is one transform.
    let find = |id: &str| low["objects"].as_array().unwrap().iter().find(|o| o["id"] == id).unwrap().clone();
    assert!((find("/board")["motion"]["rotate"][1].as_f64().unwrap() - 25.0).abs() < 1e-9 && find("/board")["material"]["shader"].is_string());
    assert!(find("/glass")["matrix"].is_array());
    assert!(fails(&s, json!({ "op": "camera", "name": "main", "focus": "glas" })).contains("did you mean \"glass\""));
    assert!(fails(&s, json!({ "op": "material", "name": "oak", "shader": "fn displace() {}" })).contains("fn surface"));
    // A counter that fills the frame is seen, though every corner of it is outside the picture.
    let big = apply(&s, &[json!({ "op": "add", "path": "counter", "shape": { "kind": "box", "size": [40, 0.2, 40] }, "position": [0, -0.1, 0], "check": false })]).unwrap();
    assert!(!issues(&big.scene, &big.resolved).iter().any(|i| i.message.contains("does not see")), "{:?}", issues(&big.scene, &big.resolved));
}

#[test]
fn parts_of_a_solid_can_be_turned() {
    // A slab with both faces cut at 4°: a wedge, as a blade is. Without `turn` it would stay a slab.
    let wedge = json!({ "op": "subtract", "from": { "op": "box", "center": [0, 0, 0], "half": [0.1, 0.02, 0.0012] }, "items": [
        { "op": "turn", "rotate": [4, 0, 0], "about": [0, 0.02, 0.0012], "item": { "op": "box", "center": [0, 0, 0.0112], "half": [0.2, 0.05, 0.01] } },
        { "op": "turn", "rotate": [-4, 0, 0], "about": [0, 0.02, -0.0012], "item": { "op": "box", "center": [0, 0, -0.0112], "half": [0.2, 0.05, 0.01] } } ] });
    let s = scene(json!([{ "op": "add", "path": "blade", "shape": { "kind": "solid", "cell": 0.0005, "tree": wedge } }]));
    let size = resolve(&s).unwrap().nodes["blade"].shape_size.unwrap();
    // The faces meet 1.2 mm / tan 4° ≈ 17 mm below the spine: the slab's 40 mm is cut to about that.
    assert!((size[0] - 0.2).abs() < 0.002 && size[1] > 0.011 && size[1] < 0.019, "{size:?}");
    // A ball turned about a far point lands where the turn puts it: a quarter turn about Y takes +X to −Z.
    let moved = scene(json!([{ "op": "add", "path": "b", "shape": { "kind": "solid", "cell": 0.004, "tree": { "op": "union", "items": [
        { "op": "sphere", "center": [0, 0, 0], "radius": 0.05 },
        { "op": "turn", "rotate": [0, 90, 0], "item": { "op": "sphere", "center": [0.3, 0, 0], "radius": 0.05 } } ] } } }]));
    let size = resolve(&moved).unwrap().nodes["b"].shape_size.unwrap();
    assert!((size[2] - 0.4).abs() < 0.01 && (size[0] - 0.1).abs() < 0.01, "{size:?}");
}

#[test]
fn a_picture_can_leave_objects_out_and_sizes_round_things_to_the_screen() {
    let s = scene(json!([
        { "op": "add", "path": "room/ceiling", "shape": { "kind": "box", "size": [4, 0.1, 4] }, "position": [0, 2.5, 0], "check": false },
        { "op": "add", "path": "near", "shape": { "kind": "sphere", "radius": 0.5 } },
        { "op": "add", "path": "speck", "shape": { "kind": "sphere", "radius": 0.005 }, "place": { "on": "ground", "at": [1, 0] } },
        { "op": "camera", "name": "main", "target": "near", "fill": 0.8 },
    ]));
    let low = lower(&s, &View { hide: vec!["room".into()], ..View::default() }).unwrap();
    let ids: Vec<&str> = low["objects"].as_array().unwrap().iter().map(|o| o["id"].as_str().unwrap()).collect();
    assert_eq!(ids, ["/near", "/speck"]);
    let segments = |id: &str| low["objects"].as_array().unwrap().iter().find(|o| o["id"] == id).unwrap()["segments"].as_f64().unwrap();
    assert!(segments("/near") > segments("/speck") && segments("/speck") == 24.0, "{} {}", segments("/near"), segments("/speck"));
    assert!(lower(&s, &View { hide: vec!["rom".into()], ..View::default() }).unwrap_err().0.contains("did you mean \"room\""));
}

#[test]
fn sheets_and_meshes_are_built_by_the_document() {
    let leaf = json!([[0, 0], [0.013, 0.02], [0.014, 0.035], [0, 0.058], [-0.014, 0.035], [-0.013, 0.02]]);
    let s = scene(json!([
        { "op": "add", "path": "flat", "shape": { "kind": "sheet", "outline": leaf } },
        { "op": "add", "path": "bent", "shape": { "kind": "sheet", "outline": leaf, "curl": 90, "fold": 40 }, "place": { "beside": "flat" } },
        { "op": "add", "path": "slab", "shape": { "kind": "sheet", "outline": [[-0.1, 0], [0.1, 0], [0.1, 0.3], [-0.1, 0.3]], "thickness": 0.02 }, "place": { "beside": "bent" } },
        { "op": "add", "path": "tent", "shape": { "kind": "mesh", "flat": true, "positions": [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1], [0.5, 0.7, 0.5]], "triangles": [[0, 4, 1], [1, 4, 2], [2, 4, 3], [3, 4, 0]] }, "place": { "beside": "slab", "gap": 0.2 } },
    ]));
    let r = resolve(&s).unwrap();
    // A flat sheet is as wide and long as its outline and has no height; it lies on the ground.
    let flat = r.nodes["flat"].shape_size.unwrap();
    assert!((flat[0] - 0.028).abs() < 1e-3 && flat[1].abs() < 1e-9 && (flat[2] - 0.058).abs() < 1e-3, "{flat:?}");
    // Curled a quarter turn, it rises about as far as it reaches forward; folded, it has height at its edges.
    let bent = r.nodes["bent"].shape_size.unwrap();
    assert!(bent[1] > 0.03 && bent[2] < 0.045 && (r.nodes["bent"].own.unwrap().min[1]).abs() < 1e-9, "{bent:?}");
    let slab = r.nodes["slab"].shape_size.unwrap();
    assert!(close(slab, [0.2, 0.02, 0.2988]) || (slab[1] - 0.02).abs() < 1e-6, "{slab:?}");
    assert!(close(r.nodes["tent"].shape_size.unwrap(), [1.0, 0.7, 1.0]));
    // The renderers are handed the triangles, not the description.
    let low = lower(&s, &View::default()).unwrap();
    let tent = low["objects"].as_array().unwrap().iter().find(|o| o["id"] == "/tent").unwrap();
    assert_eq!(tent["shape"]["kind"], "mesh");
    assert!(tent["shape"]["vertices"].as_str().unwrap().len() > 100 && tent["shape"]["positions"].is_null());
    // Mistakes are said plainly.
    assert!(fails(&s, json!({ "op": "add", "path": "x", "shape": { "kind": "mesh", "positions": [[0, 0, 0], [1, 0, 0], [0, 1, 0]], "triangles": [[0, 1, 3]] } })).contains("names point 3"));
    assert!(fails(&s, json!({ "op": "add", "path": "x", "shape": { "kind": "sheet", "outline": [[0, 0], [1, 0]] } })).contains("three"));
    assert!(fails(&s, json!({ "op": "set", "path": "flat", "material": { "translucency": 3 } })).contains("0 to 1"));
}

#[test]
fn what_the_third_cold_run_tripped_on() {
    // A group exempt from the checks exempts what is below it, in the renderers' checks too.
    let s = scene(json!([
        { "op": "material", "name": "floor", "base": "matte", "color": "#807060", "roughness": 0.7 },
        { "op": "add", "path": "room/wall", "shape": { "kind": "box", "size": [2, 1, 0.1] } },
        { "op": "set", "path": "room", "check": false },
        { "op": "add", "path": "ball", "shape": { "kind": "sphere", "radius": 0.2 } },
        { "op": "world", "ground": { "material": "floor" } },
    ]));
    let low = lower(&s, &View::default()).unwrap();
    let find = |id: &str| low["objects"].as_array().unwrap().iter().find(|o| o["id"] == id).unwrap().clone();
    assert_eq!(find("/room/wall")["lint"], json!(false));
    assert!(find("/ball")["lint"].is_null());
    // A floor wearing a scene material is spelled out for the renderers; a wrong name is refused at once.
    assert_eq!(low["ground"], json!({ "material": "matte", "color": "#807060", "roughness": 0.7 }));
    assert!(fails(&s, json!({ "op": "world", "ground": { "material": "flor" } })).contains("did you mean \"floor\""));
    assert!(fails(&s, json!({ "op": "world", "ground": { "colour": "#ffffff" } })).contains("did you mean \"color\""));
    // Many groups made in passing are one line.
    let ops: Vec<Value> = (0..12).map(|k| json!({ "op": "add", "path": format!("herb/stem{k}/leaf"), "shape": { "kind": "sphere", "radius": 0.01 }, "position": [0, 0, 0] })).collect();
    let done = apply(&Scene::default(), &ops).unwrap();
    let text = scenewright::scene::report::changes(&done.scene, &done.resolved, &done.touched, &done.removed, &done.notes, &[]);
    assert_eq!(text.lines().filter(|l| l.starts_with("note: made")).count(), 1, "{text}");
}

#[test]
fn tubes_follow_their_path_and_stand_where_it_says() {
    let s = scene(json!([
        { "op": "add", "path": "pot", "shape": { "kind": "cylinder", "radius": 0.05, "height": 0.1 } },
        // Written in the pot's coordinates: it starts at the pot's top and bends outward.
        { "op": "add", "path": "pot/stem", "shape": { "kind": "tube", "path": [[0, 0.05, 0], [0, 0.15, 0], [0.05, 0.22, 0]], "radius": [0.003, 0.002, 0.001] } },
        { "op": "add", "path": "cable", "shape": { "kind": "tube", "path": [[1, 0.01, 0], [1.5, 0.01, 0.2], [2, 0.01, 0]], "radius": 0.01 } },
    ]));
    let r = resolve(&s).unwrap();
    let stem = r.nodes["pot/stem"].own.unwrap();
    // The pot stands on the ground (its middle at y = 0.05), so the stem runs from y = 0.1 to 0.27.
    assert!((stem.min[1] - 0.097).abs() < 0.004 && (stem.max[1] - 0.27).abs() < 0.004 && stem.max[0] > 0.045, "{stem:?}");
    // A top-level tube is not dropped to the middle of the ground: it lies where its path runs.
    let cable = r.nodes["cable"].own.unwrap();
    assert!((cable.min[0] - 0.99).abs() < 0.01 && cable.min[1].abs() < 1e-6 && cable.max[2] > 0.19, "{cable:?}");
    assert!(issues(&s, &r).iter().all(|i| i.level == "note"), "{:?}", issues(&s, &r));
    assert!(fails(&s, json!({ "op": "add", "path": "x", "shape": { "kind": "tube", "path": [[0, 0, 0], [0, 1, 0]], "radius": [0.1, 0.1, 0.1] } })).contains("one per point"));
}

#[test]
fn a_vessel_is_filled_from_its_own_inside() {
    let glass = json!([[0, 0], [0.034, 0], [0.036, 0.003], [0.038, 0.12], [0.0365, 0.12], [0.0335, 0.01], [0.0315, 0.008], [0, 0.008]]);
    let s = scene(json!([
        { "op": "add", "path": "glass/body", "shape": { "kind": "lathe", "profile": glass }, "position": [0, 0.06, 0], "material": "glass" },
        { "op": "fill", "path": "glass/water", "container": "glass/body", "level": 0.5 },
        { "op": "set", "path": "glass", "place": { "on": "ground", "at": [1, 2] } },
    ]));
    let r = resolve(&s).unwrap();
    let (body, water) = (r.nodes["glass/body"].own.unwrap(), r.nodes["glass/water"].own.unwrap());
    // Inside the glass on every side, standing on its floor, half way up (plus the climb at the wall).
    assert!(water.min[0] > body.min[0] + 0.002 && water.max[0] < body.max[0] - 0.002);
    assert!((water.min[1] - 0.0083).abs() < 2e-4, "{water:?}");
    assert!((water.max[1] - (0.008 + 0.112 * 0.5 + 0.0012)).abs() < 3e-4, "{water:?}");
    // It moved with its glass, is clear, and bends light as water does.
    assert!((water.center()[0] - 1.0).abs() < 1e-9 && (water.center()[2] - 2.0).abs() < 1e-9);
    assert_eq!(serde_json::to_value(&s.objects["glass/water"].material).unwrap()["ior"], json!(1.33));
    assert!(issues(&s, &r).iter().all(|i| i.level == "note"), "water in its glass is not a collision: {:?}", issues(&s, &r));
    assert!(fails(&s, json!({ "op": "fill", "path": "glass/tea", "container": "glass" })).contains("not a lathe"));
    assert!(fails(&s, json!({ "op": "fill", "path": "tea", "container": "glass/body" })).contains("beside its vessel"));
}

#[test]
fn things_come_to_rest_where_their_shapes_meet() {
    let bowl = json!([[0, 0], [0.05, 0], [0.085, 0.02], [0.105, 0.05], [0.112, 0.075], [0.108, 0.075], [0.1, 0.05], [0.08, 0.024], [0.045, 0.008], [0, 0.008]]);
    let s = scene(json!([
        { "op": "add", "path": "bowl", "shape": { "kind": "lathe", "profile": bowl } },
        { "op": "add", "path": "a", "shape": { "kind": "sphere", "radius": 0.037 }, "position": [0.03, 0.09, 0] },
        { "op": "add", "path": "b", "shape": { "kind": "sphere", "radius": 0.036 }, "position": [-0.045, 0.09, 0.01] },
        { "op": "add", "path": "c", "shape": { "kind": "sphere", "radius": 0.036 }, "position": [0, 0.17, 0] },
        { "op": "add", "path": "block", "shape": { "kind": "box", "size": [0.1, 0.1, 0.1] }, "position": [0.5, 0.4, 0], "rotation": [20, 0, 30] },
    ]));
    let ops = [json!({ "op": "settle", "paths": ["a", "b", "c", "block"] })];
    let done = apply(&s, &ops).unwrap();
    let at = |name: &str| done.resolved.nodes[name].own.unwrap();
    // The first ball lies on the bowl's inner floor (8 mm up), not on the ground under it and not on the bowl's box.
    assert!((at("a").min[1] - 0.008).abs() < 0.003, "{:?}", at("a"));
    // The third rests on the other two, above them, inside the rim.
    assert!(at("c").min[1] > at("a").min[1] + 0.02 && at("c").center()[0].abs() < 0.06, "{:?}", at("c"));
    // A tipped block lands flat on the ground.
    let block = at("block");
    assert!(block.min[1].abs() < 0.002 && (block.size()[1] - 0.1).abs() < 0.004, "{block:?}");
    // Nothing is inside anything, by their real surfaces; the notes say what each rests on.
    assert!(issues(&done.scene, &done.resolved).iter().all(|i| i.level == "note"), "{:?}", issues(&done.scene, &done.resolved));
    assert!(done.notes.iter().any(|n| n.starts_with("\"a\" settled") && n.contains("rests on \"bowl\"")), "{:?}", done.notes);
    assert!(done.notes.iter().any(|n| n.starts_with("\"c\" settled") && n.contains("\"a\"") && n.contains("\"b\"")), "{:?}", done.notes);
    // The same every time.
    assert_eq!(apply(&s, &ops).unwrap().scene.to_text(), done.scene.to_text());
    // And a ball pushed into another is told so, by depth.
    let pushed = apply(&done.scene, &[json!({ "op": "set", "path": "c", "position": [0.03, 0.06, 0] })]).unwrap();
    assert!(issues(&pushed.scene, &pushed.resolved).iter().any(|i| i.message.contains("passes")), "{:?}", issues(&pushed.scene, &pushed.resolved));
}

#[test]
fn pictures_scatter_and_lens_reach_the_renderer() {
    let dir = std::env::temp_dir().join(format!("sw-scene-img-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    red_png(&dir.join("red.png"));
    let mut s = Scene::default();
    s.dir = dir.clone();
    let s = apply(&s, json!([
        { "op": "material", "name": "paint", "image": "red.png", "imageSize": 0.2, "imageBump": 0.001 },
        { "op": "add", "path": "ball", "shape": { "kind": "sphere", "radius": 0.2 }, "material": "paint" },
        { "op": "add", "path": "wax", "shape": { "kind": "sphere", "radius": 0.2 }, "place": { "beside": "ball" }, "material": { "color": "#f0e2c0", "scatter": 0.01 } },
        { "op": "render", "lens": { "vignette": 0.3, "grain": 0.1 } },
    ]).as_array().unwrap()).unwrap().scene;
    let low = lower(&s, &View::default()).unwrap();
    let find = |id: &str| low["objects"].as_array().unwrap().iter().find(|o| o["id"] == id).unwrap().clone();
    assert!(find("/ball")["material"]["image"]["file"].as_str().unwrap().ends_with("red.png"));
    assert_eq!(find("/ball")["material"]["image"]["size"], json!([0.2, 0.2]));
    assert!(find("/ball")["motion"].is_object(), "a pictured object keeps its own space, so the picture turns with it");
    assert_eq!(find("/wax")["material"]["scatter"], json!(0.01));
    assert_eq!(low["lens"]["vignette"], json!(0.3));
    // The lens's marks are left off views that are for checking, not for looking.
    assert!(lower(&s, &View { look: Some("top".into()), ..View::default() }).unwrap()["lens"].is_null());
    // A picture that is not there is refused when the scene is changed.
    assert!(fails(&s, json!({ "op": "material", "name": "paint", "image": "blue.png" })).contains("file not found"));
    assert!(fails(&s, json!({ "op": "material", "name": "x", "imageSize": 2 })).contains("go with `image`"));
    assert!(fails(&s, json!({ "op": "render", "lens": { "vignette": 3 } })).contains("0 to 1"));
    let _ = std::fs::remove_dir_all(&dir);
}

fn red_png(file: &std::path::Path) {
    let mut out = Vec::new();
    {
        let mut enc = png::Encoder::new(&mut out, 4, 4);
        enc.set_color(png::ColorType::Rgb);
        enc.set_depth(png::BitDepth::Eight);
        let mut w = enc.write_header().unwrap();
        w.write_image_data(&[220u8, 20, 20].repeat(16)).unwrap();
    }
    std::fs::write(file, out).unwrap();
}

// ---------------------------------------------------------------- on the GPU

fn physics_of(s: &Scene, seconds: f64) -> scenewright::scene::physics::Baked {
    scenewright::scene::physics::run(s, &resolve(s).unwrap(), seconds)
}

#[test]
fn bodies_fall_bounce_and_slide_as_the_textbook_says() {
    // Dropped one meter: lands after √(2h/g) = 0.452 s, and with bounce 0.5 ends at rest where it fell.
    let s = scene(json!([{ "op": "add", "path": "ball", "shape": { "kind": "sphere", "radius": 0.1 }, "position": [0, 1.1, 0], "physics": { "bounce": 0.5 } }]));
    let f = &physics_of(&s, 4.0).facts[0];
    let (t, on) = f.first_hit.clone().unwrap();
    assert!((t - 0.4515).abs() < 0.01 && on == "ground", "{f:?}");
    assert!(f.rest_at.is_some() && close(f.to, [0.0, 0.1, 0.0]) || (f.to[1] - 0.1).abs() < 0.002 && f.to[0].abs() < 1e-6, "{f:?}");
    assert!((f.top_speed - (2.0 * 9.81_f64).sqrt()).abs() < 0.05, "{f:?}");
    // Sliding at 2 m/s with friction 0.5 on 0.5: stops after v²/(2μg) = 0.408 m, without turning.
    let s = scene(json!([{ "op": "add", "path": "box", "shape": { "kind": "box", "size": [0.3, 0.1, 0.3] }, "physics": { "velocity": [2, 0, 0] } }]));
    let f = &physics_of(&s, 3.0).facts[0];
    assert!((f.to[0] - 0.408).abs() < 0.02 && f.turned < 1.0 && f.rest_at.is_some(), "{f:?}");
    // Ice goes four times as far on a quarter of the friction... and further still on none.
    let s = scene(json!([{ "op": "add", "path": "box", "shape": { "kind": "box", "size": [0.3, 0.1, 0.3] }, "physics": { "velocity": [2, 0, 0], "friction": 0.125 } }, { "op": "world", "physics": { "friction": 0.125 } }]));
    let f = &physics_of(&s, 6.0).facts[0];
    assert!((f.to[0] - 1.631).abs() < 0.08, "{f:?}");
    // On a slope friction holds below atan(0.5) = 26.6° and not above.
    let slope = |deg: f64| {
        let (sn, cs) = deg.to_radians().sin_cos();
        // The box sits on the ramp's upper face, 0.5 m up-slope of the ramp's middle.
        let at = [-0.5 * cs + 0.1 * sn, 1.0 + 0.5 * sn + 0.1 * cs, 0.0];
        let s = scene(json!([
            { "op": "add", "path": "ramp", "shape": { "kind": "box", "size": [3, 0.1, 1] }, "position": [0, 1, 0], "rotation": [0, 0, -deg], "check": false },
            { "op": "add", "path": "box", "shape": { "kind": "box", "size": [0.2, 0.1, 0.2] }, "position": at, "rotation": [0, 0, -deg], "physics": {} },
        ]));
        let f = physics_of(&s, 2.0).facts[0].clone();
        ((f.to[0] - f.from[0]).powi(2) + (f.to[1] - f.from[1]).powi(2)).sqrt()
    };
    assert!(slope(20.0) < 0.01, "slid {} on 20°", slope(20.0));
    assert!(slope(35.0) > 0.5, "slid {} on 35°", slope(35.0));
    // Gravity is the world's to change: on the moon the same drop takes √(2h/1.62) = 1.11 s.
    let s = scene(json!([{ "op": "add", "path": "ball", "shape": { "kind": "sphere", "radius": 0.1 }, "position": [0, 1.1, 0], "physics": {} }, { "op": "world", "physics": { "gravity": [0, -1.62, 0] } }]));
    assert!((physics_of(&s, 3.0).facts[0].first_hit.clone().unwrap().0 - 1.111).abs() < 0.02);
}

#[test]
fn a_tower_stands_until_something_hits_it() {
    let tower = json!([
        { "op": "add", "path": "crate", "shape": { "kind": "box", "size": [0.2, 0.2, 0.2] }, "physics": {} },
        { "op": "copy", "path": "crate", "to": "crate.#", "count": 5, "step": [0, 0.2, 0] },
    ]);
    let s = scene(tower.clone());
    let done = physics_of(&s, 4.0);
    for f in &done.facts {
        let moved = (0..3).map(|k| (f.to[k] - f.from[k]).powi(2)).sum::<f64>().sqrt();
        assert!(moved < 0.003 && f.turned < 1.0 && f.rest_at.is_some(), "{f:?}");
    }
    assert_eq!(done.facts[5].rests_on, vec!["crate.5".to_string()]);
    // A ball thrown at it: crates leave the tower, and all of it comes to rest on something.
    let mut ops = tower.as_array().unwrap().clone();
    ops.push(json!({ "op": "add", "path": "ball", "shape": { "kind": "sphere", "radius": 0.1 }, "position": [-1.5, 0.7, 0], "physics": { "velocity": [5, 1, 0], "mass": 3 } }));
    let s = scene(Value::Array(ops));
    let done = physics_of(&s, 6.0);
    let crates: Vec<_> = done.facts.iter().filter(|f| f.path.starts_with("crate")).collect();
    assert!(crates.iter().filter(|f| (f.to[0] - f.from[0]).abs() > 0.3).count() >= 2, "{crates:?}");
    assert!(crates.iter().all(|f| f.rest_at.is_some() && !f.rests_on.is_empty() && f.to[1] > 0.09), "{crates:?}");
    // The same every time, to the last digit.
    assert_eq!(serde_json::to_string(&done.facts).unwrap(), serde_json::to_string(&physics_of(&s, 6.0).facts).unwrap());
}

#[test]
fn what_has_fallen_lies_still() {
    // Flicker is measured, not looked for: `shake` is how far a body goes back and forth in half
    // a second while staying in place. Dominoes with rounded edges, toppled into a leaning row —
    // the scene in which they once shook for seconds after falling.
    for (spacing, radius) in [(0.045, 0.002), (0.055, 0.002), (0.055, 0.0), (0.065, 0.002)] {
        let domino = json!({ "kind": "box", "size": [0.012, 0.1, 0.05], "radius": radius });
        let s = scene(json!([
            { "op": "add", "path": "d", "shape": domino, "physics": { "mass": 0.03, "friction": 0.6, "bounce": 0.1 } },
            { "op": "copy", "path": "d", "to": "d.#", "count": 11, "step": [spacing, 0, 0] },
            { "op": "set", "path": "d", "physics": { "mass": 0.03, "friction": 0.6, "bounce": 0.1, "velocity": [0.6, 0, 0] } },
        ]));
        let done = physics_of(&s, 5.0);
        let fallen = done.facts.iter().filter(|f| f.turned > 30.0).count();
        assert!(fallen >= 10, "spacing {spacing}: only {fallen} of 12 fell");
        for f in &done.facts {
            assert!(f.rest_at.is_some(), "spacing {spacing} radius {radius}: {} never came to rest: {f:?}", f.path);
            assert!(f.shake < 0.004 && f.shake_for <= 0.5, "spacing {spacing} radius {radius}: {} shakes {:.1} mm for {} s from {} s", f.path, f.shake * 1000.0, f.shake_for, f.shake_at);
        }
    }
    // A tall tower with its edges exactly in line: nothing moves, nothing shakes, for five seconds.
    let s = scene(json!([
        { "op": "add", "path": "crate", "shape": { "kind": "box", "size": [0.2, 0.2, 0.2] }, "physics": {} },
        { "op": "copy", "path": "crate", "to": "crate.#", "count": 7, "step": [0, 0.2, 0] },
    ]));
    for f in &physics_of(&s, 5.0).facts {
        let moved = (0..3).map(|k| (f.to[k] - f.from[k]).powi(2)).sum::<f64>().sqrt();
        assert!(moved < 0.003 && f.shake < 0.001 && f.rest_at.is_some(), "{f:?}");
    }
    // Round things too: cans standing on cans, balls in a bowl.
    let s = scene(json!([
        { "op": "add", "path": "can", "shape": { "kind": "cylinder", "radius": 0.03, "height": 0.1 }, "physics": {} },
        { "op": "copy", "path": "can", "to": "can.#", "count": 3, "step": [0, 0.1, 0] },
        { "op": "add", "path": "bowl", "shape": { "kind": "lathe", "profile": [[0, 0], [0.1, 0], [0.2, 0.1], [0.21, 0.1], [0.11, -0.01], [0, -0.01]] }, "position": [1, 0.055, 0] },
        { "op": "add", "path": "ball", "shape": { "kind": "sphere", "radius": 0.03 }, "position": [1.03, 0.3, 0], "physics": {} },
        { "op": "copy", "path": "ball", "to": "ball.#", "count": 5, "step": [-0.008, 0.08, 0.005] },
    ]));
    for f in &physics_of(&s, 5.0).facts {
        assert!(f.shake < 0.001, "{} shakes {:.1} mm for {} s", f.path, f.shake * 1000.0, f.shake_for);
    }
}

#[test]
fn physics_is_part_of_the_document() {
    let mut s = Scene::default();
    // (Its own folder, so what is kept on disk between runs is this run's.)
    s.dir = std::env::temp_dir().join(format!("sw-physics-{}", std::process::id()));
    let ops = json!([
        { "op": "add", "path": "cart/bed", "shape": { "kind": "box", "size": [0.4, 0.1, 0.2] }, "position": [0, 0.05, 0] },
        { "op": "add", "path": "cart/flag", "shape": { "kind": "box", "size": [0.02, 0.3, 0.02] }, "position": [0.15, 0.25, 0] },
        { "op": "set", "path": "cart", "position": [0, 1, 0], "physics": {} },
        { "op": "add", "path": "pusher", "shape": { "kind": "box", "size": [0.1, 0.3, 0.6] }, "position": { "keys": [[0, [-1.5, 0.15, 0]], [1, [-1.5, 0.15, 0]], [3, [1, 0.15, 0]]] } },
        { "op": "render", "duration": 4 },
    ]);
    let done = apply(&s, ops.as_array().unwrap()).unwrap();
    let (s, r) = (done.scene, done.resolved);
    // A body in mid-air is not a mistake; the report says what it will do.
    assert!(issues(&s, &r).iter().all(|i| i.level == "note"), "{:?}", issues(&s, &r));
    let text = describe(&s, &r, "t", &DescribeOptions { under: None, tag: None, depth: None });
    assert!(text.contains("physics over 4 s · 1 body") && text.contains("first touches ground at 0.4"), "{text}");
    // It falls as one piece: the flag keeps its place on the bed.
    assert!(close(world_at(&s, &r, "cart", 0.0).t, [0.0, 1.0, 0.0]));
    let (bed, flag) = (world_at(&s, &r, "cart/bed", 0.9).t, world_at(&s, &r, "cart/flag", 0.9).t);
    assert!((bed[1] - 0.05).abs() < 0.005 && (flag[1] - bed[1] - 0.2).abs() < 0.005 && (flag[0] - bed[0] - 0.15).abs() < 0.005, "{bed:?} {flag:?}");
    // The keyframed pusher has no physics of its own, and shoves the cart ahead of it.
    let end = world_at(&s, &r, "cart", 4.0).t;
    assert!(end[0] > 1.0 && end[0] < 1.8, "{end:?}");
    // The renderers are handed the motion, frame by frame.
    let low = lower(&s, &View::default()).unwrap();
    let bed = low["objects"].as_array().unwrap().iter().find(|o| o["id"] == "/cart/bed").unwrap();
    assert!(bed["motion"]["offset"]["sampled"].as_str().is_some_and(|a| a.len() == 121 * 3 * 4 * 4 / 3) && bed["motion"]["offset"]["rate"] == 30.0, "the cart's bed is not handed over as sampled motion");
    // Baked, the bodies are plain objects where the physics left them.
    let baked = apply(&s, &[json!({ "op": "bake", "at": 4 })]).unwrap();
    let cart = &baked.scene.objects["cart"];
    assert!(cart.physics.is_none() && close(resolve(&baked.scene).unwrap().nodes["cart"].world.t, [(end[0] * 1e5).round() / 1e5, (end[1] * 1e5).round() / 1e5, (end[2] * 1e5).round() / 1e5]), "{cart:?}");
    // What cannot be: a body that also follows keyframes, a body inside a body, a still with bodies in it.
    assert!(fails(&s, json!({ "op": "set", "path": "pusher", "physics": {} })).contains("keyframed"));
    assert!(fails(&s, json!({ "op": "set", "path": "cart/flag", "physics": {} })).contains("inside another"));
    assert!(fails(&s, json!({ "op": "set", "path": "cart", "physics": { "bouncy": 1 } })).contains("bounce"));
    let still = apply(&s, &[json!({ "op": "render", "duration": 0 })]).unwrap();
    assert!(issues(&still.scene, &still.resolved).iter().any(|i| i.message.contains("moved by physics") && i.message.contains("bake")), "{:?}", issues(&still.scene, &still.resolved));
}

fn film_of(scene_file: &std::path::Path, view: &str) -> PathBuf {
    let film = scene_file.with_extension("film.ts");
    std::fs::write(&film, format!("import {{ sceneFilm }} from \"scenewright/world\";\nexport default sceneFilm({}, {view});\n", serde_json::to_string(&scene_file.to_string_lossy()).unwrap())).unwrap();
    film
}

#[test]
fn what_the_document_says_is_what_is_drawn() {
    let dir = std::env::temp_dir().join(format!("sw-scene-draw-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let file = dir.join("d.scene.json");
    let s = scene(json!([
        { "op": "add", "path": "stand", "shape": { "kind": "box", "size": [1, 0.5, 1] }, "color": "#2040ff", "material": "matte" },
        { "op": "add", "path": "stand/ball", "shape": { "kind": "sphere", "radius": 0.25 }, "place": { "on": "stand" }, "color": "#ff2020", "material": "matte" },
        { "op": "camera", "name": "main", "target": "stand", "azimuth": 0, "elevation": 10, "fill": 0.5 },
        { "op": "world", "lighting": "soft", "background": "#000000" },
        { "op": "render", "size": [640, 360] },
    ]));
    s.save(&file).unwrap();
    let mut engine = Engine::new().expect("gpu");
    let out = run_script(&film_of(&file, "{}"), &mut engine.fonts).expect("the scene's film");
    let mut program = Program::compile(&mut engine, out.graph, 1.0).expect("compile");
    program.render_frame(&mut engine, 0).unwrap();
    let cap = capture(&engine, &program, None).unwrap();
    assert_eq!((cap.width, cap.height), (640, 360));
    // Where the document's own arithmetic says each object's middle is, that object's color is.
    let r = resolve(&s).unwrap();
    let p = pose(&s, &r, Some(&s.cameras["main"]), 640.0 / 360.0);
    let pixel = |path: &str| {
        let (x, y, _) = project(&p, 640.0 / 360.0, r.nodes[path].own.unwrap().center());
        let (px, py) = (((x * 0.5 + 0.5) * 640.0) as usize, ((0.5 - y * 0.5) * 360.0) as usize);
        cap.linear[py * 640 + px]
    };
    let (ball, stand) = (pixel("stand/ball"), pixel("stand"));
    assert!(ball[0] > 3.0 * ball[2] && ball[0] > 0.1, "the ball is red where the document puts it: {ball:?}");
    assert!(stand[2] > 3.0 * stand[0] && stand[2] > 0.1, "the stand is blue where the document puts it: {stand:?}");
    assert!(cap.linear[5 * 640 + 5][..3].iter().all(|c| *c < 0.02), "the background is the world's");
    // The stage the film made names objects by their paths, so every inspection tool can.
    assert!(program.graph.stages.iter().any(|st| st.objects.iter().any(|o| o.id == "/stand/ball")));
    let _ = std::fs::remove_dir_all(&dir);
}

/// How bright the middle of the picture is, for a scene drawn by a renderer.
fn middle(scene: &Scene, name: &str, view: &str) -> f32 {
    let dir = std::env::temp_dir().join(format!("sw-scene-{name}-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let file = dir.join("s.scene.json");
    scene.save(&file).unwrap();
    let mut engine = Engine::new().expect("gpu");
    let out = run_script(&film_of(&file, view), &mut engine.fonts).expect("the scene's film");
    let mut program = Program::compile(&mut engine, out.graph, 1.0).expect("compile");
    program.render_frame(&mut engine, 0).unwrap();
    let cap = capture(&engine, &program, None).unwrap();
    let (w, h) = (cap.width as usize, cap.height as usize);
    let mut sum = 0.0;
    for y in h / 2 - 8..h / 2 + 8 {
        for x in w / 2 - 8..w / 2 + 8 {
            sum += cap.linear[y * w + x][1];
        }
    }
    let _ = std::fs::remove_dir_all(&dir);
    sum / 256.0
}

#[test]
fn light_comes_through_a_thin_translucent_sheet() {
    // A sheet standing between the camera and a low sun behind it: we look at its shaded side.
    let make = |through: f64| {
        scene(json!([
            { "op": "add", "path": "leaf", "shape": { "kind": "sheet", "outline": [[-0.5, 0], [0.5, 0], [0.5, 1], [-0.5, 1]] }, "rotation": [90, 0, 0], "position": [0, 0.6, 0],
              "material": { "color": "#40a030", "roughness": 0.9, "translucency": through } },
            { "op": "world", "lighting": "night", "sun": { "azimuth": 180, "elevation": 20, "intensity": 6, "color": "#ffffff" }, "ambient": { "intensity": 0.05 }, "ground": false, "background": "#000000" },
            { "op": "camera", "name": "main", "target": "leaf", "azimuth": 0, "elevation": 0, "fill": 1.6 },
            { "op": "render", "size": [320, 240], "samples": 48 },
        ]))
    };
    for (name, view) in [("rt", "{}"), ("pt", "{\"engine\":\"pathtrace\"}")] {
        let (dark, lit) = (middle(&make(0.0), &format!("{name}0"), view), middle(&make(0.6), &format!("{name}1"), view));
        assert!(lit > 0.05 && lit > 4.0 * dark.max(0.002), "{name}: opaque {dark}, translucent {lit}");
    }
}

#[test]
fn two_materials_may_name_their_helpers_alike() {
    // Both patterns call their helper `tone`; the ball in the middle wears the one that says black.
    let make = |mine: f64, other: f64| {
        let shader = |v: f64| format!("fn tone(p: vec3f) -> f32 {{ return {v:.1}; }}\nfn surface(pt: SurfacePoint, base: Surface) -> Surface {{ var s = base; s.color = vec3f(tone(pt.local)); return s; }}");
        scene(json!([
            { "op": "add", "path": "aside", "shape": { "kind": "sphere", "radius": 0.2 }, "position": [3, 0.2, 0], "material": { "base": "matte", "shader": shader(other) } },
            { "op": "add", "path": "ball", "shape": { "kind": "sphere", "radius": 0.5 }, "material": { "base": "matte", "shader": shader(mine) } },
            { "op": "world", "lighting": "soft", "background": "#000000" },
            { "op": "camera", "name": "main", "target": "ball", "azimuth": 0, "elevation": 10, "fill": 1.5 },
            { "op": "render", "size": [320, 240], "samples": 32 },
        ]))
    };
    for (name, view) in [("rt", "{}"), ("pt", "{\"engine\":\"pathtrace\"}")] {
        let (black, white) = (middle(&make(0.0, 1.0), &format!("{name}-b"), view), middle(&make(1.0, 0.0), &format!("{name}-w"), view));
        assert!(white > 0.2 && black < white * 0.25, "{name}: black {black}, white {white}");
    }
}

#[test]
fn a_picture_colors_a_surface_in_both_renderers() {
    let dir = std::env::temp_dir().join(format!("sw-scene-pic-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    red_png(&dir.join("red.png"));
    let mut blank = Scene::default();
    blank.dir = dir.clone();
    let s = apply(&blank, json!([
        { "op": "add", "path": "ball", "shape": { "kind": "sphere", "radius": 0.5 }, "material": { "base": "matte", "image": "red.png", "imageSize": 0.3 } },
        { "op": "world", "lighting": "soft", "background": "#000000" },
        { "op": "camera", "name": "main", "target": "ball", "azimuth": 0, "elevation": 10, "fill": 1.5 },
        { "op": "render", "size": [320, 240], "samples": 32 },
    ]).as_array().unwrap()).unwrap().scene;
    for (name, view) in [("rt", "{}"), ("pt", "{\"engine\":\"pathtrace\"}")] {
        let file = dir.join(format!("{name}.scene.json"));
        s.save(&file).unwrap();
        let mut engine = Engine::new().expect("gpu");
        let out = run_script(&film_of(&file, view), &mut engine.fonts).expect("the scene's film");
        let mut program = Program::compile(&mut engine, out.graph, 1.0).expect("compile");
        program.render_frame(&mut engine, 0).unwrap();
        let cap = capture(&engine, &program, None).unwrap();
        let px = cap.linear[120 * 320 + 160];
        assert!(px[0] > 0.15 && px[0] > 5.0 * px[1].max(px[2]), "{name}: the ball wears the red picture: {px:?}");
    }
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn light_goes_through_a_body_that_scatters() {
    // A slab between the camera and a low sun: we look at its shaded side.
    let make = |scatter: f64| {
        scene(json!([
            { "op": "add", "path": "slab", "shape": { "kind": "box", "size": [1, 1, 0.04] }, "position": [0, 0.6, 0], "material": { "color": "#e8e0c8", "roughness": 0.9, "scatter": scatter } },
            { "op": "world", "lighting": "night", "sun": { "azimuth": 180, "elevation": 20, "intensity": 6, "color": "#ffffff" }, "ambient": { "intensity": 0.05 }, "ground": false, "background": "#000000" },
            { "op": "camera", "name": "main", "target": "slab", "azimuth": 0, "elevation": 0, "fill": 1.6 },
            { "op": "render", "size": [320, 240], "samples": 64 },
        ]))
    };
    let view = "{\"engine\":\"pathtrace\"}";
    let (solid, waxy) = (middle(&make(0.0), "sc0", view), middle(&make(0.02), "sc1", view));
    assert!(waxy > 0.03 && waxy > 4.0 * solid.max(0.002), "solid {solid}, scattering {waxy}");
    // And it gives back no more light than falls on it: lit from the front it is not brighter than a matte white one.
    let front = |scatter: f64| {
        scene(json!([
            { "op": "add", "path": "slab", "shape": { "kind": "box", "size": [1, 1, 0.04] }, "position": [0, 0.6, 0], "material": { "color": "#ffffff", "roughness": 1, "scatter": scatter } },
            { "op": "world", "lighting": "night", "sun": { "azimuth": 0, "elevation": 20, "intensity": 6, "color": "#ffffff" }, "ambient": { "intensity": 0.05 }, "ground": false, "background": "#000000" },
            { "op": "camera", "name": "main", "target": "slab", "azimuth": 0, "elevation": 0, "fill": 1.6 },
            { "op": "render", "size": [320, 240], "samples": 64, "exposure": 0.2 },
        ]))
    };
    let (matte, wax) = (middle(&front(0.0), "sc2", view), middle(&front(0.01), "sc3", view));
    assert!(wax <= matte * 1.05 && wax > matte * 0.4, "matte {matte}, scattering {wax}");
}
