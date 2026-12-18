"use client"

import * as React from "react"
import Link from "next/link"
import {
  ArrowLeft,
  ArrowUpRight,
  Check,
  CheckCircle2,
  Code2,
  Database,
  FileCode2,
  FlaskConical,
  GitPullRequest,
  Layers,
  ShieldCheck,
  Terminal,
  XCircle,
  Zap,
} from "lucide-react"
import type { ShowcaseData, ShowcaseRun } from "@/lib/savant-oss/showcase-data"

const integer = new Intl.NumberFormat("en-US", {
  maximumFractionDigits: 0,
})
const milliseconds = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 3,
  maximumFractionDigits: 3,
})

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0 border-t border-border/80 py-2.5 first:border-t-0 sm:border-t-0">
      <dt className="text-[10px] font-medium tracking-[0.08em] text-muted-foreground uppercase">
        {label}
      </dt>
      <dd className="mt-1 font-mono text-xs font-medium break-words text-foreground tabular-nums">
        {value}
      </dd>
    </div>
  )
}

function ArmCard({
  arm,
  kind,
}: {
  arm: ShowcaseRun["savant"] | ShowcaseRun["rag"]
  kind: "savant" | "rag"
}) {
  const isSavant = kind === "savant"
  const cachedPercentage =
    arm.promptTokens > 0 ? (arm.cachedPromptTokens / arm.promptTokens) * 100 : 0

  return (
    <article
      className={`surface-raised overflow-hidden rounded-xl border bg-card ${
        isSavant ? "border-emerald-500/25" : "border-border"
      }`}
    >
      <div
        className={`h-0.5 ${isSavant ? "bg-emerald-500" : "bg-muted-foreground/35"}`}
      />
      <div className="p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              {isSavant ? (
                <Layers className="size-4 text-emerald-600 dark:text-emerald-400" />
              ) : (
                <Database className="size-4 text-muted-foreground" />
              )}
              <h3 className="text-sm font-semibold tracking-tight">
                {isSavant
                  ? "Savant 1-Pass Whole Repo (100%)"
                  : "Same-Model Top-K RAG (K=24, <0.5%)"}
              </h3>
            </div>
            <p className="mt-1 font-mono text-[10px] text-muted-foreground">
              subq-savant-1.4 · reasoning_effort=high · 1 request
            </p>
          </div>
          <span
            className={`rounded-full border px-2 py-0.5 font-mono text-[10px] ${
              isSavant
                ? "border-emerald-500/25 bg-emerald-500/5 text-emerald-700 dark:text-emerald-400"
                : "border-border bg-muted/50 text-muted-foreground"
            }`}
          >
            {arm.corpusRetrieved} corpus
          </span>
        </div>

        <dl className="mt-4 grid grid-cols-2 gap-x-5 sm:grid-cols-3">
          <Metric
            label="Prompt tokens"
            value={integer.format(arm.promptTokens)}
          />
          <Metric
            label="Cached prompt"
            value={integer.format(arm.cachedPromptTokens)}
          />
          <Metric
            label="Completion tokens"
            value={integer.format(arm.completionTokens)}
          />
          <Metric
            label="Reasoning tokens"
            value={integer.format(arm.reasoningTokens)}
          />
          <Metric
            label="Total tokens"
            value={integer.format(arm.totalTokens)}
          />
          <Metric
            label="Cache hit"
            value={
              arm.cachedPromptTokens > 0
                ? `${cachedPercentage.toFixed(4)}%`
                : "0%"
            }
          />
          <Metric
            label="TTFT"
            value={`${milliseconds.format(arm.ttftMs)} ms`}
          />
          <Metric
            label="Total latency"
            value={`${milliseconds.format(arm.totalLatencyMs)} ms`}
          />
          <Metric
            label="Citation audit"
            value={`${arm.groundedCitations} grounded · ${arm.hallucinatedCitations} hallucinated`}
          />
        </dl>

        {!isSavant && "retrievedChunks" in arm && (
          <div className="mt-3 rounded-lg border border-border bg-muted/30 px-3 py-2 font-mono text-[10px] leading-5 text-muted-foreground">
            {arm.retrievedChunks} chunks · {integer.format(arm.retrievedChars)}{" "}
            chars · {integer.format(arm.retrievedEstimatedTokens)} estimated
            tokens · index cache {arm.indexCache}
          </div>
        )}
      </div>
    </article>
  )
}

function GroundTruthMatrix({ run }: { run: ShowcaseRun }) {
  return (
    <section className="surface-raised overflow-hidden rounded-xl border border-border bg-card">
      <div className="flex flex-col gap-3 border-b border-border p-4 sm:flex-row sm:items-start sm:justify-between sm:p-5">
        <div>
          <div className="flex items-center gap-2 text-[10px] font-semibold tracking-[0.1em] text-muted-foreground uppercase">
            <GitPullRequest className="size-3.5" />
            Upstream PR ground-truth matrix
          </div>
          <a
            href={run.groundTruth.url}
            target="_blank"
            rel="noreferrer"
            className="mt-2 inline-flex items-start gap-1.5 text-sm font-semibold tracking-tight hover:underline"
          >
            PR #{run.groundTruth.number}: {run.groundTruth.title}
            <ArrowUpRight className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
          </a>
        </div>
        <span className="w-fit rounded-md border border-border bg-muted/40 px-2.5 py-1 font-mono text-[10px] text-muted-foreground">
          fetched after inference
        </span>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[760px] border-collapse text-left">
          <thead>
            <tr className="border-b border-border bg-muted/25 text-[10px] tracking-[0.08em] text-muted-foreground uppercase">
              <th className="px-5 py-2.5 font-medium">Upstream PR file</th>
              <th className="px-3 py-2.5 font-medium">Status</th>
              <th className="px-3 py-2.5 font-medium">RAG chunks</th>
              <th className="px-3 py-2.5 font-medium">Whole-Repo evidence</th>
              <th className="px-5 py-2.5 font-medium">RAG evidence</th>
            </tr>
          </thead>
          <tbody>
            {run.groundTruth.files.map((file) => (
              <tr
                key={file.path}
                className="border-b border-border/70 last:border-b-0"
              >
                <td className="px-5 py-3 font-mono text-[11px] text-foreground">
                  {file.path}
                  {file.ragChunkNote && (
                    <span className="mt-1 block text-[10px] text-muted-foreground">
                      {file.ragChunkNote}
                    </span>
                  )}
                </td>
                <td className="px-3 py-3 font-mono text-[10px] text-muted-foreground">
                  {file.status}
                </td>
                <td className="px-3 py-3">
                  <span
                    className={`inline-flex rounded-full border px-2 py-0.5 font-mono text-[10px] font-semibold ${
                      file.ragChunks === 0 && file.status !== "added"
                        ? "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-400"
                        : "border-border bg-muted/50 text-muted-foreground"
                    }`}
                  >
                    {file.ragChunks} chunks
                  </span>
                </td>
                <td className="px-3 py-3 font-mono text-[11px] font-medium">
                  {file.savantEvidence}
                </td>
                <td className="px-5 py-3 font-mono text-[11px] text-muted-foreground">
                  {file.ragEvidence}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="border-t border-border bg-muted/15 px-4 py-3 sm:px-5">
        <p className="text-xs font-medium">{run.groundTruth.result}</p>
        <p className="mt-1 text-[11px] leading-5 text-muted-foreground">
          {run.groundTruth.note}
        </p>
        <p className="mt-2 font-mono text-[9px] leading-4 text-muted-foreground">
          RC rootCause.primaryFiles · SS siblingSites · CI crossFileInvariants ·
          MF exact path in minimalFixPlan · RT exact path in redTestPlan
        </p>
      </div>
    </section>
  )
}

function Blindspots({ run }: { run: ShowcaseRun }) {
  return (
    <section className="rounded-xl border border-amber-500/20 bg-amber-500/[0.035] p-4 sm:p-5">
      <div className="flex items-center gap-2">
        <Zap className="size-4 text-amber-600 dark:text-amber-400" />
        <h3 className="text-sm font-semibold">
          Automatic 0-chunk retrieval blindspots
        </h3>
      </div>
      {run.blindspots.length > 0 ? (
        <div className="mt-3 grid gap-2 md:grid-cols-3">
          {run.blindspots.map((blindspot) => (
            <div
              key={blindspot.path}
              className="rounded-lg border border-amber-500/15 bg-card px-3 py-2.5"
            >
              <div className="font-mono text-[11px] font-medium break-words">
                {blindspot.path}
              </div>
              <div className="mt-1.5 flex items-center justify-between gap-2 text-[10px] text-muted-foreground">
                <span>{blindspot.citedAs}</span>
                <span className="font-mono font-semibold text-amber-700 dark:text-amber-400">
                  0 chunks
                </span>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <p className="mt-2 text-xs leading-5 text-muted-foreground">
          {run.noBlindspotNote}
        </p>
      )}
      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 font-mono text-[10px] text-muted-foreground">
        <span>{run.savantOnlyInvariants} Savant-only invariants</span>
        <span>{run.savantOnlySiblingSites} Savant-only sibling sites</span>
      </div>
    </section>
  )
}

function EvidenceCommand({ label, value }: { label: string; value: unknown }) {
  if (!value || typeof value !== "object") return null
  const evidence = value as Record<string, unknown>
  return (
    <div className="rounded-lg border border-border bg-background px-3 py-2 font-mono text-[10px]">
      <span className="font-semibold text-foreground">{label}</span>{" "}
      <span className="text-muted-foreground">
        {typeof evidence.command === "string"
          ? evidence.command
          : Array.isArray(evidence.command)
            ? evidence.command.join(" ")
            : "targeted command"}
        {" · "}exit {String(evidence.exitCode)}
        {evidence.timedOut === true ? " · timed out" : ""}
      </span>
    </div>
  )
}

function ExecutionEvidence({ evidence }: { evidence: unknown }) {
  if (!evidence) return null
  const record =
    typeof evidence === "object" && evidence !== null
      ? (evidence as Record<string, unknown>)
      : {}
  const diff =
    record.diff && typeof record.diff === "object"
      ? (record.diff as Record<string, unknown>)
      : undefined

  return (
    <section className="surface-raised rounded-xl border border-emerald-500/25 bg-emerald-500/[0.035] p-4 sm:p-5">
      <div className="flex items-center gap-2">
        <CheckCircle2 className="size-4 text-emerald-600 dark:text-emerald-400" />
        <h3 className="text-sm font-semibold">
          RED → GREEN execution evidence
        </h3>
      </div>
      <p className="mt-1 text-[11px] text-muted-foreground">
        Loaded from the bundled live-ablation artifact and matched to this exact
        run ID.
      </p>
      <div className="mt-3 grid gap-2 lg:grid-cols-2">
        <EvidenceCommand label="RED" value={record.redEvidence} />
        <EvidenceCommand label="GREEN" value={record.greenEvidence} />
      </div>
      {typeof diff?.diffHash === "string" && (
        <p className="mt-3 font-mono text-[10px] break-all text-muted-foreground">
          Current diff SHA-256: {diff.diffHash}
        </p>
      )}
      <details className="mt-3 rounded-lg border border-border bg-card px-3 py-2">
        <summary className="cursor-pointer text-xs font-medium">
          Inspect full execution record
        </summary>
        <pre className="code-scroll mt-3 max-h-96 overflow-auto font-mono text-[10px] leading-5 break-words whitespace-pre-wrap text-muted-foreground">
          {JSON.stringify(evidence, null, 2)}
        </pre>
      </details>
    </section>
  )
}

function RunDetails({ run }: { run: ShowcaseRun }) {
  return (
    <div className="space-y-4">
      <section className="rounded-xl border border-border bg-muted/25 px-4 py-3 sm:px-5">
        <div className="grid gap-3 lg:grid-cols-[1fr_1.35fr]">
          <div>
            <div className="text-[10px] font-medium tracking-[0.08em] text-muted-foreground uppercase">
              Original run ID
            </div>
            <div className="mt-1 font-mono text-[11px] break-all">
              {run.runId}
            </div>
          </div>
          <div>
            <div className="text-[10px] font-medium tracking-[0.08em] text-muted-foreground uppercase">
              Corpus SHA-256
            </div>
            <div className="mt-1 font-mono text-[11px] break-all">
              {run.corpus.sha256}
            </div>
          </div>
        </div>
        <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 border-t border-border/70 pt-2.5 font-mono text-[10px] text-muted-foreground">
          <span>{integer.format(run.corpus.files)} files</span>
          <span>{integer.format(run.corpus.chars)} chars</span>
          <span>
            {integer.format(run.corpus.estimatedTokens)} estimated tokens
          </span>
          <span>estimated_chars_div_4</span>
        </div>
      </section>

      <div className="grid gap-4 xl:grid-cols-2">
        <ArmCard arm={run.savant} kind="savant" />
        <ArmCard arm={run.rag} kind="rag" />
      </div>

      <GroundTruthMatrix run={run} />
      <Blindspots run={run} />
      <ExecutionEvidence evidence={run.executionEvidence} />

      {run.cacheProof && (
        <section className="surface-raised rounded-xl border border-border bg-card p-4 sm:p-5">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="size-4 text-emerald-600 dark:text-emerald-400" />
            <h3 className="text-sm font-semibold">
              Provider-verified prompt cache evidence
            </h3>
          </div>
          <div className="mt-4 grid gap-4 sm:grid-cols-3">
            <Metric
              label="Second request cached share"
              value={`${run.cacheProof.cachedPercentage.toFixed(4)}%`}
            />
            <Metric
              label="Exact cached ratio"
              value={`${run.cacheProof.exactCachedPercentage}%`}
            />
            <Metric
              label="Prompt count difference"
              value={`${integer.format(run.cacheProof.promptDifference)} tokens`}
            />
          </div>
          <p className="mt-3 border-t border-border pt-3 text-xs leading-5 text-muted-foreground">
            First request: {integer.format(run.cacheProof.firstPromptTokens)}{" "}
            prompt tokens, {run.cacheProof.firstCachedTokens} cached.{" "}
            {run.cacheProof.note} TTFT was 183,150.753 ms versus 159,607.893 ms
            uncached; total latency was 198,837.814 ms versus 169,258.281 ms.
          </p>
        </section>
      )}

      {run.hallucinatedRagCitations && (
        <section className="rounded-xl border border-rose-500/20 bg-rose-500/[0.035] p-4 sm:p-5">
          <div className="flex items-center gap-2">
            <XCircle className="size-4 text-rose-600 dark:text-rose-400" />
            <h3 className="text-sm font-semibold">
              RAG missing-context strings cited as files
            </h3>
          </div>
          <ul className="mt-3 space-y-2">
            {run.hallucinatedRagCitations.map((citation) => (
              <li
                key={citation}
                className="rounded-lg border border-rose-500/15 bg-card px-3 py-2 font-mono text-[10px] leading-5 text-muted-foreground"
              >
                “{citation}”
              </li>
            ))}
          </ul>
        </section>
      )}

      {run.qualityContrast && (
        <section className="surface-raised overflow-hidden rounded-xl border border-border bg-card">
          <div className="border-b border-border p-4 sm:p-5">
            <div className="flex items-center gap-2">
              <FileCode2 className="size-4" />
              <h3 className="text-sm font-semibold">
                Structured-output quality comparison
              </h3>
            </div>
            <div className="mt-3 grid gap-3 md:grid-cols-2">
              <div className="rounded-lg border border-emerald-500/20 bg-emerald-500/[0.035] p-3">
                <div className="flex items-center gap-1.5 text-xs font-semibold">
                  <Check className="size-3.5 text-emerald-600 dark:text-emerald-400" />
                  Whole-Repo
                </div>
                <p className="mt-2 text-[11px] leading-5 text-muted-foreground">
                  {run.qualityContrast.savant}
                </p>
              </div>
              <div className="rounded-lg border border-amber-500/20 bg-amber-500/[0.035] p-3">
                <div className="flex items-center gap-1.5 text-xs font-semibold">
                  <XCircle className="size-3.5 text-amber-600 dark:text-amber-400" />
                  Top-K RAG
                </div>
                <p className="mt-2 text-[11px] leading-5 text-muted-foreground">
                  {run.qualityContrast.rag}
                </p>
              </div>
            </div>
          </div>
          <div className="bg-muted/20 p-4 sm:p-5">
            <div className="mb-2 font-mono text-[10px] font-medium tracking-[0.08em] text-muted-foreground uppercase">
              Actual degraded RAG output
            </div>
            <pre className="code-scroll overflow-x-auto font-mono text-[10px] leading-5 text-muted-foreground">
              {run.qualityContrast.degradedOutput}
            </pre>
          </div>
        </section>
      )}
    </div>
  )
}

export function ShowcaseView({ data }: { data: ShowcaseData }) {
  const [selectedId, setSelectedId] = React.useState(data.runs[0]!.id)
  const selectedIndex = data.runs.findIndex((run) => run.id === selectedId)
  const run = data.runs[selectedIndex] ?? data.runs[0]!
  const flagship = data.runs.find((item) => item.id === "graphql-5152")!
  const flagshipRagChunks = flagship.groundTruth.files.reduce(
    (total, file) => total + file.ragChunks,
    0
  )
  const maxPromptTokens = Math.max(
    ...data.runs.map((item) => item.savant.promptTokens)
  )
  const cachedRun = data.runs.find((item) => item.cacheProof)!
  const totalSavantHallucinations = data.runs.reduce(
    (total, item) => total + item.savant.hallucinatedCitations,
    0
  )

  const kpis = [
    {
      value: `${(maxPromptTokens / 1_000_000).toFixed(2)}M`,
      label: "max single-request prompt tokens",
      note: integer.format(maxPromptTokens),
    },
    {
      value: `${flagshipRagChunks}/${flagship.groundTruth.files.length}`,
      label: "RAG chunks on flagship PR #5153",
      note: "all three upstream files",
    },
    {
      value: `${cachedRun.cacheProof!.cachedPercentage.toFixed(2)}%`,
      label: "verified prompt cache hit",
      note: "provider usage, second request",
    },
    {
      value: String(totalSavantHallucinations),
      label: "Whole-Repo hallucinated citations",
      note: "across all three runs",
    },
  ]

  function selectRelativeTab(direction: number) {
    const nextIndex =
      (selectedIndex + direction + data.runs.length) % data.runs.length
    const next = data.runs[nextIndex]!
    setSelectedId(next.id)
    document.getElementById(`showcase-tab-${next.id}`)?.focus()
  }

  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="sticky top-0 z-20 border-b border-border bg-background/90 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
          <Link href="/" className="flex min-w-0 items-center gap-2.5">
            <span className="flex size-7 shrink-0 items-center justify-center rounded-md bg-foreground font-mono text-xs font-bold text-background">
              S
            </span>
            <span className="truncate text-sm font-semibold tracking-[-0.02em]">
              savant-oss
            </span>
            <span className="hidden font-mono text-[10px] text-muted-foreground sm:inline">
              / live showcase
            </span>
          </Link>
          <div className="flex shrink-0 items-center gap-2">
            <Link
              href="/"
              className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-card px-3 text-xs font-medium transition-colors hover:bg-accent"
            >
              <ArrowLeft className="size-3.5" />
              <span className="hidden sm:inline">ContextMax OSS</span>
              <span className="sm:hidden">Workspace</span>
            </Link>
            <a
              href="https://github.com/Ashish-Soni08/savant-oss"
              target="_blank"
              rel="noreferrer"
              aria-label="Open savant-oss on GitHub"
              className="inline-flex size-8 items-center justify-center rounded-md border border-border bg-card transition-colors hover:bg-accent"
            >
              <Code2 className="size-4" />
            </a>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6 sm:py-10 lg:px-8">
        <section className="max-w-4xl">
          <div className="inline-flex items-center gap-2 rounded-full border border-emerald-500/25 bg-emerald-500/[0.055] px-3 py-1 font-mono text-[10px] font-semibold tracking-[0.055em] text-emerald-700 dark:text-emerald-400">
            <ShieldCheck className="size-3.5" />
            VERIFIED LIVE RUN REPLAY — DEC 18, 2026
          </div>
          <h1 className="mt-5 text-3xl font-semibold tracking-[-0.04em] sm:text-5xl">
            The context ablation, with receipts.
          </h1>
          <p className="mt-4 max-w-3xl text-sm leading-6 text-muted-foreground sm:text-base sm:leading-7">
            Inspect three real SubQ Savant 1.4 whole-repo runs against the same
            model with fixed lexical Top-24 RAG. Exact provider telemetry,
            upstream PR ground truth, and automatic zero-chunk blindspots. No
            database, API keys, or new model calls.
          </p>
          <div className="mt-4 flex flex-wrap gap-x-4 gap-y-1.5 font-mono text-[10px] text-muted-foreground">
            <span>3 completed live runs</span>
            <span>1 request per arm</span>
            <span>reasoning_effort=high</span>
            <span>strict contribution JSON Schema</span>
          </div>
        </section>

        <section
          aria-label="Headline benchmark results"
          className="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
        >
          {kpis.map((kpi) => (
            <div
              key={kpi.label}
              className="surface-raised rounded-xl border border-border bg-card p-4"
            >
              <div className="font-mono text-3xl font-semibold tracking-[-0.05em] tabular-nums">
                {kpi.value}
              </div>
              <div className="mt-2 text-xs leading-5 font-medium">
                {kpi.label}
              </div>
              <div className="mt-0.5 font-mono text-[10px] text-muted-foreground">
                {kpi.note}
              </div>
            </div>
          ))}
        </section>

        <nav
          aria-label="Benchmark runs"
          className="mt-8 grid gap-2 rounded-xl border border-border bg-muted/25 p-1.5 md:grid-cols-3"
        >
          {data.runs.map((item, index) => {
            const selected = item.id === run.id
            return (
              <button
                key={item.id}
                id={`showcase-tab-${item.id}`}
                type="button"
                aria-pressed={selected}
                aria-controls="showcase-run-panel"
                onClick={() => setSelectedId(item.id)}
                onKeyDown={(event) => {
                  if (event.key === "ArrowRight") {
                    event.preventDefault()
                    selectRelativeTab(1)
                  } else if (event.key === "ArrowLeft") {
                    event.preventDefault()
                    selectRelativeTab(-1)
                  } else if (event.key === "Home" || event.key === "End") {
                    event.preventDefault()
                    const next =
                      data.runs[
                        event.key === "Home" ? 0 : data.runs.length - 1
                      ]!
                    setSelectedId(next.id)
                    document.getElementById(`showcase-tab-${next.id}`)?.focus()
                  }
                }}
                className={`flex items-center justify-between gap-3 rounded-lg border px-3.5 py-3 text-left transition-all duration-150 ${
                  selected
                    ? "border-border bg-card text-foreground shadow-sm"
                    : "border-transparent text-muted-foreground hover:bg-card/60 hover:text-foreground"
                }`}
              >
                <span>
                  <span className="block text-xs font-semibold">
                    {item.issueLabel}
                  </span>
                  <span className="mt-0.5 block text-[10px]">
                    {item.eyebrow}
                  </span>
                </span>
                <span className="font-mono text-[10px] opacity-55">
                  0{index + 1}
                </span>
              </button>
            )
          })}
        </nav>

        <section id="showcase-run-panel" aria-live="polite" className="mt-6">
          <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div className="max-w-3xl">
              <div className="font-mono text-[10px] font-semibold tracking-[0.1em] text-emerald-700 uppercase dark:text-emerald-400">
                {run.eyebrow}
              </div>
              <a
                href={run.issueUrl}
                target="_blank"
                rel="noreferrer"
                className="mt-1.5 inline-flex items-center gap-1.5 text-xl font-semibold tracking-[-0.025em] hover:underline sm:text-2xl"
              >
                {run.issueLabel}
                <ArrowUpRight className="size-4 text-muted-foreground" />
              </a>
              <h2 className="mt-2 text-base font-medium tracking-tight">
                {run.headline}
              </h2>
              <p className="mt-2 text-xs leading-5 text-muted-foreground sm:text-sm sm:leading-6">
                {run.summary}
              </p>
            </div>
            <span className="w-fit shrink-0 rounded-md border border-border bg-card px-2.5 py-1.5 font-mono text-[10px] text-muted-foreground">
              REPLAY · NOT A LIVE CALL
            </span>
          </div>
          <RunDetails run={run} />
        </section>

        <section className="mt-8 rounded-xl border border-border bg-muted/20 px-4 py-3 text-[11px] leading-5 text-muted-foreground sm:px-5">
          <strong className="text-foreground">Scope:</strong> one run per arm
          per issue. These are reproducible observations, not statistically
          generalizable model rankings. RAG is this repository&apos;s fixed
          lexical Top-24 baseline, not every RAG architecture. Whole-Repo was
          consistently slower; no latency or cost advantage is claimed.
          {data.optionalEvidence === "unreadable" &&
            " The optional execution artifact could not be read; verified benchmark telemetry is unaffected."}
        </section>

        <section className="surface-raised mt-8 overflow-hidden rounded-xl border border-border bg-card">
          <div className="grid gap-6 p-5 sm:p-6 lg:grid-cols-[1fr_auto] lg:items-center">
            <div>
              <div className="flex items-center gap-2">
                <Terminal className="size-4" />
                <h2 className="text-lg font-semibold tracking-tight">
                  Run it yourself locally
                </h2>
              </div>
              <p className="mt-2 max-w-2xl text-xs leading-5 text-muted-foreground">
                Clone a target repository, pack its canonical corpus, and make
                your own live calls in the ContextMax OSS workspace. Local live
                runs need credentials; this public replay never does.
              </p>
              <div className="mt-4 rounded-lg border border-border bg-muted/35 px-3 py-2.5 font-mono text-[10px] leading-5 text-muted-foreground">
                <div>npm install --legacy-peer-deps</div>
                <div>npm run dev -- /absolute/path/to/target-repository</div>
              </div>
            </div>
            <div className="flex flex-col gap-2 sm:flex-row lg:flex-col">
              <Link
                href="/"
                className="inline-flex h-9 items-center justify-center gap-2 rounded-md bg-primary px-4 text-xs font-medium text-primary-foreground transition-opacity hover:opacity-90"
              >
                <FlaskConical className="size-3.5" />
                Open ContextMax OSS
              </Link>
              <a
                href="https://github.com/Ashish-Soni08/savant-oss"
                target="_blank"
                rel="noreferrer"
                className="inline-flex h-9 items-center justify-center gap-2 rounded-md border border-border bg-card px-4 text-xs font-medium transition-colors hover:bg-accent"
              >
                <Code2 className="size-3.5" />
                View on GitHub
                <ArrowUpRight className="size-3 text-muted-foreground" />
              </a>
            </div>
          </div>
        </section>
      </main>

      <footer className="mt-4 border-t border-border">
        <div className="mx-auto flex max-w-7xl flex-col gap-2 px-4 py-5 font-mono text-[10px] text-muted-foreground sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-8">
          <span>savant-oss · verified live-run replay · zero DB</span>
          <span>upstream PRs fetched after all benchmark calls finished</span>
        </div>
      </footer>
    </div>
  )
}
