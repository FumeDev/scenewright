import json
import unittest
from run import TOOLS, brief, prompts, usage


class Benchmark(unittest.TestCase):
    def test_matrix(self):
        bodies = prompts()
        self.assertEqual(set(bodies), set(range(1, 11)))
        briefs = [brief(b, t) for b in bodies.values() for t in TOOLS]
        self.assertEqual(len(set(briefs)), 30)
        for p in briefs:
            self.assertNotIn("30 minutes", p)
            self.assertIn("1080×1920", p)

    def test_accounting(self):
        # A Codex MCP smoke test. Cached reads and writes are included in input.
        event = json.dumps(
            dict(
                type="turn.completed",
                usage=dict(
                    input_tokens=27509,
                    cached_input_tokens=17978,
                    cache_write_input_tokens=9522,
                    output_tokens=80,
                    reasoning_output_tokens=10,
                ),
            )
        )
        row = usage(event + "\n" + event)
        self.assertEqual(row["total_tokens"], 55178)
        self.assertEqual(row["reasoning_output_tokens"], 20)
        self.assertAlmostEqual(
            row["estimated_usd"], 2 * (9 * 8 + 17978 * 0.4 + 9522 * 10 + 80 * 40) / 1e6
        )

    def test_missing_usage_is_unknown(self):
        self.assertEqual(usage('{"type":"turn.failed"}'), {})


class Checkpoint(unittest.IsolatedAsyncioTestCase):
    async def test_failed_download_keeps_checkpoint(self):
        from pathlib import Path
        from tempfile import TemporaryDirectory
        from unittest.mock import AsyncMock, Mock
        from run import snapshot

        s = Mock()
        s.fs.read_binary = AsyncMock(side_effect=[b"first", OSError(), b"final"])
        with TemporaryDirectory() as directory:
            path = Path(directory)
            remote = "/root/events.jsonl"
            self.assertTrue(await snapshot(s, path, remote))
            self.assertFalse(await snapshot(s, path, remote))
            self.assertEqual((path / "events.jsonl").read_bytes(), b"first")
            self.assertTrue(await snapshot(s, path, remote))
            self.assertEqual((path / "events.jsonl").read_bytes(), b"final")
