import unittest

from preference_integrity import grade, decision, motion_score, PHASES


def checks(*levels):
    return {str(i): dict(grade=g) for i, g in enumerate(levels)}


def art(*scores):
    return {key: dict(score=s) for key, s in zip(PHASES, scores)}


class StrictTests(unittest.TestCase):
    def test_third_read(self):
        a, b = checks("major"), checks("pass")
        self.assertIsNone(grade([a, b]))
        self.assertEqual(grade([a, b, a])["0"]["grade"], "major")
        self.assertEqual(grade([a, b, b])["0"]["grade"], "pass")

    def test_unknown(self):
        self.assertEqual(
            decision(checks("unknown"), checks("pass"), "unstable")["status"],
            "unstable",
        )

    def test_tiers(self):
        self.assertEqual(
            decision(checks("major", "major"), checks("critical"), "B")["status"], "A"
        )
        self.assertEqual(
            decision(checks("minor", "minor"), checks("major"), "B")["status"], "A"
        )
        self.assertEqual(decision(checks("minor"), checks("pass"), "A")["status"], "A")
        self.assertEqual(
            decision(checks("minor"), checks("pass"), "tie")["status"], "B"
        )
        self.assertEqual(
            decision(checks("minor", "minor"), checks("pass"), "A")["status"], "B"
        )

    def test_motion_only_breaks_unsettled_votes(self):
        a, b = art(4, 4, 4), art(3, 4, 4)
        clean = checks("pass")
        self.assertEqual(motion_score(b), 14)
        for raw, result in [
            ("unstable", "A"),
            ("tie", "A"),
            ("B", "B"),
            ("unavailable", "unavailable"),
        ]:
            self.assertEqual(decision(clean, clean, raw, a, b)["status"], result)
        self.assertEqual(
            decision(clean, clean, "tie", a, art(5, 4, 4))["status"], "tie"
        )
        self.assertEqual(
            decision(checks("major"), clean, "unstable", a, b)["status"], "B"
        )
