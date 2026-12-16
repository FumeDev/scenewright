# /// script
# requires-python = ">=3.11"
# dependencies = ["httpx>=0.28,<0.29","python-dotenv>=1.2,<2"]
# ///
"""Blind, single-delivery Astra inspections. Keep the archived study immutable."""

import argparse
import csv
import os
import time
from concurrent.futures import ThreadPoolExecutor

import frontier_rubric as frontier
import knot_rubric as knot
from preference_integrity import inspect_all, inspection_data
from preference_judge import MODEL, freeze
from preference_media import (
    ACTIVE_BATCHES,
    BASE,
    DEFAULT,
    prepare,
    read,
    sha,
    asset_brief,
)


def source(i):
    return next(
        BASE / d / "review"
        for d in ACTIVE_BATCHES
        if (BASE / d / f"{i}-scenewright/result.json").is_file()
    )


def score(root, c):
    i = c["prompt"]
    d = root / "integrity" / MODEL / c["id"]
    reports = [read(d / f"{n}.json") for n in range(3)]
    if not all(r["coverage"]["passed"] and r["coverage"]["detail"] for r in reports):
        raise ValueError("Native video coverage failed")
    individual = [r["result"] for r in reports]
    summary = knot.score(individual) if i == 11 else frontier.score(i, individual)
    return dict(
        prompt=i,
        engine=c["name"],
        **summary,
        samples=[r["coverage"]["samples"] for r in reports],
        seconds=c["time"],
        cost=c["cost"],
        video=os.path.relpath(root / c["muted"], BASE),
        hash=c["sha256"],
        receipts=os.path.relpath(d, BASE),
    )


def archive(out):
    data = read(DEFAULT / "manifest.json")
    if len(inspection_data(DEFAULT, data)) != 33:
        raise ValueError("Missing archived reports")
    films = [score(DEFAULT, c) for c in data["clips"]]
    if {(f["prompt"], f["engine"]) for f in films} != {
        (i, n)
        for n in ["Blender MCP", "HyperFrames", "SceneWright 0.0.5"]
        for i in range(11, 22)
    }:
        raise ValueError("Archive mismatch")
    with (DEFAULT / "frontier.csv").open() as handle:
        for entry in csv.DictReader(handle):
            f = next(
                r
                for r in films
                if r["prompt"] == int(entry["brief"]) and r["engine"] == entry["engine"]
            )
            if abs(f["final"] - float(entry["score"])) > 1e-6:
                raise ValueError("Grade mismatch")
    for c in data["clips"]:
        if (
            sha(DEFAULT / c["muted"]) != c["muted_sha256"]
            or sha(DEFAULT / c["video"]) != c["sha256"]
        ):
            raise ValueError("Archived video changed")
    freeze(out / "archived.json", films)
    print("Verified all 33 archived deliveries and scores", flush=True)


def grade(folder, i, wait=False):
    job = folder / f"{i}-scenewright"
    while True:
        try:
            status = read(job / "result.json")["status"]
        except (FileNotFoundError, ValueError):
            status = "waiting"
        if status == "ok":
            break
        if status == "failed" or not wait:
            raise ValueError(f"Undelivered {i}, {status}")
        time.sleep(12)
    root = folder / f"screen-{i}"
    root.mkdir(exist_ok=True)
    file = root / "entry.csv"
    file.write_text(f"path,engine\n../{job.name},SceneWright {folder.name}\n")
    public = read(job / "result.json").get("track") == "public-assets"
    prepare(root, results=[file], single=True, public_assets=public)
    data = read(root / "manifest.json")
    if len(data["clips"]) != 1:
        raise ValueError("Need a single submission")
    c = data["clips"][0]
    original = source(i)
    old = read(original / "manifest.json")
    expected = [b for b in old["briefs"] if b["id"] == i]
    if public:
        expected[0]["brief"] = asset_brief(expected[0]["brief"])
    if data["briefs"] != expected:
        raise ValueError("Different brief")
    inspect_all(root, jobs=1)
    if len(inspection_data(root, data)) != 1:
        raise ValueError("Missing verified reads")
    policies = [
        read(p / "integrity" / MODEL / "protocol.json") for p in [original, root]
    ]
    for policy in policies:
        policy.pop("manifest")
    if policies[0] != policies[1]:
        raise ValueError("Different scoring policy")
    result = score(root, c)
    if public:
        result["track"] = "public-assets"
    freeze(root / "grade.json", result)
    print("Score", i, result["final"], result["caps"], result["scores"], flush=True)


def main():
    os.umask(0o077)
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("name")
    p.add_argument("ids", type=int, nargs="*")
    p.add_argument("--wait", action="store_true")
    p.add_argument("--jobs", type=int, default=3)
    p.add_argument("--archive", action="store_true")
    args = p.parse_args()
    if (
        not args.name.replace("-", "").isalnum()
        or not all(i in range(11, 22) for i in args.ids)
        or len(args.ids) != len(set(args.ids))
    ):
        p.error("Use a simple run name and unique hard prompt numbers")
    folder = BASE / "climb" / args.name
    if args.archive:
        archive(folder)
    with ThreadPoolExecutor(args.jobs) as pool:
        list(pool.map(lambda i: grade(folder, i, args.wait), args.ids))


if __name__ == "__main__":
    main()
