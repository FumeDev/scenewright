import http.client
import json
import secrets
import tempfile
import threading
import unittest
from pathlib import Path

from human_review import Conflict, Study, byte_range, make_server, read_votes


class HumanReview(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        for key in "xyz":
            (self.root / f"{key}.mp4").write_bytes((key * 100).encode())
        self.manifest = {
            "clips": [
                dict(
                    id=n, prompt=1, name="Engine", muted=n + ".mp4", video="secret.mp4"
                )
                for n in "xyz"
            ],
            "briefs": [dict(id=1, title="Test", brief="Visual brief", loop=True)],
            "pairs": [dict(id="secret", a="x", b="y", prompt=1)],
        }
        self.run_key = secrets.token_hex(24)

    def start(self):
        (self.root / "manifest.json").write_text(json.dumps(self.manifest))
        self.study = Study(self.root)

    def request(self, action="resume", **params):
        return self.study.request(dict(key=self.run_key, action=action, **params))

    def test_locked_vote_and_resume(self):
        self.assertEqual(read_votes(self.root), [])
        self.start()
        initial = self.request()
        self.assertEqual(initial["stage"], "A")
        self.assertEqual(initial["plays"], 2)
        self.assertNotIn("Engine", json.dumps(initial))
        self.assertNotIn("secret", json.dumps(initial))
        token = initial["token"]
        alias = initial["src"].split("/")[-1]
        video = self.study.media_file(alias)
        self.assertIn(video.name, ["x.mp4", "y.mp4"])
        for action, args in [("vote", dict(choice="A")), ("seen", dict(clip="B"))]:
            with self.assertRaises(Conflict):
                self.request(action, token=token, **args)
        second = self.request("seen", token=token, clip="A")
        self.assertIsNone(self.study.media_file(alias))
        self.assertNotEqual(self.study.media_file(second["src"].split("/")[-1]), video)
        self.start()
        self.assertEqual(self.request(), second)
        self.assertEqual(self.request("seen", token=token, clip="B")["stage"], "vote")
        self.assertEqual(
            self.request("vote", token=token, choice="A")["stage"], "reason"
        )
        self.assertIsNone(self.study.media_file(alias))
        (row,) = read_votes(self.root)
        self.assertEqual(row["choice"], "A" if video.name == "x.mp4" else "B")
        self.assertNotEqual(row["voter"], self.run_key)
        self.assertIsNone(row["reason"])
        with self.assertRaises(Conflict):
            self.request("vote", token=token, choice="B")
        self.assertEqual(
            self.request("next", token=token, reason="Clarity")["stage"], "done"
        )
        self.assertEqual(read_votes(self.root), [dict(row, reason="Clarity")])

    def test_balanced_and_one_per_brief(self):
        self.manifest["pairs"].append(dict(id="other", a="x", b="z", prompt=1))
        self.start()
        for i in range(12):
            self.run_key = secrets.token_hex(24)
            token = self.request()["token"]
            for clip in "AB":
                self.request("seen", token=token, clip=clip)
            self.request("vote", token=token, choice="tie")
            self.request("next", token=token)
            self.assertEqual(self.request()["stage"], "done")
        votes = read_votes(self.root)
        self.assertEqual(len({row["voter"] for row in votes}), 12)
        for pair in ("secret", "other"):
            for reverse in (True, False):
                self.assertEqual(
                    sum(
                        row["pair"] == pair and row["reverse"] == reverse
                        for row in votes
                    ),
                    3,
                )

    def test_skip_and_protocol_lock(self):
        self.start()
        token = self.request()["token"]
        self.assertEqual(
            self.request("vote", token=token, choice="skip")["stage"], "done"
        )
        self.assertEqual(read_votes(self.root)[0]["choice"], "skip")
        self.manifest["briefs"][0]["title"] = "Another study"
        with self.assertRaises(ValueError):
            self.start()
        with self.assertRaises(ValueError):
            read_votes(self.root)

    def test_ranges(self):
        for header, result in [
            (None, (0, 99)),
            ("bytes=0-", (0, 99)),
            ("bytes=-20", (80, 99)),
            ("bytes=2-104", (2, 99)),
        ]:
            self.assertEqual(byte_range(header, 100), result)
        for header in (
            "bytes=-0",
            "bytes=1-0",
            "bytes=200-",
            "bytes=0-1,4-5",
            "bytes=-",
        ):
            with self.assertRaises(ValueError):
                byte_range(header, 100)

    def test_operates_only_on_loopback_with_anonymous_urls(self):
        self.start()
        with make_server(self.root, 0) as server:
            addr = server.server_address
            self.assertEqual(addr[0], "127.0.0.1")
            t = threading.Thread(target=server.serve_forever, daemon=True)
            t.start()
            try:

                def request(path, headers=None, body=None):
                    client = http.client.HTTPConnection(*addr, timeout=3)
                    try:
                        client.request(
                            "POST" if body else "GET", path, body, headers or {}
                        )
                        resp = client.getresponse()
                        return resp.status, resp.read(), resp.getheader("Content-Range")
                    finally:
                        client.close()

                self.assertEqual(request("/", {"Host": "other.invalid"})[0], 403)
                for path in (
                    "/manifest.json",
                    "/human.sqlite3",
                    "/media/../x.mp4",
                    "/x.mp4",
                ):
                    self.assertEqual(request(path)[0], 404)
                payload = json.dumps(dict(key=self.run_key, action="resume"))
                self.assertEqual(
                    request("/study", {"Origin": "https://other.invalid"}, payload)[0],
                    403,
                )
                status, data, _ = request(
                    "/study",
                    {
                        "Origin": f"http://127.0.0.1:{addr[1]}",
                        "Content-Type": "application/json",
                    },
                    payload,
                )
                self.assertEqual(status, 200)
                src = json.loads(data)["src"]
                self.assertEqual(request(src, {"Range": "bytes=101-"})[0], 416)
                status, body, span = request(src, {"Range": "bytes=2-7"})
                self.assertEqual((status, len(body), span), (206, 6, "bytes 2-7/100"))
            finally:
                server.shutdown()
                t.join(timeout=3)
