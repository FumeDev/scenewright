import unittest
from knot_rubric import score, WEIGHTS, CAPS, validate


def sample(n, *faults):
    return dict(
        scores={k: n for k in WEIGHTS},
        faults={
            k: dict(present=k in faults, interval=[12, 13], evidence="Example")
            for k in CAPS
        },
    )


class TestKnot(unittest.TestCase):
    def test_majority(self):
        s = score([sample(8, "no_bow", "substitution"), sample(9, "no_bow"), sample(6)])
        self.assertEqual(s["raw"], 8)
        self.assertEqual(s["final"], 4)
        self.assertEqual(s["caps"], {"no_bow": 4})

    def test_lowest_cap(self):
        case = sample(9, *CAPS)
        validate(case, 30)
        self.assertEqual(score([case] * 3)["final"], 3)

    def test_missing(self):
        with self.assertRaises(ValueError):
            score([sample(5)] * 2)
        bad = sample(5)
        bad["faults"]["self_pass"]["present"] = "true"
        with self.assertRaises(ValueError):
            validate(bad, 30)

    def test_weight(self):
        case = sample(0)
        case["scores"]["knot"] = 10
        self.assertEqual(score([case] * 3)["final"], 3)
