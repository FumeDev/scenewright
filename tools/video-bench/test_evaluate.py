"""Offline tests. Never submit media or touch the real study."""

import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import evaluate
import preference_judge as j
from preference_media import briefs, save, digest


def result(fid, ts=None, fps=4, call=None):
    if ts is None:
        ts = [i / fps for i in range(2 * fps)]
    call = call or fid
    return [
        dict(
            type="video_read_call",
            file_id=fid,
            call_id=call,
            status="completed",
            start_seconds=0,
            end_seconds=2,
            frames=dict(fps=fps, size=dict(width=252, height=448)),
            execution="server",
        ),
        dict(
            type="video_read_call_output",
            call_id=call,
            status="completed",
            execution="server",
            output=dict(
                frames=[
                    dict(timestamp_seconds=t, image_url="data:image/jpeg;base64,secret")
                    for t in ts
                ]
            ),
        ),
    ]


class TestNative(unittest.TestCase):
    def test_director_briefs(self):
        inputs = briefs()
        self.assertEqual(set(inputs), set(range(11, 22)))
        self.assertTrue(set(inputs) <= set(j.PLANS))
        self.assertEqual([k for k, b in inputs.items() if b["loop"]], [])
        for b in inputs.values():
            self.assertNotRegex(
                b["brief"],
                r"audio|sound|Assigned engine|SceneWright|HyperFrames|Blender",
            )
        self.assertIn("shoelace", inputs[11]["brief"])

    def test_missing_output_unknown(self):
        for missing in ("Decoder error", None, {}, dict(audio={}), dict(frames=[])):
            output = result("a") + result("b")
            output[-1]["output"] = missing
            a, b = j.coverage(output, ["a", "b"], [2, 2])
            self.assertTrue(a["passed"])
            self.assertFalse(b["passed"])

    def test_dense_short_replay_cannot_replace_full_duration(self):
        calls = result("a", [i / 30 for i in range(24)], 30)
        a = j.coverage(calls, ["a"], [2])[0]
        self.assertFalse(a["passed"])
        self.assertTrue(a["detail"])
        self.assertFalse(j.coverage(result("a") * 2, ["a"], [4])[0]["passed"])

    def test_disjoint_reads_and_sanitization(self):
        calls = result("a", [0, 0.25, 0.5, 0.75]) + result(
            "a", [1, 1.25, 1.5, 1.75], call="second"
        )
        clean = j.sanitized(dict(output=calls, extra="irrelevant"))
        self.assertNotIn("secret", json.dumps(clean))
        self.assertEqual(j.coverage(clean["output"], ["a"], [2])[0]["samples"], 8)
        self.assertTrue(j.coverage(clean["output"], ["a"], [2])[0]["passed"])
        self.assertFalse(j.coverage(result("x"), ["b"], [2])[0]["passed"])

    def test_reverse_and_tie(self):
        a = dict(
            choice="B", reason="B's car passes A", counterpoint="A has better brakes"
        )
        b = evaluate.canonical(a, True)
        self.assertEqual(b["choice"], "A")
        self.assertEqual(b["reason"], "A's car passes B")
        self.assertEqual(evaluate.canonical(b, True), a)
        self.assertEqual(
            evaluate.canonical(dict(a, choice="tie"), True)["choice"], "tie"
        )

    def test_validation(self):
        rows = [
            dict(
                name=n,
                choice="equal",
                a_interval_s=[0, 2],
                b_interval_s=[1, 2],
                observation="Reflections",
                viewer_effect="Lighting",
            )
            for n in ("intent", "motion", "finish", "physics", "fidelity")
        ]
        valid = dict(dimensions=rows, issues=[], unknowns=[], shared_issues=[])
        j.validate(valid, True, [2, 2])
        for bad in ([2, 1], [-1, 2], [0, 3], ["1", 2], [True, 1], [1]):
            rows[1]["b_interval_s"] = bad
            self.assertRaises(ValueError, j.validate, valid, True, [2, 2])
        self.assertRaises(ValueError, j.validate, dict(choice="neither"), False, [1, 1])
        self.assertRaises(
            ValueError,
            j.validate,
            dict(choice="A", reason="", counterpoint="ok"),
            False,
            [1, 1],
        )

    def test_frozen_protocol(self):
        with tempfile.TemporaryDirectory() as d:
            p = Path(d) / "protocol.json"
            j.freeze(p, j.protocol(j.MODEL))
            j.freeze(p, j.protocol(j.MODEL))
            self.assertRaises(ValueError, j.freeze, p, j.protocol("other"))

    def test_end_to_end_receipts_and_report(self):
        with tempfile.TemporaryDirectory() as d:
            root = Path(d)
            data = dict(
                seed=9,
                briefs=[dict(id=1, title="Example", brief="demo", loop=False)],
                clips=[
                    dict(
                        id=cid,
                        prompt=1,
                        engine=cid,
                        latest=True,
                        name=cid,
                        duration=2,
                        video=cid + ".mp4",
                    )
                    for cid in ("sw", "blender")
                ],
                pairs=[dict(id="pair", prompt=1, a="sw", b="blender")],
            )
            save(root / "manifest.json", data)
            run = root / "judgments" / j.MODEL
            save(
                run / "protocol.json", dict(j.protocol(j.MODEL), manifest=digest(data))
            )
            for kind in ["forward", "reverse"]:
                rev = kind == "reverse"
                keys = ["sw", "blender"][:: (-1 if rev else 1)]
                v = dict(
                    choice="B" if rev else "A",
                    reason="</script> test",
                    counterpoint="Lighting",
                )
                output = (
                    result("x")
                    + result("y")
                    + [
                        dict(
                            type="message",
                            content=[dict(type="output_text", text=json.dumps(v))],
                        )
                    ]
                )
                receipt = run / "pair" / "calls" / (kind + ".json")
                save(
                    receipt,
                    dict(
                        keys=keys,
                        file_ids=["x", "y"],
                        output=output,
                        pair="pair",
                        kind=kind,
                        status="completed",
                    ),
                )
                save(
                    run / "pair" / (kind + ".json"),
                    dict(
                        pair="pair",
                        kind=kind,
                        model=j.MODEL,
                        reverse=rev,
                        receipt=str(receipt.relative_to(root)),
                        coverage=j.coverage(output, ["x", "y"], [2, 2]),
                        result=v,
                    ),
                )
            with patch("builtins.print"):
                stats = evaluate.report(root)
            self.assertEqual(stats["clips"]["sw"]["wins"], 1)
            self.assertEqual(stats["human"]["votes"], 0)
            self.assertNotIn("</script> test", (root / "index.html").read_text())
            log = json.loads(receipt.read_text())
            log["output"][1]["output"] = "Error"
            save(receipt, log)
            self.assertRaises(ValueError, evaluate.report, root)
