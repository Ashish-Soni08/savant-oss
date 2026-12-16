import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { estimateTokens } from "./corpus-packer";
import { runSavantAnalysis } from "./savant-client";
import {
  TOKEN_COUNT_KIND,
  type ChunkPolicy,
  type CorpusChunk,
  type CorpusManifest,
  type IssueTask,
  type RagRetrievalReport,
  type RagRunResult,
  type ReasoningEffort,
  type RetrievedChunk,
  type RetrievedFile,
} from "./types";

export const DEFAULT_CHUNK_POLICY: ChunkPolicy = {
  chunkSizeChars: 1400,
  overlapChars: 200,
};

interface IndexedChunk extends CorpusChunk {
  terms: Array<[string, number]>;
}

export interface RagIndex {
  formatVersion: 1;
  corpusHash: string;
  chunkPolicy: ChunkPolicy;
  chunks: IndexedChunk[];
  cache: "hit" | "miss";
}

export interface PrepareRagIndexOptions {
  corpusPath: string;
  corpusHash: string;
  cacheDirectory?: string;
  chunkPolicy?: ChunkPolicy;
}

export interface RunRagBaselineOptions {
  manifest: CorpusManifest;
  corpusPath: string;
  issue: IssueTask;
  k?: number;
  reasoningEffort?: ReasoningEffort;
  stream?: boolean;
  cacheDirectory?: string;
  env?: {
    SUBQ_API_KEY?: string;
    SUBQ_BASE_URL?: string;
    SUBQ_MODEL?: string;
    AI_GATEWAY_API_KEY?: string;
  };
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
  onReasoning?: (text: string) => void;
  onRetrieval?: (retrieval: RagRetrievalReport) => void;
}

export function tokenize(text: string): string[] {
  const expanded = text
    .replace(/([a-z\d])([A-Z])/g, "$1 $2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2");
  return (expanded.toLowerCase().match(/[\p{L}\p{N}_]+/gu) ?? []).filter(
    (token) => token.length > 1,
  );
}

function termFrequencies(text: string): Array<[string, number]> {
  const frequencies = new Map<string, number>();
  for (const token of tokenize(text)) {
    frequencies.set(token, (frequencies.get(token) ?? 0) + 1);
  }
  return [...frequencies.entries()].sort((a, b) => a[0].localeCompare(b[0]));
}

function lineStarts(text: string): number[] {
  const starts = [0];
  for (let index = 0; index < text.length; index += 1) {
    if (text.charCodeAt(index) === 10) starts.push(index + 1);
  }
  return starts;
}

function lineAt(starts: number[], offset: number): number {
  let low = 0;
  let high = starts.length - 1;
  while (low <= high) {
    const middle = Math.floor((low + high) / 2);
    if (starts[middle]! <= offset) low = middle + 1;
    else high = middle - 1;
  }
  return Math.max(1, high + 1);
}

function chunkFile(
  filePath: string,
  text: string,
  policy: ChunkPolicy,
): CorpusChunk[] {
  if (!text) return [];
  const starts = lineStarts(text);
  const chunks: CorpusChunk[] = [];
  const usedIds = new Map<string, number>();
  let start = 0;
  while (start < text.length) {
    let end = Math.min(text.length, start + policy.chunkSizeChars);
    if (end < text.length && /[\uD800-\uDBFF]/.test(text[end - 1]!)) end -= 1;
    const startLine = lineAt(starts, start);
    const endLine = lineAt(starts, Math.max(start, end - 1));
    const baseId = `${filePath}#L${startLine}-L${endLine}`;
    const occurrence = (usedIds.get(baseId) ?? 0) + 1;
    usedIds.set(baseId, occurrence);
    const id = occurrence === 1 ? baseId : `${baseId}:part${occurrence}`;
    const chunkText = text.slice(start, end);
    chunks.push({
      id,
      filePath,
      startLine,
      endLine,
      startChar: start,
      endChar: end,
      chars: chunkText.length,
      estimatedTokens: estimateTokens(chunkText.length),
      tokenCountKind: TOKEN_COUNT_KIND,
      text: chunkText,
    });
    if (end >= text.length) break;
    let next = Math.max(start + 1, end - policy.overlapChars);
    if (next < text.length && /[\uDC00-\uDFFF]/.test(text[next]!)) next += 1;
    start = next;
  }
  return chunks;
}

export function chunkCanonicalCorpus(
  corpus: string,
  chunkPolicy: ChunkPolicy = DEFAULT_CHUNK_POLICY,
): CorpusChunk[] {
  const chunks: CorpusChunk[] = [];
  const beginMarker = "===== BEGIN FILE: ";
  let cursor = 0;
  while (cursor < corpus.length) {
    const begin = corpus.indexOf(beginMarker, cursor);
    if (begin < 0) break;
    const headerEnd = corpus.indexOf(" =====\n", begin);
    if (headerEnd < 0) throw new Error("Canonical corpus has a malformed file header");
    const filePath = corpus.slice(begin + beginMarker.length, headerEnd);
    const contentStart = headerEnd + " =====\n".length;
    const endMarker = `===== END FILE: ${filePath} =====`;
    const contentEnd = corpus.indexOf(endMarker, contentStart);
    if (contentEnd < 0) throw new Error(`Canonical corpus has no end marker for ${filePath}`);
    chunks.push(...chunkFile(filePath, corpus.slice(contentStart, contentEnd), chunkPolicy));
    cursor = contentEnd + endMarker.length;
  }
  return chunks;
}

function cacheMatches(index: RagIndex, corpusHash: string, policy: ChunkPolicy): boolean {
  return (
    index.formatVersion === 1 &&
    index.corpusHash === corpusHash &&
    index.chunkPolicy.chunkSizeChars === policy.chunkSizeChars &&
    index.chunkPolicy.overlapChars === policy.overlapChars &&
    Array.isArray(index.chunks)
  );
}

export async function prepareRagIndex(options: PrepareRagIndexOptions): Promise<RagIndex> {
  const chunkPolicy = options.chunkPolicy ?? DEFAULT_CHUNK_POLICY;
  const cacheDirectory =
    options.cacheDirectory ?? resolve(dirname(options.corpusPath), "../../rag-index");
  const cachePath = join(
    cacheDirectory,
    `${options.corpusHash}-${chunkPolicy.chunkSizeChars}-${chunkPolicy.overlapChars}.json`,
  );
  try {
    const cached = JSON.parse(await readFile(cachePath, "utf8")) as RagIndex;
    if (cacheMatches(cached, options.corpusHash, chunkPolicy)) {
      return { ...cached, cache: "hit" };
    }
  } catch {
    // A missing or partial cache is rebuilt from the canonical corpus.
  }

  const corpus = await readFile(options.corpusPath, "utf8");
  const chunks = chunkCanonicalCorpus(corpus, chunkPolicy).map((chunk) => ({
    ...chunk,
    terms: termFrequencies(`${chunk.filePath}\n${chunk.text}`),
  }));
  const index: RagIndex = {
    formatVersion: 1,
    corpusHash: options.corpusHash,
    chunkPolicy,
    chunks,
    cache: "miss",
  };
  await mkdir(cacheDirectory, { recursive: true });
  const tempPath = `${cachePath}.${randomUUID()}.tmp`;
  await writeFile(tempPath, JSON.stringify(index), "utf8");
  await rename(tempPath, cachePath);
  return index;
}

export function retrieveTopK(index: RagIndex, query: string, k = 24): RetrievedChunk[] {
  if (!Number.isInteger(k) || k < 1) throw new Error("RAG K must be a positive integer");
  const queryTerms = [...new Set(tokenize(query))];
  const documents = index.chunks.map((chunk) => ({
    chunk,
    terms: new Map(chunk.terms),
    length: chunk.terms.reduce((sum, [, count]) => sum + count, 0),
  }));
  const averageLength =
    documents.reduce((sum, document) => sum + document.length, 0) /
    Math.max(1, documents.length);
  const documentFrequency = new Map<string, number>();
  for (const term of queryTerms) {
    documentFrequency.set(
      term,
      documents.reduce((count, document) => count + (document.terms.has(term) ? 1 : 0), 0),
    );
  }
  const lowerQuery = query.toLowerCase();
  const symbols = [
    ...new Set(
      (query.match(/[A-Za-z_$][A-Za-z\d_$]{2,}/g) ?? []).filter(
        (symbol) => /[A-Z_]/.test(symbol),
      ),
    ),
  ];

  return documents
    .map((document) => {
      let score = 0;
      for (const term of queryTerms) {
        const frequency = document.terms.get(term) ?? 0;
        if (!frequency) continue;
        const df = documentFrequency.get(term) ?? 0;
        const inverseDocumentFrequency = Math.log(
          1 + (documents.length - df + 0.5) / (df + 0.5),
        );
        score +=
          inverseDocumentFrequency *
          ((frequency * 2.5) /
            (frequency + 1.5 * (0.25 + 0.75 * (document.length / averageLength))));
      }
      const lowerPath = document.chunk.filePath.toLowerCase();
      if (lowerQuery.includes(lowerPath)) score += 8;
      const base = lowerPath.split("/").pop()!;
      if (base.includes(".") && lowerQuery.includes(base)) score += 2;
      for (const symbol of symbols.slice(0, 20)) {
        if (document.chunk.text.includes(symbol)) score += 0.5;
      }
      return {
        ...document.chunk,
        score: Math.round(score * 1_000_000) / 1_000_000,
      };
    })
    .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id))
    .slice(0, Math.min(k, documents.length));
}

function retrievalFiles(chunks: RetrievedChunk[]): RetrievedFile[] {
  const files = new Map<string, RetrievedFile>();
  for (const chunk of chunks) {
    const file = files.get(chunk.filePath) ?? {
      path: chunk.filePath,
      chunkIds: [],
      lineRanges: [],
    };
    file.chunkIds.push(chunk.id);
    file.lineRanges.push({ startLine: chunk.startLine, endLine: chunk.endLine });
    files.set(chunk.filePath, file);
  }
  return [...files.values()].sort((a, b) => a.path.localeCompare(b.path));
}

export function formatRetrievedContext(chunks: RetrievedChunk[]): string {
  return chunks
    .map(
      (chunk) =>
        `===== RETRIEVED CHUNK: ${chunk.id} =====\n${chunk.text}\n===== END RETRIEVED CHUNK: ${chunk.id} =====`,
    )
    .join("\n\n");
}

export async function runRagBaseline(
  options: RunRagBaselineOptions,
): Promise<RagRunResult> {
  const k = options.k ?? 24;
  const query = `${options.issue.title}\n${options.issue.body}`;
  const index = await prepareRagIndex({
    corpusPath: options.corpusPath,
    corpusHash: options.manifest.corpusHash,
    cacheDirectory: options.cacheDirectory,
  });
  const chunks = retrieveTopK(index, query, k);
  const retrievedChars = chunks.reduce((sum, chunk) => sum + chunk.chars, 0);
  const retrieval: RagRetrievalReport = {
    query,
    k,
    chunkPolicy: index.chunkPolicy,
    chunks,
    files: retrievalFiles(chunks),
    retrievedChars,
    retrievedEstimatedTokens: estimateTokens(retrievedChars),
    eligibleChars: options.manifest.totals.chars,
    eligibleEstimatedTokens: options.manifest.totals.estimatedTokens,
    retrievedCorpusPercentage:
      options.manifest.totals.chars === 0
        ? 0
        : Math.round((retrievedChars / options.manifest.totals.chars) * 1_000_000) / 10_000,
    tokenCountKind: TOKEN_COUNT_KIND,
    indexCache: index.cache,
  };
  options.onRetrieval?.(retrieval);
  const result = await runSavantAnalysis({
    corpusHash: options.manifest.corpusHash,
    corpusText: formatRetrievedContext(chunks),
    issue: options.issue,
    reasoningEffort: options.reasoningEffort,
    stream: options.stream,
    env: options.env,
    fetchImpl: options.fetchImpl,
    signal: options.signal,
    onReasoning: options.onReasoning,
  });
  return { ...result, retrieval };
}
