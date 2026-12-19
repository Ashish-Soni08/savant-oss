# savant-oss

[![CI](https://github.com/Ashish-Soni08/savant-oss/actions/workflows/ci.yml/badge.svg)](https://github.com/Ashish-Soni08/savant-oss/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://github.com/Ashish-Soni08/savant-oss/blob/main/LICENSE)

**Whole-repo OSS contribution, with a measured context ablation and real RED → GREEN proof.**

**[Watch the 70-second demo video](docs/media/savant-oss-demo.mp4)**, with neural narration, measured ablation results, and the observed Droid RED → GREEN workflow.

**[Open the live public showcase](https://ashish-soni08-savant-oss.hf.space/showcase)** — zero setup, interactive replay on Hugging Face Spaces.

`savant-oss` combines **SubQ Savant 1.4** and **Factory Droid SDK** in a maintainer-first contribution workflow:

1. Pack a local repository into one deterministic, content-hashed canonical corpus.
2. Evaluate the repository's AI-contribution policy and the live GitHub issue's availability.
3. Send the whole eligible corpus to Savant **once**, while a deterministic chunked Top-K RAG baseline uses the **same model, issue, and strict JSON schema**.
4. Inspect exact provider usage and objective retrieval blindspots side by side.
5. Hand only the compact trusted finding to Factory Droid in a disposable git worktree.
6. Approve a test-only RED change, observe a real nonzero test exit, approve the minimal fix, and observe GREEN.
7. Bind correctness and security reviews to the exact diff hash, evaluate hard maintainer gates, and export a local PR bundle. Opening an external draft PR is optional and confirmation-gated.

## Measured Live Ablation Results (SubQ Savant 1.4)

Captured on 2026-12-18 from real persisted runs on Linux (Node v24). Both arms used `subq-savant-1.4`, `reasoning_effort=high`, the same strict JSON schema, streaming, and one provider request per arm. RAG used deterministic lexical Top-24 retrieval with 1,400-character chunks and 200-character overlap. Values below are exact post-call provider usage, not preflight estimates. Full sanitized telemetry and ground-truth PR file comparisons are in [`benchmarks/2026-12-18-live-ablation.json`](benchmarks/2026-12-18-live-ablation.json).

| Live issue | Whole-Repo prompt tokens | Top-K RAG prompt tokens | RAG corpus | Independent result |
| --- | ---: | ---: | ---: | --- |
| `graphql/graphql-js#5152` | **1,605,853** | 9,734 | 0.4829% | Whole-Repo identified `src/utilities/valueToLiteral.ts`. RAG retrieved **0 chunks for all 3 changed files in upstream PR #5153** and identified none. |
| `graphql/graphql-js#5156` | **1,606,672** | 11,191 | 0.4889% | **1,605,248 / 1,606,672 cached prompt tokens (99.91%)** on the same corpus. Both arms identified `findSchemaChanges.ts`; this is an honest RAG tie on the implementation. |
| `nodejs/undici#6372` | **2,015,916** | 10,919 | 0.4342% | Whole-Repo returned a detailed causal chain and fix/test plan. RAG named the implementation but returned `"..."` root-cause fields and empty fix/test plans. |

The cached graphql-js request is provider-confirmable cache accounting, not a claimed speedup: its single-sample TTFT and total latency were higher than the uncached request. Whole-Repo had zero hallucinated citations in all three runs.

### Real Droid RED → GREEN proof on `graphql/graphql-js#5152`

Run ID: `2026-12-18T18-56-15-047Z-9dd55b46`. Factory Droid SDK modified only a clean disposable worktree, and the server observed every command and content-bound diff.

1. **RED, exit 1:** Droid added one focused regression test to `src/utilities/__tests__/valueToLiteral-test.ts`. `npm run node:test -- src/utilities/__tests__/valueToLiteral-test.ts` produced **22 passing, 1 failing**, with `AssertionError: expected [Function] to throw an error` for the invalid `content-type` object key.
2. **GREEN, exit 0:** Droid resumed with the observed RED output and added `assertName(fieldName)` in `src/utilities/valueToLiteral.ts`. `npm run node:test -- src/utilities/__tests__/valueToLiteral-test.ts src/utilities/__tests__/printSchema-test.ts` passed **62/62 tests**.
3. **Exact-diff review and export:** the final diff is **2 files, 8 additions, 1 deletion (9 changed lines)**, with `diffHash` `21ccc8a0f2f54f1b31d139087b5446ebeca1aca85406a6df58ad0ce93d1f4057`. Correctness and security reviews passed against that exact hash. Diff size, forbidden paths, verification, self-review, title, disclosure, required sections, verification metadata, body safety, attribution, and legal-certification checks passed. External publication remained blocked by the unchecked human policy approval and `has_pr`; the local maintainer bundle exported successfully. No upstream PR was opened.

![Measured live whole-repo versus Top-K RAG ablation on graphql-js 5152](docs/media/ablation-graphql-5152.png)

![Real Droid RED to GREEN verification and maintainer gate](docs/media/red-green-verification.png)

**Limitations:** one run per arm per issue; this is the repository's fixed lexical Top-24 baseline, not every RAG architecture. Upstream PR file comparison does not establish patch equivalence. RAG tied on the implementation for `#5156`, and these measurements do not claim a Whole-Repo latency or cost advantage.

## Interactive Public Showcase (`/showcase`)

A public deployment is live on [Hugging Face Spaces](https://ashish-soni08-savant-oss.hf.space/showcase), alongside the [app home](https://ashish-soni08-savant-oss.hf.space/) and [Space source repository](https://huggingface.co/spaces/ashish-soni08/savant-oss).

The statically rendered `/showcase` route replays all three verified Dec 18 runs from [`benchmarks/2026-12-18-live-ablation.json`](benchmarks/2026-12-18-live-ablation.json) with **no database and no API key**. It exposes exact provider usage, prompt-cache accounting, upstream PR ground truth, retrieval blindspots, RAG ties, and limitations without turning a replay into a live request. The route is ready for a one-click Vercel deploy; live analysis still requires the separate server credentials described below.

## Portable Agent Skill

[`.agents/skills/savant-oss/SKILL.md`](.agents/skills/savant-oss/SKILL.md) packages the complete workflow in the [Agent Skills](https://agentskills.io) standard for **Factory Droid, Cursor, Claude Code, and Codex**. It covers installation, credential boundaries, dry-run preflight, the live ablation CLI, disposable-worktree RED → GREEN verification, fail-closed publication, and validation without requiring a client-specific tool API.

## Architecture

```mermaid
flowchart TD
  Inputs["Local OSS Repo + Live GitHub Issue"] --> Packer["Deterministic Canonical Packer<br/>1.6M–1.9M estimated tokens"]
  Packer --> Ablation{"Controlled Context Ablation"}
  Ablation --> ArmA["Arm A: SubQ Savant 1.4<br/>1-Pass Whole Repo · 100% · 0 RAG"]
  Ablation --> ArmB["Arm B: Same-Model Top-K RAG<br/>K chunks · ~1% corpus"]
  ArmA --> Blindspots["Objective 0-Chunk Retrieval Blindspot Diff"]
  ArmB --> Blindspots
  Blindspots --> Packet["Compact Finding Packet"]
  Packet --> Droid["Factory Droid SDK Disposable Worktree<br/>Human-Gated RED → GREEN"]
  Droid --> Gate["Fail-Closed Maintainer PR Gate<br/>+ Append-Only Ledger"]
```

## How SubQ Savant 1.4 Is Used

Savant performs the project's core long-context work: repository-scale root-cause analysis, cross-file invariant tracing, sibling-implementation discovery, and minimal-fix planning. It is not used merely to summarize an issue or polish model output.

- **Exactly one whole-repo request.** The deterministic packer orders all eligible tracked source, tests, and documentation into a canonical, SHA-256-hashed corpus. The server places that complete corpus and the live GitHub issue into one `POST /chat/completions` request. There is no chunking or retrieval in Arm A and no hidden retry.
- **Pinned model and explicit request contract.** Direct SubQ calls use the versioned `subq-savant-1.4` model ID, whose rate-limit pool is separate from `subq-savant-latest`. The request deliberately omits `temperature` (Savant fixes it at `1`), sets `reasoning_effort` to `low`, `high` (default), or `max`, reserves `max_tokens: 24000` for reasoning plus the answer, and sends a stable `prompt_cache_key` derived from the corpus hash.
- **Strict, inspectable output.** A strict JSON Schema `response_format` constrains every finding, citation, regression-test plan, and proposed fix; parsed content is validated again with Zod on the server.
- **Live reasoning and exact usage.** Streaming consumes `delta.reasoning` separately from `delta.content`, requests final usage with `stream_options.include_usage`, and records provider-reported `usage.prompt_tokens`, `prompt_tokens_details.cached_tokens`, and `completion_tokens_details.reasoning_tokens`. These exact post-call values remain distinct from preflight token estimates.
- **A controlled retrieval ablation, not a model comparison.** Arm B sends only deterministic Top-K chunks to the same model with the same issue, reasoning effort, and output schema. Comparing cited files against retrieved chunk metadata exposes files for which RAG retrieved **0 chunks**.

Real OSS bugs often cross implementation, tests, sibling code paths, and contributor policy documents. A query-like Top-K retriever can rank the issue's most obvious file highly while never selecting the sibling implementation or invariant that makes a patch correct. Whole-repo Savant can reason over those relationships together; the 0-chunk diff makes the retrieval omission objective instead of relying on a qualitative model judging its own answer.

The default **ContextMax OSS** workspace contains three custom OpenUI Lang studios:

- `CorpusTelemetryStudio`: corpus hash, eligible/excluded files, directory distribution, policy evidence, and issue availability.
- `ContextAblationStudio`: whole-repo Savant versus same-model Top-K RAG, exact usage, chunk metadata, citations, and **0-chunk retrieval blindspots**.
- `OssVerificationStudio`: real RED/GREEN state, stdout/stderr, unified/split git diffs, exact-hash reviews, hard PR checks, local bundle export, and the append-only ledger.

The original seven multimodal studios, chat, uploads, and launcher remain available under **Droid Studios** in the top-bar mode switch.

## Evidence guarantees

- **No raw corpus over HTTP.** Browser requests contain small configuration JSON. Corpus files, canonical text, and retrieved chunk bodies stay server-side.
- **Estimates stay estimates.** Preflight token counts are explicitly `estimated_chars_div_4`. Provider `prompt_tokens`, cached tokens, and reasoning tokens are shown separately as exact post-call usage when returned.
- **Fair ablation.** Both arms use the same canonical corpus manifest, `subq-savant-1.4`, reasoning effort, strict output schema, and one generation request per arm. RAG uses pinned 1,400-character chunks, 200-character overlap, deterministic BM25 ranking, and stable file/line chunk IDs.
- **Replays are labeled.** Persisted runs load with a prominent `REPLAY` badge, original timestamp, run ID, and corpus hash. A replay is never presented as a live request.
- **Verification is observed, not narrated.** RED requires a non-timeout, nonzero exit; GREEN requires exit code 0. Model prose cannot unlock either state.
- **Test-only RED scope.** The first Droid phase rejects implementation edits. The original checkout is not modified; execution occurs under `.savant-oss/worktrees/<runId>/`.
- **Fail-closed publishing.** The gate enforces AI policy, at most 400 changed lines and 20 files, no CI workflow/action edits, current-diff GREEN proof, exact-diff correctness and security reviews, Conventional Commit title, required maintainer sections, verification metadata, and mandatory AI disclosure. Automation never signs a CLA or DCO.
- **Deterministic `deslop` diff gate.** [`lib/savant-oss/deslop-gate.ts`](lib/savant-oss/deslop-gate.ts) scans added code for type escapes, debug leftovers, placeholders, empty catches, and comment bloat. Error findings fail closed through [`publish-gate.ts`](lib/savant-oss/publish-gate.ts); warnings remain visible in the execution record.
- **Per-repo memory.** Verified test commands, policy notes, legal requirements, conventions, and bounded lessons persist in `.savant-oss/repo-memory.json`. Memory is reused as prior evidence only; commands and policy are rechecked for the current diff.
- **Before vs. After repro capture.** [`lib/savant-oss/before-after.ts`](lib/savant-oss/before-after.ts) reruns an explicitly approved command against a clean base worktree and the patched worktree, then records both exit codes, bounded stdout/stderr, and whether output or exit status changed. Its Markdown evidence is embedded into PR verification.

## Quick start

Requirements: Node.js, git, and a local target repository. GitHub CLI (`gh`) is needed only for API fallback or optional draft-PR creation.

```bash
npm install --legacy-peer-deps
cp .env.example .env.local
npm run generate
npm run dev -- /absolute/path/to/target-repository
```

Open [http://localhost:3000](http://localhost:3000). **ContextMax OSS** is the default view.

**Windows with 8 GB RAM:** use the production server instead of `npm run dev` to reduce memory pressure:

```bash
npm run build && npm run start -- <repo>
```

Configure `.env.local` for live runs:

```dotenv
SUBQ_API_KEY=
SUBQ_BASE_URL=https://api.subq.ai/v1
SUBQ_MODEL=subq-savant-1.4
FACTORY_API_KEY=
GITHUB_TOKEN=
```

`AI_GATEWAY_API_KEY` is an optional alternative to direct SubQ access. API keys are read only by server code. Do not commit `.env.local`.

### Live workflow

1. Confirm the local clone path and enter a live issue URL or `owner/repo#number`.
2. Choose Top-K (default 24) and reasoning effort (`low`, `high`, or `max`).
3. Select **1. Pack & Preflight**. Inspect the manifest, exclusion reasons, policy quotes, and issue availability before spending model tokens.
4. Select **2. Run Savant 1-Pass vs. Top-K RAG**. The UI streams TTFT, bounded reasoning previews, retrieval metadata, exact final usage, and comparison results. Cancel propagates `AbortSignal` to both upstream requests.
5. Select the Savant finding handoff and configure the targeted test command. Use **Run direct command** while iterating, or approve the Droid RED and fix phases through the existing interaction dialog.
6. Personally review the exact diff, submit correctness and security verdicts, and inspect every hard-gate result verbatim.
7. Export the local maintainer bundle. **Open Draft PR** remains disabled unless every hard gate passes and requires a final external-publish confirmation.

Quick preset chips target `nodejs/undici#6372`, `nodejs/undici#6275`, `graphql/graphql-js#5152`, and `pytest-dev/pytest#15595`. Each preset still requires a local clone and performs live GitHub preflight; no benchmark result is bundled or staged.

### Verified preflight corpus sizes

These are local packing measurements, **not live SubQ benchmark results**. Every token value uses the deterministic `estimated_chars_div_4` estimator; exact provider usage appears only after a real API response.

| Repository | Pinned commit | Eligible files | Estimated tokens |
| --- | --- | ---: | ---: |
| `nodejs/undici` | `68fb086` | 868 | 1,921,624 |
| `graphql/graphql-js` | `a2c082f` | 635 | 1,698,376 |

For an issue with an existing PR, a claim, or a closed state, enable **Benchmark Only** to run analysis and local disposable-worktree verification. The UI then shows **Benchmark Only — Existing PR Detected (External PR Blocked)** where applicable. An unclear AI policy produces a visible warning but does not block analysis or local proof. External publication remains fail-closed for every non-available issue and for banned AI policies.

The CLI supports the same boundary:

```bash
node scripts/benchmark-oss.mjs --repo /path/to/undici --issue nodejs/undici#6372 --benchmark-only
```

## Server API

All routes use the Node.js runtime and force-dynamic responses.

| Route | Purpose |
| --- | --- |
| `POST /api/corpus/pack` | Pack and return compact manifest, policy, and issue telemetry |
| `GET /api/context-runs?repoPath=…` | List real persisted runs, newest first |
| `POST /api/context-runs` | SSE preflight, arm progress, reasoning, retrieval, usage, ablation, and completion |
| `GET /api/context-runs/[runId]?repoPath=…` | Load a client-safe persisted run labeled as replay |
| `POST /api/executions` | SSE direct test, RED, minimal fix/GREEN, exact-diff review/gate, `deslop` scan, Before vs. After capture, bundle export, and guarded draft PR actions |
| `GET /api/repo-memory?repoPath=…` | Read the current per-repository memory with `Cache-Control: no-store` |
| `GET /api/ledger?repoPath=…` | Read recent append-only decision rows |

Artifacts live beneath the target repository's ignored `.savant-oss/` directory:

```text
.savant-oss/
  manifests/<corpusHash>/{corpus.txt,manifest.json}
  rag-index/
  runs/<runId>/{run.json,execution.json,pr-bundle/}
  worktrees/<runId>/
  repo-memory.json
  ledger.tsv
```

## Verification

```bash
npm run generate
npm test
npm run typecheck
npm run lint
npm run build
npm run start -- /absolute/path/to/target-repository
```

The Vitest suite includes deterministic packer, policy, issue, Savant SSE, RAG, ablation, worktree, `deslop`, repository-memory, Before vs. After, showcase-data, publish-gate, persistence, and execution-engine coverage. The execution-engine test uses a mocked Droid turn but a **real temporary git repository and worktree**, observes the actual RED and GREEN Node test exits, evaluates the exact-diff gate, and exports the local bundle. Existing OpenUI output and interaction tests remain in the suite.

## Credits & Inspiration

- [openui-droid](https://github.com/Ashish-Soni08/openui-droid): MIT-compatible OpenUI/Droid application harness seed, including the studio foundation and launcher adapted for this project.
- [nemoclaw-pr-agent](https://github.com/Ashish-Soni08/nemoclaw-pr-agent): MIT-licensed maintainer-first OSS guardrail architecture that inspired the human-supervised, fail-closed contribution workflow.

Third-party and open-source dependencies remain subject to their respective licenses.

## Maintainer disclosure

Every generated PR body states that SubQ Savant 1.4 performed whole-repository analysis and Factory Droid SDK assisted execution. A human must review and own the contribution and personally complete any CLA, DCO, or other legal certification. Local bundle export is the safe default; no external PR is created without explicit final confirmation.
