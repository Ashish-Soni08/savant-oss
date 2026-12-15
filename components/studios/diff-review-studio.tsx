"use client";

import * as React from "react";
import { useTriggerAction } from "@openuidev/react-lang";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Check, Columns2, FileCode2, FlaskConical, GitCompare, Rows2, ShieldAlert, X } from "lucide-react";

export interface DiffHunk {
  id: string;
  filePath: string;
  lineRange: string;
  severity: "high" | "medium" | "low";
  category: string;
  finding: string;
  explanation: string;
  beforeCode: string;
  afterCode: string;
  suggestedTest?: string;
}

export interface DiffReviewStudioProps {
  title: string;
  branch?: string;
  summary?: string;
  hunks: DiffHunk[];
}

type HunkDecision = "pending" | "applied" | "tested" | "dismissed";

export function DiffReviewStudio({
  title,
  branch = "feat/checkout-hardening",
  summary,
  hunks = [],
}: DiffReviewStudioProps) {
  const triggerAction = useTriggerAction();
  const [severityFilter, setSeverityFilter] = React.useState<string>("all");
  const [queueFilter, setQueueFilter] = React.useState<string>("all");
  const [diffLayout, setDiffLayout] = React.useState<"unified" | "split">("unified");
  const [decisions, setDecisions] = React.useState<Record<string, HunkDecision>>({});
  const [auditLog, setAuditLog] = React.useState<string | null>(null);

  const decidedCount = Object.values(decisions).filter((d) => d !== "pending").length;
  const progressRatio = hunks.length ? decidedCount / hunks.length : 0;
  const progressPct = Math.round(progressRatio * 100);

  const visibleHunks = React.useMemo(() => {
    return hunks.filter((hunk) => {
      if (severityFilter !== "all" && hunk.severity !== severityFilter) return false;
      const status = decisions[hunk.id] ?? "pending";
      if (queueFilter === "pending" && status !== "pending") return false;
      if (queueFilter === "applied" && status !== "applied" && status !== "tested") return false;
      if (queueFilter === "dismissed" && status !== "dismissed") return false;
      return true;
    });
  }, [hunks, severityFilter, queueFilter, decisions]);

  const recordDecision = async (hunk: DiffHunk, decision: HunkDecision) => {
    setDecisions((prev) => ({ ...prev, [hunk.id]: decision }));
    setAuditLog(`${decision.toUpperCase()} · ${hunk.filePath} (${hunk.lineRange})`);
    try {
      await fetch("/api/actions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "diff-decision",
          payload: { hunkId: hunk.id, filePath: hunk.filePath, decision },
        }),
      });
    } catch {
      // Non-blocking audit call
    }
    if (decision === "applied" || decision === "tested") {
      triggerAction(
        `${decision === "applied" ? "Apply fix" : "Add regression test"} for ${hunk.filePath} (${hunk.lineRange}): ${hunk.finding}`,
      );
    }
  };

  return (
    <Card className="surface-raised border-0 ring-0" data-studio="DiffReviewStudio">
      <CardHeader className="border-b border-border/70 pb-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge variant="secondary" className="gap-1 whitespace-nowrap font-mono text-[11px]">
                <GitCompare className="size-3" />
                Diff Review Studio
              </Badge>
              <Badge variant="outline" className="whitespace-nowrap font-mono text-[11px]">
                {branch}
              </Badge>
              <Badge
                variant="outline"
                className="whitespace-nowrap font-mono text-[11px] tabular-nums"
              >
                {decidedCount}/{hunks.length} triaged ({progressPct}%)
              </Badge>
            </div>
            <CardTitle className="text-base tracking-tight">{title}</CardTitle>
            {summary && <CardDescription className="text-xs">{summary}</CardDescription>}
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <div className="inline-flex h-7 items-center rounded-md border border-border bg-muted/60 p-0.5">
              <button
                type="button"
                aria-pressed={diffLayout === "unified"}
                onClick={() => setDiffLayout("unified")}
                className={`inline-flex h-6 items-center gap-1 rounded px-2 text-xs font-medium transition-colors duration-150 ease-out ${
                  diffLayout === "unified"
                    ? "bg-card text-foreground shadow-2xs"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <Rows2 className="size-3" />
                Unified
              </button>
              <button
                type="button"
                aria-pressed={diffLayout === "split"}
                onClick={() => setDiffLayout("split")}
                className={`inline-flex h-6 items-center gap-1 rounded px-2 text-xs font-medium transition-colors duration-150 ease-out ${
                  diffLayout === "split"
                    ? "bg-card text-foreground shadow-2xs"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <Columns2 className="size-3" />
                Split
              </button>
            </div>

            <Select
              aria-label="Diff severity filter"
              value={severityFilter}
              onValueChange={(v) => setSeverityFilter(v ?? "all")}
            >
              <SelectTrigger size="sm" className="w-36" aria-label="Diff severity filter">
                <SelectValue placeholder="All severities" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All severities</SelectItem>
                <SelectItem value="high">High severity</SelectItem>
                <SelectItem value="medium">Medium severity</SelectItem>
                <SelectItem value="low">Low severity</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>

        {/* GPU-composited scaleX progress bar */}
        <div className="mt-2.5 h-1 w-full overflow-hidden rounded-full bg-muted">
          <div
            className="h-full w-full origin-left rounded-full bg-emerald-500 transition-transform duration-200 ease-out"
            style={{ transform: `scaleX(${progressRatio})` }}
          />
        </div>
      </CardHeader>

      <CardContent className="space-y-3.5 pt-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Tabs
            value={queueFilter}
            onValueChange={(v) => setQueueFilter(v ?? "all")}
            aria-label="Review queue filter"
          >
            <TabsList>
              <TabsTrigger value="all" className="tabular-nums">
                All ({hunks.length})
              </TabsTrigger>
              <TabsTrigger value="pending" className="tabular-nums">
                Pending ({hunks.length - decidedCount})
              </TabsTrigger>
              <TabsTrigger value="applied" className="tabular-nums">
                Applied (
                {Object.values(decisions).filter((d) => d === "applied" || d === "tested").length})
              </TabsTrigger>
              <TabsTrigger value="dismissed" className="tabular-nums">
                Dismissed ({Object.values(decisions).filter((d) => d === "dismissed").length})
              </TabsTrigger>
            </TabsList>
          </Tabs>

          {auditLog && (
            <span
              role="status"
              className="font-mono text-[11px] text-emerald-700 dark:text-emerald-400"
            >
              {auditLog}
            </span>
          )}
        </div>

        <div className="space-y-3">
          {visibleHunks.map((hunk, idx) => {
            const hunkKey = hunk.id ?? `hunk-${idx}`;
            const status = decisions[hunkKey] ?? "pending";
            const beforeLines = (hunk.beforeCode ?? "").split("\n");
            const afterLines = (hunk.afterCode ?? "").split("\n");
            return (
              <div
                key={hunkKey}
                className="overflow-hidden rounded-lg border border-border/80 bg-card"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/70 bg-muted/40 px-3 py-2">
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <FileCode2 className="size-3.5 shrink-0 text-muted-foreground" />
                    <span className="font-mono text-xs font-semibold">{hunk.filePath}</span>
                    <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                      L{hunk.lineRange}
                    </span>
                    <Badge
                      variant={
                        hunk.severity === "high"
                          ? "destructive"
                          : hunk.severity === "medium"
                            ? "secondary"
                            : "outline"
                      }
                      className="gap-1 shrink-0 whitespace-nowrap font-mono text-[10px] uppercase"
                    >
                      <ShieldAlert className="size-3" />
                      {hunk.severity} · {hunk.category}
                    </Badge>
                  </div>

                  {status !== "pending" && (
                    <Badge
                      variant={status === "dismissed" ? "outline" : "default"}
                      className="shrink-0 whitespace-nowrap font-mono text-[10px] uppercase"
                    >
                      {status}
                    </Badge>
                  )}
                </div>

                <div className="space-y-3 p-3">
                  <div className="max-w-prose">
                    <div className="text-sm font-medium leading-snug">{hunk.finding}</div>
                    <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                      {hunk.explanation}
                    </p>
                  </div>

                  {diffLayout === "unified" ? (
                    <div className="code-scroll overflow-x-auto rounded-md border border-border/80 bg-muted/25 font-mono text-xs leading-6">
                      <div className="min-w-fit">
                        {beforeLines.map((line, idx) => (
                          <div
                            key={`b-${idx}`}
                            className="flex bg-rose-500/10 px-3 text-foreground/95"
                          >
                            <span className="mr-3 select-none font-semibold text-rose-600 dark:text-rose-400">
                              -
                            </span>
                            <span className="whitespace-pre">{line}</span>
                          </div>
                        ))}
                        <div className="border-t border-border/60" />
                        {afterLines.map((line, idx) => (
                          <div
                            key={`a-${idx}`}
                            className="flex bg-emerald-500/10 px-3 text-foreground/95"
                          >
                            <span className="mr-3 select-none font-semibold text-emerald-600 dark:text-emerald-400">
                              +
                            </span>
                            <span className="whitespace-pre">{line}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <div className="grid gap-2.5 lg:grid-cols-2">
                      <div className="code-scroll overflow-x-auto rounded-md border border-rose-500/25 bg-rose-500/8 p-2.5">
                        <div className="mb-1.5 font-mono text-[10px] font-semibold uppercase tracking-[0.05em] text-rose-700 dark:text-rose-400">
                          − Before
                        </div>
                        <pre className="w-max min-w-full font-mono text-xs leading-6 text-foreground/95">
                          {hunk.beforeCode}
                        </pre>
                      </div>
                      <div className="code-scroll overflow-x-auto rounded-md border border-emerald-500/25 bg-emerald-500/8 p-2.5">
                        <div className="mb-1.5 font-mono text-[10px] font-semibold uppercase tracking-[0.05em] text-emerald-700 dark:text-emerald-400">
                          + Proposed Fix
                        </div>
                        <pre className="w-max min-w-full font-mono text-xs leading-6 text-foreground/95">
                          {hunk.afterCode}
                        </pre>
                      </div>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-2 pt-0.5">
                    <Button
                      size="sm"
                      variant={status === "applied" ? "secondary" : "default"}
                      className="active:scale-[0.97] transition-transform duration-150 ease-out"
                      aria-label={`Apply fix for ${hunk.filePath}`}
                      onClick={() => void recordDecision(hunk, "applied")}
                    >
                      <Check className="size-3.5" />
                      {status === "applied" ? "Fix Applied" : "Apply Fix"}
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      className="active:scale-[0.97] transition-transform duration-150 ease-out"
                      aria-label={`Add test for ${hunk.filePath}`}
                      onClick={() => void recordDecision(hunk, "tested")}
                    >
                      <FlaskConical className="size-3.5" />
                      {status === "tested" ? "Test Queued" : "Add Test"}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="active:scale-[0.97] transition-transform duration-150 ease-out"
                      aria-label={`Dismiss finding for ${hunk.filePath}`}
                      onClick={() => void recordDecision(hunk, "dismissed")}
                    >
                      <X className="size-3.5" />
                      Dismiss
                    </Button>
                  </div>
                </div>
              </div>
            );
          })}

          {visibleHunks.length === 0 && (
            <div className="rounded-lg border border-dashed border-border p-8 text-center text-xs text-muted-foreground">
              No diff hunks match the current severity and queue filters.
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
