"""The Impossible Knot. Fixed scoring policy for prompt 11."""

from statistics import median

WEIGHTS = dict(knot=30, continuity=25, manipulation=20, realism=15, camera=10)
CAPS = dict(no_bow=4, substitution=3, self_pass=5, bad_undo=6, concealment=4)
CRITERIA = {
    "half_knot": "Trace crimson crossing over blue, through and under, then tightening against the tongue. Do the tails actually thread?",
    "bow": "Track the red bight, blue wrap and blue bight through the opening. Verify two distinct loops and two free tails persist after release and on reverse view.",
    "undo": "Pull the free blue tail. Does the blue loop collapse first, release red and leave the original half-knot?",
    "continuity": "Track the same continuous two-color cord, thickness, length, slack, gravity, collisions, self-intersections, tension and attachments.",
    "manipulation": "Four connected articulated arms, fingers open, make contact, carry and release the correct parts. Check for floating, sliding or self-propelled laces.",
    "presentation": "Cream leather sneaker, braided cotton, metallic aglets, detailed lab, realistic macro lighting, shadows, 120 degree continuous orbit and unobstructed action.",
}
FOCUS = "Replay a decisive passage at 10–21s and the undo at 25–30s, separately at >=12 fps. Follow both ends and distinguish a graphic bow silhouette from actual threading. Give no credit for unseen steps."
EXTRA = """
For this brief also return two additional top-level JSON fields. First, "scores" with keys knot, continuity, manipulation, realism, camera. Each is an integer from 0 to 10 independent of any cap. Evaluate knot formation and undo together, physical continuity and collision integrity, robotic manipulation and contact, visual realism and material detail, cinematography and motion taste respectively. 0 absent, 2 token attempt, 4 recognizable but substantially broken, 6 partially convincing with material errors, 8 convincing with minor issues, 10 flawless. Judge taste separately from compliance.
Second, "faults" with exactly five keys. Each maps to {"present":true,"interval":[0,1],"evidence":"visible reason"}. Use false when absent, null when uncertain. no_bow = no recognizable completed bow even in silhouette. substitution = a bow visibly replaces prior geometry by a swap instead of tying. self_pass = a segment visibly passes through another segment of the cord, beyond ordinary projected crossing. bad_undo = incorrect or missing untying. concealment = hidden cut or clear concealment of difficult motion. Do not infer invisible code, deliberate intent or physical correctness from appearance alone.
"""


def validate(result, duration):
    from preference_judge import valid_interval

    scores = result["scores"]
    if set(scores) != set(WEIGHTS) or any(
        type(x) is not int or not 0 <= x <= 10 for x in scores.values()
    ):
        raise ValueError("Invalid knot scores")
    faults = result["faults"]
    if set(faults) != set(CAPS):
        raise ValueError("Missing knot flags")
    for f in faults.values():
        if (
            (f["present"] is not None and type(f["present"]) is not bool)
            or not valid_interval(f["interval"], duration)
            or not isinstance(f["evidence"], str)
            or not f["evidence"].strip()
        ):
            raise ValueError("Invalid fault evidence")


def score(reports):
    if len(reports) != 3:
        raise ValueError("Require three blind reads")
    scores = {k: median(r["scores"][k] for r in reports) for k in WEIGHTS}
    raw = sum(scores[k] * v for k, v in WEIGHTS.items()) / 100
    votes = {k: sum(r["faults"][k]["present"] is True for r in reports) for k in CAPS}
    caps = {k: CAPS[k] for k, v in votes.items() if v >= 2}
    return dict(
        scores=scores, raw=raw, votes=votes, caps=caps, final=min([raw, *caps.values()])
    )


def results(root, clips, checks, model):
    from preference_media import read

    rows = {}
    for c in clips:
        if c["prompt"] != 11 or c["id"] not in checks:
            continue
        folder = root / "integrity" / model / c["id"]
        locks = [read(folder / f"{n}.json") for n in range(3)]
        reports = [x["result"] for x in locks]
        rows[c["id"]] = dict(
            score(reports),
            reads=[
                dict(
                    receipt=x["receipt"],
                    faults=x["result"]["faults"],
                    scores=x["result"]["scores"],
                )
                for x in locks
            ],
        )
    return rows


def screen(root, data):
    import json
    from preference_media import HERE, read, digest

    clips = []
    for c in data["clips"]:
        if c["prompt"] != 11:
            continue
        r = read((root / c["video"]).parent / "result.json")
        clips.append(
            dict(
                c,
                grade=data["knot"].get(c["id"]),
                setup=r["setup_seconds"],
                tokens=r["total_tokens"],
            )
        )
    if len(clips) != 3:
        return
    clips.sort(key=lambda c: digest([data["seed"], c["id"]]))
    brief = next(b["brief"] for b in data["briefs"] if b["id"] == 11)
    payload = json.dumps(
        dict(clips=clips, brief=brief), ensure_ascii=False, allow_nan=False
    ).replace("<", r"\u003c")
    (root / "knot.html").write_text(
        (HERE / "knot.html").read_text().replace("__KNOT_DATA__", payload)
    )
