"""Offline checks for native TS films. Pass --render to exercise GPU bindings."""
import argparse
import json
from pathlib import Path
import struct
import subprocess
import tempfile

root = Path(__file__).resolve().parents[1]
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("sw", nargs="?", type=Path, default=root / "target/release/sw")
parser.add_argument("--render", action="store_true")
args = parser.parse_args()
sw = args.sw.resolve()


def run(*command):
    p = subprocess.run([sw, *command], cwd=work, text=True, capture_output=True)
    assert not p.returncode, (command, p.stdout[-1500:], p.stderr[-1500:])
    return p.stdout


BUILD = """
import {studio, material} from "scenewright/author";
const s = studio({world:{ground:false}, render:{duration:1,fps:20,size:[200,120]}});
s.group("assembly", {position:[0,.5,0], drivers:{rotation:[0,{mul:["time",90]},0]}});
const left = s.box("left", {size:[.32,.32,.32], position:[-.48,.5,0], rotation:[0,30,0]});
const right = s.box("assembly/right", {size:[.32,.32,.32], position:[.48,0,0], material:material.brushedBrass()});
s.camera("main",{target:[0,.5,0],azimuth:{keys:[[0,-12],[1,15]]},elevation:9,distance:2.6,fov:36});
const info = s.inspect();
if (info.objects[left].center?.[0] !== -.48 || !info.objects[right].moves) throw Error("native inspection mismatch");
export default s.operations();
"""

FILM = """
import {video,wgsl} from "scenewright";
import {studio} from "scenewright/author";
import ops from "./build.ops.ts";
export default video({size:[200,120],fps:20,duration:1},()=>{
  // The render clock must also reach native drivers in a one-file film.
  const s = studio().use(ops.filter(o=>o.op!=="render"));
  const f = s.frame(), right = "assembly/right";
  const geo = f.geometry(right)[0];
  if (geo.triangles <= 0 || geo.vertices.id !== f.geometry(right)[0].vertices.id) throw Error("mesh not shared");
  if (f.pass("normals") !== f.pass("normals")) throw Error("duplicate normals draw");
  if (f.follow(right).object !== f.follow("/"+right).object) throw Error("path mismatch");
  return f.effect(wgsl`
var normals: texture_2d<f32>;
var silhouette: texture_2d<f32>;
fn image(uv: vec2f,t:f32)->vec4f {
  let i=sw_id(uv);
  let px=vec2i(uv * vec2f(textureDimensions(normals)));
  let masked=textureLoad(silhouette,px,0).a;
  let left=i==${f.id("left")}u;
  let right=i==${f.id(right)}u;
  var failed = (masked > 0.5) != right;
  if (left || right) {
    let angle=t * 1.570796327;
    let center=select(vec3f(-.48,.5,0.),vec3f(.48*cos(angle),.5,-.48*sin(angle)),right);
    let p=sw_point(uv);
    let normal=2.0*textureLoad(normals,px,0).rgb-1.0;
    let look=normalize(p-sw_eye());
    failed = failed || distance(sw_center(i),center)>.002
      || distance(sw_project(p).xy,uv)>.001 || distance(sw_ray(uv),look)>.001
      || abs(sw_size(i).x-.32)>.001 || abs(length(normal)-1.0)>.003
      || distance(p,center)>.28;
  }
  return vec4f(select(0.,1.,left),masked,select(0.,1.,failed),1.);
}`,{bind:{normals:f.pass("normals"),silhouette:f.mask(right)}});
});
"""

with tempfile.TemporaryDirectory(prefix="sw-author-") as folder:
    work = Path(folder)
    assert "box(path:" in run("doc", "scenewright/author", "studio")
    assert "sw_world" in run("doc", "scenewright/author", "NativeFrame")
    (work / "build.ops.ts").write_text(BUILD)
    run("new", "base.scene.json")
    run("do", "base.scene.json", "-f", "build.ops.ts")
    run("direct", "base.scene.json", "--subject", "left", "--lighting", "keep", "-o", "edits.json")
    (work / "directed.ops.ts").write_text("""
import {studio} from "scenewright/author";
import ops from "./build.ops.ts";
const s = studio().use(ops).edits("./edits.json");
export default s.operations();
""")
    run("new", "directed.scene.json")
    run("do", "directed.scene.json", "-f", "directed.ops.ts")
    base = json.loads(run("describe", "base.scene.json", "--json"))
    directed = json.loads(run("describe", "directed.scene.json", "--json"))
    assert base["objects"] == directed["objects"]
    assert base["cameras"] != directed["cameras"]
    run("new", "palette.scene.json")
    run("do", "palette.scene.json", "-f", root / "examples/scenes/surfaces.ops.ts")
    palette = json.loads((work / "palette.scene.json").read_text())["objects"]
    samples = [v["material"] for v in palette.values() if "shape" in v]
    assert len(samples) >= 28
    assert all({"height", "color", "roughness"} <= set(m["channels"]) for m in samples)
    print(f"Verified typed scenes, native inspection, direct edits, and {len(samples)} procedural finishes")
    if args.render:
        run("check", root / "examples/author.ts", "--strict")
        (work / "film.ts").write_text(FILM)
        for t in [0, .35, .75]:
            run("frame", "film.ts", "-t", str(t), "-o", "frame.pfm")
            with open(work / "frame.pfm", "rb") as f:
                assert [f.readline() for _ in range(3)] == [b"PF\n", b"200 120\n", b"-1.0\n"]
                pixels = list(struct.iter_unpack("<fff", f.read()))
            assert len(pixels) == 24000
            left, right, errors = [sum(c > .5 for c in channel) for channel in zip(*pixels)]
            assert left > 100 and right > 100 and errors == 0, (t, left, right, errors)
            print(f"t={t} verified {left + right} object pixels against native transforms and camera")
        for engine in ["--realtime", "--pathtrace"]:
            run("frame", "palette.scene.json", engine, "--scale", ".25", "--samples", "2", "-o", "palette.png")
