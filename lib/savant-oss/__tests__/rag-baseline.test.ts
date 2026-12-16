import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  chunkCanonicalCorpus,
  prepareRagIndex,
  retrieveTopK,
  runRagBaseline,
} from "../rag-baseline";
import { TOKEN_COUNT_KIND, type CorpusManifest, type IssueTask } from "../types";

const temporaryDirectories: string[] = [];

function canonical(files: Array<[string, string]>): string {
  return files
    .map(
      ([path, text]) =>
        `===== BEGIN FILE: ${path} =====\n${text}${text.endsWith("\n") ? "" : "\n"}===== END FILE: ${path} =====\n`,
    )
    .join("");
}

function manifest(paths: string[]): CorpusManifest {
  return {
    formatVersion: 1,
    corpusHash: "abc123",
    commit: null,
    tokenCountKind: TOKEN_COUNT_KIND,
    totals: {
      fileCount: paths.length,
      excludedFileCount: 0,
      bytes: 10_000,
      chars: 10_000,
      estimatedTokens: 2500,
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
}

async function writeCorpus(files: Array<[string, string]>) {
  const directory = await mkdtemp(join(tmpdir(), "savant-rag-"));
  temporaryDirectories.push(directory);
  const corpusPath = join(directory, "manifests", "abc123", "corpus.txt");
  await mkdir(dirname(corpusPath), { recursive: true });
  await writeFile(corpusPath, canonical(files), "utf8");
  return { directory, corpusPath };
}

afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map((directory) =>
    rm(directory, { recursive: true, force: true }),
  ));
});

describe("deterministic Top-K RAG", () => {
  it("chunks only canonical file bodies with stable IDs, line ranges, and overlap", () => {
    const corpus = canonical([
      ["src/a.ts", "alpha beta gamma ".repeat(200)],
      ["src/b.ts", "second file\nwith two lines\n"],
    ]);
    const first = chunkCanonicalCorpus(corpus);
    const second = chunkCanonicalCorpus(corpus);
    expect(second).toEqual(first);
    expect(first.length).toBeGreaterThan(3);
    expect(first[0]!.id).toBe("src/a.ts#L1-L1");
    expect(first[0]!.chars).toBe(1400);
    expect(first[1]!.startChar).toBe(first[0]!.endChar - 200);
    expect(first.every((chunk) => chunk.tokenCountKind === TOKEN_COUNT_KIND)).toBe(true);
    expect(first.some((chunk) => chunk.filePath === "src/b.ts")).toBe(true);
  });

  it("caches the index by corpus hash and chunk policy and applies path boosts", async () => {
    const { directory, corpusPath } = await writeCorpus([
      ["src/other.ts", "unrelated rendering helper ".repeat(100)],
      [
        "lib/web/fetch/index.js",
        "onResponseError response body dispatch termination lifecycle ".repeat(50),
      ],
    ]);
    const options = {
      corpusPath,
      corpusHash: "abc123",
      cacheDirectory: join(directory, "cache"),
    };
    const first = await prepareRagIndex(options);
    const second = await prepareRagIndex(options);
    expect(first.cache).toBe("miss");
    expect(second.cache).toBe("hit");
    expect(JSON.parse(await readFile(join(directory, "cache", "abc123-1400-200.json"), "utf8"))).toMatchObject({
      corpusHash: "abc123",
      chunkPolicy: { chunkSizeChars: 1400, overlapChars: 200 },
    });
    const retrieved = retrieveTopK(
      second,
      "Fix lib/web/fetch/index.js onResponseError body termination",
      1,
    );
    expect(retrieved).toHaveLength(1);
    expect(retrieved[0]!.filePath).toBe("lib/web/fetch/index.js");
    expect(retrieved[0]!.score).toBeGreaterThan(0);
  });

  it("sends only retrieved chunks through the same Savant client and schema", async () => {
    const { directory, corpusPath } = await writeCorpus([
      ["src/other.ts", "unrelated rendering helper"],
      ["lib/web/fetch/index.js", "onResponseError response body dispatch termination"],
    ]);
    const issue: IssueTask = {
      reference: "nodejs/undici#1",
      url: "https://github.com/nodejs/undici/issues/1",
      title: "Fix lib/web/fetch/index.js onResponseError",
      body: "The response body does not terminate",
    };
    let requestCount = 0;
    let body: Record<string, unknown> = {};
    const fetchImpl: typeof fetch = async (_input, init) => {
      requestCount += 1;
      body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return Response.json({
        choices: [
          {
            message: {
              content: JSON.stringify({
                issueSummary: "hang",
                policyNotes: [],
                rootCause: {
                  summary: "dispatch",
                  causalChain: [],
                  primaryFiles: ["lib/web/fetch/index.js"],
                },
                crossFileInvariants: [],
                siblingSites: [],
                redTestPlan: "red",
                minimalFixPlan: "fix",
                triageRecommendation: "take",
                triageReason: "available",
              }),
            },
          },
        ],
        usage: { prompt_tokens: 40, completion_tokens: 10, total_tokens: 50 },
      });
    };
    const result = await runRagBaseline({
      manifest: manifest(["src/other.ts", "lib/web/fetch/index.js"]),
      corpusPath,
      cacheDirectory: join(directory, "cache"),
      issue,
      k: 1,
      stream: false,
      env: { SUBQ_API_KEY: "test" },
      fetchImpl,
    });
    const messages = body.messages as Array<{ content: string }>;
    expect(requestCount).toBe(1);
    expect(result.requestCount).toBe(1);
    expect(body.model).toBe("subq-savant-1.4");
    expect(body).not.toHaveProperty("temperature");
    expect(messages[1]!.content).toContain("RETRIEVED CHUNK: lib/web/fetch/index.js");
    expect(messages[1]!.content).not.toContain("unrelated rendering helper");
    expect(result.retrieval.k).toBe(1);
    expect(result.retrieval.chunks).toHaveLength(1);
    expect(result.retrieval.retrievedEstimatedTokens).toBe(
      Math.round(result.retrieval.retrievedChars / 4),
    );
    expect(result.retrieval.retrievedCorpusPercentage).toBeGreaterThan(0);
  });
});
