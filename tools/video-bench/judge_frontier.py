# /// script
# requires-python = ">=3.11"
# dependencies = ["httpx>=0.28,<0.29","python-dotenv>=1.2,<2"]
# ///
"""Review submissions as they arrive. Separate single-film reads from pair votes."""

import argparse
import itertools
import os
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from frontier_rubric import CHECKS
from judge_knot import stage, combine
from preference_media import digest, read
from preference_integrity import inspect_all, inspection_data
from preference_judge import judge, freeze, MODEL
from run import TOOLS


def link_media(src, dest, c):
    (dest / "media").mkdir(parents=True, exist_ok=True)
    for k in ("poster", "muted"):
        dst = dest / c[k]
        if not dst.exists():
            os.link(src / c[k], dst)


def pair(root, i, folders):
    folder = root / (
        "stage-" + str(i) + "-" + "-".join(p.name.split("-")[-1] for p in folders)
    )
    a, b = [read(f / "manifest.json") for f in folders]
    assert a["briefs"] == b["briefs"] and a["seed"] == b["seed"]
    clips = a["clips"] + b["clips"]
    for src, c in zip(folders, clips):
        link_media(src, folder, c)
    left, right = sorted([c["id"] for c in clips], key=lambda k: digest([a["seed"], k]))
    match = dict(id=digest([left, right])[:14], prompt=i, a=left, b=right)
    freeze(folder / "manifest.json", dict(a, clips=clips, pairs=[match]))
    return folder


def review(folder):
    data = read(folder / "manifest.json")
    if data["pairs"]:
        judge(folder, MODEL, 2)
        for kind in ("forward", "reverse", "audit"):
            if not (
                folder / "judgments" / MODEL / data["pairs"][0]["id"] / (kind + ".json")
            ).exists():
                raise ValueError("Missing " + kind)
    else:
        for art in (False, True):
            inspect_all(folder, art=art, jobs=1)
            if not inspection_data(folder, data, art=art):
                raise ValueError("Missing film inspection")


def run(folder):
    print("Start", folder.name, flush=True)
    for n in range(2):
        try:
            review(folder)
            print("Complete", folder.name, flush=True)
            return
        except Exception as exc:
            print("Error", folder.name, type(exc).__name__, str(exc)[:120], flush=True)
            if n or "API 401" in str(exc) or "API 403" in str(exc):
                raise
            time.sleep(10)


def main(root, prompts):
    singles = {}
    tasks = {}
    completed = set()
    with ThreadPoolExecutor(12) as pool:
        while len(completed) < len(prompts) * 6:
            for i in prompts:
                for t in TOOLS:
                    job = root / f"{i}-{t}"
                    if job in singles:
                        continue
                    try:
                        r = read(job / "result.json")
                    except (FileNotFoundError, ValueError):
                        continue
                    if r["status"] != "ok":
                        continue
                    folder = root / ("stage-" + job.name)
                    stage(folder, [job])
                    singles[job] = folder
                    tasks[folder] = pool.submit(run, folder)
                for a, b in itertools.combinations(TOOLS, 2):
                    paths = [root / f"{i}-{t}" for t in (a, b)]
                    if (
                        all(p in singles for p in paths)
                        and root / f"stage-{i}-{a}-{b}" not in tasks
                    ):
                        folder = pair(root, i, [singles[p] for p in paths])
                        tasks[folder] = pool.submit(run, folder)
            for f, task in tasks.items():
                if f not in completed and task.done():
                    completed.add(f)
            if len(completed) < len(prompts) * 6:
                time.sleep(6)
        for task in tasks.values():
            task.result()
    combine(root, tasks, frontier=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path)
    parser.add_argument(
        "--prompts",
        type=int,
        nargs="+",
        choices=sorted(CHECKS),
        help="Brief IDs in this batch. Defaults to 12–16 or 17–21 in challenges-005.",
    )
    args = parser.parse_args()
    root = args.root.resolve()
    prompts = args.prompts or (
        range(17, 22) if root.name == "challenges-005" else range(12, 17)
    )
    if (root / "review/entries.csv").is_file():
        parser.error(
            "This study was prepared as a single batch. Resume with evaluate.py judge --out "
            + str(root / "review")
        )
    os.umask(0o077)
    main(root, sorted(set(prompts)))
