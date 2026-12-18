import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, describe, expect, it } from "vitest"
import { cachedPromptPercentage, loadShowcaseData } from "../showcase-data"

const temporaryDirectories: string[] = []

function temporaryDirectory(): string {
  const directory = mkdtempSync(join(tmpdir(), "savant-showcase-"))
  temporaryDirectories.push(directory)
  return directory
}

afterEach(() => {
  temporaryDirectories.splice(0).forEach((directory) => {
    rmSync(directory, { recursive: true, force: true })
  })
})

describe("public showcase data", () => {
  it("falls back to all three verified Dec 18 records when the optional artifact is absent", () => {
    const filePath = join(temporaryDirectory(), "missing.json")
    const data = loadShowcaseData(filePath)

    expect(data.optionalEvidence).toBe("absent")
    expect(data.runs.map((run) => run.id)).toEqual([
      "graphql-5152",
      "graphql-5156",
      "undici-6372",
    ])
    expect(data.runs.map((run) => run.runId)).toEqual([
      "2026-12-18T18-56-15-047Z-9dd55b46",
      "2026-12-18T19-00-15-456Z-b2a5d7f6",
      "2026-12-18T19-04-45-430Z-7a4a4f87",
    ])
    expect(data.runs.every((run) => run.executionEvidence === undefined)).toBe(
      true
    )
  })

  it("preserves exact provider telemetry, corpus hashes, and citation audits", () => {
    const data = loadShowcaseData(join(temporaryDirectory(), "missing.json"))

    expect(
      data.runs.map((run) => ({
        corpus: run.corpus,
        savant: run.savant,
        rag: run.rag,
      }))
    ).toEqual([
      {
        corpus: {
          files: 635,
          chars: 6793199,
          estimatedTokens: 1698376,
          sha256:
            "e7bd2b618d58ccbc9020f98f849fe51a97c5b0f218b1c1412f44c58a6ba34071",
        },
        savant: expect.objectContaining({
          promptTokens: 1605853,
          cachedPromptTokens: 0,
          completionTokens: 12998,
          reasoningTokens: 12171,
          totalTokens: 1618851,
          ttftMs: 159607.893,
          totalLatencyMs: 169258.281,
          groundedCitations: 12,
          hallucinatedCitations: 0,
        }),
        rag: expect.objectContaining({
          corpusRetrieved: "0.4829%",
          promptTokens: 9734,
          cachedPromptTokens: 0,
          completionTokens: 4183,
          reasoningTokens: 3122,
          totalTokens: 13917,
          ttftMs: 34346.277,
          totalLatencyMs: 44197.176,
          groundedCitations: 2,
          hallucinatedCitations: 2,
        }),
      },
      {
        corpus: {
          files: 635,
          chars: 6793199,
          estimatedTokens: 1698376,
          sha256:
            "e7bd2b618d58ccbc9020f98f849fe51a97c5b0f218b1c1412f44c58a6ba34071",
        },
        savant: expect.objectContaining({
          promptTokens: 1606672,
          cachedPromptTokens: 1605248,
          completionTokens: 21247,
          reasoningTokens: 19347,
          totalTokens: 1627919,
          ttftMs: 183150.753,
          totalLatencyMs: 198837.814,
          groundedCitations: 11,
          hallucinatedCitations: 0,
        }),
        rag: expect.objectContaining({
          corpusRetrieved: "0.4889%",
          promptTokens: 11191,
          cachedPromptTokens: 0,
          completionTokens: 8955,
          reasoningTokens: 7662,
          totalTokens: 20146,
          ttftMs: 73906.646,
          totalLatencyMs: 85451.941,
          groundedCitations: 3,
          hallucinatedCitations: 0,
        }),
      },
      {
        corpus: {
          files: 870,
          chars: 7688993,
          estimatedTokens: 1922364,
          sha256:
            "d0cc4282e0e4892989ed65eafb09a24cef4ae7e33816e5c0eb5bfcc73c3d3944",
        },
        savant: expect.objectContaining({
          promptTokens: 2015916,
          cachedPromptTokens: 0,
          completionTokens: 10380,
          reasoningTokens: 8782,
          totalTokens: 2026296,
          ttftMs: 165642.608,
          totalLatencyMs: 189005.603,
          groundedCitations: 6,
          hallucinatedCitations: 0,
        }),
        rag: expect.objectContaining({
          corpusRetrieved: "0.4342%",
          promptTokens: 10919,
          cachedPromptTokens: 0,
          completionTokens: 5333,
          reasoningTokens: 5164,
          totalTokens: 16252,
          ttftMs: 72049.024,
          totalLatencyMs: 74477.513,
          groundedCitations: 2,
          hallucinatedCitations: 0,
        }),
      },
    ])
  })

  it("verifies the exact cache percentage and zero Whole-Repo hallucinations", () => {
    const data = loadShowcaseData(join(temporaryDirectory(), "missing.json"))
    const cachedRun = data.runs.find((run) => run.id === "graphql-5156")!

    expect(cachedPromptPercentage(cachedRun.savant)).toBeCloseTo(
      99.91136958881464,
      12
    )
    expect(cachedPromptPercentage(cachedRun.savant).toFixed(4)).toBe("99.9114")
    expect(cachedRun.cacheProof?.exactCachedPercentage).toBe(99.91136958881464)
    expect(cachedRun.cacheProof?.cachedPercentage).toBe(99.9114)
    expect(
      data.runs.reduce(
        (total, run) => total + run.savant.hallucinatedCitations,
        0
      )
    ).toBe(0)
  })

  it("retains the flagship zero-chunk matrix and honest RAG tie", () => {
    const data = loadShowcaseData(join(temporaryDirectory(), "missing.json"))
    const flagship = data.runs.find((run) => run.id === "graphql-5152")!
    const tie = data.runs.find((run) => run.id === "graphql-5156")!

    expect(flagship.groundTruth.number).toBe(5153)
    expect(flagship.groundTruth.files.map((file) => file.ragChunks)).toEqual([
      0, 0, 0,
    ])
    expect(flagship.groundTruth.files.map((file) => file.path)).toEqual([
      "src/utilities/__tests__/printSchema-test.ts",
      "src/utilities/__tests__/valueToLiteral-test.ts",
      "src/utilities/valueToLiteral.ts",
    ])
    expect(tie.groundTruth.files[1]).toMatchObject({
      path: "src/utilities/findSchemaChanges.ts",
      ragChunks: 11,
      savantEvidence: "RC+SS+CI",
      ragEvidence: "RC+SS+CI",
    })
  })

  it("attaches optional execution evidence by run ID without changing verified telemetry", () => {
    const directory = temporaryDirectory()
    const filePath = join(directory, "2026-12-18-live-ablation.json")
    const execution = {
      runId: "2026-12-18T18-56-15-047Z-9dd55b46",
      status: "green_verified",
      redEvidence: {
        command:
          "npm run node:test -- src/utilities/__tests__/valueToLiteral-test.ts",
        exitCode: 1,
        timedOut: false,
      },
      greenEvidence: {
        command:
          "npm run node:test -- src/utilities/__tests__/valueToLiteral-test.ts",
        exitCode: 0,
        timedOut: false,
      },
      diff: { diffHash: "observed-diff-hash" },
    }
    writeFileSync(
      filePath,
      JSON.stringify({
        runs: [
          {
            runId: "2026-12-18T18-56-15-047Z-9dd55b46",
            execution,
            savant: { promptTokens: 1 },
          },
        ],
      })
    )

    const data = loadShowcaseData(filePath)
    const flagship = data.runs.find((run) => run.id === "graphql-5152")!

    expect(data.optionalEvidence).toBe("loaded")
    expect(flagship.executionEvidence).toEqual(execution)
    expect(flagship.savant.promptTokens).toBe(1605853)
    expect(
      data.runs
        .filter((run) => run.executionEvidence !== undefined)
        .map((run) => run.id)
    ).toEqual(["graphql-5152"])
  })

  it("keeps verified records usable when the optional artifact is malformed", () => {
    const directory = temporaryDirectory()
    const filePath = join(directory, "2026-12-18-live-ablation.json")
    writeFileSync(filePath, "{not-json")

    const data = loadShowcaseData(filePath)

    expect(data.optionalEvidence).toBe("unreadable")
    expect(data.runs).toHaveLength(3)
    expect(data.runs[2]?.savant.promptTokens).toBe(2015916)
    expect(data.runs.every((run) => run.executionEvidence === undefined)).toBe(
      true
    )
  })
})
