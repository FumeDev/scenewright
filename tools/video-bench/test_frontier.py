import unittest

from frontier_rubric import CAPS, CHECKS, WEIGHTS, WINDOWS, score, validate
from preference_media import briefs
from preference_judge import PLANS
from run import TOOLS, brief


def result(i, flag):
    return dict(
        scores={k: 9 for k in WEIGHTS},
        faults={
            k: dict(present=flag, interval=[1, 2], evidence="test") for k in CAPS[i]
        },
    )


class TestFrontier(unittest.TestCase):
    def test_coverage(self):
        self.assertEqual(set(CHECKS), set(range(12, 22)))
        self.assertEqual(sum(WEIGHTS.values()), 100)
        for i in CHECKS:
            b = briefs()[i]["original"]
            self.assertEqual(len(CHECKS[i]), 6)
            self.assertIn(i, PLANS)
            self.assertEqual(
                {brief(b, t).split("Assigned engine:")[0].strip() for t in TOOLS}, {b}
            )
            duration = 30 if i in (13, 17, 18, 19) else 25
            self.assertIn(f"{duration}-second", b)
            validate(result(i, None), i, duration, WINDOWS[i])
            with self.assertRaises(ValueError):
                validate(result(i, True), i, duration, WINDOWS[i][:1])

    def test_caps(self):
        for i, limit in zip(range(12, 22), [4, 3, 5, 4, 4, 4, 3, 4, 4, 3]):
            a = result(i, True)
            b = result(i, None)
            c = result(i, False)
            self.assertEqual(score(i, [a, b, c])["final"], 9)
            self.assertEqual(score(i, [a, b, a])["final"], limit)
            self.assertEqual(score(i, [a, b, a])["raw"], 9)
            with self.assertRaises(ValueError):
                score(i, [a, b])
        x = result(14, False)
        x["faults"]["sliding"]["present"] = True
        self.assertEqual(score(14, [x] * 3)["caps"], {"sliding": 5})

    def test_weights_and_invalid_samples(self):
        x = result(12, False)
        x["scores"]["mechanism"] = 1
        self.assertEqual(score(12, [x] * 3)["final"], 6.6)
        x["scores"]["mechanism"] = True
        with self.assertRaises(ValueError):
            validate(x, 12, 25, WINDOWS[12])

    def test_rankings_include_each_brief_once_and_share_ties(self):
        from frontier_rubric import standings

        def film(name, value):
            return dict(
                name=name,
                grade=dict(final=value, raw=9),
                time=1,
                total=3,
                cost=1,
                tokens=2,
            )

        cards = [
            dict(
                id=i,
                films=[
                    film("A", 6 if i < 17 else 8),
                    film("B", 8 if i < 17 else 6),
                    film("C", 6),
                ],
            )
            for i in range(11, 22)
        ]
        rows = standings(cards)
        self.assertEqual([r["engine"] for r in rows], ["B", "A", "C"])
        self.assertEqual(rows[0]["score"], round(78 / 11, 6))
        self.assertEqual(rows[0]["briefs_11_16"], 8)
        self.assertEqual(rows[0]["briefs_17_21"], 6)
        self.assertEqual(rows[0]["outright_first"], 6)
        self.assertEqual(rows[0]["joint_first"], 0)
        self.assertEqual(rows[0]["uncapped"], 9)
        self.assertEqual(standings(cards[:6])[0]["briefs_17_21"], None)
        with self.assertRaises(ValueError):
            standings(cards + [cards[0]])
        cards[0]["films"][0]["grade"]["final"] = 8
        rows = standings(cards)
        self.assertEqual([r["rank"] for r in rows], [1, 1, 3])
        self.assertEqual(rows[0]["joint_first"], 1)
        cards[-1]["films"][-1]["grade"] = None
        self.assertEqual(standings(cards), [])

    def test_protocols_merge_only_compatible_rules(self):
        from active_study import merge_protocol
        from frontier_rubric import protocol_ids

        self.assertEqual(protocol_ids([11]), set())
        self.assertEqual(protocol_ids([12, 16]), set(range(12, 17)))
        self.assertEqual(protocol_ids([17]), set(CHECKS))
        old = dict(frontier=dict(caps={"12": {"pour": [4, "test"]}}, reads=3))
        merge_protocol(
            old, dict(frontier=dict(caps={"21": {"light": [4, "test"]}}, reads=3))
        )
        self.assertEqual(set(old["frontier"]["caps"]), {"12", "21"})
        with self.assertRaises(ValueError):
            merge_protocol(old, dict(frontier=dict(caps={"12": {"pour": [3, "test"]}})))
        with self.assertRaises(ValueError):
            merge_protocol(old, dict(frontier=dict(reads=1)))
