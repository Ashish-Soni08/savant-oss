import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { compareAblation } from "@/lib/savant-oss/ablation-compare";
import {
  clientRag,
  clientRetrieval,
  clientRun,
  clientSavant,
  issueTelemetry,
  jsonError,
  manifestTelemetry,
  outputRoot,
  resolveRepoPath,
  sseResponse,
  type SseSend,
} from "@/lib/savant-oss/http";
import { appendLedgerRow } from "@/lib/savant-oss/ledger";
import { runRepositoryPreflight } from "@/lib/savant-oss/preflight";
import { runRagBaseline } from "@/lib/savant-oss/rag-baseline";
import { RunStore } from "@/lib/savant-oss/run-store";
import { runSavantAnalysis } from "@/lib/savant-oss/savant-client";
import type { ReasoningEffort, StoredRun } from "@/lib/savant-oss/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface ContextRunRequest {
  repoPath?: string;
  issueRef?: string;
  k?: number;
  reasoningEffort?: ReasoningEffort;
  runRag?: boolean;
  corpusHash?: string;
  benchmarkOnly?: boolean;
}

function reasoningStream(arm: "savant" | "rag", send: SseSend) {
  const startedAt = Date.now();
  let chars = 0;
  let preview = "";
  let ttftMs: number | null = null;
  let lastSent = 0;
  return (delta: string) => {
    chars += delta.length;
    preview = `${preview}${delta}`.slice(-2400);
    ttftMs ??= Date.now() - startedAt;
    const now = Date.now();
    if (now - lastSent < 180) return;
    lastSent = now;
    send("savant_reasoning", { arm, preview, charCount: chars, ttftMs, elapsedMs: now - startedAt });
  };
}

export async function GET(request: Request): Promise<Response> {
  try {
    const repoPath = resolveRepoPath(new URL(request.url).searchParams.get("repoPath") ?? undefined);
    const runs = await new RunStore(outputRoot(repoPath)).listRuns();
    return Response.json({ runs }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return jsonError(error);
  }
}

export async function POST(request: Request): Promise<Response> {
  let body: ContextRunRequest;
  try {
    body = await request.json() as ContextRunRequest;
    if (!body.issueRef?.trim()) throw new Error("A GitHub issue is required.");
    if (body.k !== undefined && (!Number.isInteger(body.k) || body.k < 1 || body.k > 100)) {
      throw new Error("K must be an integer between 1 and 100.");
    }
    if (body.reasoningEffort && !["low", "high", "max"].includes(body.reasoningEffort)) {
      throw new Error("reasoningEffort must be low, high, or max.");
    }
  } catch (error) {
    return jsonError(error);
  }

  const repoPath = resolveRepoPath(body.repoPath);
  const root = outputRoot(repoPath);
  const store = new RunStore(root);
  return sseResponse(request, async (send, signal) => {
    let run: StoredRun | undefined;
    try {
      const { packed, policy, issue } = await runRepositoryPreflight({
        repoPath,
        issueRef: body.issueRef!,
      });
      const externalPrBlocked = policy.verdict === "bans" || issue.availability !== "available";
      if (policy.verdict === "bans") {
        throw new Error("Repository policy bans AI-assisted analysis; no Savant request was sent.");
      }
      if (issue.availability !== "available" && body.benchmarkOnly !== true) {
        throw new Error(`Issue availability is ${issue.availability}; enable Benchmark Only for analysis and local verification. External PR publication remains blocked.`);
      }
      if (body.corpusHash && body.corpusHash !== packed.manifest.corpusHash) {
        throw new Error("The repository changed since preflight. Pack and review the new corpus hash before running.");
      }
      const runId = `run-${new Date().toISOString().replace(/[:.]/g, "-")}-${randomUUID().slice(0, 8)}`;
      run = {
        runId,
        createdAt: new Date().toISOString(),
        status: "dry_run",
        repoPath,
        commit: packed.manifest.commit,
        corpusHash: packed.manifest.corpusHash,
        manifest: packed.manifest,
        policy,
        issue,
        options: { k: body.k ?? 24, reasoningEffort: body.reasoningEffort ?? "high", benchmarkOnly: body.benchmarkOnly === true },
      };
      await store.saveRun(run);
      send("preflight", {
        runId,
        manifest: manifestTelemetry(packed.manifest),
        policy,
        issue: issueTelemetry(issue),
        benchmarkOnly: body.benchmarkOnly === true,
        externalPrBlocked,
      });

      const corpusText = await readFile(packed.corpusPath, "utf8");
      const issueTask = {
        reference: `${issue.owner}/${issue.repo}#${issue.number}`,
        url: issue.url,
        title: issue.title,
        body: issue.body,
        comments: issue.comments,
      };
      send("arm_started", { arm: "savant", model: "subq-savant-1.4", coverage: "100% eligible corpus" });
      if (body.runRag !== false) send("arm_started", { arm: "rag", model: "subq-savant-1.4", k: run.options.k });

      const savantPromise = runSavantAnalysis({
        corpusHash: run.corpusHash,
        corpusText,
        issue: issueTask,
        reasoningEffort: run.options.reasoningEffort,
        signal,
        onReasoning: reasoningStream("savant", send),
      }).then((result) => {
        run!.savant = result;
        send("arm_completed", { arm: "savant", result: clientSavant(result) });
        return result;
      });
      const ragPromise = body.runRag === false ? Promise.resolve(undefined) : runRagBaseline({
        manifest: run.manifest,
        corpusPath: packed.corpusPath,
        issue: issueTask,
        k: run.options.k,
        reasoningEffort: run.options.reasoningEffort,
        cacheDirectory: join(root, "rag-index"),
        signal,
        onReasoning: reasoningStream("rag", send),
        onRetrieval: (retrieval) => send("rag_retrieved", clientRetrieval(retrieval)),
      }).then((result) => {
        run!.rag = result;
        send("arm_completed", { arm: "rag", result: clientRag(result) });
        return result;
      });
      const [savant, rag] = await Promise.all([savantPromise, ragPromise]);
      if (rag) {
        run.comparison = compareAblation({
          manifest: run.manifest,
          savantAnalysis: savant.analysis,
          ragAnalysis: rag.analysis,
          retrieval: rag.retrieval,
          savantTelemetry: { usage: savant.usage, latency: savant.latency, model: savant.model, requestCount: savant.requestCount },
          ragTelemetry: { usage: rag.usage, latency: rag.latency, model: rag.model, requestCount: rag.requestCount },
        });
        send("ablation_ready", run.comparison);
      }
      run.status = "completed";
      const artifactPath = await store.saveRun(run);
      await Promise.all([
        appendLedgerRow(join(root, "ledger.tsv"), {
          runId,
          phase: "savant_context",
          subject: issue.url,
          decision: "completed",
          why: "One-pass whole eligible corpus",
          evidence: `corpus ${run.corpusHash}; prompt tokens ${String(savant.usage.promptTokens)}; TTFT ${String(savant.latency.ttftMs)}ms`,
          result: "1 request",
        }),
        ...(rag ? [appendLedgerRow(join(root, "ledger.tsv"), {
          runId,
          phase: "rag_context",
          subject: issue.url,
          decision: "completed",
          why: `Deterministic Top-${rag.retrieval.k} same-model ablation`,
          evidence: `${rag.retrieval.chunks.length} chunks; ${rag.retrieval.retrievedCorpusPercentage}% corpus; prompt tokens ${String(rag.usage.promptTokens)}`,
          result: `${run.comparison?.retrievalBlindspots.length ?? 0} retrieval blindspots`,
        })] : []),
      ]);
      send("complete", { runId, artifactPath, run: clientRun(run) });
    } catch (error) {
      if (run) {
        run.status = "failed";
        run.error = error instanceof Error ? error.message : "Context run failed.";
        await store.saveRun(run).catch(() => undefined);
      }
      throw error;
    }
  });
}
