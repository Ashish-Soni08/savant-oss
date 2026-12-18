import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type {
  GitDiffEvidence,
  PublishGateCheckId,
  TestRunEvidence,
} from "../execution-types";
import {
  evaluatePublishGate,
  exportPrBundle,
  formatMaintainerPrBody,
  publishDraftPrIfApproved,
  type PublishGateInput,
} from "../publish-gate";

const CURRENT_HASH = "a".repeat(64);
const RED_HASH = "b".repeat(64);

function testEvidence(exitCode: number | null, diffHash: string): TestRunEvidence {
  return {
    command: "node --test test/feature.test.js",
    cwd: "/tmp/disposable-worktree",
    exitCode,
    durationMs: 25,
    stdout: exitCode === 0 ? "pass 1" : "fail 1",
    stderr: "",
    timedOut: false,
    diffHash,
    observedAt: exitCode === 0 ? "2026-12-16T00:01:00.000Z" : "2026-12-16T00:00:00.000Z",
  };
}

function fixture(): PublishGateInput {
  const diff: GitDiffEvidence = {
    status: " M src/index.ts\n?? src/index.test.ts\n",
    diff: "diff --git a/src/index.ts b/src/index.ts",
    changedFiles: ["src/index.ts", "src/index.test.ts"],
    untrackedFiles: ["src/index.test.ts"],
    addedLines: 5,
    removedLines: 1,
    totalChangedLines: 6,
    diffHash: CURRENT_HASH,
  };
  const redEvidence = testEvidence(1, RED_HASH);
  const greenEvidence = testEvidence(0, CURRENT_HASH);
  return {
    policyVerdict: "allows_with_disclosure",
    issueAvailability: "available",
    diff,
    redEvidence,
    greenEvidence,
    selfReviews: [
      { reviewer: "correctness", verdict: "pass", diffHash: CURRENT_HASH },
      { reviewer: "security", verdict: "pass", diffHash: CURRENT_HASH },
    ],
    title: "fix(fetch): settle the response body",
    body: formatMaintainerPrBody({
      why: "Prevent a response body from remaining pending.",
      scope: ["src/index.ts", "src/index.test.ts"],
      blastRadius: "Limited to the fetch response lifecycle and its regression test.",
      runId: "run-2026-12-16-001",
      corpusHash: "c".repeat(64),
      savantPromptTokens: 1_908_490,
      diff,
      redEvidence,
      greenEvidence,
    }),
    runId: "run-2026-12-16-001",
    corpusHash: "c".repeat(64),
    savantPromptTokens: 1_908_490,
  };
}

function expectRefusal(input: PublishGateInput, id: PublishGateCheckId): void {
  const result = evaluatePublishGate(input);
  expect(result.allowed).toBe(false);
  expect(result.passed).toBe(false);
  expect(result.checks.find((item) => item.id === id)?.passed).toBe(false);
  expect(result.refusals.some((message) => message.startsWith(`${id}:`))).toBe(true);
}

function reformatBody(input: PublishGateInput): void {
  input.body = formatMaintainerPrBody({
    why: "Prevent a response body from remaining pending.",
    scope: input.diff.changedFiles,
    blastRadius: "Limited to the fetch response lifecycle and its regression test.",
    runId: input.runId,
    corpusHash: input.corpusHash,
    savantPromptTokens: input.savantPromptTokens,
    diff: input.diff,
    redEvidence: input.redEvidence!,
    greenEvidence: input.greenEvidence!,
    beforeAfter: input.beforeAfter,
    attribution: input.attribution,
  });
}

describe("publish gate", () => {
  it("refuses repository policy bans", () => {
    const input = fixture();
    input.policyVerdict = "bans";
    input.humanApprovedPublish = true;
    expectRefusal(input, "policy");
  });

  it.each(["claimed", "has_pr", "closed"] as const)(
    "refuses external publication when issue availability is %s even with human approval",
    (issueAvailability) => {
      const input = fixture();
      input.issueAvailability = issueAvailability;
      input.humanApprovedPublish = true;
      expectRefusal(input, "issue_availability");
    },
  );

  it.each(["human_supervised_only", "unclear"] as const)(
    "refuses %s policy without explicit human approval",
    (policyVerdict) => {
      const input = fixture();
      input.policyVerdict = policyVerdict;
      expectRefusal(input, "policy");
      input.humanApprovedPublish = true;
      expect(evaluatePublishGate(input).allowed).toBe(true);
    },
  );

  it("refuses more than 400 changed lines", () => {
    const input = fixture();
    input.diff.totalChangedLines = 401;
    expectRefusal(input, "diff_size");
  });

  it("refuses more than 20 changed files and enforces tighter configured limits", () => {
    const input = fixture();
    input.diff.changedFiles = Array.from({ length: 21 }, (_, index) => `src/file-${index}.ts`);
    expectRefusal(input, "diff_size");

    const tighter = fixture();
    tighter.limits = { maxChangedLines: 5, maxChangedFiles: 1 };
    expectRefusal(tighter, "diff_size");
  });

  it.each([".github/workflows/ci.yml", ".github/actions/publish/action.yml"])(
    "refuses forbidden CI path %s",
    (filePath) => {
      const input = fixture();
      input.diff.changedFiles = [...input.diff.changedFiles, filePath];
      expectRefusal(input, "forbidden_paths");
    },
  );

  it("refuses missing or invalid RED and GREEN proof", () => {
    const missingRed = fixture();
    delete missingRed.redEvidence;
    expectRefusal(missingRed, "verification");

    const passingRed = fixture();
    passingRed.redEvidence!.exitCode = 0;
    expectRefusal(passingRed, "verification");

    const missingGreen = fixture();
    delete missingGreen.greenEvidence;
    expectRefusal(missingGreen, "verification");

    const timedOutGreen = fixture();
    timedOutGreen.greenEvidence!.timedOut = true;
    expectRefusal(timedOutGreen, "verification");
  });

  it("refuses GREEN evidence bound to a stale diff after an edit", () => {
    const input = fixture();
    const nextHash = "d".repeat(64);
    input.diff.diffHash = nextHash;
    input.selfReviews = input.selfReviews!.map((review) => ({ ...review, diffHash: nextHash }));
    reformatBody(input);
    expectRefusal(input, "verification");
  });

  it("refuses correctness or security self-review bound to a stale diff", () => {
    const input = fixture();
    const nextHash = "d".repeat(64);
    input.diff.diffHash = nextHash;
    input.greenEvidence!.diffHash = nextHash;
    reformatBody(input);
    expectRefusal(input, "self_review");
  });

  it.each(["<details>hidden</details>", "<!-- hidden disclosure -->", "<script>alert(1)</script>"])(
    "refuses raw HTML injection %s",
    (html) => {
      const input = fixture();
      input.body = input.body.replace("## Why", `${html}\n\n## Why`);
      expectRefusal(input, "body_safety");
    },
  );

  it("refuses generic boilerplate without the required sections", () => {
    const input = fixture();
    input.body = "## Summary\nA fix.\n\n## Test plan\nTests.";
    expectRefusal(input, "required_sections");
  });

  it("refuses non-Conventional-Commit titles and automated DCO sign-off", () => {
    const badTitle = fixture();
    badTitle.title = "Fix the bug";
    expectRefusal(badTitle, "title");

    const signed = fixture();
    signed.body = signed.body.replace("## Why", "Signed-off-by: Automation <bot@example.invalid>\n\n## Why");
    expectRefusal(signed, "legal_certification");
  });

  it("embeds plain-Markdown before-after evidence in Verification", () => {
    const input = fixture();
    input.beforeAfter = {
      command: "node repro.cjs",
      baseRef: "main",
      before: { exitCode: 1, durationMs: 10, stdout: "before", stderr: "failed" },
      after: { exitCode: 0, durationMs: 11, stdout: "after", stderr: "" },
      outputChanged: true,
      exitStatusChanged: true,
      markdownBlock: "### Before vs. After\n\n```text\nbefore &lt;b&gt;raw&lt;/b&gt;\n```",
    };
    reformatBody(input);
    const result = evaluatePublishGate(input);
    expect(result.allowed).toBe(true);
    expect(input.body).toContain("## Verification\n");
    expect(input.body).toContain(input.beforeAfter.markdownBlock);
    expect(result.checks.find((check) => check.id === "body_safety")?.passed).toBe(true);
  });

  it("passes a fully evidenced change and exports a local maintainer PR bundle", async () => {
    const input = fixture();
    input.requiredAttributions = ["Assisted-by"];
    input.attribution = { kind: "Assisted-by", value: "Factory Droid SDK" };
    reformatBody(input);

    const result = evaluatePublishGate(input);
    expect(result.refusals).toEqual([]);
    expect(result.allowed).toBe(true);
    expect(result.passed).toBe(true);
    expect(result.currentDiffHash).toBe(CURRENT_HASH);
    expect(input.body).toContain("SubQ Savant 1.4");
    expect(input.body).toContain("Factory Droid SDK");
    expect(input.body).toContain("human reviewer");
    expect(input.body).toContain("run-2026-12-16-001");
    expect(input.body).toContain("Assisted-by: Factory Droid SDK");
    expect(input.body).not.toContain("Signed-off-by:");

    const outputDir = await mkdtemp(join(tmpdir(), "savant-pr-bundle-test-"));
    try {
      const paths = await exportPrBundle({
        outputDir,
        gateResult: result,
        title: input.title,
        body: input.body,
        diff: input.diff.diff,
        manifestSummary: { corpusHash: input.corpusHash, eligibleFiles: 842 },
      });
      expect(await readFile(paths.prBodyPath, "utf8")).toBe(input.body);
      expect(await readFile(paths.patchPath, "utf8")).toBe(input.diff.diff);
      const report = JSON.parse(await readFile(paths.gateReportPath, "utf8")) as {
        gateResult: { allowed: boolean };
        manifestSummary: { eligibleFiles: number };
      };
      expect(report.gateResult.allowed).toBe(true);
      expect(report.manifestSummary.eligibleFiles).toBe(842);
    } finally {
      await rm(outputDir, { recursive: true, force: true });
    }
  });

  it("does not invoke external publication without final confirmation", async () => {
    const result = await publishDraftPrIfApproved({
      cwd: "/tmp/disposable-worktree",
      gateInput: fixture(),
      confirmExternalPublish: false,
    });
    expect(result.published).toBe(false);
    expect(result.gateResult.allowed).toBe(true);
  });
});
