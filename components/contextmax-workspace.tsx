"use client";

import * as React from "react";
import { BookOpenCheck, CircleStop, Database, FlaskConical, FolderGit2, LoaderCircle, Play, RefreshCw, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { DroidInteractionDialog } from "@/components/droid-interaction-dialog";
import { useDroidInteraction } from "@/hooks/use-droid-interaction";
import { CorpusTelemetryStudio } from "@/components/studios/corpus-telemetry-studio";
import { ContextAblationStudio, type ReasoningProgress } from "@/components/studios/context-ablation-studio";
import { OssVerificationStudio, type ExecutionStudioAction, type ExecutionStudioActionOptions } from "@/components/studios/oss-verification-studio";
import { StatusPill } from "@/components/studios/studio-primitives";
import type { ExecutionRecord, SelfReviewGateRecord } from "@/lib/savant-oss/execution-types";
import type {
  AblationComparison,
  ClientRagRunResult,
  ClientSavantRunResult,
  ClientStoredRun,
  CorpusManifestTelemetry,
  IssueTelemetry,
  LedgerRow,
  PolicyAssessment,
  ReasoningEffort,
  RunSummary,
} from "@/lib/savant-oss/types";

interface PreflightState {
  manifest: CorpusManifestTelemetry;
  policy: PolicyAssessment;
  issue: IssueTelemetry;
}

interface SseMessage { event: string; data: Record<string, unknown> }

const PRESETS = [
  { label: "nodejs/undici #6372", directory: "undici", issue: "https://github.com/nodejs/undici/issues/6372" },
  { label: "nodejs/undici #6275", directory: "undici", issue: "https://github.com/nodejs/undici/issues/6275" },
  { label: "graphql/graphql-js #5152", directory: "graphql-js", issue: "https://github.com/graphql/graphql-js/issues/5152" },
  { label: "pytest-dev/pytest #15595", directory: "pytest", issue: "https://github.com/pytest-dev/pytest/issues/15595" },
];

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "The request failed.";
}

function isAbort(error: unknown): boolean {
  return error instanceof DOMException && error.name === "AbortError";
}

async function responseError(response: Response): Promise<never> {
  const payload = await response.json().catch(() => ({})) as { error?: string };
  throw new Error(payload.error ?? `Request failed (${response.status}).`);
}

async function streamSse(response: Response, onMessage: (message: SseMessage) => void): Promise<void> {
  if (!response.ok) await responseError(response);
  if (!response.body) throw new Error("The server returned no event stream.");
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let event = "message";
  let data: string[] = [];
  const dispatch = () => {
    if (data.length) onMessage({ event, data: JSON.parse(data.join("\n")) as Record<string, unknown> });
    event = "message";
    data = [];
  };
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let newline = buffer.indexOf("\n");
    while (newline >= 0) {
      const line = buffer.slice(0, newline).replace(/\r$/, "");
      buffer = buffer.slice(newline + 1);
      if (!line) dispatch();
      else if (line.startsWith("event:")) event = line.slice(6).trim();
      else if (line.startsWith("data:")) data.push(line.slice(5).trimStart());
      newline = buffer.indexOf("\n");
    }
  }
  buffer += decoder.decode();
  if (buffer.startsWith("data:")) data.push(buffer.slice(5).trimStart());
  dispatch();
}

async function fetchRunHistory(repoPath: string): Promise<RunSummary[]> {
  if (!repoPath.trim()) return [];
  const response = await fetch(`/api/context-runs?repoPath=${encodeURIComponent(repoPath)}`, { cache: "no-store" });
  if (!response.ok) await responseError(response);
  const payload = await response.json() as { runs: RunSummary[] };
  return payload.runs;
}

async function fetchLedger(repoPath: string): Promise<LedgerRow[]> {
  if (!repoPath.trim()) return [];
  const response = await fetch(`/api/ledger?repoPath=${encodeURIComponent(repoPath)}&limit=100`, { cache: "no-store" });
  if (!response.ok) await responseError(response);
  const payload = await response.json() as { rows: LedgerRow[] };
  return payload.rows;
}

export function ContextMaxWorkspace() {
  const [repoPath, setRepoPath] = React.useState("");
  const [issueRef, setIssueRef] = React.useState(PRESETS[0]!.issue);
  const [k, setK] = React.useState(24);
  const [reasoningEffort, setReasoningEffort] = React.useState<ReasoningEffort>("high");
  const [modelId, setModelId] = React.useState<string | undefined>();
  const [preflight, setPreflight] = React.useState<PreflightState>();
  const [savedRuns, setSavedRuns] = React.useState<RunSummary[]>([]);
  const [runId, setRunId] = React.useState<string>();
  const [savant, setSavant] = React.useState<ClientSavantRunResult>();
  const [rag, setRag] = React.useState<ClientRagRunResult>();
  const [comparison, setComparison] = React.useState<AblationComparison>();
  const [execution, setExecution] = React.useState<ExecutionRecord>();
  const [ledgerRows, setLedgerRows] = React.useState<LedgerRow[]>([]);
  const [liveSavant, setLiveSavant] = React.useState<ReasoningProgress>();
  const [liveRag, setLiveRag] = React.useState<ReasoningProgress>();
  const [packing, setPacking] = React.useState(false);
  const [running, setRunning] = React.useState(false);
  const [executionBusy, setExecutionBusy] = React.useState(false);
  const [isReplay, setIsReplay] = React.useState(false);
  const [benchmarkOnly, setBenchmarkOnly] = React.useState(false);
  const [status, setStatus] = React.useState("Select a local clone and live GitHub issue, then pack the canonical corpus.");
  const [error, setError] = React.useState<string>();
  const abortRef = React.useRef<AbortController | null>(null);

  const interactionThreadId = runId ? `savant-execution:${runId}` : undefined;
  const onInteractionResolved = React.useCallback((summary: string) => setStatus(summary), []);
  const { interaction, error: interactionError, submitting, respond } = useDroidInteraction(interactionThreadId, onInteractionResolved);

  const refreshLedger = React.useCallback(async (path = repoPath) => {
    try { setLedgerRows(await fetchLedger(path)); } catch { setLedgerRows([]); }
  }, [repoPath]);
  const refreshRuns = React.useCallback(async (path = repoPath) => {
    try { setSavedRuns(await fetchRunHistory(path)); } catch { setSavedRuns([]); }
  }, [repoPath]);

  React.useEffect(() => {
    let active = true;
    void fetch("/api/models").then((response) => response.json()).then(async (data: { defaultWorkspace?: string; models?: Array<{ id: string }> }) => {
      if (!active) return;
      if (data.models?.[0]) setModelId(data.models[0].id);
      if (data.defaultWorkspace) {
        setRepoPath(data.defaultWorkspace);
        setSavedRuns(await fetchRunHistory(data.defaultWorkspace).catch(() => []));
        setLedgerRows(await fetchLedger(data.defaultWorkspace).catch(() => []));
      }
    }).catch(() => undefined);
    return () => { active = false; abortRef.current?.abort(); };
  }, []);

  const clearLiveResult = () => {
    setRunId(undefined);
    setSavant(undefined);
    setRag(undefined);
    setComparison(undefined);
    setExecution(undefined);
    setLiveSavant(undefined);
    setLiveRag(undefined);
    setIsReplay(false);
    setError(undefined);
  };

  const pack = async () => {
    if (!repoPath.trim() || !issueRef.trim()) { setError("A local repository path and GitHub issue are required."); return; }
    setPacking(true);
    setError(undefined);
    clearLiveResult();
    setStatus("Packing tracked files, evaluating AI policy, and checking live issue availability…");
    try {
      const response = await fetch("/api/corpus/pack", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ repoPath, issueRef }),
      });
      if (!response.ok) await responseError(response);
      const payload = await response.json() as PreflightState;
      setPreflight(payload);
      setStatus(`Preflight ready · ${payload.manifest.totals.fileCount} eligible files · corpus ${payload.manifest.corpusHash.slice(0, 12)}`);
      await Promise.all([refreshRuns(), refreshLedger()]);
    } catch (cause) { setError(errorMessage(cause)); setStatus("Preflight failed."); }
    finally { setPacking(false); }
  };

  const runAblation = async () => {
    if (!repoPath.trim() || !issueRef.trim()) { setError("A local repository path and GitHub issue are required."); return; }
    const controller = new AbortController();
    abortRef.current = controller;
    setRunning(true);
    clearLiveResult();
    setStatus("Running one whole-repo request and the deterministic same-model Top-K baseline…");
    try {
      const response = await fetch("/api/context-runs", {
        method: "POST", headers: { "Content-Type": "application/json" }, signal: controller.signal,
        body: JSON.stringify({ repoPath, issueRef, k, reasoningEffort, runRag: true, corpusHash: preflight?.manifest.corpusHash, benchmarkOnly }),
      });
      await streamSse(response, ({ event, data }) => {
        if (event === "preflight") {
          setPreflight({ manifest: data.manifest as CorpusManifestTelemetry, policy: data.policy as PolicyAssessment, issue: data.issue as IssueTelemetry });
          setRunId(String(data.runId));
          setBenchmarkOnly(data.benchmarkOnly === true);
          setStatus("Preflight complete · both model arms are live");
        } else if (event === "arm_started") {
          setStatus(`${data.arm === "savant" ? "Whole-repo Savant" : "Top-K RAG"} arm started`);
        } else if (event === "savant_reasoning") {
          const progress = { preview: String(data.preview ?? ""), charCount: Number(data.charCount ?? 0), ttftMs: data.ttftMs === null ? null : Number(data.ttftMs), elapsedMs: Number(data.elapsedMs ?? 0) };
          if (data.arm === "rag") setLiveRag(progress); else setLiveSavant(progress);
        } else if (event === "rag_retrieved") {
          setStatus(`RAG retrieved ${(data.chunks as unknown[]).length} exact chunks · ${Number(data.retrievedCorpusPercentage).toFixed(3)}% of eligible corpus`);
        } else if (event === "arm_completed") {
          if (data.arm === "savant") setSavant(data.result as ClientSavantRunResult);
          else setRag(data.result as ClientRagRunResult);
          setStatus(`${data.arm === "savant" ? "Whole-repo Savant" : "Top-K RAG"} arm completed with exact provider usage`);
        } else if (event === "ablation_ready") {
          setComparison(data as unknown as AblationComparison);
          setStatus("Ablation ready · retrieval blindspots computed from exact chunk membership");
        } else if (event === "complete") {
          const completedRun = data.run as ClientStoredRun;
          setRunId(String(data.runId));
          setExecution(completedRun.execution);
          setStatus(`Run ${String(data.runId)} persisted · ready for RED/GREEN verification`);
          void Promise.all([refreshRuns(), refreshLedger()]);
        } else if (event === "error") {
          setError(String(data.error ?? "Context run failed."));
          setStatus("Context run failed.");
        }
      });
    } catch (cause) {
      if (isAbort(cause)) setStatus("Context run cancelled; upstream model requests were aborted.");
      else { setError(errorMessage(cause)); setStatus("Context run failed."); }
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
      setRunning(false);
    }
  };

  const loadReplay = async (selectedRunId: string) => {
    if (!selectedRunId) return;
    setError(undefined);
    setStatus(`Loading persisted run ${selectedRunId}…`);
    try {
      const response = await fetch(`/api/context-runs/${encodeURIComponent(selectedRunId)}?repoPath=${encodeURIComponent(repoPath)}`, { cache: "no-store" });
      if (!response.ok) await responseError(response);
      const payload = await response.json() as { run: ClientStoredRun; manifest: CorpusManifestTelemetry; issue: IssueTelemetry; isReplay: boolean; originalCreatedAt: string };
      clearLiveResult();
      setRunId(payload.run.runId);
      setPreflight({ manifest: payload.manifest, policy: payload.run.policy, issue: payload.issue });
      setSavant(payload.run.savant);
      setRag(payload.run.rag);
      setComparison(payload.run.comparison);
      setExecution(payload.run.execution);
      setIsReplay(payload.isReplay);
      setBenchmarkOnly(payload.run.options.benchmarkOnly === true);
      setStatus(`REPLAY · original run ${payload.originalCreatedAt} · corpus ${payload.run.corpusHash.slice(0, 12)}`);
      await refreshLedger();
    } catch (cause) { setError(errorMessage(cause)); setStatus("Could not load persisted run."); }
  };

  const runExecution = async (action: ExecutionStudioAction, options: ExecutionStudioActionOptions) => {
    if (!runId) return;
    if (action === "publish_draft_pr" && !window.confirm("Open a real external draft PR now? This uses GitHub CLI and cannot be undone by savant-oss.")) return;
    const approvalPolicy = action === "red_test" ? { redTest: true }
      : action === "minimal_fix" ? { minimalFix: true }
        : action === "self_review_and_gate" ? { selfReview: true, humanApprovedPolicy: options.humanApprovedPolicy }
          : action === "export_bundle" ? { exportBundle: true }
            : action === "publish_draft_pr" ? { externalPublish: true, humanApprovedPolicy: true }
              : action === "before_after" ? { beforeAfter: true }
                : { directCommand: true };
    setExecutionBusy(true);
    setError(undefined);
    setStatus(`Execution action ${action} started…`);
    try {
      const response = await fetch("/api/executions", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          repoPath, runId, action, modelId, approvalPolicy, benchmarkOnly,
          testCommand: options.testCommand ?? execution?.testCommand ?? "npm test",
          expect: options.expect,
          reviews: options.reviews as SelfReviewGateRecord[] | undefined,
          title: options.title,
          confirmExternalPublish: action === "publish_draft_pr" ? true : undefined,
        }),
      });
      await streamSse(response, ({ event, data }) => {
        if (data.execution) setExecution(data.execution as ExecutionRecord);
        if (event === "phase_started") setStatus(String(data.message ?? `${String(data.phase)} running in disposable worktree`));
        if (event === "droid_status") setStatus(String(data.message ?? "Droid is running"));
        if (event === "test_evidence") setStatus(`${String(data.phase)} observed · review real exit code and terminal output`);
        if (event === "before_after_captured") setStatus("Clean-base and patched-worktree repro captured");
        if (event === "gate_result") setStatus("Exact-diff publish gate evaluated");
        if (event === "bundle_exported") setStatus("Maintainer PR bundle exported locally");
        if (event === "publish_result") setStatus(data.published ? "Draft PR published" : "Draft PR publication blocked");
        if (event === "complete") { setExecution(data.execution as ExecutionRecord); void refreshLedger(); }
        if (event === "error") { setError(String(data.error ?? "Execution failed")); setStatus("Execution action failed"); }
      });
    } catch (cause) { setError(errorMessage(cause)); setStatus("Execution action failed"); }
    finally { setExecutionBusy(false); }
  };

  const applyPreset = (preset: typeof PRESETS[number]) => {
    setIssueRef(preset.issue);
    const base = repoPath.replace(/[\\/]+$/, "");
    if (!base.toLowerCase().endsWith(`/${preset.directory.toLowerCase()}`)) setRepoPath(`${base}/${preset.directory}`);
    clearLiveResult();
    setStatus(`${preset.label} selected · local clone path + live GitHub issue`);
  };

  return (
    <div className="h-full overflow-y-auto bg-background">
      <div className="mx-auto max-w-[1600px] space-y-4 px-4 py-5 lg:px-6">
        <section className="overflow-hidden rounded-xl border border-border bg-card">
          <div className="flex flex-col gap-3 border-b border-border px-5 py-4 lg:flex-row lg:items-center lg:justify-between">
            <div><div className="flex items-center gap-2"><FolderGit2 className="size-5" /><h1 className="text-xl font-semibold tracking-[-0.03em]">Whole-Repo OSS Contributor</h1></div><p className="mt-1 text-xs text-muted-foreground">SubQ Savant 1.4 reads the eligible repository in one pass. Factory Droid proves the finding with human-approved RED → GREEN evidence.</p></div>
            <div className="flex flex-wrap gap-2">{isReplay && <StatusPill tone="warning"><RotateCcw className="size-3" />REPLAY · persisted evidence</StatusPill>}{benchmarkOnly && preflight?.issue.availability !== "available" && <StatusPill tone="warning">Benchmark Only — {preflight?.issue.availability === "has_pr" ? "Existing PR Detected" : "Issue Unavailable"} (External PR Blocked)</StatusPill>}<StatusPill tone="info">Zero corpus text over HTTP</StatusPill></div>
          </div>
          <div className="space-y-3 p-4">
            <div className="grid gap-2 xl:grid-cols-[1.4fr_1.4fr_110px_150px]">
              <label className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">Local cloned repository<Input aria-label="Local repository path" value={repoPath} onChange={(event) => setRepoPath(event.target.value)} placeholder="/absolute/path/to/target-repo" className="mt-1 font-mono text-xs normal-case" /></label>
              <label className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">Live GitHub issue URL / ref<Input aria-label="GitHub issue reference" value={issueRef} onChange={(event) => setIssueRef(event.target.value)} className="mt-1 font-mono text-xs normal-case" /></label>
              <label className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">K chunks<select aria-label="RAG K chunks" className="mt-1 h-8 w-full rounded-lg border border-border bg-background px-2 font-mono text-xs" value={k} onChange={(event) => setK(Number(event.target.value))}>{[8, 16, 24, 32, 48].map((value) => <option key={value} value={value}>{value}</option>)}</select></label>
              <label className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">Reasoning effort<select aria-label="Savant reasoning effort" className="mt-1 h-8 w-full rounded-lg border border-border bg-background px-2 font-mono text-xs" value={reasoningEffort} onChange={(event) => setReasoningEffort(event.target.value as ReasoningEffort)}><option value="low">low</option><option value="high">high</option><option value="max">max</option></select></label>
            </div>
            <div className="flex flex-wrap items-center gap-1.5"><span className="mr-1 font-mono text-[10px] uppercase text-muted-foreground">Measured targets</span>{PRESETS.map((preset) => <button key={preset.label} type="button" onClick={() => applyPreset(preset)} className="rounded-md border border-border bg-muted/20 px-2 py-1 font-mono text-[10px] hover:bg-muted" title={`${preset.directory} local clone + live GitHub issue`}>{preset.label}</button>)}</div>
            <label className="flex items-start gap-2 rounded-lg border border-amber-500/25 bg-amber-500/5 px-3 py-2 text-[11px] leading-4 text-muted-foreground"><input type="checkbox" className="mt-0.5" checked={benchmarkOnly} onChange={(event) => setBenchmarkOnly(event.target.checked)} /><span><strong className="text-foreground">Benchmark Only.</strong> Required for an existing PR, claimed, or closed issue. Analysis and local RED/GREEN may proceed; external PR publication stays blocked.</span></label>
            <div className="flex flex-col gap-2 border-t border-border pt-3 xl:flex-row xl:items-center">
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="outline" onClick={() => void pack()} disabled={packing || running}>{packing ? <LoaderCircle className="size-3.5 animate-spin" /> : <Database className="size-3.5" />}1. Pack & Preflight</Button>
                <Button size="sm" onClick={() => void runAblation()} disabled={running || packing}>{running ? <LoaderCircle className="size-3.5 animate-spin" /> : <Play className="size-3.5" />}2. Run Savant 1-Pass vs. Top-K RAG</Button>
                {running && <Button size="sm" variant="outline" onClick={() => abortRef.current?.abort()}><CircleStop className="size-3.5" />Cancel</Button>}
              </div>
              <div className="flex min-w-0 flex-1 items-center gap-2 xl:justify-end">
                <select aria-label="Load persisted run" className="h-7 min-w-0 max-w-md flex-1 rounded-lg border border-border bg-background px-2 font-mono text-[10px]" value="" onChange={(event) => void loadReplay(event.target.value)}><option value="">Load Persisted Run…</option>{savedRuns.map((run) => <option key={run.runId} value={run.runId}>{run.createdAt} · {run.runId} · {run.status}</option>)}</select>
                <Button size="icon-sm" variant="outline" aria-label="Refresh saved runs" onClick={() => void refreshRuns()}><RefreshCw className="size-3.5" /></Button>
              </div>
            </div>
            <div className="rounded-lg border border-border bg-muted/15 px-3 py-2">
              <div className="flex items-center gap-2 text-[11px] text-muted-foreground"><BookOpenCheck className="size-3.5 shrink-0" /><span className="min-w-0 flex-1 truncate" role="status">{status}</span>{(running || executionBusy) && <LoaderCircle className="size-3.5 animate-spin" />}</div>
              {(liveSavant || liveRag) && running && <div className="mt-2 h-1 overflow-hidden rounded-full bg-muted"><div className="h-full w-2/3 animate-pulse rounded-full bg-foreground/60" /></div>}
            </div>
            {preflight?.policy.verdict === "unclear" && <div className="rounded-lg border border-amber-500/25 bg-amber-500/5 px-3 py-2 text-[11px] text-amber-800 dark:text-amber-300">AI policy is unclear. Analysis and local verification are allowed; external publication needs explicit human policy approval and never signs DCO/EasyCLA.</div>}
            {preflight && preflight.issue.availability !== "available" && !benchmarkOnly && <div className="rounded-lg border border-amber-500/25 bg-amber-500/5 px-3 py-2 text-[11px] text-amber-800 dark:text-amber-300">Issue availability is {preflight.issue.availability}. Enable Benchmark Only before analysis or local execution. External PR publication is blocked.</div>}
            {error && <div role="alert" className="whitespace-pre-wrap rounded-lg border border-rose-500/30 bg-rose-500/5 px-3 py-2 text-xs text-rose-700 dark:text-rose-400">{error}</div>}
          </div>
        </section>

        <CorpusTelemetryStudio manifest={preflight?.manifest} policy={preflight?.policy} issue={preflight?.issue} providerUsage={savant?.usage} />
        <ContextAblationStudio savant={savant} rag={rag} comparison={comparison} liveSavant={liveSavant} liveRag={liveRag} running={running} onExecute={savant ? () => document.getElementById("oss-verification")?.scrollIntoView({ behavior: "smooth" }) : undefined} />
        <div id="oss-verification" className="scroll-mt-16"><OssVerificationStudio key={runId ?? "no-run"} runId={runId} execution={execution} ledgerRows={ledgerRows} busy={executionBusy} onAction={(action, options) => void runExecution(action, options)} /></div>
        <Card className="flex flex-col gap-2 border-dashed p-4 text-[11px] text-muted-foreground sm:flex-row sm:items-center sm:justify-between"><span className="flex items-center gap-2"><FlaskConical className="size-3.5" />No verification state is inferred from model prose. Only server-observed commands and diff hashes unlock the maintainer gate.</span><span className="font-mono text-[10px]">.savant-oss/runs · .savant-oss/ledger.tsv</span></Card>
      </div>
      {interaction && <DroidInteractionDialog key={interaction.id} interaction={interaction} error={interactionError} submitting={submitting} onRespond={respond} />}
    </div>
  );
}
