import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { getDefaultWorkspaceCwd } from "../workspace-path";
import type {
  ClientRagRunResult,
  ClientRetrievedChunk,
  ClientSavantRunResult,
  ClientStoredRun,
  CorpusManifest,
  CorpusManifestTelemetry,
  IssuePreflight,
  IssueTelemetry,
  LedgerRow,
  RagRunResult,
  SavantRunResult,
  StoredRun,
} from "./types";

export function resolveRepoPath(value?: string): string {
  return resolve(value?.trim() || getDefaultWorkspaceCwd());
}

export function outputRoot(repoPath: string): string {
  return join(resolveRepoPath(repoPath), ".savant-oss");
}

export function manifestTelemetry(manifest: CorpusManifest): CorpusManifestTelemetry {
  const reasons = new Map<string, number>();
  for (const exclusion of manifest.excluded) {
    reasons.set(exclusion.reason, (reasons.get(exclusion.reason) ?? 0) + 1);
  }
  return {
    formatVersion: manifest.formatVersion,
    corpusHash: manifest.corpusHash,
    commit: manifest.commit,
    tokenCountKind: manifest.tokenCountKind,
    totals: manifest.totals,
    directories: manifest.directories,
    exclusionBreakdown: [...reasons.entries()]
      .map(([reason, count]) => ({ reason, count }))
      .sort((a, b) => b.count - a.count || a.reason.localeCompare(b.reason)),
    excludedPreview: manifest.excluded.slice(0, 80),
  };
}

export function issueTelemetry(issue: IssuePreflight): IssueTelemetry {
  return {
    owner: issue.owner,
    repo: issue.repo,
    number: issue.number,
    url: issue.url,
    title: issue.title,
    state: issue.state,
    assignees: issue.assignees,
    linkedPullRequests: issue.linkedPullRequests,
    availability: issue.availability,
    evidence: issue.evidence,
  };
}

function clientChunk(chunk: RagRunResult["retrieval"]["chunks"][number]): ClientRetrievedChunk {
  return {
    id: chunk.id,
    filePath: chunk.filePath,
    startLine: chunk.startLine,
    endLine: chunk.endLine,
    startChar: chunk.startChar,
    endChar: chunk.endChar,
    chars: chunk.chars,
    estimatedTokens: chunk.estimatedTokens,
    tokenCountKind: chunk.tokenCountKind,
    score: chunk.score,
  };
}

export function clientSavant(result: SavantRunResult): ClientSavantRunResult {
  return {
    analysis: result.analysis,
    reasoning: result.reasoning,
    usage: result.usage,
    latency: result.latency,
    provider: result.provider,
    model: result.model,
    stream: result.stream,
    requestCount: result.requestCount,
  };
}

export function clientRetrieval(retrieval: RagRunResult["retrieval"]): ClientRagRunResult["retrieval"] {
  return {
    query: retrieval.query,
    k: retrieval.k,
    chunkPolicy: retrieval.chunkPolicy,
    chunks: retrieval.chunks.map(clientChunk),
    files: retrieval.files,
    retrievedChars: retrieval.retrievedChars,
    retrievedEstimatedTokens: retrieval.retrievedEstimatedTokens,
    eligibleChars: retrieval.eligibleChars,
    eligibleEstimatedTokens: retrieval.eligibleEstimatedTokens,
    retrievedCorpusPercentage: retrieval.retrievedCorpusPercentage,
    tokenCountKind: retrieval.tokenCountKind,
    indexCache: retrieval.indexCache,
  };
}

export function clientRag(result: RagRunResult): ClientRagRunResult {
  return { ...clientSavant(result), retrieval: clientRetrieval(result.retrieval) };
}

export function clientRun(run: StoredRun): ClientStoredRun {
  return {
    ...run,
    savant: run.savant ? clientSavant(run.savant) : undefined,
    rag: run.rag ? clientRag(run.rag) : undefined,
  };
}

export function publicError(error: unknown): string {
  const message = error instanceof Error ? error.message : "The operation failed.";
  return message
    .replace(/Bearer\s+[^\s,;]+/gi, "Bearer [redacted]")
    .replace(/\b(SUBQ_API_KEY|AI_GATEWAY_API_KEY|GITHUB_TOKEN|FACTORY_API_KEY)\s*[:=]\s*[^\s,;]+/gi, "$1=[redacted]")
    .slice(0, 1200);
}

export function jsonError(error: unknown, status = 400): Response {
  return Response.json({ error: publicError(error) }, { status, headers: { "Cache-Control": "no-store" } });
}

export type SseSend = (event: string, data: unknown) => void;

export function sseResponse(
  request: Request,
  operation: (send: SseSend, signal: AbortSignal) => Promise<void>,
): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let closed = false;
      const abort = new AbortController();
      const close = () => {
        if (closed) return;
        closed = true;
        clearInterval(heartbeat);
        request.signal.removeEventListener("abort", onAbort);
        try { controller.close(); } catch { /* The browser may already have disconnected. */ }
      };
      const write = (text: string) => {
        if (closed) return;
        try { controller.enqueue(encoder.encode(text)); } catch { close(); }
      };
      const send: SseSend = (event, data) => {
        write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
      };
      const heartbeat = setInterval(() => write(`: heartbeat ${Date.now()}\n\n`), 5000);
      const onAbort = () => { abort.abort(); close(); };
      if (request.signal.aborted) onAbort();
      else request.signal.addEventListener("abort", onAbort, { once: true });
      void operation(send, abort.signal)
        .catch((error: unknown) => {
          if (!abort.signal.aborted) send("error", { error: publicError(error) });
        })
        .finally(close);
    },
  });
  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-store, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}

export async function readLedgerRows(filePath: string, limit = 100): Promise<LedgerRow[]> {
  let text: string;
  try { text = await readFile(filePath, "utf8"); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
  const lines = text.trim().split("\n");
  return lines.slice(1).filter(Boolean).slice(-limit).reverse().map((line) => {
    const [timestamp, runId, phase, subject, decision, why, evidence, result, details] = line.split("\t");
    let parsedDetails: Record<string, unknown> | undefined;
    if (details) {
      try { parsedDetails = JSON.parse(details) as Record<string, unknown>; } catch { parsedDetails = undefined; }
    }
    return { timestamp, runId: runId ?? "", phase: phase ?? "", subject: subject ?? "", decision: decision ?? "", why: why ?? "", evidence: evidence ?? "", result: result ?? "", details: parsedDetails };
  });
}
