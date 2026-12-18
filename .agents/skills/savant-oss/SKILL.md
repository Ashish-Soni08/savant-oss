---
name: savant-oss
description: Pack a local OSS repository into a deterministic whole-repo corpus, run a live SubQ Savant 1-Pass versus same-model Top-K RAG ablation, and verify a minimal fix with disposable-worktree RED to GREEN evidence. Use when asked to analyze or benchmark an OSS issue with savant-oss, compare whole-repo context with RAG, reproduce a Savant run, prepare a maintainer-ready contribution, or enforce fail-closed AI-assisted PR guardrails.
license: MIT
compatibility: Requires Node.js 24+, npm, git, and network access. Live analysis needs SubQ or Vercel AI Gateway credentials; Droid execution needs Factory credentials. GitHub CLI is optional for draft PR creation.
metadata:
  project: savant-oss
  version: "1.0"
---

# Savant OSS contribution workflow

Use this skill from a local `savant-oss` checkout. It works with Factory Droid, Cursor, Claude Code, Codex, or a human terminal; no client-specific tool API is required.

The workflow separates four kinds of evidence:

- **Preflight estimates:** deterministic `estimated_chars_div_4` corpus counts, never provider usage.
- **Live ablation telemetry:** exact provider usage and latency from one request per arm.
- **Execution evidence:** real targeted-test exits and diff hashes from a disposable worktree.
- **Publication approval:** explicit human ownership and a fail-closed maintainer gate.

Never describe model prose, schema validation, or a replay as executed verification.

## 1. Install and configure

```bash
git clone https://github.com/Ashish-Soni08/savant-oss.git
cd savant-oss
npm install --legacy-peer-deps
cp .env.example .env.local
```

Set `SUBQ_API_KEY` in `.env.local` for direct `subq-savant-1.4` access. Alternatively set `AI_GATEWAY_API_KEY` for the Vercel AI Gateway fallback. Set `FACTORY_API_KEY` for Droid-assisted execution. `GITHUB_TOKEN` is optional for authenticated issue preflight.

Do not print, commit, or paste credential values into logs, benchmark artifacts, issues, or PRs.

Set these shell variables for every command below, replacing the values with the actual local clone and issue:

```bash
export TARGET_REPO=/absolute/path/to/target-repository
export ISSUE=owner/repository#issue-number
export RUN_ID=replace-with-the-persisted-run-id
```

Confirm the target is a git repository and inspect its current baseline before analysis:

```bash
git -C "$TARGET_REPO" status --short --branch
```

## 2. Pack and preflight without model calls

The benchmark CLI explicitly loads `.env`; it does **not** automatically load `.env.local`. Use `node --env-file=.env.local` for both dry runs and live runs.

```bash
node --env-file=.env.local scripts/benchmark-oss.mjs \
  --repo "$TARGET_REPO" \
  --issue "$ISSUE" \
  --k 24 \
  --reasoning high \
  --dry-run
```

Inspect all of the following before spending model tokens:

- Corpus file count, exclusions, estimated tokens, commit, and SHA-256 hash.
- Repository AI-contribution policy and quoted evidence.
- Live issue availability: `available`, `claimed`, `has_pr`, or `closed`.
- The persisted run under `$TARGET_REPO/.savant-oss/runs/<runId>/run.json` and the append-only ledger.

Stop immediately if the repository policy bans AI contributions. An unclear policy permits analysis and local verification but requires explicit human approval before external publication.

## 3. Run the live Savant 1-Pass versus Top-K RAG ablation

For an available issue:

```bash
node --env-file=.env.local scripts/benchmark-oss.mjs \
  --repo "$TARGET_REPO" \
  --issue "$ISSUE" \
  --k 24 \
  --reasoning high
```

For an issue with an existing PR (`has_pr`), a claim, or a closed state, add `--benchmark-only`:

```bash
node --env-file=.env.local scripts/benchmark-oss.mjs \
  --repo "$TARGET_REPO" \
  --issue "$ISSUE" \
  --k 24 \
  --reasoning high \
  --benchmark-only
```

`--benchmark-only` permits analysis and local verification only. It never makes external publication eligible.

Both arms run in parallel with the same model, issue, reasoning effort, strict contribution JSON Schema, and one provider request per arm. Arm A receives 100% of the canonical corpus. Arm B receives deterministic lexical Top-K chunks using 1,400-character chunks and 200-character overlap. Preserve exact provider token and latency values separately from preflight estimates.

Record the printed run ID:

```bash
export RUN_ID=2026-...-replace-me
```

Inspect the run and automatic 0-chunk retrieval blindspots:

```bash
cat "$TARGET_REPO/.savant-oss/runs/$RUN_ID/run.json"
cat "$TARGET_REPO/.savant-oss/ledger.tsv"
```

Do not generalize one run into a universal model ranking. Report RAG ties, latency regressions, degraded structured output, and hallucinated citations honestly.

## 4. Verify RED to GREEN in a disposable worktree

Start the application against the target repository:

```bash
npm run dev -- "$TARGET_REPO"
```

Open `http://localhost:3000`, stay in **ContextMax OSS**, and load the persisted run ID. In **OSS Verification Studio**, use the exact targeted test command for the target. For the verified graphql-js flagship example, the command is:

```bash
npm run node:test -- src/utilities/__tests__/valueToLiteral-test.ts
```

For an undici fetch regression, select the narrow applicable test rather than the full suite. The Dec 18 baseline used:

```bash
node --test test/fetch/encoding.js
```

Then perform this sequence:

1. Approve **RED test write** only after reviewing the proposed regression test. The engine creates `.savant-oss/worktrees/$RUN_ID/`, rejects implementation edits during the RED phase, and runs the targeted command there.
2. Require a non-timeout, nonzero test exit that fails for the intended reason. A timeout, spawn error, unrelated failure, or missing test is not RED proof.
3. Review the minimal fix, then approve **minimal fix / GREEN**. Require a non-timeout exit code 0 on the same targeted command.
4. Inspect the captured unified diff, changed files, stdout/stderr, and diff hash. GREEN must be bound to the current diff; never copy evidence from another run or edit.
5. Run adjacent targeted tests when the change touches shared behavior. Do not claim untested patch equivalence or broader correctness.

The original checkout remains untouched. Worktrees, run records, execution evidence, and the ledger stay under the target repository's ignored `.savant-oss/` directory. Clean up only after all required evidence has been persisted and reviewed.

For a production-mode run on memory-constrained machines:

```bash
npm run build
npm run start -- "$TARGET_REPO"
```

## 5. Apply fail-closed maintainer PR guardrails

Personally perform correctness and security reviews of the exact current diff hash. Submit both verdicts in **OSS Verification Studio**, then inspect every gate result. Export a local maintainer bundle before considering any external action.

External publication must remain blocked unless every condition holds:

- Repository policy permits the contribution, with explicit human approval for unclear or human-supervised policies.
- Live issue availability is exactly `available`; `has_pr`, `claimed`, and `closed` remain blocked.
- RED and GREEN were observed in order, without timeouts, and GREEN matches the current diff hash.
- Correctness and security reviews pass against that same hash.
- The diff is at most 400 changed lines and 20 files, with no `.github/workflows/` or `.github/actions/` changes.
- The title follows Conventional Commits.
- The body contains **Why**, **Scope**, **Blast Radius**, and **Verification**, plus corpus hash, Savant prompt tokens, current diff hash, exact RED/GREEN commands, and exit codes.
- The generated AI-assisted disclosure remains intact. Required `Assisted-by` or `Co-authored-by` attribution is present.
- A human contributor reviews and owns the change. Automation must never add a CLA or DCO signature such as `Signed-off-by:`.

Do not open a PR merely because analysis succeeded. Use **Open Draft PR** only after the human explicitly approves that exact external action and every gate passes. Otherwise export the local bundle and stop.

## 6. Validate savant-oss changes

When changing the tool itself, run:

```bash
npm run generate
npm test
npm run typecheck
npm run lint
npm run build
```

Keep secrets and local absolute paths out of committed artifacts. Preserve the distinction between a live call, a persisted replay, and a public verified-run showcase.
