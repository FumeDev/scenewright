"""Blind pair statistics. Inputs are already mapped back to canonical A and B.

A repeated presentation is a robustness check, never a second independent judge.
The primary AI table excludes unresolved comparisons. The sensitivity table
uses fractional predictions from every available presentation, including flips.
Human preferences always come directly from votes, including split decisions.
"""

from collections import Counter, defaultdict
from itertools import combinations
import random
from statistics import fmean

POINT = {"A": 1.0, "B": 0.0, "tie": 0.5}
NAMES = {
    "sw": "SceneWright · latest",
    "blender": "Blender MCP",
    "hyperframes": "HyperFrames",
}
DEVELOPMENT = {1, 6, 8}
BOOTSTRAP_SEED = 1843


def _mean(values):
    values = list(values)
    return fmean(values) if values else None


def _by(rows, field):
    groups = defaultdict(list)
    for row in rows:
        groups[row[field]].append(row)
    return groups


def outcome(rows):
    """Require a complete, unanimous prediction in both orders per model."""
    if not rows:
        return "unavailable"
    for pair in _by(rows, "model").values():
        if len(pair) != 2 or {r["reverse"] for r in pair} != {False, True}:
            return "unavailable"
    choices = {row["choice"] for row in rows}
    if not choices.issubset(POINT):
        return "unavailable"
    return choices.pop() if len(choices) == 1 else "unstable"


def _counts(rows):
    counts = Counter(row["choice"] for row in rows)
    return {key: counts[key] for key in (*POINT, "skip", "unavailable")}


def _forecast(rows, models):
    groups = _by(rows, "model")
    statuses = {m: outcome(groups.get(m, [])) for m in models}
    status = outcome(rows) if set(groups) == set(models) else "unavailable"
    return {
        "status": status,
        "share": POINT.get(status),
        "all_orders_share": _mean(
            _mean(POINT[r["choice"]] for r in group if r["choice"] in POINT)
            for group in groups.values()
            if any(r["choice"] in POINT for r in group)
        ),
        "counts": _counts(rows),
        "models": statuses,
    }


def _poll(rows):
    counts = _counts(rows)
    valid = sum(counts[k] for k in POINT)
    status = "unavailable"
    if valid:
        status = _majority(counts) or "unstable"
    return {
        "counts": counts,
        "valid": valid,
        "share": _mean(POINT[r["choice"]] for r in rows if r["choice"] in POINT),
        "status": status,
        "orders": {
            str(order): _counts(r for r in rows if r["reverse"] == order)
            for order in (False, True)
        },
    }


def _summary(entries):
    """Aggregate opponents within each brief before giving briefs equal weight."""
    by_prompt = defaultdict(list)
    counts = Counter()
    for prompt, result, side in entries:
        status = result["status"]
        value = result["share"]
        if value is not None:
            by_prompt[prompt].append(value if side == "A" else 1 - value)
        if status in ("A", "B"):
            counts["wins" if status == side else "losses"] += 1
        elif status == "tie":
            counts["ties"] += 1
        elif status == "unavailable":
            counts["missing"] += 1
        else:
            counts["unstable"] += 1
    return {
        "share": _mean(fmean(xs) for xs in by_prompt.values()),
        "briefs": len(by_prompt),
        "pairs": sum(map(len, by_prompt.values())),
        "total": sum(counts.values()),
        **{
            key: counts[key]
            for key in ("wins", "losses", "ties", "unstable", "missing")
        },
    }


def _table(groups):
    rows = [dict(name=k, **_summary(v)) for k, v in groups.items()]
    return sorted(
        rows, key=lambda r: (r["share"] is None, -(r["share"] or 0), r["name"])
    )


def _cycles(data, results):
    edges = set()
    for pair in data["pairs"]:
        winner = results[pair["id"]]["status"]
        if winner in ("A", "B"):
            a, b = pair["a"], pair["b"]
            edges.add((a, b) if winner == "A" else (b, a))
    for prompt, group in _by(data["clips"], "prompt").items():
        for a, b, c in combinations(sorted(r["id"] for r in group), 3):
            for x, y in ((b, c), (c, b)):
                if {(a, x), (x, y), (y, a)} <= edges:
                    yield {"prompt": prompt, "cycle": [a, x, y]}


def _tables(data, results):
    clips = {c["id"]: c for c in data["clips"]}
    sw_prompts = defaultdict(set)
    external = defaultdict(set)
    for c in clips.values():
        if c["engine"] == "sw":
            sw_prompts[c["name"]].add(c["prompt"])
        else:
            external[c["prompt"]].add(c["engine"])
    common = set.intersection(*sw_prompts.values()) if sw_prompts else set()
    common = {i for i in common if external[i] == {"blender", "hyperframes"}}
    full = {cid: [] for cid in clips}
    versions = {name: [] for name in sw_prompts}
    latest = defaultdict(list)
    for pair in data["pairs"]:
        result = results[pair["id"]]
        i = pair["prompt"]
        for side, peer in (("A", "b"), ("B", "a")):
            clip = clips[pair[side.lower()]]
            other = clips[pair[peer]]
            entry = (i, result, side)
            full[clip["id"]].append(entry)
            if (
                (clip["engine"] != "sw" or clip["latest"])
                and (other["engine"] != "sw" or other["latest"])
                and clip["engine"] != other["engine"]
            ):
                latest[NAMES[clip["engine"]]].append(entry)
            if i in common and clip["engine"] == "sw" and other["engine"] != "sw":
                versions[clip["name"]].append(entry)
    return {
        "leaderboard": _table(latest),
        "versions": _table(versions),
        "version_prompts": sorted(common),
        "clips": {cid: _summary(xs) for cid, xs in full.items()},
        "cycles": list(_cycles(data, results)),
    }


def _old(a, b):
    """Use one common panel only. Prefer verified, then original, then others."""

    def scores(c):
        if c.get("scores"):
            return c["scores"]
        return (
            {c["panel"]: c["old"]}
            if c.get("panel") and c.get("old") is not None
            else {}
        )

    x, y = scores(a), scores(b)
    for panel in sorted(
        x.keys() & y.keys(), key=lambda p: (p != "verified", p != "original", p)
    ):
        if x[panel] is None or y[panel] is None:
            continue
        delta = x[panel] - y[panel]
        return "tie" if abs(delta) <= 1e-6 else ("A" if delta > 0 else "B")
    return None


def _majority(counts):
    n = sum(counts[c] for c in POINT)
    return next((c for c in POINT if 2 * counts[c] > n), None)


def _leave_one_out(counts):
    """Each valid human is held out once. Abstain if no majority remains."""
    hits = total = 0
    for label in POINT:
        n = counts[label]
        if n:
            rest = {k: counts[k] - int(k == label) for k in POINT}
            majority = _majority(rest)
            if majority:
                total += n
                hits += n * (label == majority)
    return hits / total if total else None


def _estimate(samples):
    """Macro-average with a percentile interval sampled by whole brief."""
    means = [fmean(samples[p]) for p in sorted(samples) if samples[p]]
    if len(means) < 2:
        return _mean(means), None
    rng = random.Random(BOOTSTRAP_SEED)
    draws = sorted(fmean(rng.choices(means, k=len(means))) for _ in range(1000))
    return fmean(means), [draws[24], draws[974]]


def _calibrate(data, forecasts, polls, dev):
    """Use identical comparable pairs for each method, with separate coverage.

    An order conflict forecasts 50% for share error. It contributes no correct
    three-way choices (it is not a human tie), and counts as an abstention.
    """
    clips = {c["id"]: c for c in data["clips"]}
    samples = defaultdict(lambda: defaultdict(list))
    tally = Counter()
    disagreements = []
    evaluated = set()
    for pair in data["pairs"]:
        prompt, pid = pair["prompt"], pair["id"]
        if (prompt in DEVELOPMENT) != dev:
            continue
        tally["total"] += 1
        pred, poll = forecasts[pid]["status"], polls[pid]
        if pred == "unstable":
            tally["unstable"] += 1
        elif pred == "unavailable":
            tally["missing"] += 1
        if not poll["valid"]:
            continue
        tally["reviewed"] += 1
        old = _old(clips[pair["a"]], clips[pair["b"]])
        if old is None or pred == "unavailable":
            continue
        tally["pairs"] += 1
        tally["votes"] += poll["valid"]
        evaluated.add(prompt)
        counts = poll["counts"]
        majority = _majority(counts)
        if majority and pred != majority:
            disagreements.append(pid)
        loo = _leave_one_out(counts)
        if loo is not None:
            samples["leave_one_out"][prompt].append(loo)
        for method, label in (("proposed", pred), ("old", old), ("neutral", "tie")):
            samples[method, "agreement"][prompt].append(
                counts.get(label, 0) / poll["valid"]
            )
            samples[method, "mae"][prompt].append(
                abs(POINT.get(label, 0.5) - poll["share"])
            )
            if majority:
                samples[method, "majority_disagreement"][prompt].append(
                    int(label != majority)
                )
        for metric in ("agreement", "mae"):
            samples["change", metric][prompt].append(
                samples["proposed", metric][prompt][-1]
                - samples["old", metric][prompt][-1]
            )
        tally["abstained"] += int(pred == "unstable")

    metrics = {}
    for method in ("proposed", "old", "neutral", "change"):
        row = {}
        for metric in ("agreement", "mae", "majority_disagreement"):
            if method == "change" and metric == "majority_disagreement":
                continue
            row[metric], row[metric + "_ci95"] = _estimate(samples[method, metric])
        metrics[method] = row if tally["pairs"] else None
    return {
        **{
            k: tally[k]
            for k in (
                "pairs",
                "votes",
                "reviewed",
                "total",
                "unstable",
                "missing",
                "abstained",
            )
        },
        "briefs": len(evaluated),
        "metrics": metrics,
        "human_leave_one_out": _estimate(samples["leave_one_out"])[0],
        "majority_disagreements": disagreements,
    }


def _model_report(data, rows, models, polls):
    grouped = _by(rows, "pair")
    forecasts = {p["id"]: _forecast(grouped[p["id"]], models) for p in data["pairs"]}
    all_orders = {
        pid: dict(r, share=r["all_orders_share"]) for pid, r in forecasts.items()
    }
    sizes = Counter(r["status"] for r in forecasts.values())
    available = len(forecasts) - sizes["unavailable"]
    position = Counter()
    for group in grouped.values():
        if outcome(group) != "unstable":
            continue
        choices = {
            ("second" if r["reverse"] == (r["choice"] == "A") else "first")
            if r["choice"] in ("A", "B")
            else "tie"
            for r in group
        }
        position[next(iter(choices)) if len(choices) == 1 else "mixed"] += 1
    return {
        **_tables(data, forecasts),
        "pair_results": forecasts,
        "sensitivity": _tables(data, all_orders),
        "order": {
            "available": available,
            "missing": sizes["unavailable"],
            "unstable": sizes["unstable"],
            "split_positions": dict(position),
            "instability_rate": sizes["unstable"] / available if available else None,
            "first_position_share": _mean(
                1 - POINT[r["choice"]] if r["reverse"] else POINT[r["choice"]]
                for r in rows
                if r["choice"] in POINT
            ),
        },
        "calibration": {
            "pilot": _calibrate(data, forecasts, polls, False),
            "development": _calibrate(data, forecasts, polls, True),
            "policy": "Pilot only. Development briefs 1, 6 and 8 excluded from pilot. "
            "Each pair and then each brief weighted equally. Shared prior panel only, "
            "scores within 0.000001 tied. Unstable predictions count as abstentions "
            "with zero exact agreement and 50% share. Neutral always predicts tie. "
            "Change is proposed minus old. 95% intervals resample whole briefs.",
        },
    }


def summarize(data, votes, humans):
    """Return JSON-compatible AI forecasts, human preferences and calibration."""
    votes, humans = list(votes), list(humans)
    pids = {p["id"] for p in data["pairs"]}
    for rows, identity, allowed in (
        (votes, ("model", "reverse"), {"A", "B", "tie", "unavailable"}),
        (humans, ("voter",), {"A", "B", "tie", "skip"}),
    ):
        seen = set()
        for row in rows:
            key = (row["pair"], *(row[k] for k in identity))
            if key in seen or key[0] not in pids or row["choice"] not in allowed:
                raise ValueError(f"Duplicate or invalid ballot for pair {key[0]}")
            seen.add(key)
    human_rows = _by(humans, "pair")
    polls = {pid: _poll(human_rows[pid]) for pid in sorted(pids)}
    models = _by(votes, "model")
    return {
        **_model_report(data, votes, models, polls),
        "by_model": {
            model: _model_report(data, rows, [model], polls)
            for model, rows in models.items()
        },
        "human": {
            **_tables(data, polls),
            "pair_results": polls,
            "votes": sum(poll["valid"] for poll in polls.values()),
            "skips": sum(poll["counts"]["skip"] for poll in polls.values()),
            "pairs": sum(poll["valid"] > 0 for poll in polls.values()),
            "voters": len({r["voter"] for r in humans if r["choice"] in POINT}),
        },
    }


def apply_integrity(data, stats, checks, phases=None):
    phases = phases or {}
    from preference_integrity import decision, POLICY

    polls = stats["human"]["pair_results"]
    results = {}
    for p in data["pairs"]:
        raw = stats["pair_results"][p["id"]]
        verdict = decision(
            checks.get(p["a"]),
            checks.get(p["b"]),
            raw["status"],
            phases.get(p["a"]),
            phases.get(p["b"]),
        )
        results[p["id"]] = dict(
            verdict, share=POINT.get(verdict["status"]), raw=raw["status"]
        )
    sensitivity = {
        pid: dict(
            r,
            share=(
                stats["pair_results"][pid]["all_orders_share"]
                if r["status"] == "unstable"
                else r["share"]
            ),
        )
        for pid, r in results.items()
    }
    return {
        **_tables(data, results),
        "policy": POLICY,
        "basis": dict(Counter(x["basis"] for x in results.values())),
        "pair_results": results,
        "sensitivity": _tables(data, sensitivity),
        "calibration": {
            "pilot": _calibrate(data, results, polls, False),
            "development": _calibrate(data, results, polls, True),
            "policy": stats["calibration"]["policy"],
        },
    }
