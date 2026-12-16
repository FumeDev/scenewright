import json
import unittest
from run import TOOLS, brief, prompts, usage


class Benchmark(unittest.TestCase):
    def test_matrix(self):
        bodies = prompts()
        self.assertEqual(set(bodies), set(range(11, 22)))
        briefs = [brief(b, t) for b in bodies.values() for t in TOOLS]
        self.assertEqual(len(set(briefs)), 33)
        for p in briefs:
            self.assertNotIn("30 minutes", p)
            self.assertIn("1080×1920", p)

    def test_default_preview_excludes_retired_prompts(self):
        import subprocess
        import sys
        from pathlib import Path

        cli = [sys.executable, str(Path(__file__).with_name("run.py"))]
        preview = subprocess.check_output(cli, text=True)
        self.assertEqual(
            set(preview.split("Use --run to launch. ")[1].split()),
            {f"{i}-{tool}" for i in range(11, 22) for tool in TOOLS},
        )
        selected = subprocess.check_output(
            [*cli, "--prompts", "17", "18", "19", "20", "21"], text=True
        )
        self.assertEqual(
            set(selected.split("Use --run to launch. ")[1].split()),
            {f"{i}-{tool}" for i in range(17, 22) for tool in TOOLS},
        )
        for i in (1, 10):
            parsed = subprocess.run([*cli, "--prompts", str(i)], capture_output=True)
            self.assertEqual(parsed.returncode, 2)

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


class PrebuiltConfig(unittest.TestCase):
    def test_requires_both_inputs_and_refuses_bundle_conflict(self):
        from run import prebuilt_config

        image, sha = "sandbox/scenewright:test", "a8" * 32
        self.assertEqual(prebuilt_config(None, None, "bundle"), {})
        self.assertEqual(
            prebuilt_config(image, "sha256:" + sha.upper(), None),
            dict(prebuilt_image=image, revision="sha256:" + sha),
        )
        for args in [
            (image, None, None),
            (None, sha, None),
            (image, sha, "bundle.tar.gz"),
            ("bad image", sha, None),
            (image, sha + "'; echo bad", None),
        ]:
            with self.subTest(args=args), self.assertRaises(ValueError):
                prebuilt_config(*args)

    def test_archive_includes_examples_present_in_revision(self):
        import subprocess
        from run import ROOT, NEW_EXAMPLES

        # Each required file should enter the Docker context and Linux package.
        ignore = (ROOT / "tools/linux/Dockerfile.dockerignore").read_text().splitlines()
        build = (ROOT / "tools/linux/build.sh").read_text()
        for path in NEW_EXAMPLES:
            self.assertTrue((ROOT / path).is_file())
            self.assertIn("!" + path, ignore)
            self.assertIn(path.rsplit("/", 1)[-1].removesuffix(".ts"), build)
        subprocess.run(["bash", "-n", ROOT / "tools/linux/qualify.sh"], check=True)
        subprocess.run(["bash", "-n", ROOT / "tools/linux/build.sh"], check=True)


class Provision(unittest.IsolatedAsyncioTestCase):
    async def test_prebuilt_verifies_before_using_baked_worker(self):
        from unittest.mock import AsyncMock, Mock, patch
        import hashlib
        from run import HERE, agent, setup

        s = Mock()
        s.fs.write = AsyncMock()
        digest = "a8" * 32
        worker = hashlib.sha256((HERE / "worker.py").read_bytes()).hexdigest()
        with patch("run.execute", new_callable=AsyncMock) as execute:
            await setup(s, "scenewright", "sha256:" + digest, prebuilt=True)
            self.assertEqual(execute.await_args.args[2], "verify-image")
            command = execute.await_args.args[1]
            self.assertIn(digest + "  /opt/sw/runtime.sha256", command)
            self.assertIn(worker + "  /root/worker.py", command)
            self.assertIn(
                "sha256sum --strict --quiet -c /opt/sw/runtime.sha256", command
            )
            self.assertNotIn("apt-get", command)
            s.fs.write.assert_not_called()
            s.fs.write_binary.assert_not_called()
            await agent(s, "scenewright", "prompt", None, prebuilt=True)
            s.fs.write.assert_awaited_once_with("/root/prompt", "prompt")
            self.assertTrue(execute.await_args.kwargs["secret"])
            with self.assertRaises(ValueError):
                await setup(s, "blender", "sha256:" + digest, prebuilt=True)

    async def test_mismatch_aborts_before_agent_and_keeps_evidence(self):
        import contextlib
        import io
        from pathlib import Path
        from tempfile import TemporaryDirectory
        from unittest.mock import AsyncMock, Mock, patch
        from run import run_one

        S = Mock()
        S.create = AsyncMock(return_value=Mock())
        S.delete = AsyncMock()
        row = dict(
            tool="scenewright",
            prebuilt_image="sandbox/prebuilt:123",
            revision="sha256:" + "b" * 64,
        )
        with (
            TemporaryDirectory() as directory,
            patch(
                "run.execute",
                new_callable=AsyncMock,
                side_effect=RuntimeError("bad digest"),
            ),
            patch("run.agent", new_callable=AsyncMock) as agent,
            patch(
                "run.snapshot", new_callable=AsyncMock, return_value=True
            ) as snapshot,
            contextlib.redirect_stdout(io.StringIO()),
        ):
            dest = Path(directory) / "test"
            await run_one(S, dest, row, "brief")
            self.assertEqual(
                S.create.await_args.args[0]["image"], row["prebuilt_image"]
            )
            self.assertEqual(
                json.loads((dest / "result.json").read_text())["status"], "failed"
            )
            agent.assert_not_awaited()
            S.delete.assert_awaited_once_with(row["sandbox"])
            self.assertEqual(
                {c.args[2] for c in snapshot.await_args_list},
                {
                    "/tmp/setup.log",
                    "/opt/sw/runtime.sha256",
                    "/opt/sw/runtime.digest",
                    "/work/video.mp4",
                    "/root/source.tar.gz",
                    "/home/filmmaker/final.md",
                },
            )

    async def test_source_and_bundle_routes_still_upload_and_run_setup(self):
        from pathlib import Path
        from tempfile import TemporaryDirectory
        from unittest.mock import AsyncMock, Mock, patch
        from run import setup, NEW_EXAMPLES
        import os

        s = Mock()
        s.fs.write = AsyncMock()
        s.fs.write_binary = AsyncMock()
        with (
            patch("run.execute", new_callable=AsyncMock) as execute,
            patch(
                "run.subprocess.check_output",
                side_effect=["\n".join(NEW_EXAMPLES), b"source"],
            ) as git,
            TemporaryDirectory() as directory,
        ):
            await setup(s, "scenewright", "git-revision")
            self.assertTrue(set(NEW_EXAMPLES).issubset(git.call_args.args[0]))
            s.fs.write_binary.assert_awaited_once_with("/tmp/sw.tgz", b"source")
            self.assertEqual(execute.await_args.args[2], "setup")
            bundle = Path(directory) / "bundle"
            bundle.write_bytes(b"bundle")
            with patch.dict(os.environ, SW_LINUX_BUNDLE=str(bundle)):
                await setup(s, "scenewright", "sha256:" + "d" * 64)
            s.fs.write_binary.assert_awaited_with("/tmp/sw-part-0000", b"bundle")
            s.fs.write.assert_any_await(
                "/tmp/sw.sha256", "d" * 64 + "  /tmp/sw-bundle.tgz\n"
            )
            self.assertEqual(execute.await_count, 2)
