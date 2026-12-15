"""Offline regression test for shipped impact examples. Pass --render for GPU checks."""
import json
import subprocess
import sys
import tempfile
from pathlib import Path

root = Path(__file__).resolve().parents[1]
sw = Path(sys.argv[1]).resolve() if len(sys.argv)>1 and sys.argv[1]!="--render" else root/"target/release/sw"


def run(*args, success=True):
    result = subprocess.run([sw, *args], cwd=work, text=True, capture_output=True)
    assert (result.returncode == 0) == success, (args, result.stdout[-900:], result.stderr)
    return result.stdout


with tempfile.TemporaryDirectory() as tmp:
    work = Path(tmp)
    for query in ["falling domino physics", "tracking camera", "concrete material"]:
        assert json.loads(run("examples", "search", query, "--json"))
    for name in ["surfaces", "chain", "cascade"]:
        scene = name + ".scene.json"
        ops = name + ".ops.ts"
        source = run("examples", "show", "chain.ops.ts" if name == "cascade" else ops)
        if name == "cascade":
            source = source.replace("count = 6", "count = 28").replace("duration = 4", "duration = 18").replace("initialHeight = .05", "initialHeight = .005")
        (work/ops).write_text(source)
        run("new", scene)
        run("do", scene, "-f", ops)
        if name == "surfaces":
            assert not json.loads(run("verify", scene, "--contacts", success=False))["passed"]
            if "--render" in sys.argv:
                run("frame", scene, "-o", "samples.png")
            continue
        report = json.loads(run("verify", scene, "--contacts"))
        events = report["contacts"]
        assert report["passed"] and len(events) == (27 if name=="cascade" else 5)
        duration = 18 if name=="cascade" else 4
        rules = [dict(metric="contactGap", path=e["path"], target=e["target"],
                      during=[e["at"], duration], min=-e["tolerance"], max=e["tolerance"]) for e in events]
        (work/"spec.json").write_text(json.dumps(dict(samplesPerFrame=2, rules=rules)))
        measured = json.loads(run("verify", scene, "-f", "spec.json"))
        assert measured["passed"]
        print(name, len(events), "impacts,", sum(m["samples"] for m in measured["measurements"]), "contact samples")
        if name=="chain" and "--render" in sys.argv:
            run("inspect-motion", scene, "--frames", "7", "--samples", "2", "-o", "strike.png")
            assert (work/"strike.png").read_bytes().startswith(b"\x89PNG")
        if name=="cascade":
            # Reproduce the 0.54 H reach vs 0.90 H face gap in the benchmark.
            run("do", scene, json.dumps(dict(op="set",path="domino/2",position=[.0054,0,0])))
            bad = json.loads(run("verify", scene, "--contacts", success=False))
            miss = bad["contacts"][0]
            assert not bad["passed"] and abs(miss["gapMeters"]-.0018)<1e-9
            assert abs(miss["requiredDegrees"]-64.158067)<1e-5
            if "--render" in sys.argv:
                error = json.loads(run("check", scene, "--json", success=False))
                assert not error["ok"] and "domino/1/tile" in str(error["diagnostics"])
