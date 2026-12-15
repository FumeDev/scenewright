# Video benchmark

From the SceneWright repository root, with Git and uv installed:

```sh
# Preview the 30 combinations locally
uv run tools/video-bench/run.py

# Run prompt 3 on all three engines concurrently
uv run tools/video-bench/run.py --run --prompts 3 --jobs 3

# Run all 30, up to three fresh microVMs at once
uv run tools/video-bench/run.py --run --jobs 3

# Select particular runs
uv run tools/video-bench/run.py --run --tools blender scenewright --prompts 1 5 10
```

Only `--run` launches paid jobs. The default concurrency is one. The launcher reads BL_API_KEY, BL_WORKSPACE and OPENAI_API_KEY from the environment, falling back to the sibling Latted checkout's `fun-little-book-thing/.env`. It never uploads that file. The OpenAI key is sent over process stdin to a root-owned Codex Responses proxy in each microVM. The unprivileged filmmaker account runs Codex and rendering tools. The VM is the isolation boundary. Its network is enabled and the agent can make billable requests via the proxy. Use a scoped project key and trusted prompts.

## Comparison

Each pair gets a new Blaxel node-slim Debian sandbox in us-pdx-1 with 8192 MB, CPU rendering, FFmpeg, Codex CLI 0.177.4, GPT-6.3 Astra and medium reasoning. No job deadline or maximum sandbox age is set. Process keep-alive uses timeout zero. Keep this launcher running until it finishes. It requests deletion on success, failure and Ctrl-C. After a host crash or lost connection, check the sandbox names in result.json in Blaxel and delete any left running.

The brief is identical apart from engine and skill instructions. Every agent gets its own engine's skills under ~/.agents/skills. Setup checks that the entry point is readable and saves hashes in skills.sha256.

- Set `SW_LINUX_BUNDLE=out/scenewright-linux-x64.tar.gz` to upload a trusted local package, verify its SHA-256 in each VM and test its included skill. The run records the digest as its revision.
- By default SceneWright uses a Linux release build and the packaged skill from npm/skills/scenewright at the repository HEAD captured when the batch starts. Commit engine changes before benchmarking them. The CLI tests a frame using Mesa software Vulkan.
- [HyperFrames](https://github.com/heygen-com/hyperframes/tree/19db8369701cc790eafd6a3656f83f98df1446cd/skills) uses CLI 0.10.44, Chromium and the upstream first-party skills, excluding the community directory.
- [MCP for Blender](https://github.com/ahujasid/mcp-for-blender/tree/72ead2e4e61649ca4ce8ff6f7b43bc212f3bbee1/src/blender_mcp/guides) uses the Debian Blender package under Xvfb, mcp-for-blender 2.6.4, a pinned add-on and seven official Markdown guides. Upstream has no standalone SKILL.md at that revision. setup.sh supplies only a Codex index linking those guides. The MCP server is required and the bridge must answer a scene query before timing starts.

The base image, distribution packages and Rust stable toolchain can change. Review setup.log for actual versions. Software rendering performance may differ substantially from a GPU workstation. Procedural asset rules and engine use are prompt instructions. Inspect the sources and events before judging compliance.

## Optional prebuilt SceneWright environment

For repeat runs, use an already available trusted Blaxel image built with the [Linux image recipe](../linux/README.md). Supply the Blaxel image ID and the 64-character SHA-256 from the matching local build's `/opt/sw/runtime.digest`. A local Docker tag alone cannot identify a remote image. Leave `SW_LINUX_BUNDLE` unset for this mode.

```sh
# Preview the selection locally. No credentials or paid jobs are needed.
python3 tools/video-bench/run.py --tools scenewright --prompts 1 \
  --sw-image "$SW_BLAXEL_IMAGE" --sw-digest "$SW_BLAXEL_DIGEST"
```

The launcher also reads those two environment variables automatically. Only SceneWright uses the selected image. Blender and HyperFrames retain their normal setup. For a paid run the usual `uv run` and explicit `--run` apply.

The prebuilt route skips installation, compilation, bundle upload and worker upload. Before passing any key to the proxy, the launcher checks the requested digest against the embedded manifest and verifies its files, installed skill, local worker hash and executable availability. A mismatch fails the attempt and requests sandbox cleanup. The run records the image in `image`, the manifest fingerprint in `revision` and retrieves `runtime.digest`, `runtime.sha256` and `setup.log` for inspection. A fingerprint detects drift in a trusted image. It cannot establish trust in an unknown image.

## Results

A fresh directory under out/video-bench/ (or a new path specified by --out) contains summary.csv and one directory per attempt. Results include prompt.txt, result.json, Codex events.jsonl, logs and, on successful delivery, video.mp4, ffprobe metadata and source.tar.gz. Treat generated code and archives as untrusted. The format check verifies resolution, average frame rate and duration within 0.1 seconds. It does not score visual quality. Failed runs produce a nonzero batch exit. Missing usage is unknown, never reported as free.

- wall_seconds measures the remote Codex process including tool calls, revisions and rendering.
- setup_seconds measures provisioning and engine checks. total_seconds includes collection and cleanup.
- total_tokens is input plus output. Cached reads and writes are subsets of input. Reasoning is a subset of output.
- estimated_usd uses [OpenAI standard short-context rates](https://developers.openai.com/api/docs/pricing) per million tokens with $8 fresh input, $0.40 cached reads, $10 assumed 30-minute writes and $40 output. It excludes Blaxel charges. Long context, different cache retention, service tiers and discounts can change the invoice. Raw counts are retained for repricing.

Run offline tests with `cd tools/video-bench && uv run --with python-dotenv python -m unittest`.

## Agent logs

Each run checkpoints the Codex JSON event stream and stderr to the local run directory roughly every 20 seconds. The final collection retries missing downloads before sandbox deletion, including for failed runs. A missing required log is recorded in missing_logs and prevents a successful status. A hard interruption can leave only the latest checkpoint.

| File | Contents |
| --- | --- |
| prompt.txt | Exact benchmark request |
| events.jsonl | All structured events emitted by Codex, including agent messages, commands, tool results and usage |
| agent.log | Worker, proxy and Codex diagnostics |
| session.tar.gz | Codex JSONL session records, log files and available diagnostic log databases |
| final.md | Final agent response when emitted |
| clock.json | Remote elapsed time and exit code |
| setup.log, skills.sha256 | Provisioning output and installed skill fingerprints |
| blender.log or browser.log | Blender bridge output or Chromium startup check |

Treat logs as private. They can include project contents and command output. The harness saves what Codex emits. Tool output can be truncated by Codex. Logs exclude credentials files and raw HTTP dumps. The launcher sets owner-only permissions for new local files.
