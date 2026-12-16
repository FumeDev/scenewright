import json
import unittest
from itertools import combinations

from preference_stats import outcome, summarize


def study(prompts=(3,), extras=()):
    """Each prompt has SW/Blender/HyperFrames, optionally an older SW."""
    clips, pairs = [], []
    for p in prompts:
        labels = ["sw", "blender", "hyperframes"]
        if p in extras:
            labels.append("prior")
        group = []
        for idx, name in enumerate(labels):
            clip = dict(
                id=f"{p}-{idx}",
                name=name,
                prompt=p,
                latest=idx != 3,
                engine=name if idx < 3 else "sw",
                scores={"original": 10 - idx},
            )
            clips.append(clip)
            group.append(clip["id"])
        for left, right in combinations(group, 2):
            pairs.append(dict(id=f"{left}/{right[-1]}", prompt=p, a=left, b=right))
    return {"clips": clips, "pairs": pairs}


def cast(pid="3-0/1", first="A", second=None, model="m"):
    return [
        dict(pair=pid, choice=first, model=model, reverse=False),
        dict(pair=pid, choice=second or first, model=model, reverse=True),
    ]


def people(pid, *votes):
    return [
        dict(pair=pid, voter=f"{pid}:{i}", reverse=bool(i % 2), choice=v)
        for i, v in enumerate(votes)
    ]


class PreferenceTests(unittest.TestCase):
    def test_outcomes_are_already_canonical(self):
        self.assertEqual(outcome(cast()), "A")
        self.assertEqual(outcome(cast(first="tie")), "tie")
        self.assertEqual(outcome(cast(second="B")), "unstable")
        self.assertEqual(outcome(cast(second="tie")), "unstable")
        self.assertEqual(outcome(cast(second="unavailable")), "unavailable")
        self.assertEqual(outcome(cast()[:1]), "unavailable")
        self.assertEqual(outcome([]), "unavailable")
        self.assertEqual(outcome(cast() + cast(first="B", model="n")), "unstable")

    def test_no_votes(self):
        stats = summarize(study(), [], [])
        self.assertIsNone(stats["clips"]["3-0"]["share"])
        self.assertEqual(stats["clips"]["3-0"]["missing"], 2)
        self.assertEqual(stats["human"]["votes"], 0)
        self.assertIsNone(stats["calibration"]["pilot"]["metrics"]["old"])
        self.assertIsNone(stats["order"]["instability_rate"])
        json.dumps(stats, allow_nan=False)

    def test_missing_and_split(self):
        results = summarize(study(), cast(second="tie") + cast("3-0/2", "B"), [])
        primary = results["clips"]["3-0"]
        self.assertEqual((primary["pairs"], primary["total"]), (1, 2))
        self.assertEqual((primary["share"], primary["unstable"]), (0.0, 1))
        self.assertEqual(results["sensitivity"]["clips"]["3-0"]["share"], 0.375)
        self.assertEqual(results["order"]["instability_rate"], 0.5)
        self.assertEqual(results["order"]["first_position_share"], 0.625)
        self.assertEqual(results["clips"]["3-1"]["missing"], 1)
        self.assertEqual(results["clips"]["3-1"]["ties"], 0)

    def test_versions_and_cycles(self):
        data = study([3, 7], [3])
        rows = []
        for pat in data["pairs"]:
            # Latest 3-way is a cycle. Old SW loses all three comparisons.
            rows.extend(cast(pat["id"], "B" if pat["id"].endswith("0/2") else "A"))
        report = summarize(data, rows, [])
        self.assertEqual(len(report["cycles"]), 2)
        self.assertEqual([x["share"] for x in report["leaderboard"]], [0.5, 0.5, 0.5])
        self.assertEqual([x["pairs"] for x in report["leaderboard"]], [4] * 3)
        self.assertEqual(report["version_prompts"], [3])
        self.assertEqual([x["share"] for x in report["versions"]], [0.5, 0.0])
        self.assertEqual(report["clips"]["3-0"]["wins"], 2)
        self.assertEqual(report["clips"]["3-3"]["losses"], 3)

    def test_benchmark_shape(self):
        data = {"clips": [], "pairs": []}
        for i in range(1, 11):
            swaps = ["base"]
            if i in {1, 2, 3, 6, 7, 8}:
                swaps.append("004")
            if i in {1, 3, 6, 7, 8}:
                swaps.extend(["005-initial", "005-verified"])
            names = ["blender", "hyperframes", *swaps]
            ids = []
            for name in names:
                cid = f"{i}-{name}"
                ids.append(cid)
                data["clips"].append(
                    dict(
                        id=cid,
                        name=name,
                        engine="sw" if name in swaps else name,
                        prompt=i,
                        latest=name == swaps[-1],
                    )
                )
            for a, b in combinations(ids, 2):
                data["pairs"].append(dict(id=f"{a}/{b}", a=a, b=b, prompt=i))
        rows = [vote for p in data["pairs"] for vote in cast(p["id"], "tie")]
        report = summarize(data, rows, [])
        self.assertEqual(len(report["clips"]), 46)
        self.assertEqual(report["order"]["available"], 93)
        self.assertEqual([r["pairs"] for r in report["leaderboard"]], [20] * 3)
        self.assertEqual([r["pairs"] for r in report["versions"]], [10] * 4)
        self.assertEqual(report["version_prompts"], [1, 3, 6, 7, 8])
        self.assertEqual(report["calibration"]["development"]["total"], 45)
        self.assertEqual(report["calibration"]["pilot"]["total"], 48)

    def test_same_brief_weight_with_missing_pair(self):
        report = summarize(
            study([3, 4]), cast() + cast("3-0/2") + cast("4-0/1", "B"), []
        )
        sw = next(r for r in report["leaderboard"] if r["name"].startswith("Scene"))
        self.assertEqual((sw["briefs"], sw["share"], sw["total"]), (2, 0.5, 4))

    def test_human_ballots(self):
        humans = people("3-0/1", "A", "A", "B", "tie", "skip") + people(
            "3-0/2", "B", "A"
        )
        stats = summarize(study(), cast(), humans)
        human = stats["human"]
        self.assertEqual((human["votes"], human["skips"], human["voters"]), (6, 1, 6))
        self.assertAlmostEqual(human["clips"]["3-0"]["share"], (0.625 + 0.5) / 2)
        self.assertEqual(human["pair_results"]["3-0/2"]["status"], "unstable")
        self.assertEqual(human["pair_results"]["3-0/1"]["orders"]["False"]["B"], 1)
        self.assertAlmostEqual(stats["clips"]["3-0"]["share"], 1)
        self.assertEqual(
            stats["calibration"]["pilot"]["metrics"]["proposed"]["agreement"], 0.5
        )

    def test_calibration_and_prior_panels(self):
        data = study([1, 3, 4])
        data["clips"][3]["scores"]["verified"] = 3.0
        data["clips"][4]["scores"]["verified"] = 6.0
        data["clips"][5]["scores"] = {"other": 6.0}
        votes = cast("1-0/1") + cast(second="B") + cast("3-0/2") + cast("4-0/1", "B")
        humans = (
            people("1-0/1", "A")
            + people("3-0/1", "A", "A", "A", "B")
            + people("3-0/2", "B")
            + people("4-0/1", "B", "B", "B")
        )
        calibration = summarize(data, votes, humans)["calibration"]
        self.assertEqual(calibration["development"]["pairs"], 1)
        pilot = calibration["pilot"]
        self.assertEqual((pilot["pairs"], pilot["briefs"], pilot["votes"]), (2, 2, 7))
        self.assertEqual((pilot["reviewed"], pilot["abstained"]), (3, 1))
        self.assertEqual(pilot["majority_disagreements"], ["3-0/1"])
        self.assertEqual(pilot["human_leave_one_out"], 0.875)
        metrics = pilot["metrics"]
        self.assertEqual(metrics["old"]["agreement"], 0.125)
        self.assertEqual(metrics["proposed"]["agreement"], 0.5)
        self.assertEqual(metrics["proposed"]["mae"], 0.125)
        self.assertEqual(metrics["neutral"]["mae"], 0.375)
        self.assertEqual(metrics["change"]["agreement"], 0.375)
        self.assertEqual(metrics["proposed"]["mae_ci95"], [0, 0.25])
        self.assertEqual(summarize(data, votes, humans)["calibration"], calibration)

    def test_models_separate_and_duplicate_rejected(self):
        report = summarize(
            study(), cast() + cast("3-0/2") + cast(first="B", model="n"), []
        )
        self.assertEqual(report["by_model"]["m"]["clips"]["3-0"]["share"], 1)
        self.assertEqual(report["by_model"]["n"]["clips"]["3-0"]["share"], 0)
        self.assertEqual(report["clips"]["3-0"]["missing"], 1)
        self.assertEqual(report["clips"]["3-0"]["unstable"], 1)
        with self.assertRaises(ValueError):
            summarize(study(), cast() + cast(), [])
        with self.assertRaises(ValueError):
            summarize(study(), [], people("3-0/1", "A") * 2)


if __name__ == "__main__":
    unittest.main()
