# /// script
# requires-python = ">=3.11"
# dependencies = ["httpx>=0.28,<0.29","python-dotenv>=1.2,<2"]
# ///
"""Tiny offline controls or independent, capped Astra edits. No cloud machines or video exports."""

import argparse
import concurrent.futures
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile
import time
from dataclasses import dataclass

from preference_judge import MODEL, credential

ROOT = Path(__file__).resolve().parents[2]
SW = ROOT / "target/release/sw"


@dataclass(frozen=True)
class Case:
    query: str
    task: str
    # Only this function signature and broken return expression are given to the model.
    stub: str
    broken: str
    control: str
    oracle: str
    docs: tuple[str, ...] = ()


CASES = {
    "grip": Case(
        "hold a moving surface",
        "Keep a rotating clamp's local tooth on the moving mark during window. Return the corrected pose. Use a 0.1s blend before and after the hold.",
        "function seat(t:number, raw:RigidPose, tooth:V3, mark:V3, window:[number,number])",
        "raw",
        "pinPoint({time:t,pose:raw,local:tooth,target:mark,hold:window,blend:.1})",
        """const tooth:V3=[.03,-.065,0],mark:V3=[t*.3,.08,t*.2];
        const raw:RigidPose={position:[0,.2,0],rotation:[35*t,20,-60*t]};
        const p=seat(t,raw,tooth,mark,[.25,.75]);
        if (t<=.15 || t>=.85) return dist(p.position,raw.position);
        if (t<.25 || t>.75) {
          // The 20 Hz grid samples both 100 ms blends halfway.
          return Math.abs(dist(pointAt(p,tooth),mark)-dist(pointAt(raw,tooth),mark)/2);
        }
        return contactError(pointAt(p,tooth),mark);""",
    ),
    "reach": Case(
        "joint reach",
        "Return the two-link solution with a bend toward guide, clamping impossible distances. Preserve its reach error and joint positions.",
        "function solve(base:V3,goal:V3,guide:V3,bones:[number,number])",
        "{end:goal,elbow:base,error:0}",
        "reach({root:base,target:goal,pole:guide,lengths:bones})",
        """const base:V3=[.1,.1,.1], goal:V3=[.1+t,.1,.1];
        const q=solve(base,goal,[.1,.9,.1],[.3,.2]);
        return Math.max(Math.abs(dist(base,q.elbow)-.3),Math.abs(dist(q.end,q.elbow)-.2),
          Math.abs(q.error-Math.max(0,t-.5,.1-t)),Math.abs(q.error-dist(q.end,goal)),.1-q.elbow[1]);""",
    ),
    "cable": Case(
        "flexible cord length",
        "Both ends of the articulated cord must follow their respective straight guides. Keep each segment length while turning. Return the array of positions.",
        "function cable(start:V3[],finish:V3[],phase:number)",
        "start",
        "strandPose(start,finish,phase,{pinEnd:true})",
        """const a:V3[]=[[0,0,0],[.2,0,0],[.4,0,0],[.6,0,0]];
        const b:V3[]=[[0,0,.1],[0,.2,.1],[0,.4,.1],[0,.6,.1]];
        const p=cable(a,b,t);
        return Math.max(dist(p[0],[0,0,.1*t]),dist(p[3],[.6*(1-t),.6*t,.1*t]),
          ...p.slice(1).map((x,j)=>Math.abs(dist(x,p[j])-.2)));""",
        ("strand strandPose",),
    ),
    "sweep": Case(
        "cable crossing sweep",
        "Check two separate filaments during one linear interval. Red goes from a to b and blue from c to d. Return the strict crossing measurement, even when both endpoints are clear.",
        "function inspect(a:V3[],b:V3[],c:V3[],d:V3[])",
        "{error:0}",
        "strandCrossing(a,b,c,d)",
        """const red:V3[]=[[-1,0,0],[1,0,0]];
        const blue=(z:number):V3[]=>[[0,-1,z],[0,1,z]];
        const z=.43-t;
        return Math.abs(inspect(red,red,blue(.43),blue(z)).error-(z<0?1:0));""",
        ("strand strandCrossing",),
    ),
    "panels": Case(
        "folded panel piercing",
        "Return a measurement of strict edge-through-face penetration between disjoint triangles of the baked sheet. Ignore coplanar contact.",
        "function inspect(triangles:V3[],positions:V3[])",
        "{error:0}",
        "sheetPiercing(positions,triangles)",
        """const verts:V3[]=[[0,0,0],[1,0,0],[0,1,0],[.2,.2,1],[.2,.2,.43-t],[.4,.3,.43-t]];
        const q=inspect([[0,1,2],[3,4,5]],verts);
        return Math.abs(q.error-(t>.43?1:0));""",
    ),
    "stock": Case(
        "cut toolpath unsupported removal",
        "A stock mesh shrinks away from the cutter. Use the job and both observed height fields to return the measurement that catches this as well as regrowth.",
        "function checkCut(job:Carving,t0:number,t1:number,oldY:number[],newY:number[])",
        "{error:0}",
        "job.audit({from:t0,to:t1,before:oldY,after:newY})",
        """const job=carve({size:[.5,.1,.5],cells:[8,8],radius:.045,path:[[0,[-.1,.11,0]],[1,[.1,.11,0]]]});
        const end=job.heights(t+.01),delta=t<.2?0:t>.6?.012:-.015;
        end[0]+=delta;
        return Math.abs(checkCut(job,t,t+.01,job.heights(t),end).error-Math.abs(delta));""",
    ),
    "camera": Case(
        "hold moving camera frame",
        "Return the framing error measurement for the tip of a moving child object, including its parent. Use the local tip and a 14 pixel margin.",
        "function framing(scene:Studio,path:string,tip:V3,t:number,extent:[number,number])",
        "frameError(scene.screenAt(path,t),extent,14)",
        "frameError(scene.screenAt(path,t,tip),extent,14)",
        """const x=.18+.8*t;
        // Stationary camera one metre away at 90 degrees vertical FOV, 100 x 100.
        return Math.abs(framing(s,"root/pin",[.08,0,0],t,[100,100]).error-Math.max(0,50*x-36));""",
    ),
}

IMPORTS = """import {video,key} from "scenewright";
import {studio,type Studio} from "scenewright/author";
import {type V3,type RigidPose,pinPoint,contactError,pointAt,reach} from "scenewright/contact";
import {strandPose,strandCrossing,sheetPiercing} from "scenewright/strand";
import {type Carving,carve} from "scenewright/carve";
import {frameError,rehearse} from "scenewright/rehearse";
const dist=(p:V3,q:V3)=>Math.hypot(...p.map((x,i)=>x-q[i]));
"""
CAMERA = """const s=studio();
s.group("root",{position:key([0,[0,0,0]],[1,[.8,0,0]])});
s.sphere("root/pin",{radius:.04,position:[.1,0,0]});
s.camera("main",{target:[0,0,0],distance:1,azimuth:0,elevation:0,fov:90});
export default video({size:[100,100],duration:1,fps:20},()=>s.render());
"""


def expression(case, answer):
    # A single data-only call, no statements, string literals, imports or arbitrary names.
    if len(answer) > 400 or not re.fullmatch(r"[a-zA-Z0-9.,:(){}\s]+", answer):
        raise ValueError("Expected one helper call")
    words = set(re.findall(r"[a-zA-Z]+", answer))
    allowed = set(re.findall(r"[a-zA-Z]+", case.control))
    if (
        not words <= allowed
        or "..." in answer
        or answer.count("(") != case.control.count("(")
    ):
        raise ValueError("Outside the expression subset")
    return answer


def source(case, body):
    camera = case is CASES["camera"]
    return (
        IMPORTS
        + (CAMERA if camera else "")
        + case.stub
        + "{return ("
        + body
        + ");}\n"
        + 'export const checks=rehearse({"transfer":{tolerance:.000001,sample:t=>{'
        + case.oracle
        + "}}}"
        + ("" if camera else ",{fps:20,duration:1}")
        + ");\n"
    )


def cli(*args, cwd=ROOT):
    return subprocess.check_output([SW, *args], cwd=cwd, text=True)


def verify(folder, name, case, body, lock=False):
    (folder / name).write_text(source(case, body))
    result = subprocess.run(
        [
            SW,
            "verify",
            name,
            "--json",
            "--save-contract" if lock else "--contract",
            name + ".json",
        ],
        capture_output=True,
        cwd=folder,
        text=True,
    )
    r = json.loads(result.stdout)
    assert (result.returncode == 0) == r["passed"]
    return r


def prompt(case, bad):
    hit = json.loads(cli("examples", "search", case.query, "--json"))[0]
    demo = cli("examples", "show", hit["name"])
    docs = "\n".join(
        cli("doc", "scenewright/" + module, fn)
        for module, fn in (s.split() for s in case.docs)
    )
    skill = (
        (ROOT / "npm/skills/scenewright/SKILL.md")
        .read_text()
        .split("## Rehearse")[1]
        .split("## Choose")[0]
    )
    return f"""You are editing a small SceneWright motion study. Return JSON with one field expression, a single TypeScript expression to replace the broken return value. Only use a documented helper or method call on the existing inputs. Nested calls and object literals are fine. No statements, markdown, casts, comments, spread or imports.
Installed skill excerpt: {skill}
Search result for {case.query}: {hit}
{demo}
{docs}
Task: {case.task}
Function to fix: {case.stub} {{ return {case.broken}; }}
Initial verification: {bad["firstFailure"]["witness"]}
All symbols from the examples and API reference are already available. Use the parameter names in the function to fix."""


def cost(usage):
    d = usage.get("input_tokens_details", {})
    i, c, w, o = (
        usage["input_tokens"],
        d.get("cached_tokens", 0),
        d.get("cache_write_tokens", 0),
        usage["output_tokens"],
    )
    return ((i - c - w) * 8 + c * 0.4 + w * 10 + o * 40) / 1e6


def respond(token, name, payload, limit=1050):
    import httpx

    started = time.monotonic()
    response = httpx.post(
        "https://api.openai.com/v1/responses",
        headers={"Authorization": "Bearer " + token},
        json=dict(
            model=MODEL,
            reasoning={"effort": "medium"},
            store=False,
            input=payload,
            text={"format": {"type": "json_object"}},
            max_output_tokens=limit,
        ),
        timeout=150,
    )
    if not response.is_success:
        raise RuntimeError(f"API {response.status_code} for {name}")
    data = response.json()
    record = dict(
        task=name,
        prompt=payload,
        elapsed=time.monotonic() - started,
        model=data["model"],
        status=data["status"],
        usage=data["usage"],
        output=[
            x["text"]
            for item in data["output"]
            if item["type"] == "message"
            for x in item["content"]
            if x["type"] == "output_text"
        ],
    )
    return record


def discover(token, name, case, bad):
    # Allow three read-only CLI actions. Check the sole proposed edit against a fixed test.
    base = f"""You are working in a small local SceneWright study. Use sw examples search by physical action, choose an example or read API docs and diagnose the defect. You have at most five turns including your answer. The CLI is available via these JSON actions, one per turn:
{{"search":"short plain English query"}} returns up to three results.
{{"show":"name.ts"}} reads a returned example.
{{"doc":"module"}} lists exports of a module, e.g. contact. Optional extra field symbol for a full signature.
{{"expression":"..." ,"diagnosis":"..."}} submits a replacement TypeScript return expression and a short diagnosis. Use one documented helper call on the given inputs, optionally nested. All API symbols are in scope. No statements, literals with strings, casts, spread or imports.
Task: {case.task}
Code: {case.stub} {{ return {case.broken}; }}
sw verify --json first violation: {bad["firstFailure"]["witness"]}"""
    turns = []
    history = ""
    found = {}
    for index in range(5):
        remaining = 5 - index
        prompt = (
            base
            + history
            + f"\n{remaining} turn(s) left. "
            + ("Submit now." if remaining == 1 else "")
        )
        turn = respond(token, name, prompt, 580)
        turns.append(turn)
        try:
            obj = json.loads(turn["output"][0])
        except (ValueError, IndexError):
            break
        if not isinstance(obj, dict) or "expression" in obj or remaining == 1:
            break
        if "search" in obj and isinstance(obj["search"], str):
            query = obj["search"][:90].replace("-", " ").strip()
            hits = json.loads(cli("examples", "search", query, "--json"))[:3]
            found.update((x["name"], x) for x in hits)
            result = json.dumps(hits)
        elif str(obj.get("show")) in found:
            result = cli("examples", "show", obj["show"])[:2750]
        elif str(obj.get("doc")).removeprefix("scenewright/") in {
            "strand",
            "contact",
            "carve",
            "rehearse",
            "author",
        }:
            module = "scenewright/" + obj["doc"].removeprefix("scenewright/")
            symbol = str(obj.get("symbol", ""))
            try:
                result = cli(
                    "doc", module, *([symbol] if symbol.isidentifier() else [])
                )[:3400]
            except subprocess.CalledProcessError:
                result = "Unknown symbol. Try listing the module."
        else:
            result = (
                "No matching read-only action. Search by action or submit the repair."
            )
        history += "\nYou: " + turn["output"][0] + "\nCLI: " + result
    return dict(turns=turns, output=turns[-1]["output"])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    group = parser.add_mutually_exclusive_group()
    group.add_argument(
        "--run",
        type=Path,
        help="Paid Astra calls in a new directory. One response per task by default",
    )
    group.add_argument("--replay", type=Path, help="Recheck a saved run offline")
    parser.add_argument(
        "--discover",
        action="store_true",
        help="Use a small search, read and repair loop instead of supplying the example",
    )
    args = parser.parse_args()
    if args.discover and not args.run:
        parser.error("--discover requires --run. Replay uses the saved actions.")
    os.umask(0o077)
    out = args.run or args.replay
    if args.run:
        token = credential()
        out.mkdir(parents=True, exist_ok=False)
    with tempfile.TemporaryDirectory() as tmp:
        folder = Path(tmp)

        def trial(pair):
            name, case = pair
            file = name + ".ts"
            bad = verify(folder, file, case, case.broken, True)
            assert bad["status"] == "failed", (name, bad)
            good = verify(folder, file, case, expression(case, case.control))
            assert good["passed"], (name, good)
            if not out:
                return dict(name=name, passed=True)
            log = out / (name + ".json")
            if args.run:
                if args.discover:
                    record = discover(token, name, case, bad)
                else:
                    record = respond(token, name, prompt(case, bad))
                log.write_text(json.dumps(record, indent=2))
            record = json.loads(log.read_text())
            turns = record.get("turns", [record])
            if not turns or any(
                t.get("task") != name or t.get("status") != "completed" for t in turns
            ):
                raise ValueError(f"Incomplete or mismatched response in {log}")
            if record["output"] != turns[-1]["output"]:
                raise ValueError(f"Inconsistent final response in {log}")
            price = sum(cost(turn["usage"]) for turn in turns)
            i = sum(turn["usage"]["input_tokens"] for turn in turns)
            o = sum(turn["usage"]["output_tokens"] for turn in turns)
            try:
                raw = json.loads(record["output"][0])["expression"].strip()
                body = expression(case, raw)
                result = verify(folder, file, case, body)
            except (TypeError, ValueError, IndexError, KeyError) as e:
                result = dict(passed=False, reason=str(e))
            if args.run:
                (out / (name + ".verification.json")).write_text(
                    json.dumps(dict(before=bad, after=result), indent=2)
                )
            return dict(
                name=name,
                passed=result["passed"],
                seconds=round(sum(turn["elapsed"] for turn in turns), 2),
                output=o,
                input=i,
                usd=round(price, 6),
                answer=record["output"],
            )

        with concurrent.futures.ThreadPoolExecutor(4) as pool:
            rows = list(pool.map(trial, CASES.items()))
        config = {"extends": str(ROOT / "tsconfig.json"), "include": ["./*.ts"]}
        (folder / "tsconfig.json").write_text(json.dumps(config))
        subprocess.run([ROOT / "node_modules/.bin/tsgo", "-p", folder], check=True)
        for row in rows:
            print(row)
        print(
            sum(r["passed"] for r in rows),
            "/",
            len(rows),
            "passed. Estimated token USD",
            round(sum(r.get("usd", 0) for r in rows), 5),
        )
        if args.run:
            (out / "summary.json").write_text(json.dumps(rows, indent=2))
        if any(not x["passed"] for x in rows):
            raise SystemExit(1)


if __name__ == "__main__":
    main()
