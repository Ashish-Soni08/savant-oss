# savant-oss

**Whole-repo OSS contribution, with a measured context ablation and real RED → GREEN proof.**

`savant-oss` combines **SubQ Savant 1.4** and **Factory Droid SDK** in a maintainer-first contribution workflow:

1. Pack a local repository into one deterministic, content-hashed canonical corpus.
2. Evaluate the repository's AI-contribution policy and the live GitHub issue's availability.
3. Send the whole eligible corpus to Savant **once**, while a deterministic chunked Top-K RAG baseline uses the **same model, issue, and strict JSON schema**.
4. Inspect exact provider usage and objective retrieval blindspots side by side.
5. Hand only the compact trusted finding to Factory Droid in a disposable git worktree.
6. Approve a test-only RED change, observe a real nonzero test exit, approve the minimal fix, and observe GREEN.
7. Bind correctness and security reviews to the exact diff hash, evaluate hard maintainer gates, and export a local PR bundle. Opening an external draft PR is optional and confirmation-gated.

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

## Quick start

Requirements: Node.js, git, and a local target repository. GitHub CLI (`gh`) is needed only for API fallback or optional draft-PR creation.

```bash
npm install --legacy-peer-deps
cp .env.example .env.local
npm run generate
npm run dev -- /absolute/path/to/target-repository
```

Open [http://localhost:3000](http://localhost:3000). **ContextMax OSS** is the default view.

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
| `POST /api/executions` | SSE direct test, RED, minimal fix/GREEN, exact-diff review/gate, bundle export, and guarded draft PR actions |
| `GET /api/ledger?repoPath=…` | Read recent append-only decision rows |

Artifacts live beneath the target repository's ignored `.savant-oss/` directory:

```text
.savant-oss/
  manifests/<corpusHash>/{corpus.txt,manifest.json}
  rag-index/
  runs/<runId>/{run.json,execution.json,pr-bundle/}
  worktrees/<runId>/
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

The Vitest suite includes deterministic packer, policy, issue, Savant SSE, RAG, ablation, worktree, publish-gate, persistence, and execution-engine coverage. The execution-engine test uses a mocked Droid turn but a **real temporary git repository and worktree**, observes the actual RED and GREEN Node test exits, evaluates the exact-diff gate, and exports the local bundle. Existing OpenUI output and interaction tests remain in the suite.

## Maintainer disclosure

Every generated PR body states that SubQ Savant 1.4 performed whole-repository analysis and Factory Droid SDK assisted execution. A human must review and own the contribution and personally complete any CLA, DCO, or other legal certification. Local bundle export is the safe default; no external PR is created without explicit final confirmation.
