"""Offline motion checks against a built sw binary. No renderer, API key or project required."""

import argparse
import json
import math
import subprocess
import tempfile
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("sw", type=Path, nargs="?", default=ROOT / "target/release/sw")
sw = parser.parse_args().sw.resolve()


def run(*args, success=True):
    p = subprocess.run([sw, *args], cwd=work, text=True, capture_output=True)
    assert (p.returncode == 0) == success, (args, p.stdout[-1500:], p.stderr[-1500:])
    return p.stdout


def verify(source, status="passed", *flags, name="study.ts"):
    (work / name).write_text(source)
    raw = run("verify", name, "--json", *flags, success=status == "passed")
    result = json.loads(raw)
    assert result["version"] == 1 and result["status"] == status, result
    assert result["passed"] == (status == "passed"), result
    return result


def changed(source, old, new):
    assert source.count(old) == 1, old
    return source.replace(old, new)


CASES = {
    "hold.ts": (
        "planted foot contact",
        "local:sole,",
        "local:[0,-.055,0],",
        "pad on carrier",
    ),
    "strand.ts": (
        "grab and pull flexible cord",
        "strandPose(a,b,t)[i]",
        "a[i].map((v,j)=>v+t*(b[i][j]-v))",
        "length",
    ),
    "fold.ts": ("fold a cloth sheet", "stop=70", "stop=105", "no piercing"),
    "carve.ts": (
        "cut wood",
        "export default video",
        "frames[4][0][1]-=.01;\nexport default video",
        "stock follows cutter",
    ),
}


def examples():
    for name, (query, old, new, expected) in CASES.items():
        hits = json.loads(run("examples", "search", query, "--json"))
        assert 1 <= len(hits) <= 3 and hits[0]["name"] == name, hits
        assert hits[0]["scope"] and hits[0]["limit"]
        assert hits[0]["verify"] == ["sw", "verify", name, "--json"]
        # Extract the bundled sources into an otherwise empty working directory.
        src = run("examples", "show", name)
        contract = name + ".json"
        bad = verify(
            changed(src, old, new), "failed", "--save-contract", contract, name=name
        )
        first = bad["firstFailure"]
        assert first["id"] == expected and first["witness"]["error"] > 0, first
        assert first["inspect"][:4] == ["sw", "inspect-motion", name, "--around"]
        assert float(first["inspect"][4]) == first["witness"]["time"]
        assert name in bad["stack"][0]["file"] and bad["stack"][0]["line"] > 0
        if name == "hold.ts":
            assert math.isclose(first["witness"]["error"], 0.015, abs_tol=1e-7)
            assert first["witness"]["time"] == 0.25
            text = run("verify", name, success=False)
            assert "pad on carrier" in text and "inspect-motion" in text
        elif name == "carve.ts":
            assert first["witness"]["from"] == 3 / 24
            assert "unsupported removal" in first["witness"]["detail"]
        elif name == "strand.ts":
            assert first["witness"]["time"] == 1 / 48
        # Repair motion only, with no relaxation of the saved rules.
        ok = verify(src, "passed", "--contract", contract, name=name)
        assert (
            ok["film"] and ok["size"] == [320, 180] and ok["fps"] == ok["frames"] == 24
        )
        assert not ok["contractConflicts"] and "firstFailure" not in ok
        assert all(
            r["samples"] and not r["missing"] and not r["failed"] for r in ok["results"]
        )
        print(name, "detected", expected, "and verified repair")
    assert json.loads(run("examples", "search", "unrelatedxyz", "--json")) == []
    assert (
        len(json.loads(run("examples", "search", "verify unrelatedxyz", "--json"))) == 3
    )
    assert "chain.ops.ts" in run("examples", "search", "falling domino physics")
    assert "surfaces.ops.ts" in run("examples", "search", "concret")
    for query, expected in [
        ("bend elbow toward guide and clamp unreachable two-link arm target", "hold.ts"),
        ("two moving filaments crossing between frames", "strand.ts"),
        ("piercing folded faces", "fold.ts"),
        ("swept ball-end cutter", "carve.ts"),
    ]:
        hits = json.loads(run("examples", "search", query, "--json"))
        assert hits[0]["name"] == expected, hits


IMPORT = 'import {rehearse} from "scenewright/rehearse";\n'


def study(rules, clock="{fps:4,duration:1}"):
    return IMPORT + "export const checks = rehearse({" + rules + "}," + clock + ");"


def coverage():
    data = verify(
        study(
            """
        later: {tolerance:0, sample:t=>t>.4 ? 1 : 0},
        earlier: {tolerance:.1, during:[.1,.65], sample:t=>t},
        sweep: {tolerance:.1, intervals:true, during:[.05,.64], sample:(t,prev)=>t-prev},
        repeated: {tolerance:0, sample:t=>t===.25||t===.75 ? 1 : 0}
    """,
            "{fps:4,duration:1,substeps:2}",
        ),
        "failed",
    )
    assert not data["film"] and data["frames"] == 4
    assert (
        data["firstFailure"]["id"] == "earlier"
        and "inspect" not in data["firstFailure"]
    )
    later, earlier, sweep, repeated = data["results"]
    # The grid stays anchored at film time zero. Exact window edges are included.
    assert later["samples"] == 7 and later["during"] == [0, 0.75]
    assert earlier["samples"] == 7 and earlier["first"]["time"] == 0.125
    assert earlier["worst"]["time"] == 0.65
    assert sweep["samples"] == 6 and sweep["first"]["from"] == 0.125
    assert sweep["first"]["time"] == 0.25 and sweep["episodes"] == 1
    assert repeated["episodes"] == repeated["failed"] == 2

    mixed = verify(
        study("data:{tolerance:0,sample:t=>t===.25 ? null : 0}"), "inconclusive"
    )
    row = mixed["results"][0]
    assert (
        row["samples"] == 3 and row["missing"] == 1 and row["unknown"]["time"] == 0.25
    )
    missing = verify(
        study("""
        invalid:{tolerance:0,sample:()=>NaN},
        exception:{tolerance:0,sample:()=>{throw Error("sensor offline")}},
        empty:{tolerance:0,intervals:true,during:[.5,.5],sample:()=>0}
    """),
        "untested",
    )
    assert all(
        r["status"] == "untested" and not r["samples"] for r in missing["results"]
    )
    assert "sensor offline" in missing["results"][1]["unknown"]["detail"]
    assert "No checks" in verify("export const x = 1", "untested")["reason"]
    assert "No measurements" in verify(study(""), "untested")["reason"]
    assert "reason" in verify(study("", "{}"), "untested")
    assert (
        "substeps"
        in verify(study("", "{fps:1,duration:1,substeps:65}"), "untested")["reason"]
    )
    assert (
        "Invalid check"
        in verify(study("x:{during:[0,2],tolerance:0,sample:()=>0}"), "untested")[
            "reason"
        ]
    )
    print("coverage, frame times, interval boundaries and missing samples passed")


NATIVE = (
    IMPORT
    + """
import {video} from "scenewright";
import {studio, type V3} from "scenewright/author";
const s = studio({world:{ground:false}});
const path = "turn/block", local:V3 = [.125,0,0];
export default video({size:[240,120],fps:4,duration:1},()=>{
    s.group("turn",{position:[0,.5,0],rotation:{keys:[[0,[0,0,0]],[1,[0,0,90]]]}});
    s.box(path,{size:[.25,.05,.05],position:[.25,0,0]});
    s.camera("main",{target:[0,.5,0],distance:2,azimuth:0,elevation:0,fov:90});
    return s.render();
});
export const checks = rehearse({
    world:{tolerance:1e-5, during:[0,1], sample:t=>{
        const [x,y,z]=s.pointAt(path,t,local), a=Math.PI*t/2;
        return Math.hypot(x-.375*Math.cos(a),y-.5-.375*Math.sin(a),z);
    }},
    // At 2 m distance and 90 degrees vertical FOV, .375 m subtends 11.25 px.
    projection:{tolerance:1e-4,unit:"px",during:[0,1],sample:t=>{
        const [x,y,z]=s.screenAt(path,t,local), a=Math.PI*t/2;
        if (Math.abs(z-2)>1e-5) throw Error("incorrect camera depth");
        return Math.hypot(x-120-11.25*Math.cos(a),y-60+11.25*Math.sin(a));
    }}
});
"""
)


def native_and_contracts():
    rule = "required.json"
    result = verify(NATIVE, "passed", "--save-contract", rule)
    saved = (work / rule).read_bytes()
    assert all(
        r["nativePaths"] == ["turn/block"] and r["samples"] == 5
        for r in result["results"]
    )
    assert "occlusion" in result["coverage"]
    verify(NATIVE, "untested", "--save-contract", rule)
    assert saved == (work / rule).read_bytes()
    for old, new, conflict in [
        ("tolerance:1e-5", "tolerance:.1", "changed requirement world"),
        ("world:{tolerance", "replacement:{tolerance", "missing check world"),
        ("during:[0,1], sample", "during:[0,.5], sample", "changed requirement world"),
        ('"turn/block"', '"turn/other"', "changed requirement projection"),
        ("fps:4", "fps:5", "fps changed"),
        ("size:[240,120]", "size:[244,120]", "size changed"),
    ]:
        changed_report = verify(changed(NATIVE, old, new), "failed", "--contract", rule)
        assert conflict in changed_report["contractConflicts"], changed_report
    missing = verify(
        changed(NATIVE, "s.pointAt(path,", 's.pointAt("absent",'), "untested"
    )
    assert "absent" in missing["results"][0]["unknown"]["detail"]
    assert missing["results"][1]["status"] == "passed"
    duplicate_clock = changed(NATIVE, "    }}\n});", "    }}\n},{fps:4,duration:1});")
    assert "film clock" in verify(duplicate_clock, "untested")["reason"]
    assert saved == (work / rule).read_bytes()
    print("native parent transforms, camera projection and frozen requirements passed")


with tempfile.TemporaryDirectory(prefix="sw-rehearse-") as folder:
    work = Path(folder)
    examples()
    coverage()
    native_and_contracts()
