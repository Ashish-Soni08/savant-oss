"use client";

import { ArrowRight, Braces, FileCode2, ScanSearch, ShieldX } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import type {
  AblationComparison,
  ClientRagRunResult,
  ClientSavantRunResult,
  ContributionAnalysis,
} from "@/lib/savant-oss/types";
import { formatMs, formatNumber, Metric, StatusPill, StudioHeader } from "./studio-primitives";

export interface ReasoningProgress {
  preview: string;
  charCount: number;
  ttftMs: number | null;
  elapsedMs: number;
}

export interface ContextAblationStudioProps {
  savant?: ClientSavantRunResult;
  rag?: ClientRagRunResult;
  comparison?: AblationComparison;
  liveSavant?: ReasoningProgress;
  liveRag?: ReasoningProgress;
  running?: boolean;
  onExecute?: () => void;
}

function AnalysisDetails({ analysis }: { analysis: ContributionAnalysis }) {
  return (
    <div className="space-y-4">
      <section>
        <h4 className="font-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">Causal root-cause chain</h4>
        <p className="mt-2 text-xs leading-5">{analysis.rootCause.summary}</p>
        <ol className="mt-2 space-y-1.5">
          {analysis.rootCause.causalChain.map((step, index) => (
            <li key={`${index}-${step}`} className="flex gap-2 text-[11px] leading-4 text-muted-foreground"><span className="font-mono text-foreground">{index + 1}.</span><span>{step}</span></li>
          ))}
        </ol>
        <div className="mt-2 flex flex-wrap gap-1.5">{analysis.rootCause.primaryFiles.map((file) => <code key={file} className="rounded bg-muted px-1.5 py-1 font-mono text-[10px]">{file}</code>)}</div>
      </section>
      <section>
        <h4 className="font-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">Cross-file invariants</h4>
        <div className="mt-2 space-y-2">{analysis.crossFileInvariants.length ? analysis.crossFileInvariants.map((item, index) => (
          <div key={`${index}-${item.description}`} className="rounded-md border border-border p-2.5 text-[11px] leading-4"><p>{item.description}</p><p className="mt-1 font-mono text-[10px] text-muted-foreground">{item.files.join(" · ")}</p></div>
        )) : <p className="text-[11px] text-muted-foreground">None reported.</p>}</div>
      </section>
      <section>
        <h4 className="font-mono text-[10px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">Sibling call sites</h4>
        <div className="mt-2 space-y-1.5">{analysis.siblingSites.length ? analysis.siblingSites.map((site) => <div key={`${site.path}-${site.reason}`} className="text-[11px]"><code className="font-mono text-[10px]">{site.path}</code><p className="text-muted-foreground">{site.reason}</p></div>) : <p className="text-[11px] text-muted-foreground">None reported.</p>}</div>
      </section>
    </div>
  );
}

function CitationAudit({ grounded, hallucinated }: { grounded: string[]; hallucinated: string[] }) {
  return (
    <div className="rounded-lg border border-border bg-muted/15 p-3">
      <div className="flex items-center justify-between text-[10px] font-medium uppercase tracking-wide text-muted-foreground"><span>Grounded file check</span><span className="font-mono">{grounded.length} grounded · {hallucinated.length} ungrounded</span></div>
      {hallucinated.length > 0 && <div className="mt-2 flex flex-wrap gap-1">{hallucinated.map((file) => <code key={file} className="rounded bg-rose-500/10 px-1.5 py-0.5 font-mono text-[10px] text-rose-700 dark:text-rose-400">{file}</code>)}</div>}
    </div>
  );
}

export function ContextAblationStudio({ savant, rag, comparison, liveSavant, liveRag, running, onExecute }: ContextAblationStudioProps) {
  const empty = !savant && !rag && !running;
  return (
    <Card className="surface-raised gap-0 py-0">
      <StudioHeader
        eyebrow="02 · Same model · same schema · same canonical corpus"
        title="Whole-Repo Savant vs. Chunked Top-K RAG"
        description="A fair live ablation: one whole-corpus request against deterministic BM25 Top-K retrieval, both using SubQ Savant 1.4 and the identical strict contribution schema."
        actions={<>
          {running && <StatusPill tone="info">Live model calls</StatusPill>}
          {savant && <Button size="sm" onClick={onExecute} disabled={!onExecute}>Verify Savant finding<ArrowRight className="size-3.5" /></Button>}
        </>}
      />
      {empty ? <div className="px-5 py-12 text-center text-xs text-muted-foreground">Run the ablation to compare real provider usage, findings, citations, and retrieval blindspots.</div> : (
        <div className="space-y-5 p-5">
          <div className="grid gap-4 xl:grid-cols-2">
            <section className="overflow-hidden rounded-xl border border-foreground/15 bg-background">
              <div className="border-b border-border bg-muted/25 p-4">
                <div className="flex items-start justify-between gap-3">
                  <div><div className="flex items-center gap-2 text-sm font-semibold"><Braces className="size-4" />SubQ Savant 1.4 — 1-Pass Whole Repo</div><p className="mt-1 font-mono text-[10px] text-muted-foreground">100% eligible corpus · 0 chunks · 0 RAG</p></div>
                  <StatusPill tone={savant ? "success" : "info"}>{savant ? "1 request complete" : "streaming"}</StatusPill>
                </div>
                <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
                  <Metric label="TTFT" value={formatMs(savant?.latency.ttftMs ?? liveSavant?.ttftMs)} />
                  <Metric label="Prompt tokens" value={formatNumber(savant?.usage.promptTokens)} hint="exact provider" />
                  <Metric label="Cached tokens" value={formatNumber(savant?.usage.cachedPromptTokens)} hint="exact provider" />
                  <Metric label="Reasoning tokens" value={formatNumber(savant?.usage.reasoningTokens)} hint={formatMs(savant?.latency.totalLatencyMs ?? liveSavant?.elapsedMs)} />
                </div>
              </div>
              <div className="space-y-4 p-4">
                {!savant && liveSavant && <div className="rounded-lg border border-border bg-muted/20 p-3"><div className="flex justify-between font-mono text-[10px] text-muted-foreground"><span>Live reasoning preview</span><span>{formatNumber(liveSavant.charCount)} chars</span></div><pre className="code-scroll mt-2 max-h-36 overflow-auto whitespace-pre-wrap font-mono text-[10px] leading-4 text-muted-foreground">{liveSavant.preview}</pre></div>}
                {savant ? <><AnalysisDetails analysis={savant.analysis} /><CitationAudit grounded={comparison?.savantCitations.groundedFiles ?? []} hallucinated={comparison?.savantCitations.hallucinatedFiles ?? []} /></> : !liveSavant && <p className="text-xs text-muted-foreground">Waiting for the whole-repo arm…</p>}
              </div>
            </section>

            <section className="overflow-hidden rounded-xl border border-border bg-background">
              <div className="border-b border-border bg-muted/15 p-4">
                <div className="flex items-start justify-between gap-3">
                  <div><div className="flex items-center gap-2 text-sm font-semibold"><ScanSearch className="size-4" />Chunked Top-K RAG Baseline</div><p className="mt-1 font-mono text-[10px] text-muted-foreground">Same subq-savant-1.4 model · {rag?.retrieval.k ?? "K"} chunks · {rag ? `${rag.retrieval.retrievedCorpusPercentage.toFixed(3)}% of repo` : "retrieving"}</p></div>
                  <StatusPill tone={rag ? "success" : "neutral"}>{rag ? "baseline complete" : "running"}</StatusPill>
                </div>
                <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
                  <Metric label="TTFT" value={formatMs(rag?.latency.ttftMs ?? liveRag?.ttftMs)} />
                  <Metric label="Prompt tokens" value={formatNumber(rag?.usage.promptTokens)} hint="exact provider" />
                  <Metric label="Cached tokens" value={formatNumber(rag?.usage.cachedPromptTokens)} hint="exact provider" />
                  <Metric label="Reasoning tokens" value={formatNumber(rag?.usage.reasoningTokens)} hint={formatMs(rag?.latency.totalLatencyMs ?? liveRag?.elapsedMs)} />
                </div>
              </div>
              <div className="space-y-4 p-4">
                {rag && <details className="rounded-lg border border-border bg-muted/15 p-3" open={!rag.analysis}><summary className="cursor-pointer text-xs font-medium">Retrieved chunk inspector · {rag.retrieval.chunks.length} exact chunks</summary><div className="mt-3 max-h-48 space-y-1.5 overflow-auto">{rag.retrieval.chunks.map((chunk) => <div key={chunk.id} className="grid grid-cols-[1fr_auto] gap-3 rounded border border-border/70 bg-background px-2.5 py-2"><div className="min-w-0"><code className="block truncate font-mono text-[10px]">{chunk.id}</code><span className="font-mono text-[9px] text-muted-foreground">{chunk.filePath}:L{chunk.startLine}-L{chunk.endLine}</span></div><span className="font-mono text-[9px] text-muted-foreground">BM25 {chunk.score.toFixed(2)}</span></div>)}</div><p className="mt-2 text-[10px] text-muted-foreground">Chunk bodies remain server-side; this inspector contains paths, lines, IDs, and scores only.</p></details>}
                {!rag && liveRag && <div className="rounded-lg border border-border bg-muted/20 p-3"><div className="flex justify-between font-mono text-[10px] text-muted-foreground"><span>Live reasoning preview</span><span>{formatNumber(liveRag.charCount)} chars</span></div><pre className="code-scroll mt-2 max-h-36 overflow-auto whitespace-pre-wrap font-mono text-[10px] leading-4 text-muted-foreground">{liveRag.preview}</pre></div>}
                {rag ? <><AnalysisDetails analysis={rag.analysis} /><CitationAudit grounded={comparison?.ragCitations.groundedFiles ?? []} hallucinated={comparison?.ragCitations.hallucinatedFiles ?? []} /></> : !liveRag && <p className="text-xs text-muted-foreground">Waiting for deterministic Top-K retrieval…</p>}
              </div>
            </section>
          </div>

          {comparison && <section className="overflow-hidden rounded-xl border border-amber-500/30 bg-amber-500/[0.035]">
            <div className="flex items-center gap-2 border-b border-amber-500/20 px-4 py-3"><ShieldX className="size-4 text-amber-700 dark:text-amber-400" /><h3 className="text-sm font-semibold">What Chunked RAG Missed (Retrieval Blindspots)</h3><StatusPill tone={comparison.retrievalBlindspots.length ? "warning" : "success"}>{comparison.retrievalBlindspots.length} files · 0 chunks retrieved</StatusPill></div>
            <div className="grid gap-4 p-4 lg:grid-cols-2">
              <div>
                {comparison.retrievalBlindspots.length ? <div className="overflow-hidden rounded-lg border border-border bg-background"><div className="grid grid-cols-[1fr_auto] border-b border-border bg-muted/30 px-3 py-2 font-mono text-[10px] uppercase text-muted-foreground"><span>Savant-cited file</span><span>RAG retrieval</span></div>{comparison.retrievalBlindspots.map((item) => <div key={item.filePath} className="grid grid-cols-[1fr_auto] items-center gap-3 border-b border-border px-3 py-2.5 last:border-0"><div><code className="font-mono text-[11px]">{item.filePath}</code><p className="mt-0.5 text-[10px] text-muted-foreground">{item.citedAs.join(" + ")}</p></div><StatusPill tone="danger">0 chunks</StatusPill></div>)}</div> : <p className="rounded-lg border border-border bg-background p-4 text-xs text-muted-foreground">Every Savant root-cause and sibling file had at least one retrieved chunk. The baseline is shown as measured, not staged.</p>}
              </div>
              <div className="rounded-lg border border-border bg-background p-3"><h4 className="flex items-center gap-2 text-xs font-semibold"><FileCode2 className="size-3.5" />Savant-only cross-file invariants</h4><div className="mt-2 max-h-56 space-y-2 overflow-auto">{comparison.savantOnlyCrossFileInvariants.length ? comparison.savantOnlyCrossFileInvariants.map((item, index) => <div key={`${index}-${item.description}`} className="rounded bg-muted/30 p-2.5 text-[11px] leading-4"><p>{item.description}</p><code className="mt-1 block font-mono text-[9px] text-muted-foreground">{item.files.join(" · ")}</code></div>) : <p className="text-[11px] text-muted-foreground">No unique invariants in this measured run.</p>}</div></div>
            </div>
          </section>}
        </div>
      )}
    </Card>
  );
}
