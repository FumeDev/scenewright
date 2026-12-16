# Video benchmark

The active study includes [briefs 11–16](prompts.md) and [briefs 17–21](challenges.md). Each of the 11 hard prompts has equal weight. The 33 films are grouped by brief for blind screening. Prompts 1–10 are retired. Their [original briefs](archived-prompts.md), videos and logs remain separate.

From the SceneWright repository root, with Git and uv installed:

```sh
# Preview the 33 combinations locally
uv run tools/video-bench/run.py

# Run prompt 13 on all three engines concurrently
uv run tools/video-bench/run.py --run --prompts 13 --jobs 3

# Run all 33, up to three fresh microVMs at once
uv run tools/video-bench/run.py --run --jobs 3

# Select particular runs
uv run tools/video-bench/run.py --run --tools blender scenewright --prompts 11 14 16
```

Only `--run` launches paid jobs. The default concurrency is one. The launcher reads BL_API_KEY, BL_WORKSPACE and OPENAI_API_KEY from the environment, falling back to the sibling Latted checkout's `fun-little-book-thing/.env`. It never uploads that file. The OpenAI key is sent over process stdin to a root-owned Codex Responses proxy in each microVM. The unprivileged filmmaker account runs Codex and rendering tools. The VM is the isolation boundary. Its network is enabled and the agent can make billable requests via the proxy. Use a scoped project key and trusted prompts.

## Fast motion tests

Use the local release binary and the repo's TypeScript checker to test a change before launching any cloud jobs. These commands run offline from the repository root with dependencies already installed.

```sh
cargo build --release -p sw
python3 tools/test-rehearsal.py
node --experimental-strip-types --test tools/test-{contact,strand,carve,mechanism}.mjs
python3 tools/video-bench/rehearsal_smoke.py
```

With the 33 hard-prompt archives on disk, run `python3 tools/video-bench/workflow.py` for the log audit. Run `node --experimental-strip-types tools/video-bench/strand_regression.mjs` for the knot and folded sheet regression. It checks hashes before using the archived pose data and evaluating the reviewed paper pose builder. Both commands require the original private files under `out/video-bench`.

The following two `--run` commands use paid Astra responses with medium reasoning. Each starts seven independent tasks in a fresh directory. Guided tasks supply a matching example. Discovery tasks allow five turns including the answer and expose only example search, example source and API documentation. Both modes supply a failed measurement and request one TypeScript expression. They keep the expected results private and test the submitted edit with the saved requirements and TypeScript compiler. Logs contain prompts, responses, elapsed time, token use and estimated cost. No Blaxel instances or video exports are needed.

```sh
uv run tools/video-bench/rehearsal_smoke.py --run out/video-bench/workflow/guided-new
uv run tools/video-bench/rehearsal_smoke.py --discover --run out/video-bench/workflow/discover-new
# Replay the saved final answers locally without new requests
python3 tools/video-bench/rehearsal_smoke.py --replay out/video-bench/workflow/discover-new
```

These tests measure specific API repairs. Replaying responses does not test whether Astra would choose the same actions on a new run. Film quality, agent time and overall preference still need independent trials.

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
python3 tools/video-bench/run.py --tools scenewright --prompts 11 \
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

## Blind video review

Run from the repository root with FFmpeg, ffprobe, Python 3.11+ and uv. The default study combines the knot, frontier and challenge deliveries in `out/video-bench/active`. When their frozen reviews are present, preparation reuses the original receipts and ballot order offline. To prepare a separate study, supply a fresh `--out` and repeat `--results` with benchmark CSVs in chronological order. Pass that same output directory to subsequent commands.

```sh
uv run tools/video-bench/evaluate.py prepare
python3 tools/video-bench/evaluate.py report
# Only for missing judgments, billed separately
uv run tools/video-bench/evaluate.py judge --jobs 6
python3 tools/video-bench/evaluate.py human
# After collecting votes
python3 tools/video-bench/evaluate.py calibrate
python3 -m unittest discover -s tools/video-bench -p 'test*.py'
```

The evaluator's `judge` and `inspect` actions make paid API calls using OPENAI_API_KEY and temporary muted video uploads. The two optional diagnostic scripts below also use the API. The other evaluator actions run locally. Avoid running multiple passes concurrently against one study. Repeat a failed command to resume from the saved successful calls. Changed protocols require a fresh study. For a limited first-impression preview use `judge --limit 3`. A full unfiltered default-model run adds the inspections. Use `inspect` to finish those separately.

Open `out/video-bench/active/frontier.html` for the eleven-task screening and weighted rankings, or `out/video-bench/active/early.html` to compare films without names. Picks stay in browser storage. The full `index.html` shows names and rankings. Use `--out out/video-bench/preference-v1` only for the retired archive. The human server binds to loopback on port 8743 and records separate ballots in SQLite. Review blind before reading any scores. The report includes raw local file links and receipts and is intended for local use.

### Interpreting the scores

- Each pair is presented in both orders to fresh GPT-6.3 Astra sessions at medium reasoning. Native video_read timestamps must cover the timeline at 3.5 samples per second or better on average with no gap over 0.51 seconds. A separate comparative diagnostic requires denser reads. Sampling can miss fast events.
- Three single-film passes check six brief-specific requirements. The second-highest severity on each criterion determines the penalty. This confirms the criterion, though reviewers can still disagree about the exact incident. Fewer critical faults win first, then fewer major faults, then a difference of at least two minor faults. One minor fault only breaks a tie or split.
- With penalties equal, a consistent winner stands. For a tie or split, one independent motion read scores each third from 1 to 5. The weakest third counts twice. A two-point margin decides the comparison. Remaining splits are excluded and ties count half. The weights are design choices awaiting human validation. The raw first-view results remain available.
- The retired development briefs are excluded from all active metrics. Repeated calls to the same model do not establish human agreement.
- The optional follow-ups reproduce close views for the retired archive only. Run each with `uv run --with httpx --with python-dotenv python tools/video-bench/lift_study.py` or substitute `opening_study.py`, then rebuild the report. They inspect five matched two-second views of each lift and the first five seconds of each perfume film respectively. They are post-hoc diagnostics and cannot change the locked votes or primary ranking.
- Stored responses include usage, prompts, tool metadata and timestamp receipts. The token estimate includes logged retries with usage and excludes preliminary API probes and non-token charges. It is separate from the original creation costs.

### Prompt 11 · The Impossible Knot

Run this challenge alone with the commands below. This invocation expects the 0.0.5 release checkout and no image or bundle overrides.

```sh
uv run tools/video-bench/run.py --run --prompts 11 --jobs 3 --out out/video-bench/knot-005
# In a second terminal once the first command has created the directory
uv run tools/video-bench/judge_knot.py out/video-bench/knot-005
```

The second command sends anonymized, muted submissions to paid native video judges as they finish. It waits for all three runs without a deadline. Repeat the judge command to resume missing assessments. Each film and pair gets its own frozen manifest. The combined review checks clip identities and protocols. Open `review/knot.html` to watch the three synchronized films blind, then reveal scores and identities independently. Pairwise preferences are a separate measure from the capped absolute scores. The latter use the median of three Astra judgments for each category and require at least two matching votes per cap. Tied scores remain tied. The original scores and reasons for each cap remain in `review/knot.json`.

### Frontier screenings · prompts 12–16

Use the same 0.0.5 checkout as the knot benchmark. These two processes run concurrently. The first command starts 15 paid Blaxel jobs. The second uses paid native video reads for the finished submissions.

```sh
uv run tools/video-bench/run.py --run --prompts 12 13 14 15 16 --jobs 15 --out out/video-bench/frontier-005
uv run tools/video-bench/judge_frontier.py out/video-bench/frontier-005
```

Each job runs without a wall-time cutoff. The judge waits for each successful delivery, then starts individual inspections and all available same-brief pairings. Check for failed jobs in the launcher summary before leaving the judge waiting. Resume the judge using the same command to reuse locked successful reads.

Open `review/frontier.html` to play the films side by side and reveal the scores. To rebuild from completed receipts, run `python3 tools/video-bench/evaluate.py report --out out/video-bench/frontier-005/review`. Letter assignments are local to each screening. The separate `review/index.html` contains the pairwise results.

The five categories adapt the knot weights. Mechanism and outcome carry 30%, physical continuity 25%, interaction 20%, realism 15% and camerawork 10%. Use the median of three isolated reads within each category. Require at least two matching observations to apply a cap. Ignored glass or ice geometry caps the pour at 4, a sheet swap or impossible topology caps origami at 3, floating under load or persistent sliding caps the escape at 5, destruction independent of contact caps the cathedral at 4, and missing downstream optical response caps reflections at 4. A score below its cap stays unchanged. Exact object counts, conservation laws and implementation details require additional verification beyond video judgment.

### Additional screenings · prompts 17–21

For a new batch use a new output directory. Run the two commands in separate terminals to judge all three submissions per prompt as they arrive.

```sh
uv run tools/video-bench/run.py --run --prompts 17 18 19 20 21 --jobs 15 --out out/video-bench/challenges-new
uv run tools/video-bench/judge_frontier.py out/video-bench/challenges-new --prompts 17 18 19 20 21
```

The saved `challenges-005` study was evaluated after delivery as a single batch. Its `review/entries.csv` points to the 15 run folders. Only use the following commands to prepare that exact study or resume its missing judgments. Do not start the streaming judge against the same data.

```sh
python3 tools/video-bench/evaluate.py prepare --results out/video-bench/challenges-005/review/entries.csv --out out/video-bench/challenges-005/review
uv run tools/video-bench/evaluate.py judge --out out/video-bench/challenges-005/review --jobs 12
```

The new pairs use the existing two-order and comparative audit protocol. Single-film inspection uses three native reads per film plus a separate motion pass. The [rubric](frontier_rubric.py) fixes the two close-read windows and six criteria per brief. The piano is capped for disconnected strikes or contradictory sustain. The carving is capped for a workpiece substitution or removal visibly detached from cutting. Identity loss or repeated collisions limit the dancers. Penetration or a detached grip limits the dress. A changing sculpture or unresponsive shadows limit the shadow demonstration. A cap requires at least two of three reads to report the same visible fault. Ambiguous or occluded mechanics do not count as confirmed faults.

The combined `active/frontier.html` opens blind. Append `#rankings` to open the results directly. `ranking.csv` lists the overall mean, each cohort mean, outright and joint firsts, and production metrics. The overall score averages individual capped scores with equal weight per brief. Head-to-head verdicts are separate. Preserve a previous frozen study in a sibling directory before promoting a larger set.
