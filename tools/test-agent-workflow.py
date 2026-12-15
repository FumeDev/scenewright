"""Exercise a release CLI, the skill's example and incremental previews. Requires a GPU or lavapipe."""
import json
import socket
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
from pathlib import Path

root = Path(__file__).resolve().parents[1]
sw = Path(sys.argv[1]).absolute() if len(sys.argv) > 1 else root / "target/release/sw"


def run(*args, success=True):
    p = subprocess.run([sw, *args], cwd=work, text=True, capture_output=True)
    assert (p.returncode == 0) == success, (args, p.stdout, p.stderr)
    return p.stdout


def check(name, success=True, flags=("--strict",)):
    r = json.loads(run("check", name, "--json", *flags, success=success))
    assert r["version"] == 1 and r["ok"] == success, r
    assert len(r["diagnostics"]) == r["errors"] + r["warnings"], r
    assert all(d["suggestion"] and d["phase"] for d in r["diagnostics"]), r
    return r


def study():
    guide = (root / "SW_AGENT_GUIDE.md").read_text()
    for name in ["01-study.ops.json", "study.verify.json", "shift.fit.json"]:
        block = guide.split("<!-- sw-file " + name + " -->")[1].split("```json")[1].split("```")[0]
        (work / name).write_text(block)
    scene = "study.scene.json"
    run("new", scene)
    for batch in ["01-study.ops.json", "candidate.ops.json"]:
        for flags in [("--dry-run",), ()]:
            json.loads(run("do", scene, "-f", batch, "--json", *flags))
        json.loads(run("describe", scene, "orb", "--json"))
        json.loads(run("measure", scene, "plinth", "orb", "--json"))
        run("verify", scene, "-f", "study.verify.json")
        if batch.startswith("01"):
            run("fit", scene, "-f", "shift.fit.json", "-o", "candidate.ops.json")
    run("verify", scene, "-f", "shift.fit.json")
    check(scene, flags=())


def preview():
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]

    def api(path="state", post=False):
        url = f"http://127.0.0.1:{port}/api/{path}"
        with urllib.request.urlopen(url, data=b"" if post else None, timeout=10) as r:
            return r.read() if path.startswith("frame") else json.load(r)

    def wait_for(ok):
        for _ in range(100):
            try:
                state = api()
                if state["ok"] == ok:
                    return state
            except urllib.error.URLError:
                pass
            time.sleep(0.1)
        raise AssertionError("preview did not reach expected build state")

    dep = work / "color.ts"
    dep.write_text('export const color = "#cc3333";')
    (work / "film.ts").write_text('import {color} from "./color"; import {video,linearGradient} from "scenewright/std"; export default video({size:[160,90],fps:24,duration:1},()=>linearGradient(color,"#ffffff"));')
    server = subprocess.Popen([sw, "serve", "film.ts", "--port", str(port)], cwd=work)
    try:
        wait_for(True)
        state = api("reload", True)
        assert state["modules"]["compiled"] == 0 and state["modules"]["reused"] >= 2, state
        rev = state["builtRevision"]
        before = api(f"frame?t=0&revision={rev}")
        dep.write_text("export const color = ;")
        assert wait_for(False)["builtRevision"] == rev
        assert api(f"frame?t=0&revision={rev}") == before
        dep.write_text('export const color = "#33cc33";')
        fixed = wait_for(True)
        assert fixed["modules"]["compiled"] == 1, fixed
        assert api("frame?t=0") != before
        try:
            api(f"frame?t=0&revision={rev}")
            raise AssertionError("stale revision accepted")
        except urllib.error.HTTPError as error:
            assert b"revision" in error.read()
    finally:
        server.terminate()
        server.wait()


with tempfile.TemporaryDirectory() as tmp:
    work = Path(tmp)
    demo = (root / "examples/agent-kit.ts").read_text()
    film = work / "kit.ts"
    film.write_text(demo)
    assert check(film)["types"] == "ok"
    # Compare sample payloads to independently computed trajectories.
    assertions = """
    const steps = fixedStep(0, (x,dt) => x+dt, {duration:1,rate:4});
    if (steps.at(-1)!==0 || steps.at(0.6)!==0.5 || steps.at(3)!==1 ||
        steps.signal(x=>x).sampled!==sampled(t=>t,{to:1,rate:4}).sampled)
      throw Error("fixed-step history");
    if (alongPath([[0,0],[3,0],[3,9]],{duration:3}).sampled !==
        sampled(t=>[Math.min(3,t*4),Math.max(0,t*4-3)],{rate:30}).sampled)
      throw Error("distance-based motion");
    if (spring(0,1,{damping:1,frequency:1}).sampled !==
        sampled(t=>1-(1+2*Math.PI*t)*Math.exp(-2*Math.PI*t),{rate:60}).sampled)
      throw Error("critical damping");
    """
    film.write_text(demo.replace("import {video", "import {sampled,video").replace("const mass", assertions + "const mass"))
    check(film)
    film.write_text(demo + '\nconst invalid: number = "string";')
    assert any(d["phase"] == "types" and d["site"] for d in check(film, False)["diagnostics"])
    film.write_text(demo.replace("sample(src, uv)", "nonexistent(src, uv)"))
    assert check(film, False, ("--no-types",))["errors"]
    film.write_text(demo.replace('Math.round(v)+"%"', 'v > 20 && v < 40 ? "WWWWWWWWWWWWWWWWWWWWWWWWWWWWWW" : "1"'))
    warning = check(film, False, ("--no-types", "--strict"))
    assert warning["warnings"] and not warning["errors"] and any("readout" in d["message"] for d in warning["diagnostics"]), warning
    check(film, flags=("--no-types",))
    check("absent.ts", False)
    ops = work / "invalid.ops.ts"
    ops.write_text('export default [{ op: "no_such_operation" }];')
    assert check(ops, False, ("--no-types",))["diagnostics"][0]["phase"] == "operations"
    study()
    preview()
    print("Agent workflow passed")
