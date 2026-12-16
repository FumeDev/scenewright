# /// script
# requires-python = ">=3.11"
# dependencies = ["httpx>=0.28,<0.29","python-dotenv>=1.2,<2"]
# ///
"""As submissions arrive, judge isolated films and unordered pairs in separate studies.
Combine locked data only after checking exact clip identities and matching protocols."""

import argparse
import csv
import itertools
import os
import shutil
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from evaluate import report
from preference_integrity import inspect_all, inspection_data
from preference_judge import MODEL, freeze, judge
from preference_media import digest, prepare, read, sha
from run import TOOLS


def stage(folder, paths):
    folder.mkdir(parents=True, exist_ok=True)
    table = folder / "entries.csv"
    with table.open("w") as stream:
        out = csv.writer(stream)
        out.writerow(["path", "engine"])
        for p in paths:
            r = read(p / "result.json")
            if (
                r["tool"] == "scenewright"
                and r["revision"] != "ad4b8688e846a7b1f19438591c6e39dec4818cd2"
            ):
                raise ValueError("Expected the 0.0.5 release")
            label = {
                "scenewright": "SceneWright 0.0.5",
                "blender": "Blender MCP",
                "hyperframes": "HyperFrames",
            }[r["tool"]]
            out.writerow([os.path.relpath(p, folder), label])
    prepare(folder, results=[table], single=len(paths) == 1)
    return read(folder / "manifest.json")


def grade_shard(folder, paths):
    data = stage(folder, paths)
    if len(paths) == 1:
        # Keep media single-use until each pass completes.
        for art in (False, True):
            inspect_all(folder, art=art, jobs=1)
            if not inspection_data(folder, data, art=art):
                raise ValueError("Incomplete film inspection")
    else:
        judge(folder, MODEL, 2)
        for pair in data["pairs"]:
            for k in ("forward", "reverse", "audit"):
                if not (
                    folder / "judgments" / MODEL / pair["id"] / (k + ".json")
                ).is_file():
                    raise ValueError("Incomplete pair")
    print("Complete", folder.name, flush=True)


def combine(root, shards, *, frontier=False):
    target = root / "review"
    target.mkdir(exist_ok=True)
    clips = {}
    protocols = {}
    pairs = []
    merged = None
    briefs = {}
    for folder in sorted(shards):
        d = read(folder / "manifest.json")
        identity = {k: d[k] for k in ("seed", "briefs")}
        if frontier:
            for brief in identity.pop("briefs"):
                if briefs.setdefault(brief["id"], brief) != brief:
                    raise ValueError("Different briefs")
        if merged is None:
            merged = identity
        elif merged != identity:
            raise ValueError("Different briefs")
        for c in d["clips"]:
            if (
                clips.setdefault(c["id"], c) != c
                or sha(folder / c["muted"]) != c["muted_sha256"]
            ):
                raise ValueError("Changed film")
            for field in ("muted", "poster"):
                path = target / c[field]
                path.parent.mkdir(exist_ok=True)
                if not path.exists():
                    os.link(folder / c[field], path)
                if sha(path) != sha(folder / c[field]):
                    raise ValueError("Media mismatch")
        pairs += d["pairs"]
        for name in ["judgments"] if d["pairs"] else ["integrity", "phases"]:
            base = folder / name / MODEL
            policy = read(base / "protocol.json")
            if (
                policy.pop("manifest") != digest(d)
                or protocols.setdefault(name, policy) != policy
            ):
                raise ValueError("Study protocol changed")
            shutil.copytree(
                base,
                target / name / MODEL,
                dirs_exist_ok=True,
                ignore=shutil.ignore_patterns("protocol.json"),
            )
    if frontier:
        merged["briefs"] = [briefs[i] for i in sorted(briefs)]
    for brief in merged["briefs"]:
        ids = {k for k, c in clips.items() if c["prompt"] == brief["id"]}
        matches = [p for p in pairs if p["prompt"] == brief["id"]]
        if (
            len(ids) != 3
            or len(matches) != 3
            or {frozenset([p["a"], p["b"]]) for p in matches}
            != {frozenset(ab) for ab in itertools.combinations(ids, 2)}
        ):
            raise ValueError("Incomplete pairs")
    if not frontier and len(clips) != 3:
        raise ValueError("Need three films and three distinct pairs")
    data = dict(merged, clips=list(clips.values()), pairs=pairs)
    freeze(target / "manifest.json", data)
    for k, v in protocols.items():
        freeze(target / k / MODEL / "protocol.json", dict(v, manifest=digest(data)))
    return report(target)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path)
    args = parser.parse_args()
    os.umask(0o077)
    root = args.root.resolve()
    films = [root / ("11-" + t) for t in TOOLS]
    shards = {}
    with ThreadPoolExecutor(6) as pool:
        while len(shards) < 6:
            ready = []
            for p in films:
                try:
                    r = read(p / "result.json")
                except (FileNotFoundError, ValueError):
                    continue
                if r["status"] == "ok":
                    ready.append(p)
                elif r["status"] != "started":
                    raise RuntimeError("Check " + str(p))
            for n in (1, 2):
                for paths in itertools.combinations(ready, n):
                    name = root / ("stage-" + "-".join(p.name[3:] for p in paths))
                    if name not in shards:
                        print("Starting", name, flush=True)
                        shards[name] = pool.submit(grade_shard, name, paths)
            if len(shards) < 6:
                time.sleep(5)
        for f in shards.values():
            f.result()
    combine(root, shards)


if __name__ == "__main__":
    main()
