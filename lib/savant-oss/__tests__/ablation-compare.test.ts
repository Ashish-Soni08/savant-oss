import { describe, expect, it } from "vitest";
import { compareAblation } from "../ablation-compare";
import {
  TOKEN_COUNT_KIND,
  type ArmTelemetry,
  type ContributionAnalysis,
  type CorpusManifest,
  type RagRetrievalReport,
} from "../types";

function analysis(primaryFiles: string[], siblings: string[]): ContributionAnalysis {
  return {
    issueSummary: "issue",
    policyNotes: [],
    rootCause: { summary: "cause", causalChain: [], primaryFiles },
    crossFileInvariants: [
      { description: "Shared termination invariant", files: ["src/a.ts", "src/b.ts"] },
    ],
    siblingSites: siblings.map((path) => ({ path, reason: "same lifecycle" })),
    redTestPlan: "red",
    minimalFixPlan: "fix",
    triageRecommendation: "take",
    triageReason: "available",
  };
}

const paths = ["src/a.ts", "src/b.ts", "src/c.ts", "src/d.ts"];
const manifest: CorpusManifest = {
  formatVersion: 1,
  corpusHash: "hash",
  commit: "sha",
  tokenCountKind: TOKEN_COUNT_KIND,
  totals: {
    fileCount: paths.length,
    excludedFileCount: 0,
    bytes: 400,
    chars: 400,
    estimatedTokens: 100,
    tokenCountKind: TOKEN_COUNT_KIND,
  },
  directories: [],
  files: paths.map((path) => ({
    path,
    bytes: 100,
    chars: 100,
    estimatedTokens: 25,
    tokenCountKind: TOKEN_COUNT_KIND,
  })),
  excluded: [],
};
const telemetry: ArmTelemetry = {
  usage: {
    promptTokens: 100,
    cachedPromptTokens: 50,
    completionTokens: 20,
    reasoningTokens: 10,
    totalTokens: 120,
  },
  latency: { ttftMs: 5, firstContentMs: 10, totalLatencyMs: 20 },
  model: "subq-savant-1.4",
  requestCount: 1,
};

describe("compareAblation", () => {
  it("audits citations and finds root-cause and sibling retrieval blindspots", () => {
    const savant = analysis(["src/a.ts:12", "missing.ts"], ["src/c.ts"]);
    savant.siblingSites.push({ path: "src/d.ts", reason: "second sibling" });
    const rag = analysis(["src/a.ts"], []);
    rag.crossFileInvariants = [];
    const retrieval = {
      chunks: [
        {
          id: "src/a.ts#L1-L2",
          filePath: "src/a.ts",
          startLine: 1,
          endLine: 2,
          startChar: 0,
          endChar: 20,
          chars: 20,
          estimatedTokens: 5,
          tokenCountKind: TOKEN_COUNT_KIND,
          text: "content",
          score: 4,
        },
      ],
    } as RagRetrievalReport;
    const result = compareAblation({
      manifest,
      savantAnalysis: savant,
      ragAnalysis: rag,
      retrieval,
      savantTelemetry: telemetry,
      ragTelemetry: telemetry,
    });
    expect(result.savantCitations.groundedFiles).toEqual([
      "src/a.ts",
      "src/b.ts",
      "src/c.ts",
      "src/d.ts",
    ]);
    expect(result.savantCitations.hallucinatedFiles).toEqual(["missing.ts"]);
    expect(result.retrievalBlindspots).toEqual([
      { filePath: "src/c.ts", citedAs: ["siblingSite"] },
      { filePath: "src/d.ts", citedAs: ["siblingSite"] },
    ]);
    expect(result.savantOnlyCrossFileInvariants).toHaveLength(1);
    expect(result.savantOnlySiblingSites).toHaveLength(2);
    expect(result.telemetry.savant.usage.cachedPromptTokens).toBe(50);
  });

  it("marks root-cause files with zero retrieved chunks even when RAG cites them", () => {
    const savant = analysis(["src/b.ts"], []);
    const rag = analysis(["src/b.ts"], []);
    const result = compareAblation({
      manifest,
      savantAnalysis: savant,
      ragAnalysis: rag,
      retrieval: { chunks: [] } as unknown as RagRetrievalReport,
      savantTelemetry: telemetry,
      ragTelemetry: telemetry,
    });
    expect(result.retrievalBlindspots).toEqual([
      { filePath: "src/b.ts", citedAs: ["rootCause"] },
    ]);
  });
});
