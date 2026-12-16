import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { appendLedgerRow, sanitizeLedgerCell } from "../ledger";
import { RunStore } from "../run-store";
import { TOKEN_COUNT_KIND, type StoredRun } from "../types";

const temporaryDirectories: string[] = [];

async function temporaryDirectory(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), "savant-store-"));
  temporaryDirectories.push(directory);
  return directory;
}

function storedRun(runId: string): StoredRun {
  return {
    runId,
    createdAt: "2026-12-16T00:00:00.000Z",
    status: "dry_run",
    repoPath: "/repo",
    commit: "abc",
    corpusHash: "corpus-hash",
    manifest: {
      formatVersion: 1,
      corpusHash: "corpus-hash",
      commit: "abc",
      tokenCountKind: TOKEN_COUNT_KIND,
      totals: {
        fileCount: 0,
        excludedFileCount: 0,
        bytes: 0,
        chars: 0,
        estimatedTokens: 0,
        tokenCountKind: TOKEN_COUNT_KIND,
      },
      directories: [],
      files: [],
      excluded: [],
    },
    policy: {
      verdict: "unclear",
      claimRequired: false,
      requiresHumanReview: false,
      requiredAttributions: [],
      evidence: [],
      inspectedFiles: [],
    },
    issue: {
      owner: "nodejs",
      repo: "undici",
      number: 1,
      url: "https://github.com/nodejs/undici/issues/1",
      title: "Issue",
      body: "Body",
      state: "open",
      assignees: [],
      comments: [],
      linkedPullRequests: [],
      availability: "available",
      evidence: [],
    },
    options: { k: 24, reasoningEffort: "high" },
  };
}

afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map((directory) =>
    rm(directory, { recursive: true, force: true }),
  ));
});

describe("RunStore", () => {
  it("persists and lists real runs and labels every replay", async () => {
    const directory = await temporaryDirectory();
    const store = new RunStore(directory);
    await store.saveRun(storedRun("run-1"));
    const replay = await store.replayRun("run-1");
    expect(replay.replay).toBe("REPLAY");
    expect(replay.originalRunId).toBe("run-1");
    expect(replay.originalCreatedAt).toBe("2026-12-16T00:00:00.000Z");
    expect(replay.corpusHash).toBe("corpus-hash");
    expect(await store.listRuns()).toEqual([
      {
        runId: "run-1",
        createdAt: "2026-12-16T00:00:00.000Z",
        status: "dry_run",
        corpusHash: "corpus-hash",
        issueUrl: "https://github.com/nodejs/undici/issues/1",
      },
    ]);
  });

  it("rejects path traversal through run IDs", async () => {
    const store = new RunStore(await temporaryDirectory());
    await expect(store.loadRun("../secret")).rejects.toThrow(/invalid run id/i);
  });
});

describe("appendLedgerRow", () => {
  it("neutralizes spreadsheet formulas, redacts secrets, and serializes writes", async () => {
    const directory = await temporaryDirectory();
    const path = join(directory, "ledger.tsv");
    expect(sanitizeLedgerCell(" =1+1")).toBe("'=1+1");
    const row = {
      timestamp: "2026-12-16T00:00:00.000Z",
      runId: "run-1",
      phase: "policy",
      subject: "=HYPERLINK(\"https://example.invalid\")",
      decision: "unclear",
      why: "Bearer should-not-leak",
      evidence: "line 1\nline 2",
      result: "recorded",
    };
    await Promise.all([
      appendLedgerRow(path, row),
      appendLedgerRow(path, { ...row, phase: "issue_preflight" }),
    ]);
    const lines = (await readFile(path, "utf8")).trim().split("\n");
    expect(lines).toHaveLength(3);
    expect(lines[0]).toContain("timestamp\trunId\tphase");
    expect(lines.slice(1).every((line) => line.includes("Bearer [redacted]"))).toBe(true);
    expect(lines.slice(1).every((line) => line.includes("'=HYPERLINK"))).toBe(true);
    expect(lines.slice(1).every((line) => line.includes("line 1 line 2"))).toBe(true);
  });
});
