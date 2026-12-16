"""Assemble the active benchmark offline, preserving original ballot orientation."""

import itertools
import os
import shutil

from preference_judge import MODEL, freeze
from preference_media import ACTIVE_BATCHES, BASE, briefs, digest, prepare, read, sha


def merge_protocol(target, source):
    for key, value in source.items():
        if key in ("checks", "plans", "focus", "frontier", "caps"):
            merge_protocol(target.setdefault(key, {}), value)
        elif target.setdefault(key, value) != value:
            raise ValueError(f"Incompatible judge protocols at {key}")


def assemble(root, seed):
    sources = [BASE / name / "review" for name in ACTIVE_BATCHES]
    if not all((s / "manifest.json").exists() for s in sources):
        if (root / "manifest.json").exists():
            raise ValueError("Missing source review for frozen active study")
        return prepare(root, seed)
    active = briefs()
    data = dict(seed=seed, briefs=[], clips=[], pairs=[])
    policies = {k: {} for k in ("integrity", "phases", "judgments")}
    assets = []
    origins = {}
    for src in sources:
        m = read(src / "manifest.json")
        fingerprint = digest(m)
        if m["seed"] != seed:
            raise ValueError("Use a new --out for a different seed")
        origins[src.parent.name] = fingerprint
        for b in m["briefs"]:
            i = b["id"]
            if i not in active or b != {
                k: v for k, v in active[i].items() if k != "original"
            }:
                raise ValueError(f"Unexpected or changed brief {i}")
            data["briefs"].append(b)
        for c in m["clips"]:
            clip = c.copy()
            for key in ("video", "source", "events", "session"):
                clip[key] = os.path.relpath((src / c[key]).resolve(strict=True), root)
            for key in ("muted", "poster"):
                assets.append((src / c[key], root / c[key]))
            if sha(src / c["muted"]) != c["muted_sha256"]:
                raise ValueError("Changed review media")
            data["clips"].append(clip)
        data["pairs"].extend(m["pairs"])
        for kind, policy in policies.items():
            proto = read(src / kind / MODEL / "protocol.json")
            if proto.pop("manifest") != fingerprint:
                raise ValueError("Judge protocol belongs to another study")
            merge_protocol(policy, proto)
    if sorted(b["id"] for b in data["briefs"]) != sorted(active):
        raise ValueError("Incomplete active set")
    for i in active:
        clips = [c for c in data["clips"] if c["prompt"] == i]
        pairs = [p for p in data["pairs"] if p["prompt"] == i]
        expected = {
            frozenset(ab) for ab in itertools.combinations([c["id"] for c in clips], 2)
        }
        if (
            len(clips) != 3
            or {c["engine"] for c in clips} != {"sw", "blender", "hyperframes"}
            or len(pairs) != 3
            or {frozenset((p["a"], p["b"])) for p in pairs} != expected
        ):
            raise ValueError(f"Incomplete matrix for brief {i}")
    if len(data["clips"]) != 3 * len(active) or len(data["pairs"]) != 3 * len(active):
        raise ValueError("Unexpected records outside the active set")
    freeze(root / "manifest.json", data)
    freeze(root / "origins.json", origins)
    for source, dest in assets:
        dest.parent.mkdir(exist_ok=True, parents=True)
        if not dest.exists():
            os.link(source, dest)
        elif not source.samefile(dest) and sha(source) != sha(dest):
            raise ValueError("Changed active media")
    for kind, policy in policies.items():
        out = root / kind / MODEL
        freeze(out / "protocol.json", dict(policy, manifest=digest(data)))
        for src in sources:
            shutil.copytree(
                src / kind / MODEL,
                out,
                dirs_exist_ok=True,
                ignore=shutil.ignore_patterns("protocol.json"),
            )
    print(
        len(data["clips"]),
        "videos,",
        len(data["pairs"]),
        "pairs,",
        len(active),
        "active briefs",
    )
