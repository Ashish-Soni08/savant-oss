"use client";

import * as React from "react";
import { Check, ChevronDown, Download, ExternalLink, FileDiff, FlaskConical, GitPullRequest, Play, ShieldCheck, TerminalSquare, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import type { BeforeAfterEvidence } from "@/lib/savant-oss/before-after";
import type { DeslopReport } from "@/lib/savant-oss/deslop-gate";
import type { ExecutionRecord, SelfReviewVerdict } from "@/lib/savant-oss/execution-types";
import type { LedgerRow } from "@/lib/savant-oss/types";
import { cn } from "@/lib/utils";
import { formatMs, StatusPill, StudioHeader } from "./studio-primitives";

export type ExecutionStudioAction = "direct_command" | "before_after" | "red_test" | "minimal_fix" | "self_review_and_gate" | "export_bundle" | "publish_draft_pr";
export interface ExecutionStudioActionOptions {
  testCommand?: string;
  expect?: "red" | "green" | "observe";
  reviews?: Array<{ reviewer: "correctness" | "security"; verdict: SelfReviewVerdict; diffHash: string }>;
  title?: string;
  humanApprovedPolicy?: boolean;
}

export interface OssVerificationStudioProps {
  runId?: string;
  execution?: ExecutionRecord;
  deslopReport?: DeslopReport;
  beforeAfter?: BeforeAfterEvidence;
  ledgerRows?: LedgerRow[];
  busy?: boolean;
  onAction?: (action: ExecutionStudioAction, options: ExecutionStudioActionOptions) => void;
}

function DiffViewer({ diff, mode }: { diff: string; mode: "unified" | "split" }) {
  const lines = React.useMemo(() => diff.split("\n").slice(0, 1600), [diff]);
  const classFor = (line: string) => line.startsWith("+") && !line.startsWith("+++")
    ? "bg-emerald-500/10 text-emerald-800 dark:text-emerald-300"
    : line.startsWith("-") && !line.startsWith("---")
      ? "bg-rose-500/10 text-rose-800 dark:text-rose-300"
      : line.startsWith("@@") ? "bg-sky-500/10 text-sky-700 dark:text-sky-300" : "text-muted-foreground";
  if (mode === "split") {
    return <div className="code-scroll max-h-[480px] overflow-auto font-mono text-[10px] leading-5"><div className="grid min-w-[760px] grid-cols-2">{lines.map((line, index) => <React.Fragment key={`${index}-${line.slice(0, 20)}`}><div className={cn("min-h-5 border-r border-border px-2 whitespace-pre-wrap", !line.startsWith("-") && !line.startsWith("+") && !line.startsWith("@@") ? classFor(line) : line.startsWith("-") ? classFor(line) : "bg-muted/10")}>{!line.startsWith("+") || line.startsWith("+++") ? line || " " : ""}</div><div className={cn("min-h-5 px-2 whitespace-pre-wrap", line.startsWith("+") ? classFor(line) : !line.startsWith("-") && !line.startsWith("@@") ? classFor(line) : "bg-muted/10")}>{!line.startsWith("-") || line.startsWith("---") ? line || " " : ""}</div></React.Fragment>)}</div></div>;
  }
  return <pre className="code-scroll max-h-[480px] overflow-auto p-3 font-mono text-[10px] leading-5">{lines.map((line, index) => <span key={`${index}-${line.slice(0, 20)}`} className={cn("block whitespace-pre-wrap", classFor(line))}>{line || " "}</span>)}</pre>;
}

function PhaseBadge({ label, state }: { label: string; state: "pending" | "active" | "pass" | "fail" }) {
  return <StatusPill tone={state === "pass" ? "success" : state === "fail" ? "danger" : state === "active" ? "info" : "neutral"}>{state === "pass" && <Check className="size-3" />}{state === "fail" && <X className="size-3" />}{label}</StatusPill>;
}

export function OssVerificationStudio({ runId, execution, deslopReport: deslopReportProp, beforeAfter: beforeAfterProp, ledgerRows = [], busy = false, onAction }: OssVerificationStudioProps) {
  const [testCommand, setTestCommand] = React.useState(() => execution?.testCommand ? Array.isArray(execution.testCommand) ? execution.testCommand.join(" ") : execution.testCommand : "npm test");
  const [expect, setExpect] = React.useState<"red" | "green" | "observe">("red");
  const [terminal, setTerminal] = React.useState<"red" | "green">("red");
  const [diffMode, setDiffMode] = React.useState<"unified" | "split">("unified");
  const [correctness, setCorrectness] = React.useState<SelfReviewVerdict | "">("");
  const [security, setSecurity] = React.useState<SelfReviewVerdict | "">("");
  const [humanApprovedPolicy, setHumanApprovedPolicy] = React.useState(false);
  const [title, setTitle] = React.useState("");
  const [ledgerOpen, setLedgerOpen] = React.useState(false);


  const redVerified = Boolean(execution?.redEvidence && execution.redEvidence.exitCode !== null && execution.redEvidence.exitCode !== 0 && !execution.redEvidence.timedOut);
  const greenVerified = Boolean(execution?.greenEvidence && execution.greenEvidence.exitCode === 0 && !execution.greenEvidence.timedOut);
  const evidence = terminal === "green" ? execution?.greenEvidence : execution?.redEvidence;
  const currentDiffHash = execution?.diff?.diffHash;
  const deslopReport = deslopReportProp ?? execution?.deslopReport;
  const beforeAfter = beforeAfterProp ?? execution?.beforeAfter;
  const canReview = Boolean(currentDiffHash && greenVerified && correctness && security && execution?.greenEvidence?.diffHash === currentDiffHash);
  const action = (name: ExecutionStudioAction, options: ExecutionStudioActionOptions = {}) => onAction?.(name, { testCommand, ...options });

  return (
    <Card className="surface-raised gap-0 py-0">
      <StudioHeader
        eyebrow="03 · Disposable worktree · server-observed evidence"
        title="OSS Verification & Maintainer Gate"
        description="Droid receives only the compact trusted finding. RED and GREEN badges unlock solely from real commands, exit codes, content-bound git diffs, and exact-hash human reviews."
        actions={<>{execution?.benchmarkOnly && <StatusPill tone="warning">Benchmark Only · External PR Blocked</StatusPill>}<StatusPill tone={execution?.gateResult?.allowed ? "success" : execution?.status.includes("failed") ? "danger" : "neutral"}>{execution?.status ?? "idle"}</StatusPill></>}
      />
      <div className="space-y-5 p-5">
        <div className="flex flex-wrap gap-2 rounded-lg border border-border bg-muted/15 p-3">
          <PhaseBadge label="Idle" state={!execution ? "active" : "pass"} />
          <PhaseBadge label="Writing Red Test" state={execution?.status === "red_test_running" ? "active" : execution?.redEvidence ? "pass" : execution?.status === "red_failed" ? "fail" : "pending"} />
          <PhaseBadge label={redVerified ? `RED Verified (exit ${execution!.redEvidence!.exitCode})` : "RED Verified"} state={redVerified ? "pass" : execution?.status === "red_failed" ? "fail" : "pending"} />
          <PhaseBadge label="Applying Minimal Fix" state={execution?.status === "minimal_fix_running" ? "active" : execution?.greenEvidence ? "pass" : execution?.status === "green_failed" ? "fail" : "pending"} />
          <PhaseBadge label={greenVerified ? "GREEN Verified (exit 0)" : "GREEN Verified"} state={greenVerified ? "pass" : execution?.status === "green_failed" ? "fail" : "pending"} />
          <PhaseBadge label={execution?.gateResult?.allowed ? "PR Gate Passed" : execution?.gateResult ? "PR Gate Blocked" : "PR Gate"} state={execution?.gateResult?.allowed ? "pass" : execution?.gateResult ? "fail" : "pending"} />
        </div>

        <section className="rounded-lg border border-border p-3.5">
          <div className="flex flex-col gap-2 xl:flex-row">
            <label className="flex min-w-0 flex-1 items-center gap-2"><TerminalSquare className="size-4 shrink-0 text-muted-foreground" /><Input aria-label="Targeted test command" value={testCommand} onChange={(event) => setTestCommand(event.target.value)} className="font-mono text-xs" placeholder="npm test -- path/to/regression.test" /></label>
            <select aria-label="Direct command expectation" value={expect} onChange={(event) => setExpect(event.target.value as typeof expect)} className="h-8 rounded-lg border border-border bg-background px-2 font-mono text-xs"><option value="red">Expect RED</option><option value="green">Expect GREEN</option><option value="observe">Observe exit</option></select>
            <Button size="sm" variant="outline" disabled={!onAction || !runId || busy || !testCommand.trim()} onClick={() => action("direct_command", { expect })}><Play className="size-3.5" />Run direct command</Button>
            <Button size="sm" variant="outline" disabled={!onAction || !runId || busy || !testCommand.trim()} onClick={() => action("before_after")}><FileDiff className="size-3.5" />Capture before vs. after</Button>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button size="sm" variant="outline" disabled={!onAction || !runId || busy || !testCommand.trim()} onClick={() => action("red_test")}><FlaskConical className="size-3.5" />1. Approve & write RED test</Button>
            <Button size="sm" variant="outline" disabled={!onAction || !redVerified || busy || !testCommand.trim()} onClick={() => action("minimal_fix")}>2. Approve & apply minimal fix</Button>
          </div>
          <p className="mt-2 text-[10px] text-muted-foreground">Each Droid phase opens the existing interaction dialog for exact tool approval. Direct mode runs the configured executable without a shell in the disposable worktree.</p>
        </section>

        {execution?.lastError && <div role="alert" className="whitespace-pre-wrap rounded-lg border border-rose-500/30 bg-rose-500/5 p-3 text-xs leading-5 text-rose-700 dark:text-rose-400">{execution.lastError}</div>}

        <div className="grid gap-4 xl:grid-cols-2">
          <section className="overflow-hidden rounded-lg border border-border">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-muted/20 px-3 py-2">
              <div className="flex gap-1"><Button size="xs" variant={terminal === "red" ? "secondary" : "ghost"} onClick={() => setTerminal("red")}>RED output</Button><Button size="xs" variant={terminal === "green" ? "secondary" : "ghost"} onClick={() => setTerminal("green")}>GREEN output</Button></div>
              {evidence && <StatusPill tone={evidence.exitCode === 0 ? "success" : "danger"}>exit {String(evidence.exitCode)} · {formatMs(evidence.durationMs)}</StatusPill>}
            </div>
            <div className="border-b border-border px-3 py-2 font-mono text-[10px] text-muted-foreground">{evidence ? <><div className="truncate" title={evidence.command}>$ {evidence.command}</div><div className="mt-0.5 truncate">{evidence.cwd}</div></> : "No server command evidence yet."}</div>
            <pre className="code-scroll h-72 overflow-auto whitespace-pre-wrap bg-zinc-950 p-3 font-mono text-[10px] leading-4 text-zinc-300">{evidence ? `$ ${evidence.command}\n${evidence.stdout}${evidence.stderr ? `\n[stderr]\n${evidence.stderr}` : ""}` : "Run a direct reproduction or approve the RED phase to capture stdout/stderr here."}</pre>
          </section>

          <section className="overflow-hidden rounded-lg border border-border">
            <div className="flex items-center justify-between gap-2 border-b border-border bg-muted/20 px-3 py-2">
              <div className="flex items-center gap-2 text-xs font-semibold"><FileDiff className="size-3.5" />Real worktree diff</div>
              <div className="flex gap-1"><Button size="xs" variant={diffMode === "unified" ? "secondary" : "ghost"} onClick={() => setDiffMode("unified")}>Unified</Button><Button size="xs" variant={diffMode === "split" ? "secondary" : "ghost"} onClick={() => setDiffMode("split")}>Split</Button></div>
            </div>
            {currentDiffHash && <div className="flex items-center justify-between gap-2 border-b border-border px-3 py-2 font-mono text-[10px]"><span className="truncate text-muted-foreground">diffHash {currentDiffHash}</span><span>{execution?.diff?.totalChangedLines} lines · {execution?.diff?.changedFiles.length} files</span></div>}
            {execution?.diff?.diff ? <DiffViewer diff={execution.diff.diff} mode={diffMode} /> : <div className="flex h-72 items-center justify-center p-6 text-center text-xs text-muted-foreground">The full content-bound git diff appears after Droid modifies the worktree.</div>}
          </section>
        </div>

        {deslopReport && <section className="overflow-hidden rounded-lg border border-border">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-muted/20 px-4 py-3">
            <div><h3 className="flex items-center gap-2 text-xs font-semibold"><ShieldCheck className="size-4" />Deterministic Deslop Gate</h3><p className="mt-1 text-[10px] text-muted-foreground">{deslopReport.addedCodeLines} added code lines · {deslopReport.addedCommentLines} comments · ratio {deslopReport.commentRatio.toFixed(2)}</p></div>
            <StatusPill tone={deslopReport.passed ? "success" : "danger"}>{deslopReport.passed ? "PASS" : "FAIL"} · {deslopReport.errorCount} errors · {deslopReport.warningCount} warnings</StatusPill>
          </div>
          {deslopReport.findings.length > 0 ? <div className="max-h-72 overflow-auto">{deslopReport.findings.map((item, index) => <div key={`${item.filePath}-${item.line}-${item.rule}-${index}`} className="flex gap-3 border-b border-border px-4 py-2.5 text-[11px] last:border-0"><StatusPill tone={item.severity === "error" ? "danger" : "warning"}>{item.severity}</StatusPill><div className="min-w-0"><code className="font-mono text-[10px] font-semibold">{item.filePath}:{item.line} · {item.rule}</code><p className="mt-0.5 text-muted-foreground">{item.message}</p>{item.excerpt && <pre className="mt-1 overflow-auto whitespace-pre-wrap font-mono text-[10px] text-muted-foreground">{item.excerpt}</pre>}</div></div>)}</div> : <p className="p-4 text-xs text-muted-foreground">No slop patterns found on added diff lines.</p>}
        </section>}

        {beforeAfter && <section className="overflow-hidden rounded-lg border border-border">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-muted/20 px-4 py-3">
            <div><h3 className="flex items-center gap-2 text-xs font-semibold"><FileDiff className="size-4" />Before vs. After Repro</h3><p className="mt-1 font-mono text-[10px] text-muted-foreground">{beforeAfter.command} · base {beforeAfter.baseRef}</p></div>
            <StatusPill tone={beforeAfter.exitStatusChanged ? "success" : "neutral"}>before {String(beforeAfter.before.exitCode)} → after {String(beforeAfter.after.exitCode)}</StatusPill>
          </div>
          <pre className="code-scroll max-h-[560px] overflow-auto whitespace-pre-wrap p-4 font-mono text-[10px] leading-5">{beforeAfter.markdownBlock}</pre>
        </section>}

        <section className="rounded-lg border border-border">
          <div className="border-b border-border bg-muted/20 px-4 py-3"><h3 className="flex items-center gap-2 text-xs font-semibold"><ShieldCheck className="size-4" />Hard PR Guardrail Checklist</h3><p className="mt-1 text-[10px] text-muted-foreground">≤400 changed lines · ≤20 files · zero CI path edits · real RED + GREEN · exact diffHash reviews · mandatory AI disclosure</p></div>
          <div className="grid gap-0 lg:grid-cols-2">{execution?.gateResult ? execution.gateResult.checks.map((check) => <div key={check.id} className="flex gap-2.5 border-b border-border px-4 py-3 last:border-0 lg:nth-[odd]:border-r"><span className={cn("mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full", check.passed ? "bg-emerald-500/15 text-emerald-700" : "bg-rose-500/15 text-rose-700")}>{check.passed ? <Check className="size-3" /> : <X className="size-3" />}</span><div><code className="font-mono text-[10px] font-semibold">{check.id}</code><p className="mt-0.5 text-[11px] leading-4 text-muted-foreground">{check.message}</p></div></div>) : <div className="p-4 text-xs text-muted-foreground lg:col-span-2">Submit both exact-diff reviewer verdicts to evaluate every hard gate. Nothing is pre-approved.</div>}</div>
          <div className="space-y-3 border-t border-border p-4">
            <div className="grid gap-2 sm:grid-cols-2">
              <label className="text-[11px] font-medium">Correctness reviewer<select aria-label="Correctness review verdict" className="mt-1 h-8 w-full rounded-lg border border-border bg-background px-2" value={correctness} onChange={(event) => setCorrectness(event.target.value as SelfReviewVerdict | "")}><option value="">Not reviewed</option><option value="pass">Pass — I reviewed this exact diff</option><option value="fail">Fail — changes required</option></select></label>
              <label className="text-[11px] font-medium">Security reviewer<select aria-label="Security review verdict" className="mt-1 h-8 w-full rounded-lg border border-border bg-background px-2" value={security} onChange={(event) => setSecurity(event.target.value as SelfReviewVerdict | "")}><option value="">Not reviewed</option><option value="pass">Pass — I reviewed this exact diff</option><option value="fail">Fail — changes required</option></select></label>
            </div>
            <Input aria-label="Optional Conventional Commit PR title" value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Optional PR title (default: fix: issue title)" className="text-xs" />
            <label className="flex items-start gap-2 text-[11px] leading-4 text-muted-foreground"><input type="checkbox" className="mt-0.5" checked={humanApprovedPolicy} onChange={(event) => setHumanApprovedPolicy(event.target.checked)} />I personally reviewed and approve the repository’s human-supervised or unclear AI-policy requirements. This never signs a CLA or DCO.</label>
            <Button size="sm" variant="outline" disabled={!onAction || !canReview || busy} onClick={() => correctness && security && currentDiffHash && action("self_review_and_gate", { title: title || undefined, humanApprovedPolicy, reviews: [{ reviewer: "correctness", verdict: correctness, diffHash: currentDiffHash }, { reviewer: "security", verdict: security, diffHash: currentDiffHash }] })}>3. Submit exact-diff reviews & evaluate gate</Button>
          </div>
        </section>

        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-muted/15 p-3">
          <Button size="sm" variant="outline" disabled={!onAction || !execution?.gateResult || busy} onClick={() => action("export_bundle")}><Download className="size-3.5" />Export PR Bundle</Button>
          <Button size="sm" disabled={!onAction || !execution?.gateResult?.allowed || busy} onClick={() => action("publish_draft_pr")}><GitPullRequest className="size-3.5" />Open Draft PR</Button>
          <span className="text-[10px] text-muted-foreground">Local export works with a blocked gate. Draft PR stays disabled until every hard check passes, then requires final confirmation.</span>
        </div>
        {execution?.bundle && <div className="rounded-lg border border-emerald-500/25 bg-emerald-500/5 p-3 font-mono text-[10px]"><div className="font-semibold">Local PR bundle exported</div><div className="mt-1 break-all">{execution.bundle.outputDir}</div></div>}
        {execution?.publishUrl && <a href={execution.publishUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 text-xs font-medium text-emerald-700 hover:underline dark:text-emerald-400"><ExternalLink className="size-3.5" />{execution.publishUrl}</a>}

        <section className="rounded-lg border border-border">
          <button type="button" className="flex w-full items-center justify-between px-4 py-3 text-left" onClick={() => setLedgerOpen((value) => !value)} aria-expanded={ledgerOpen}><span className="text-xs font-semibold">Append-Only Decision Ledger <span className="ml-1 font-mono text-[10px] font-normal text-muted-foreground">{ledgerRows.length} recent rows</span></span><ChevronDown className={cn("size-4 transition-transform", ledgerOpen && "rotate-180")} /></button>
          {ledgerOpen && <div className="code-scroll max-h-80 overflow-auto border-t border-border"><table className="w-full min-w-[900px] border-collapse text-left font-mono text-[10px]"><thead className="bg-muted/30 text-muted-foreground"><tr><th className="px-3 py-2">Timestamp</th><th className="px-3 py-2">Phase</th><th className="px-3 py-2">Decision</th><th className="px-3 py-2">Evidence</th><th className="px-3 py-2">Result</th></tr></thead><tbody>{ledgerRows.length ? ledgerRows.map((row, index) => <tr key={`${row.timestamp}-${row.runId}-${index}`} className="border-t border-border align-top"><td className="px-3 py-2 whitespace-nowrap">{row.timestamp}</td><td className="px-3 py-2">{row.phase}</td><td className="px-3 py-2">{row.decision}</td><td className="max-w-md px-3 py-2 whitespace-normal">{row.evidence}</td><td className="px-3 py-2">{row.result}</td></tr>) : <tr><td colSpan={5} className="px-3 py-8 text-center text-muted-foreground">No ledger rows recorded yet.</td></tr>}</tbody></table></div>}
        </section>
      </div>
    </Card>
  );
}
