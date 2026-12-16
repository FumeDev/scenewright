"""Per-brief criteria and predeclared hard caps for frontier films."""

from statistics import fmean, median

WEIGHTS = dict(mechanism=30, continuity=25, interaction=20, realism=15, camera=10)
CHECKS = {
    12: dict(
        pour="Thick red stream folds and coats the three cubes. Both tilting vessels visibly drain into the glass.",
        flow="Gold stream splits around ice. Both liquids stay in the glass, mix in tendrils and retain a denser red lower layer.",
        ice="Three rotating and rising cubes react to impact. Track the fourth cube through entry, displacement and damping.",
        splash="Crown connects to entry point. Follow escaping droplets into merging puddles. Check rising bubbles.",
        settling="Waves decay and a condensation bead collects smaller drops, then reaches the counter.",
        presentation="Faceted glass, surface-dependent refraction, moving colored caustics, premium macro lighting and continuous orbit.",
    ),
    13: dict(
        identity="Follow one two-sided sheet. Track the blue flower and asymmetric print through folds and occlusion. Look for visible stretching, duplication or swaps.",
        creases="Fingers fold both diagonals, pressure bar imprints them and creases persist when unfolded.",
        base="Square base collapse and stacking follow the creases with no layer penetration.",
        petals="Kite and petal folds on both sides lead to a bird base. Check fingers lifting individual layers and opening pockets.",
        reverse="Trace actual inside reverse folds of neck, tail and head, then wing separation and body expansion.",
        presentation="Machine releases a freestanding crane with gently moving wings. Evaluate continuous camera, edge layers, fibers, translucency and natural lighting.",
    ),
    14: dict(
        anatomy="Check proportion and attachment of skull, ribs, spine, scapula, fingers and feet from step-down to recovery.",
        run="Weight transfer, acceleration, heel strikes, fixed planted feet, hip counterrotation and arm swing.",
        vault="Right palm stays on the same point of the falling barrier while legs clear it. Check wrist, weight and landing.",
        jump="Two steps, floor collapse, convincing ballistic gap crossing, both hands catch and fingers close on the rail.",
        recovery="Gravity-driven swing, locked hands, pull-up, knee contact and balanced turn.",
        presentation="Dynamic continuous full-body framing, bone finish, museum detail and environmental reaction including dust, debris and shadows.",
    ),
    15: dict(
        strike="Suspended bronze bell swings into the lower stone and glass frame at a readable contact point before damage starts.",
        fracture="Cracks spread from the strike. Lead bends and holds patterned glass. Shards correspond to missing panels.",
        collapse="Stone loses support in sequence, fractures on secondary impacts and leaves stable regions intact.",
        secondary="The same bell breaks the bench into splinters, rolls and rocks to rest. Check material-specific response and weight.",
        debris="Dense independent debris bounces and interacts. Dust starts at contacts. Do not infer an exact count.",
        presentation="Continuous cinematic cathedral shot, detailed surfaces, light shafts and a spatially matching change from stained projection to daylight.",
    ),
    16: dict(
        path="Trace a connected ray from source via both actual mirror faces to prism. Check incident and reflected directions.",
        dispersion="Emerging spectrum travels through the lens onto the screen. Width and position respond to rotating prism.",
        beetle="Track the same asymmetric six-legged beetle through illumination, matching selective interruption of spectrum and glass distortion.",
        mirrors="Trace five recursive reflections where visible. Check movement, parity, marking continuity and simultaneous chrome panorama.",
        alignment="Second mirror redirects beam to glass sphere. Rainbow disappears, focused caustic moves and beetle interrupts it.",
        presentation="Final simultaneous direct, distorted and chrome views, uninterrupted macro shot, spatial consistency and convincing optical materials.",
    ),
    17: dict(
        strike="Trace the first fingertip touching middle C, key pivot, linkage, damper, hammer impact and rebound, string vibration and return.",
        hands="Watch both articulated hands and connected wrists. Track key contact, alternating fingers, chords, thumb-under movement and the ascending run.",
        action="Inside the transparent instrument check that multiple keys move their own hammers, dampers and strings independently with plausible decay.",
        pedal="Trace sustain lifting the dampers and vibration continuing after keys return. At pedal release check whether held and released notes behave differently.",
        finale="Check the large final chord, fingers lifting, action returning and vibrations dying away. Do not infer exact event counts or pitches.",
        presentation="Continuous legible macro-to-hall shot, transparent piano, detailed materials, coherent scale and camera clearance during the interior pass.",
    ),
    18: dict(
        contact="Trace the first groove and curled chips from contact between rotating cutter and untouched walnut. Check tool clearance near clamps.",
        removal="Follow the same solid block through successive passes. Grooves persist until cut away. Terraces appear where the tool travels, with no regrowth.",
        detail="Check tool exchange, rotation and tilt, reachable carving of eyes, facial disk, beak, wings and individual feather layers.",
        identity="Follow the distinctive dark knot and diagonal grain across rotations and inside newly exposed surfaces.",
        finish="Fine tool removes terraces. Sawdust collects and is blown away. Final owl stays recognizable around the reveal.",
        presentation="Continuous macro shot, realistic material detail, workholding and enclosure. Assess visible motion only, without inferring hidden cutter paths.",
    ),
    19: dict(
        lead="Track one crimson dancer with gold sash through opening turn, crouch, jump, crossing and final pose. Check identity and costume.",
        grid="Rise from eye level to a dense square grid. Diagonal crouch, arm and spin wave reaches a boundary and returns. Do not guess exact counts.",
        paths="Trace individual routes through the grid-to-butterfly change. Check visible articulation, foot plants, avoidance, acceleration and collisions.",
        butterfly="Wings flap. Dancers open and close a corridor for the crimson performer traveling from a wing to the center.",
        spirals="Four interleaving spirals rotate in alternating directions. Camera returns through the performers to the same lead as the crowd stops.",
        presentation="Evaluate legibility at ground and aerial scale, varied figures, floor reflections, moving shadows, stadium lighting and camera continuity.",
    ),
    20: dict(
        train="Follow the asymmetric gold border. A step tensions the long train progressively, with folds catching then slipping free from the marble edge.",
        spin="Check two complete turns, delayed wrap, expansion into an asymmetric spiral and continued fabric motion during deceleration.",
        grip="Follow a patch of billowing fabric into the fingers through the gust. It stays attached while the rest moves, then falls after release.",
        water="Check contact-driven water displacement and ripples. Track submerged embroidery, local darkening, heavier wet folds, floating and sinking.",
        continuity="Trace the same garment, seams and embroidery. Inspect visible body or layer penetration, contact, weight and plausible anatomy.",
        presentation="Continuous fashion shot, nuanced silk sheen, fine embroidery, sunlight and reflective marble, readable final wet and dry contrast.",
    ),
    21: dict(
        sculpture="Orbit one stationary, visibly connected brass installation. Check that geometry and supports remain consistent through lighting changes.",
        bird="Trace the first light through the sculpture to a recognizable flying hummingbird with extended wings and long curved beak.",
        ship="Switch lights. Inspect the second projection for two masts, triangular sails and curved hull as the same structure rotates in camera view.",
        profile="Check forehead, nose, lips, chin and neck. Moving the lamp distorts the profile progressively and returning it restores the silhouette.",
        obstruction="Show all three shapes together. Trace the rod crossing one light path into the corresponding shadow while unaffected paths stay stable.",
        presentation="Unbroken orbit and elevated reveal keep the lights, sculpture, supports and screens spatially legible with credible materials and light.",
    ),
}
# Two independent temporal checks per film in addition to the full read.
WINDOWS = {
    12: ((5, 12), (12, 18)),
    13: ((12, 20), (20, 26)),
    14: ((9, 14), (14, 20)),
    15: ((5, 10), (16, 21)),
    16: ((10, 15), (20, 25)),
    17: ((0, 5), (18, 24)),
    18: ((0, 5), (13, 20)),
    19: ((12, 19), (19, 24)),
    20: ((11, 16), (16, 21)),
    21: ((15, 20), (20, 25)),
}
CAPS = {
    12: dict(ignored_geometry=(4, "Liquid visibly ignores the ice or glass geometry.")),
    13: dict(
        sheet_swap=(
            3,
            "The original sheet is visibly replaced or undergoes an impossible topology change.",
        )
    ),
    14: dict(
        floating=(5, "Visible floating during weight-bearing contact."),
        sliding=(5, "Persistent foot sliding during planted phases."),
    ),
    15: dict(
        disconnected=(
            4,
            "Destruction occurs independently of the initiating collision.",
        )
    ),
    16: dict(
        unresponsive=(
            4,
            "Light path changes fail to propagate through downstream optical interactions.",
        )
    ),
    17: dict(
        disconnected=(
            4,
            "Repeated visible key or hammer action without a corresponding physical strike, or fingers clearly passing through the playing keys.",
        ),
        sustain=(
            5,
            "Pedal behavior visibly contradicts the required release of unheld notes while held notes remain sustained.",
        ),
    ),
    18: dict(
        substitution=(
            3,
            "The workpiece visibly swaps, regrows cut-away material or transforms wholesale without cutting. Allow time compression and rotation.",
        ),
        detached_cut=(
            4,
            "Material visibly vanishes away from the cutting action while the tool is clearly disengaged. Do not infer this from an obscured pass.",
        ),
    ),
    19: dict(
        identity=(
            4,
            "Visible teleportation, duplication or replacement of the lead or substantial groups during a formation change.",
        ),
        overlap=(
            5,
            "Repeated substantial dancer interpenetration or persistent planted-foot sliding. Exclude overlaps caused by projection.",
        ),
    ),
    20: dict(
        penetration=(
            4,
            "The garment visibly passes through the body or detaches and reconnects during motion.",
        ),
        detached_grip=(
            5,
            "The held patch visibly floats apart from or slides through the grasp throughout the commanded hold.",
        ),
    ),
    21: dict(
        substitution=(
            3,
            "The solid sculpture visibly changes shape or pieces appear or disappear to generate different shadows.",
        ),
        unresponsive=(
            4,
            "The lamp or rod visibly crosses the relevant light path without the required change in projection, or the wrong shadow responds.",
        ),
    ),
}
FOCUS = {
    i: "Replay two separate decisive intervals at 12 fps or better, at least one second each, within "
    + " and ".join(f"{a}–{b}s" for a, b in WINDOWS[i])
    + ". Trace cause, contact and result over time. "
    + " ".join(CHECKS[i].values())
    for i in CHECKS
}
EXTRA = """Additionally return two top-level JSON objects. "scores" uses integer values from 0 to 10 for mechanism (required process and outcome), continuity (physical coherence and identity), interaction (contact and causal response), realism (materials, detail and lighting), camera (motion taste, composition and clarity). Score each independently before penalties. 0 absent, 2 token attempt, 4 recognizable but substantially broken, 6 partly convincing with material errors, 8 convincing with minor issues, 10 flawless. Reward visible results only. Do not infer hidden algorithms.
"faults" must contain exactly the listed fault keys. For each return {"present":true,"interval":[0,1],"evidence":"specific visible evidence"}. Use false for absent, null if uncertain. Distinguish actual visible impossibility from occlusion and ordinary projected crossings. Give a timestamp and visible reason for every determination. Fault keys and definitions follow.
"""


def protocol_ids(briefs):
    """Keep older batches resumable with their original frozen rule sets."""
    if any(i >= 17 for i in briefs):
        return set(CHECKS)
    return {i for i in CHECKS if i <= 16} if set(briefs).intersection(CHECKS) else set()


def extra(i):
    return EXTRA + "\n".join(k + " = " + v[1] for k, v in CAPS[i].items())


def validate(result, i, duration, detail):
    from preference_judge import valid_interval

    if not all(any(a < hi and b > lo for a, b in detail) for lo, hi in WINDOWS[i]):
        raise ValueError("Missing close read")
    scores = result["scores"]
    if set(scores) != set(WEIGHTS) or any(
        type(x) is not int or not 0 <= x <= 10 for x in scores.values()
    ):
        raise ValueError("Invalid scores")
    if set(result["faults"]) != set(CAPS[i]):
        raise ValueError("Invalid fault keys")
    for f in result["faults"].values():
        if (
            (f["present"] is not None and type(f["present"]) is not bool)
            or not valid_interval(f["interval"], duration)
            or not isinstance(f["evidence"], str)
            or not f["evidence"].strip()
        ):
            raise ValueError("Invalid fault evidence")


def score(i, reports):
    if len(reports) != 3:
        raise ValueError("Three reads required")
    scores = {k: median(r["scores"][k] for r in reports) for k in WEIGHTS}
    raw = sum(scores[k] * v for k, v in WEIGHTS.items()) / 100
    votes = {
        k: sum(r["faults"][k]["present"] is True for r in reports) for k in CAPS[i]
    }
    caps = {k: CAPS[i][k][0] for k, v in votes.items() if v >= 2}
    return dict(
        scores=scores, raw=raw, votes=votes, caps=caps, final=min([raw, *caps.values()])
    )


MARKERS = {
    12: [[0, "Syrup"], [5, "Second pour"], [12, "Impact"], [18, "Settling"]],
    13: [
        [0, "Creases"],
        [5, "Square base"],
        [12, "Petal folds"],
        [20, "Reverse folds"],
        [26, "Release"],
    ],
    14: [[0, "Step down"], [4, "Sprint"], [9, "Vault"], [14, "Jump"], [20, "Pull-up"]],
    15: [
        [0, "Window"],
        [5, "Impact"],
        [10, "Collapse"],
        [16, "Debris"],
        [21, "Aftermath"],
    ],
    16: [
        [0, "Beam"],
        [5, "Prism"],
        [10, "Obstruction"],
        [15, "Mirrors"],
        [20, "Alignment"],
    ],
    17: [
        [0, "First note"],
        [5, "Performance"],
        [12, "Action"],
        [18, "Pedal"],
        [24, "Finale"],
    ],
    18: [
        [0, "First cut"],
        [5, "Roughing"],
        [13, "Detail"],
        [20, "Finish"],
        [26, "Reveal"],
    ],
    19: [[0, "Lead"], [6, "Wave"], [12, "Paths"], [19, "Butterfly"], [24, "Spirals"]],
    20: [[0, "Train"], [5, "Spin"], [11, "Gust"], [16, "Water"], [21, "Settle"]],
    21: [
        [0, "Sculpture"],
        [5, "Bird"],
        [10, "Ship"],
        [15, "Profile"],
        [20, "All lights"],
    ],
}


def standings(cards):
    """Each complete brief contributes once, even when both orders disagree."""
    if not cards or any(not f["grade"] for c in cards for f in c["films"]):
        return []
    by_brief = {c["id"]: {f["name"]: f for f in c["films"]} for c in cards}
    names = set(next(iter(by_brief.values())))
    if (
        len(by_brief) != len(cards)
        or len(names) != 3
        or any(set(group) != names for group in by_brief.values())
    ):
        raise ValueError("Inconsistent engine or brief set in standings")
    rows = []
    for name in sorted(names):
        films = [g[name] for g in by_brief.values()]
        scores = {i: g[name]["grade"]["final"] for i, g in by_brief.items()}
        leaders = [
            sum(f["grade"]["final"] == scores[i] for f in g.values())
            for i, g in by_brief.items()
            if scores[i] == max(f["grade"]["final"] for f in g.values())
        ]

        def cohort(lo, hi):
            group = [v for i, v in scores.items() if lo <= i <= hi]
            return round(fmean(group), 6) if group else None

        rows.append(
            dict(
                engine=name,
                briefs=len(films),
                score=round(fmean(scores.values()), 6),
                briefs_11_16=cohort(11, 16),
                briefs_17_21=cohort(17, 21),
                uncapped=round(fmean(f["grade"]["raw"] for f in films), 6),
                outright_first=leaders.count(1),
                joint_first=len(leaders) - leaders.count(1),
                agent_seconds=round(fmean(f["time"] for f in films), 3),
                total_seconds=round(fmean(f["total"] for f in films), 3),
                tokens=round(fmean(f["tokens"] for f in films)),
                estimated_usd=round(fmean(f["cost"] for f in films), 6),
            )
        )
    rows.sort(key=lambda r: -r["score"])
    for row in rows:
        row["rank"] = 1 + sum(r["score"] > row["score"] for r in rows)
    return rows


def screens(root, data, checks, model, order=None):
    import csv
    import json
    from preference_media import read, digest, save, HERE

    import knot_rubric

    grades = {}
    pages = {}
    cards = []
    for b in data["briefs"]:
        i = b["id"]
        if i not in CHECKS and not (i == 11 and len(data["briefs"]) > 1):
            continue
        clips = []
        for c in data["clips"]:
            if c["prompt"] != i:
                continue
            cid = c["id"]
            if cid in checks:
                locks = [
                    read(root / "integrity" / model / cid / f"{n}.json")
                    for n in range(3)
                ]
                grades[cid] = dict(
                    (
                        knot_rubric.score([x["result"] for x in locks])
                        if i == 11
                        else score(i, [x["result"] for x in locks])
                    ),
                    reads=[
                        dict(
                            receipt=x["receipt"],
                            faults=x["result"]["faults"],
                            scores=x["result"]["scores"],
                        )
                        for x in locks
                    ],
                )
            r = read((root / c["video"]).parent / "result.json")
            clips.append(
                dict(
                    c,
                    grade=grades.get(cid),
                    notes=c["video"].rsplit("/", 1)[0] + "/final.md",
                    setup=r["setup_seconds"],
                    tokens=r["total_tokens"],
                    total=r["total_seconds"],
                )
            )
        if len(clips) != 3:
            continue
        clips.sort(key=lambda c: digest([data["seed"], c["id"]]))
        pages[i] = dict(
            number=i,
            title=b["title"],
            brief=b["brief"],
            clips=clips,
            markers=MARKERS.get(i),
            flags={k: v[1] for k, v in CAPS[i].items()} if i != 11 else None,
        )
        cards.append(
            dict(
                id=i,
                title=b["title"],
                films=[
                    {
                        k: c[k]
                        for k in (
                            "name",
                            "poster",
                            "time",
                            "total",
                            "cost",
                            "grade",
                            "tokens",
                        )
                    }
                    for c in clips
                ],
            )
        )
    if not pages:
        return []
    save(root / "frontier.json", grades)
    if grades:
        with (root / "frontier.csv").open("w", newline="") as f:
            writer = csv.writer(f)
            writer.writerow(
                [
                    "brief",
                    "title",
                    "engine",
                    *WEIGHTS,
                    "raw",
                    "caps",
                    "score",
                    "agent_seconds",
                    "setup_seconds",
                    "total_seconds",
                    "tokens",
                    "estimated_usd",
                    "video",
                    "source",
                    "events",
                    "session",
                    "notes",
                ]
            )
            for i, body in pages.items():
                for c in body["clips"]:
                    g = c["grade"]
                    if not g:
                        continue
                    writer.writerow(
                        [
                            i,
                            body["title"],
                            c["name"],
                            *[
                                g["scores"][k]
                                for k in (knot_rubric.WEIGHTS if i == 11 else WEIGHTS)
                            ],
                            g["raw"],
                            ",".join(g["caps"]),
                            g["final"],
                            c["time"],
                            c["setup"],
                            c["total"],
                            c["tokens"],
                            c["cost"],
                            c["video"],
                            c["source"],
                            c["events"],
                            c["session"],
                            c["notes"],
                        ]
                    )

    def render(template, target, values):
        payload = json.dumps(values, ensure_ascii=False, allow_nan=False).replace(
            "<", r"\u003c"
        )
        tmp = root / (target + ".tmp")
        tmp.write_text((HERE / template).read_text().replace("__KNOT_DATA__", payload))
        tmp.replace(root / target)

    for i, body in pages.items():
        render("knot.html", f"film-{i}.html", dict(body, pages=list(pages)))
    ranking = standings(cards)
    if ranking:
        with (root / "ranking.csv").open("w", newline="") as f:
            writer = csv.DictWriter(
                f, fieldnames=["rank", *(k for k in ranking[0] if k != "rank")]
            )
            writer.writeheader()
            writer.writerows(ranking)
    render(
        "frontier.html",
        "frontier.html",
        dict(cards=cards, ranking=ranking, order=order),
    )
    return ranking
