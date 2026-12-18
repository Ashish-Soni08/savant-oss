import { execFile } from "node:child_process";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import { afterEach, describe, expect, it } from "vitest";
import type { LiveDroidTurnInput } from "../../droid-runtime";
import { ExecutionEngine } from "../execution-engine";
import { readRepoMemory } from "../repo-memory";
import { RunStore } from "../run-store";
import { TOKEN_COUNT_KIND, type StoredRun } from "../types";

const execFileAsync = promisify(execFile);
const roots: string[] = [];

async function git(cwd: string, ...args: string[]): Promise<string> {
  const { stdout } = await execFileAsync("git", ["-C", cwd, ...args]);
  return stdout.trim();
}

async function write(root: string, path: string, content: string): Promise<void> {
  const destination = join(root, ...path.split("/"));
  await mkdir(dirname(destination), { recursive: true });
  await writeFile(destination, content, "utf8");
}

async function fixture(): Promise<{ root: string; repoPath: string; run: StoredRun }> {
  const root = await mkdtemp(join(tmpdir(), "savant-execution-engine-"));
  roots.push(root);
  const repoPath = join(root, "repo");
  await mkdir(repoPath);
  await git(repoPath, "init");
  await git(repoPath, "config", "user.name", "Savant Test");
  await git(repoPath, "config", "user.email", "savant@example.invalid");
  await write(repoPath, "index.js", "exports.value = () => 1;\n");
  await git(repoPath, "add", "index.js");
  await git(repoPath, "commit", "-m", "test: initial fixture");
  const commit = await git(repoPath, "rev-parse", "HEAD");
  const run: StoredRun = {
    runId: "run-red-green",
    createdAt: "2026-12-16T00:00:00.000Z",
    status: "completed",
    repoPath,
    commit,
    corpusHash: "c".repeat(64),
    manifest: {
      formatVersion: 1,
      corpusHash: "c".repeat(64),
      commit,
      tokenCountKind: TOKEN_COUNT_KIND,
      totals: {
        fileCount: 1,
        excludedFileCount: 0,
        bytes: 25,
        chars: 25,
        estimatedTokens: 6,
        tokenCountKind: TOKEN_COUNT_KIND,
      },
      directories: [],
      files: [{ path: "index.js", bytes: 25, chars: 25, estimatedTokens: 6, tokenCountKind: TOKEN_COUNT_KIND }],
      excluded: [],
    },
    policy: {
      verdict: "allows_with_disclosure",
      claimRequired: false,
      requiresHumanReview: false,
      requiredAttributions: [],
      evidence: ["AI assistance is allowed with disclosure."],
      inspectedFiles: ["CONTRIBUTING.md"],
    },
    issue: {
      owner: "example",
      repo: "fixture",
      number: 7,
      url: "https://github.com/example/fixture/issues/7",
      title: "value returns the updated result",
      body: "The public value helper should return 2.",
      state: "open",
      assignees: [],
      comments: [],
      linkedPullRequests: [],
      availability: "available",
      evidence: ["Issue is open."],
    },
    options: { k: 24, reasoningEffort: "high" },
    savant: {
      analysis: {
        issueSummary: "The value helper is stale.",
        policyNotes: ["Disclose AI assistance."],
        rootCause: {
          summary: "The helper returns the previous constant.",
          causalChain: ["value() returns 1", "the public contract requires 2"],
          primaryFiles: ["index.js"],
        },
        crossFileInvariants: [{ description: "The public helper and its test must agree.", files: ["index.js", "test/value.test.js"] }],
        siblingSites: [],
        redTestPlan: "Add a node:test regression asserting value() === 2.",
        minimalFixPlan: "Change only the returned constant to 2.",
        triageRecommendation: "take",
        triageReason: "Small and reproducible.",
      },
      content: "{}",
      reasoning: "Inspected the helper and contract.",
      usage: { promptTokens: 100, cachedPromptTokens: 0, completionTokens: 20, reasoningTokens: 10, totalTokens: 120 },
      latency: { ttftMs: 10, firstContentMs: 20, totalLatencyMs: 30 },
      provider: "subq",
      model: "subq-savant-1.4",
      stream: true,
      requestCount: 1,
    },
  };
  await new RunStore(join(repoPath, ".savant-oss")).saveRun(run);
  return { root, repoPath, run };
}

afterEach(async () => {
  await Promise.all(roots.splice(0).map(async (root) => {
    const repoPath = join(root, "repo");
    await git(repoPath, "worktree", "remove", "--force", join(repoPath, ".savant-oss", "worktrees", "run-red-green")).catch(() => undefined);
    await rm(root, { recursive: true, force: true });
  }));
});

describe("ExecutionEngine", () => {
  it("runs a mocked Droid through a real worktree RED, GREEN, exact-diff gate, and local export", async () => {
    const { repoPath, run } = await fixture();
    const prompts: string[] = [];
    const droidTurn = async (input: LiveDroidTurnInput) => {
      prompts.push(input.prompt);
      if (input.approvalPolicy?.phase === "red_test_write") {
        await write(input.cwd, "test/value.test.js", [
          "const test = require('node:test');",
          "const assert = require('node:assert/strict');",
          "const { value } = require('../index');",
          "test('updated value', () => assert.equal(value(), 2));",
          "",
        ].join("\n"));
      } else if (input.approvalPolicy?.phase === "minimal_fix_apply") {
        await write(input.cwd, "index.js", "exports.value = () => 2;\n");
      }
      return { openuiProgram: "", retried: false };
    };
    const engine = new ExecutionEngine(repoPath, { droidTurn });
    const testCommand = [process.execPath, "--test", "test/value.test.js"];

    const red = await engine.runRedTest({
      runId: run.runId,
      testCommand,
      approvalPolicy: { redTest: true },
    });
    expect(red.status).toBe("red_verified");
    expect(red.redEvidence?.exitCode).not.toBe(0);
    expect(red.diff?.changedFiles).toEqual(["test/value.test.js"]);
    expect(prompts[0]).toContain("trusted compact finding packet");
    expect(prompts[0]).not.toContain("CANONICAL REPOSITORY CONTEXT");

    const green = await engine.runMinimalFix({
      runId: run.runId,
      testCommand,
      approvalPolicy: { minimalFix: true },
    });
    expect(green.status).toBe("green_verified");
    expect(green.greenEvidence?.exitCode).toBe(0);
    expect(green.diff?.changedFiles).toEqual(["index.js", "test/value.test.js"]);
    expect(prompts[1]).toContain("OBSERVED RED OUTPUT");
    expect(prompts[1]).toContain("Verified test commands");
    expect(await readFile(join(repoPath, "index.js"), "utf8")).toBe("exports.value = () => 1;\n");

    const compared = await engine.runBeforeAfter({
      runId: run.runId,
      testCommand,
      approvalPolicy: { beforeAfter: true },
    });
    expect(compared.beforeAfter?.before.exitCode).not.toBe(0);
    expect(compared.beforeAfter?.after.exitCode).toBe(0);
    expect(compared.beforeAfter?.exitStatusChanged).toBe(true);

    const gated = await engine.runSelfReviewAndGate({
      runId: run.runId,
      testCommand,
      approvalPolicy: { selfReview: true },
      reviews: [
        { reviewer: "correctness", verdict: "pass", diffHash: green.diff!.diffHash },
        { reviewer: "security", verdict: "pass", diffHash: green.diff!.diffHash },
      ],
    });
    expect(gated.status).toBe("gate_passed");
    expect(gated.gateResult?.refusals).toEqual([]);
    expect(gated.deslopReport).toMatchObject({ passed: true, errorCount: 0 });
    expect(gated.prBody).toContain(green.diff!.diffHash);
    expect(gated.prBody).toContain("### Before vs. After");
    expect(gated.prBody).toContain(compared.beforeAfter!.markdownBlock);

    const exported = await engine.exportBundle({
      runId: run.runId,
      testCommand,
      approvalPolicy: { exportBundle: true },
    });
    expect(exported.status).toBe("exported");
    expect(await readFile(exported.bundle!.patchPath, "utf8")).toContain("exports.value = () => 2;");
    const persisted = await new RunStore(join(repoPath, ".savant-oss")).loadRun(run.runId);
    expect(persisted.execution?.greenEvidence?.exitCode).toBe(0);
    expect(persisted.execution?.beforeAfter?.after.exitCode).toBe(0);
    const memory = await readRepoMemory(repoPath);
    expect(memory.verifiedTestCommands).toHaveLength(1);
    expect(memory.policyNotes).toContain("Disclose AI assistance.");
    expect(memory.lessons.some((lesson) => lesson.kind === "outcome")).toBe(true);
    const ledger = await readFile(join(repoPath, ".savant-oss", "ledger.tsv"), "utf8");
    expect(ledger).toContain("red_test");
    expect(ledger).toContain("minimal_fix");
    expect(ledger).toContain("self_review_and_gate");
  });

  it("allows local benchmark proof for an existing-PR issue only in benchmarkOnly mode", async () => {
    const { repoPath, run } = await fixture();
    run.issue.availability = "has_pr";
    run.policy.verdict = "unclear";
    await new RunStore(join(repoPath, ".savant-oss")).saveRun(run);
    const engine = new ExecutionEngine(repoPath);
    const testCommand = [process.execPath, "-e", "process.exit(1)"];
    await expect(engine.runDirectCommand({
      runId: run.runId,
      testCommand,
      approvalPolicy: { directCommand: true },
    })).rejects.toThrow(/benchmarkOnly/);
    const result = await engine.runDirectCommand({
      runId: run.runId,
      testCommand,
      benchmarkOnly: true,
      approvalPolicy: { directCommand: true },
      expect: "red",
    });
    expect(result.status).toBe("red_verified");
    expect(result.benchmarkOnly).toBe(true);
  });

  it("requires explicit approval and rejects implementation edits during RED", async () => {
    const { repoPath, run } = await fixture();
    const engine = new ExecutionEngine(repoPath, {
      droidTurn: async (input: LiveDroidTurnInput) => {
        await write(input.cwd, "index.js", "exports.value = () => 2;\n");
        return { openuiProgram: "", retried: false };
      },
    });
    const testCommand = [process.execPath, "--test", "test/value.test.js"];
    await expect(engine.runRedTest({ runId: run.runId, testCommand, approvalPolicy: {} })).rejects.toThrow(/approval/i);
    const result = await engine.runRedTest({
      runId: run.runId,
      testCommand,
      approvalPolicy: { redTest: true },
    });
    expect(result.status).toBe("red_failed");
    expect(result.lastError).toMatch(/scope violated/i);
    expect(result.redEvidence).toBeUndefined();
  });
});
