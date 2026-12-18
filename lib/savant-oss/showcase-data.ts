import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"

export const LIVE_ABLATION_FILE = join(
  process.cwd(),
  "benchmarks",
  "2026-12-18-live-ablation.json"
)

export interface ShowcaseArm {
  label: string
  corpusRetrieved: string
  promptTokens: number
  cachedPromptTokens: number
  completionTokens: number
  reasoningTokens: number
  totalTokens: number
  ttftMs: number
  totalLatencyMs: number
  groundedCitations: number
  hallucinatedCitations: number
}

export interface RagShowcaseArm extends ShowcaseArm {
  retrievedChunks: number
  retrievedChars: number
  retrievedEstimatedTokens: number
  indexCache: "hit" | "miss"
}

export interface GroundTruthFile {
  path: string
  status: "modified" | "added"
  ragChunks: number
  ragChunkNote?: string
  savantEvidence: string
  ragEvidence: string
}

export interface ShowcaseRun {
  id: "graphql-5152" | "graphql-5156" | "undici-6372"
  issueLabel: string
  issueUrl: string
  eyebrow: string
  headline: string
  summary: string
  runId: string
  corpus: {
    files: number
    chars: number
    estimatedTokens: number
    sha256: string
  }
  savant: ShowcaseArm
  rag: RagShowcaseArm
  groundTruth: {
    number: number
    title: string
    url: string
    files: GroundTruthFile[]
    result: string
    note: string
  }
  blindspots: Array<{
    path: string
    citedAs: string
  }>
  noBlindspotNote?: string
  savantOnlyInvariants: number
  savantOnlySiblingSites: number
  additionalSavantFiles?: string[]
  hallucinatedRagCitations?: string[]
  cacheProof?: {
    cachedPercentage: number
    exactCachedPercentage: number
    firstPromptTokens: number
    firstCachedTokens: number
    promptDifference: number
    note: string
  }
  qualityContrast?: {
    savant: string
    rag: string
    degradedOutput: string
  }
  executionEvidence?: unknown
}

export interface ShowcaseData {
  runs: ShowcaseRun[]
  optionalEvidence: "absent" | "loaded" | "unreadable"
}

const GRAPHQL_CORPUS = {
  files: 635,
  chars: 6793199,
  estimatedTokens: 1698376,
  sha256: "e7bd2b618d58ccbc9020f98f849fe51a97c5b0f218b1c1412f44c58a6ba34071",
} as const

export const VERIFIED_SHOWCASE_RUNS: ShowcaseRun[] = [
  {
    id: "graphql-5152",
    issueLabel: "graphql-js #5152",
    issueUrl: "https://github.com/graphql/graphql-js/issues/5152",
    eyebrow: "Flagship ablation win",
    headline: "Every upstream PR file received zero RAG chunks.",
    summary:
      "Whole-Repo identified the changed implementation and relevant name-validation helpers. The fixed lexical Top-24 baseline missed all three files changed by upstream PR #5153 and emitted two missing-context strings as citations.",
    runId: "2026-12-18T18-56-15-047Z-9dd55b46",
    corpus: GRAPHQL_CORPUS,
    savant: {
      label: "Savant 1-Pass Whole Repo",
      corpusRetrieved: "100%",
      promptTokens: 1605853,
      cachedPromptTokens: 0,
      completionTokens: 12998,
      reasoningTokens: 12171,
      totalTokens: 1618851,
      ttftMs: 159607.893,
      totalLatencyMs: 169258.281,
      groundedCitations: 12,
      hallucinatedCitations: 0,
    },
    rag: {
      label: "Same-Model Top-K RAG",
      corpusRetrieved: "0.4829%",
      retrievedChunks: 24,
      retrievedChars: 32803,
      retrievedEstimatedTokens: 8201,
      indexCache: "miss",
      promptTokens: 9734,
      cachedPromptTokens: 0,
      completionTokens: 4183,
      reasoningTokens: 3122,
      totalTokens: 13917,
      ttftMs: 34346.277,
      totalLatencyMs: 44197.176,
      groundedCitations: 2,
      hallucinatedCitations: 2,
    },
    groundTruth: {
      number: 5153,
      title:
        "fix: reject object keys that are not names in defaultScalarValueToLiteral",
      url: "https://github.com/graphql/graphql-js/pull/5153",
      result: "Exact changed-file evidence: Whole-Repo 1/3 · RAG 0/3",
      note: "The two additional Whole-Repo helper citations are relevant but are not counted as upstream PR matches.",
      files: [
        {
          path: "src/utilities/__tests__/printSchema-test.ts",
          status: "modified",
          ragChunks: 0,
          savantEvidence: "none",
          ragEvidence: "none",
        },
        {
          path: "src/utilities/__tests__/valueToLiteral-test.ts",
          status: "modified",
          ragChunks: 0,
          savantEvidence: "none",
          ragEvidence: "none",
        },
        {
          path: "src/utilities/valueToLiteral.ts",
          status: "modified",
          ragChunks: 0,
          savantEvidence: "RC+SS",
          ragEvidence: "none",
        },
      ],
    },
    blindspots: [
      { path: "src/type/assertName.ts", citedAs: "sibling site" },
      { path: "src/utilities/astFromValue.ts", citedAs: "sibling site" },
      {
        path: "src/utilities/valueToLiteral.ts",
        citedAs: "root cause + sibling site",
      },
    ],
    savantOnlyInvariants: 3,
    savantOnlySiblingSites: 3,
    additionalSavantFiles: [
      "src/type/assertName.ts",
      "src/utilities/astFromValue.ts",
    ],
    hallucinatedRagCitations: [
      "The implementation location of defaultScalarValueToLiteral is not present in the supplied repository context",
      "The scalar conversion implementation is not included in the supplied context",
    ],
  },
  {
    id: "graphql-5156",
    issueLabel: "graphql-js #5156",
    issueUrl: "https://github.com/graphql/graphql-js/issues/5156",
    eyebrow: "Cache proof + honest RAG tie",
    headline: "Prompt caching is real. This sample was not faster.",
    summary:
      "Both arms found the same implementation and root-cause structure. The second Whole-Repo request reused the identical corpus hash and reported 99.9114% cached prompt tokens, while TTFT and total latency were both higher than the uncached sample.",
    runId: "2026-12-18T19-00-15-456Z-b2a5d7f6",
    corpus: GRAPHQL_CORPUS,
    savant: {
      label: "Savant 1-Pass Whole Repo",
      corpusRetrieved: "100%",
      promptTokens: 1606672,
      cachedPromptTokens: 1605248,
      completionTokens: 21247,
      reasoningTokens: 19347,
      totalTokens: 1627919,
      ttftMs: 183150.753,
      totalLatencyMs: 198837.814,
      groundedCitations: 11,
      hallucinatedCitations: 0,
    },
    rag: {
      label: "Same-Model Top-K RAG",
      corpusRetrieved: "0.4889%",
      retrievedChunks: 24,
      retrievedChars: 33215,
      retrievedEstimatedTokens: 8304,
      indexCache: "hit",
      promptTokens: 11191,
      cachedPromptTokens: 0,
      completionTokens: 8955,
      reasoningTokens: 7662,
      totalTokens: 20146,
      ttftMs: 73906.646,
      totalLatencyMs: 85451.941,
      groundedCitations: 3,
      hallucinatedCitations: 0,
    },
    groundTruth: {
      number: 5157,
      title: "fix: Report type and default value changes independently",
      url: "https://github.com/graphql/graphql-js/pull/5157",
      result:
        "Honest tie: both arms identified src/utilities/findSchemaChanges.ts",
      note: "Both arms found the mutually exclusive type-change/default-value-change if/else if chains and proposed independent blocks. Whole-Repo named the regression test in redTestPlan; RAG cited it as a cross-file invariant.",
      files: [
        {
          path: "src/utilities/__tests__/findSchemaChanges-test.ts",
          status: "modified",
          ragChunks: 9,
          savantEvidence: "CI+RT",
          ragEvidence: "CI",
        },
        {
          path: "src/utilities/findSchemaChanges.ts",
          status: "modified",
          ragChunks: 11,
          savantEvidence: "RC+SS+CI",
          ragEvidence: "RC+SS+CI",
        },
      ],
    },
    blindspots: [],
    noBlindspotNote:
      "No retrieval blindspots among Savant-cited root-cause or sibling files. RAG performed well on this issue.",
    savantOnlyInvariants: 7,
    savantOnlySiblingSites: 0,
    cacheProof: {
      cachedPercentage: 99.9114,
      exactCachedPercentage: 99.91136958881464,
      firstPromptTokens: 1605853,
      firstCachedTokens: 0,
      promptDifference: 819,
      note: "The corpus hash and corpus-derived prompt_cache_key were identical. The 819-token prompt difference is consistent with a different issue payload. One sample does not demonstrate a cache speedup.",
    },
  },
  {
    id: "undici-6372",
    issueLabel: "undici #6372",
    issueUrl: "https://github.com/nodejs/undici/issues/6372",
    eyebrow: "2.02M-token quality contrast",
    headline: "Schema-valid output can still be an unusable plan.",
    summary:
      "Whole-Repo returned a detailed causal chain, fix plan, and the exact upstream regression-test path. RAG named the correct primary file but returned placeholder summaries and empty test and fix plans.",
    runId: "2026-12-18T19-04-45-430Z-7a4a4f87",
    corpus: {
      files: 870,
      chars: 7688993,
      estimatedTokens: 1922364,
      sha256:
        "d0cc4282e0e4892989ed65eafb09a24cef4ae7e33816e5c0eb5bfcc73c3d3944",
    },
    savant: {
      label: "Savant 1-Pass Whole Repo",
      corpusRetrieved: "100%",
      promptTokens: 2015916,
      cachedPromptTokens: 0,
      completionTokens: 10380,
      reasoningTokens: 8782,
      totalTokens: 2026296,
      ttftMs: 165642.608,
      totalLatencyMs: 189005.603,
      groundedCitations: 6,
      hallucinatedCitations: 0,
    },
    rag: {
      label: "Same-Model Top-K RAG",
      corpusRetrieved: "0.4342%",
      retrievedChunks: 24,
      retrievedChars: 33388,
      retrievedEstimatedTokens: 8347,
      indexCache: "miss",
      promptTokens: 10919,
      cachedPromptTokens: 0,
      completionTokens: 5333,
      reasoningTokens: 5164,
      totalTokens: 16252,
      ttftMs: 72049.024,
      totalLatencyMs: 74477.513,
      groundedCitations: 2,
      hallucinatedCitations: 0,
    },
    groundTruth: {
      number: 6373,
      title:
        "fix(fetch): settle the body when the response errors synchronously after onResponseStart",
      url: "https://github.com/nodejs/undici/pull/6373",
      result:
        "Whole-Repo independently proposed the exact upstream regression-test path",
      note: "The added regression test was absent from the benchmark corpus by definition, so its zero-chunk count is not a retrieval failure. The Whole-Repo proposal was not applied or tested and is not claimed to be patch-equivalent to PR #6373.",
      files: [
        {
          path: "lib/web/fetch/index.js",
          status: "modified",
          ragChunks: 1,
          savantEvidence: "RC+SS+CI+MF",
          ragEvidence: "RC",
        },
        {
          path: "test/fetch/issue-6372.js",
          status: "added",
          ragChunks: 0,
          ragChunkNote: "new upstream file; not in corpus",
          savantEvidence: "RT",
          ragEvidence: "none",
        },
      ],
    },
    blindspots: [
      { path: "lib/api/api-request.js", citedAs: "sibling site" },
      { path: "lib/interceptor/dump.js", citedAs: "sibling site" },
      { path: "lib/interceptor/response-error.js", citedAs: "sibling site" },
    ],
    savantOnlyInvariants: 4,
    savantOnlySiblingSites: 4,
    qualityContrast: {
      savant:
        "Detailed same-tick termination/listener ordering, a bounded rejection test at test/fetch/issue-6372.js, and a minimal fix proposing onAborted when the controller is already cancelled.",
      rag: "Named lib/web/fetch/index.js, but returned placeholder root-cause text and empty redTestPlan and minimalFixPlan fields.",
      degradedOutput: `{
  "rootCause": {
    "summary": "...",
    "causalChain": ["..."],
    "primaryFiles": ["lib/web/fetch/index.js", "lib/core/request.js"]
  },
  "crossFileInvariants": [],
  "siblingSites": [],
  "redTestPlan": "",
  "minimalFixPlan": "",
  "triageReason": "..."
}`,
    },
  },
]

export function cachedPromptPercentage(
  arm: Pick<ShowcaseArm, "promptTokens" | "cachedPromptTokens">
): number {
  return (arm.cachedPromptTokens / arm.promptTokens) * 100
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function executionFrom(value: unknown): unknown {
  if (!isRecord(value)) return undefined
  if (value.execution !== undefined) return value.execution
  if (value.executionEvidence !== undefined) return value.executionEvidence
  if (value.redGreenEvidence !== undefined) return value.redGreenEvidence
  if (
    value.redEvidence !== undefined ||
    value.greenEvidence !== undefined ||
    value.diff !== undefined ||
    value.gateResult !== undefined
  ) {
    return value
  }
  return undefined
}

function findExecutionEvidence(input: unknown): Map<string, unknown> {
  const evidence = new Map<string, unknown>()
  const runIds = new Set(VERIFIED_SHOWCASE_RUNS.map((run) => run.runId))

  function visit(value: unknown, key?: string): void {
    if (Array.isArray(value)) {
      value.forEach((item) => visit(item))
      return
    }
    if (!isRecord(value)) return

    const identity =
      typeof value.runId === "string"
        ? value.runId
        : key && runIds.has(key)
          ? key
          : undefined
    if (identity && runIds.has(identity)) {
      const execution = executionFrom(value)
      if (execution !== undefined) evidence.set(identity, execution)
    }
    Object.entries(value).forEach(([childKey, child]) => visit(child, childKey))
  }

  visit(input)
  return evidence
}

export function loadShowcaseData(filePath = LIVE_ABLATION_FILE): ShowcaseData {
  const evidence = new Map<string, unknown>()
  let optionalEvidence: ShowcaseData["optionalEvidence"] = "absent"

  if (existsSync(/* turbopackIgnore: true */ filePath)) {
    try {
      const parsed = JSON.parse(
        readFileSync(/* turbopackIgnore: true */ filePath, "utf8")
      ) as unknown
      const found = findExecutionEvidence(parsed)
      found.forEach((value, key) => evidence.set(key, value))
      optionalEvidence = "loaded"
    } catch {
      optionalEvidence = "unreadable"
    }
  }

  return {
    optionalEvidence,
    // Optional artifacts can add observed execution evidence, never rewrite verified telemetry.
    runs: VERIFIED_SHOWCASE_RUNS.map((run) => ({
      ...run,
      executionEvidence: evidence.get(run.runId),
    })),
  }
}
