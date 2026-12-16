"use client";

import * as React from "react";
import { Check, Copy, FileCheck2, FileX2, CircleDot, ShieldCheck } from "lucide-react";
import { Card } from "@/components/ui/card";
import type { CorpusManifestTelemetry, IssueTelemetry, PolicyAssessment, ProviderUsage } from "@/lib/savant-oss/types";
import { formatNumber, Metric, StatusPill, StudioHeader } from "./studio-primitives";

export interface CorpusTelemetryStudioProps {
  manifest?: CorpusManifestTelemetry;
  policy?: PolicyAssessment;
  issue?: IssueTelemetry;
  providerUsage?: ProviderUsage;
}

function policyTone(verdict?: string): "neutral" | "success" | "danger" | "warning" {
  if (verdict === "allows" || verdict === "allows_with_disclosure") return "success";
  if (verdict === "bans") return "danger";
  if (verdict === "human_supervised_only" || verdict === "unclear") return "warning";
  return "neutral";
}

export function CorpusTelemetryStudio({ manifest, policy, issue, providerUsage }: CorpusTelemetryStudioProps) {
  const [copied, setCopied] = React.useState(false);
  const directories = React.useMemo(
    () => [...(manifest?.directories ?? [])].sort((a, b) => b.estimatedTokens - a.estimatedTokens),
    [manifest],
  );
  const maxTokens = Math.max(1, ...directories.map((item) => item.estimatedTokens));
  const copyHash = async () => {
    if (!manifest) return;
    await navigator.clipboard.writeText(manifest.corpusHash);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1400);
  };

  return (
    <Card className="surface-raised gap-0 py-0">
      <StudioHeader
        eyebrow="01 · Deterministic corpus preflight"
        title="Corpus Telemetry & Contribution Policy"
        description="One canonical, content-hashed repository payload feeds both arms. Only compact telemetry reaches the browser; source text stays on the server."
        actions={manifest && <StatusPill tone="info">{manifest.corpusHash.slice(0, 12)}</StatusPill>}
      />
      {!manifest ? (
        <div className="px-5 py-10 text-center text-xs text-muted-foreground">Pack a local repository to inspect its real manifest and live issue preflight.</div>
      ) : (
        <div className="space-y-5 p-5">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Metric label="Eligible files" value={formatNumber(manifest.totals.fileCount)} hint={`${formatNumber(manifest.totals.excludedFileCount)} excluded`} />
            <Metric label="Preflight estimate" value={`${formatNumber(manifest.totals.estimatedTokens)} tokens`} hint="Estimated: Unicode chars ÷ 4" />
            <Metric label="Canonical bytes" value={formatNumber(manifest.totals.bytes)} hint={manifest.commit ? `Pinned ${manifest.commit.slice(0, 10)}` : "No commit detected"} />
            <Metric label="Provider prompt tokens" value={formatNumber(providerUsage?.promptTokens)} hint={providerUsage ? "Exact post-call provider usage" : "Available after the model call"} />
          </div>

          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-muted/20 p-3">
            <StatusPill tone="warning">Preflight estimate · chars / 4</StatusPill>
            <StatusPill tone={providerUsage ? "success" : "neutral"}>Provider prompt tokens · exact post-call</StatusPill>
            <span className="text-[11px] text-muted-foreground">These counts are intentionally distinct; no tokenizer estimate is presented as exact.</span>
          </div>

          <div className="grid gap-5 lg:grid-cols-[1.25fr_1fr]">
            <section>
              <div className="mb-3 flex items-center justify-between">
                <h3 className="text-xs font-semibold">Top-directory token distribution</h3>
                <span className="font-mono text-[10px] text-muted-foreground">estimated chars ÷ 4</span>
              </div>
              <div className="space-y-2.5">
                {directories.slice(0, 10).map((directory) => (
                  <div key={directory.directory} className="grid grid-cols-[minmax(70px,110px)_1fr_auto] items-center gap-3">
                    <span className="truncate font-mono text-[11px]" title={directory.directory}>{directory.directory}</span>
                    <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                      <div className="h-full rounded-full bg-foreground/70" style={{ width: `${Math.max(1, directory.estimatedTokens / maxTokens * 100)}%` }} />
                    </div>
                    <span className="w-16 text-right font-mono text-[10px] tabular-nums text-muted-foreground">{formatNumber(directory.estimatedTokens)}</span>
                  </div>
                ))}
              </div>
              <div className="mt-4 flex items-center gap-4 border-t border-border pt-3 text-[11px] text-muted-foreground">
                <span className="flex items-center gap-1.5"><FileCheck2 className="size-3.5" />{formatNumber(manifest.totals.fileCount)} eligible</span>
                <span className="flex items-center gap-1.5"><FileX2 className="size-3.5" />{formatNumber(manifest.totals.excludedFileCount)} excluded</span>
              </div>
              {manifest.exclusionBreakdown.length > 0 && (
                <details className="mt-3 rounded-lg border border-border bg-muted/15 p-3">
                  <summary className="cursor-pointer text-xs font-medium">Exclusion ledger & reasons</summary>
                  <div className="mt-3 space-y-1.5">
                    {manifest.exclusionBreakdown.map((item) => <div key={item.reason} className="flex justify-between gap-3 font-mono text-[10px]"><span>{item.reason}</span><span>{item.count}</span></div>)}
                  </div>
                  <div className="mt-3 max-h-32 space-y-1 overflow-auto border-t border-border pt-2 font-mono text-[10px] text-muted-foreground">
                    {manifest.excludedPreview.map((item) => <div key={`${item.path}-${item.reason}`} className="truncate">{item.path} · {item.reason}</div>)}
                  </div>
                </details>
              )}
            </section>

            <section className="space-y-3">
              <div className="rounded-lg border border-border p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-2 text-xs font-semibold"><ShieldCheck className="size-4" />AI-policy gate</span>
                  <StatusPill tone={policyTone(policy?.verdict)}>{policy?.verdict ?? "pending"}</StatusPill>
                </div>
                <div className="mt-3 flex flex-wrap gap-1.5 text-[10px] text-muted-foreground">
                  <span>CLA/DCO: {policy?.claimRequired ? "human certification noted" : "no automatic signature"}</span>
                  <span>·</span>
                  <span>{policy?.requiresHumanReview ? "Human review required" : "Review policy evidence"}</span>
                </div>
                {policy?.requiredAttributions.length ? <div className="mt-2 font-mono text-[10px]">Attribution: {policy.requiredAttributions.join(", ")}</div> : null}
                <div className="mt-3 max-h-32 space-y-2 overflow-auto border-l-2 border-border pl-3 text-[11px] leading-4 text-muted-foreground">
                  {policy?.evidence.length ? policy.evidence.map((quote, index) => <blockquote key={`${index}-${quote.slice(0, 20)}`}>“{quote}”</blockquote>) : <p>No policy evidence available.</p>}
                </div>
              </div>

              <div className="rounded-lg border border-border p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-2 text-xs font-semibold"><CircleDot className="size-4" />Issue availability</span>
                  <StatusPill tone={issue?.availability === "available" ? "success" : issue ? "warning" : "neutral"}>{issue?.availability ?? "pending"}</StatusPill>
                </div>
                {issue && <a href={issue.url} target="_blank" rel="noreferrer" className="mt-2 block truncate text-xs font-medium hover:underline">{issue.owner}/{issue.repo}#{issue.number} · {issue.title}</a>}
                <div className="mt-2 space-y-1 text-[11px] text-muted-foreground">{issue?.evidence.map((item) => <p key={item}>{item}</p>)}</div>
              </div>
            </section>
          </div>

          <div className="flex items-center gap-2 rounded-lg border border-border bg-muted/20 px-3 py-2">
            <span className="font-mono text-[10px] uppercase text-muted-foreground">corpusHash</span>
            <code className="min-w-0 flex-1 truncate font-mono text-[11px]">{manifest.corpusHash}</code>
            <button type="button" onClick={() => void copyHash()} className="inline-flex size-7 shrink-0 items-center justify-center rounded-md border border-border hover:bg-muted" aria-label="Copy corpus hash">
              {copied ? <Check className="size-3.5 text-emerald-600" /> : <Copy className="size-3.5" />}
            </button>
          </div>
        </div>
      )}
    </Card>
  );
}
