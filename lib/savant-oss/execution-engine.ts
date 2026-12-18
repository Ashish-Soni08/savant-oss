import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { runLiveDroidTurn } from "../droid-runtime";
import { captureBeforeAfterEvidence } from "./before-after";
import { scanDiffForSlop } from "./deslop-gate";
import { appendLedgerRow } from "./ledger";
import {
  evaluatePublishGate,
  exportPrBundle,
  formatMaintainerPrBody,
  HUMAN_CERTIFICATION_NOTE,
  publishDraftPrIfApproved,
  type PublishGateInput,
} from "./publish-gate";
import {
  formatRepoMemoryForPrompt,
  readRepoMemory,
  recordRepoLesson,
  recordRepoMemoryFacts,
} from "./repo-memory";
import { RunStore } from "./run-store";
import type {
  ExecutionApprovalPolicy,
  ExecutionRecord,
  SelfReviewGateRecord,
} from "./execution-types";
import type { StoredRun } from "./types";
import {
  captureWorktreeDiff,
  createDisposableWorktree,
  isGreenVerified,
  isRedVerified,
  runTargetedTestCommand,
  verifyTestOnlyScope,
} from "./worktree-runner";
import type { TestRunEvidence } from "./execution-types";

export type ExecutionEvent = {
  type: string;
  message?: string;
  execution?: ExecutionRecord;
  [key: string]: unknown;
};

export interface ExecutionEngineOptions {
  outputRoot?: string;
  droidTurn?: typeof runLiveDroidTurn;
  now?: () => Date;
}

export interface ExecutionPhaseOptions {
  testCommand: string | string[];
  benchmarkOnly?: boolean;
  approvalPolicy: ExecutionApprovalPolicy;
  modelId?: string;
  signal?: AbortSignal;
  onEvent?: (event: ExecutionEvent) => void;
}

export interface ReviewAndGateOptions extends ExecutionPhaseOptions {
  reviews: SelfReviewGateRecord[];
  title?: string;
}

export interface DirectCommandOptions extends ExecutionPhaseOptions {
  expect?: "red" | "green" | "observe";
}

export interface BeforeAfterCommandOptions extends ExecutionPhaseOptions {
  baseRef?: string;
  args?: string[];
  timeoutMs?: number;
}

export type ExportBundleOptions = ExecutionPhaseOptions;

export interface PublishOptions extends ExecutionPhaseOptions {
  confirmExternalPublish?: boolean;
  repo?: string;
  base?: string;
  head?: string;
}

function bounded(value: string, max = 16_000): string {
  return value.length <= max ? value : `${value.slice(0, max)}\n… [output truncated]`;
}

export function parseTestCommand(command: string | string[]): string[] {
  if (Array.isArray(command)) {
    if (command.length === 0 || command.some((part) => !part.trim())) {
      throw new Error("A targeted test command is required.");
    }
    return command;
  }
  const parts: string[] = [];
  let current = "";
  let quote: "'" | '"' | null = null;
  let escaped = false;
  for (const character of command.trim()) {
    if (escaped) {
      current += character;
      escaped = false;
    } else if (character === "\\" && quote !== "'") {
      escaped = true;
    } else if (quote) {
      if (character === quote) quote = null;
      else current += character;
    } else if (character === "'" || character === '"') {
      quote = character;
    } else if (/\s/.test(character)) {
      if (current) {
        parts.push(current);
        current = "";
      }
    } else {
      current += character;
    }
  }
  if (quote || escaped) throw new Error("The targeted test command has an unterminated quote or escape.");
  if (current) parts.push(current);
  if (parts.length === 0) throw new Error("A targeted test command is required.");
  return parts;
}

function compactFindingPacket(run: StoredRun): string {
  const analysis = run.savant?.analysis;
  if (!analysis) throw new Error("The persisted run has no Savant finding to execute.");
  return JSON.stringify(
    {
      runId: run.runId,
      corpusHash: run.corpusHash,
      commit: run.commit,
      issue: {
        reference: run.issue.url,
        title: run.issue.title,
        summary: analysis.issueSummary,
      },
      policyNotes: analysis.policyNotes,
      rootCause: analysis.rootCause,
      crossFileInvariants: analysis.crossFileInvariants,
      siblingSites: analysis.siblingSites,
      redTestPlan: analysis.redTestPlan,
      minimalFixPlan: analysis.minimalFixPlan,
    },
    null,
    2,
  );
}

function emptyExecution(run: StoredRun, worktreeDir: string, testCommand: string | string[]): ExecutionRecord {
  const now = new Date().toISOString();
  return {
    runId: run.runId,
    status: "idle",
    createdAt: now,
    updatedAt: now,
    worktreeDir,
    testCommand,
    selfReviews: [],
  };
}

export class ExecutionEngine {
  readonly outputRoot: string;
  readonly store: RunStore;
  readonly ledgerPath: string;
  private readonly droidTurn: typeof runLiveDroidTurn;
  private readonly now: () => Date;

  constructor(readonly repoPath: string, options: ExecutionEngineOptions = {}) {
    this.repoPath = resolve(repoPath);
    this.outputRoot = resolve(/*turbopackIgnore: true*/ options.outputRoot ?? join(this.repoPath, ".savant-oss"));
    this.store = new RunStore(this.outputRoot);
    this.ledgerPath = join(this.outputRoot, "ledger.tsv");
    this.droidTurn = options.droidTurn ?? runLiveDroidTurn;
    this.now = options.now ?? (() => new Date());
  }

  private worktreeDir(runId: string): string {
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(runId)) throw new Error("Invalid run ID.");
    return join(this.outputRoot, "worktrees", runId);
  }

  private emit(options: ExecutionPhaseOptions, event: ExecutionEvent): void {
    options.onEvent?.(event);
  }

  private async persist(run: StoredRun, execution: ExecutionRecord): Promise<ExecutionRecord> {
    execution.updatedAt = this.now().toISOString();
    const directory = join(this.outputRoot, "runs", run.runId);
    await mkdir(directory, { recursive: true });
    const destination = join(directory, "execution.json");
    const temporary = join(directory, `.execution-${randomUUID()}.tmp`);
    await writeFile(temporary, `${JSON.stringify(execution, null, 2)}\n`, "utf8");
    await rename(temporary, destination);
    run.execution = execution;
    await this.store.saveRun(run);
    return execution;
  }

  private async log(runId: string, phase: string, decision: string, evidence: string, result: string): Promise<void> {
    await appendLedgerRow(this.ledgerPath, {
      runId,
      phase,
      subject: "Factory Droid execution",
      decision,
      why: "Human-gated evidence-backed OSS verification",
      evidence,
      result,
    });
  }

  private async memoryPrompt(): Promise<string> {
    return formatRepoMemoryForPrompt(await readRepoMemory(this.repoPath));
  }

  private async recordVerifiedTest(
    run: StoredRun,
    evidence: TestRunEvidence,
    phase: "RED" | "GREEN",
  ): Promise<void> {
    if ((phase === "RED" && !isRedVerified(evidence)) || (phase === "GREEN" && !isGreenVerified(evidence))) {
      return;
    }
    await recordRepoLesson(this.repoPath, {
      runId: run.runId,
      kind: "test_command",
      summary: evidence.command,
      evidence: `Verified ${phase} exit code ${String(evidence.exitCode)} on diff ${evidence.diffHash}.`,
    });
  }

  private async recordGateLessons(run: StoredRun, execution: ExecutionRecord): Promise<void> {
    if (!execution.gateResult || !execution.diff) return;
    await recordRepoMemoryFacts(this.repoPath, {
      policyNotes: [...run.policy.evidence, ...run.savant!.analysis.policyNotes],
      legalRequirements: [
        ...run.policy.requiredAttributions.map((kind) => `${kind} attribution is required by repository policy.`),
        HUMAN_CERTIFICATION_NOTE,
      ],
      conventions: run.savant!.analysis.crossFileInvariants.map(
        (item) => `Preserve: ${item.description}`,
      ),
    });
    await recordRepoLesson(this.repoPath, {
      runId: run.runId,
      kind: "outcome",
      summary: `Publish gate ${execution.gateResult.allowed ? "passed" : "blocked"} for diff ${execution.diff.diffHash}`,
      evidence: execution.gateResult.allowed
        ? "Every publish-gate check passed."
        : execution.gateResult.refusals.join(" | "),
    });
    const deslopErrors = execution.deslopReport?.findings.filter(
      (item) => item.severity === "error",
    ) ?? [];
    if (deslopErrors.length > 0) {
      await recordRepoLesson(this.repoPath, {
        runId: run.runId,
        kind: "pitfall",
        summary: `Deslop findings for diff ${execution.diff.diffHash}`,
        evidence: deslopErrors
          .map((item) => `${item.filePath}:${item.line} ${item.rule}`)
          .join(" | "),
      });
    }
  }

  async loadExecution(runId: string): Promise<ExecutionRecord | undefined> {
    const run = await this.store.loadRun(runId);
    if (run.execution) return run.execution;
    try {
      const execution = JSON.parse(
        await readFile(join(this.outputRoot, "runs", runId, "execution.json"), "utf8"),
      ) as ExecutionRecord;
      return execution.runId === runId ? execution : undefined;
    } catch {
      return undefined;
    }
  }

  private async prepare(
    runId: string,
    options: ExecutionPhaseOptions,
  ): Promise<{ run: StoredRun; execution: ExecutionRecord }> {
    const run = await this.store.loadRun(runId);
    if (!run.savant) throw new Error("Complete a Savant context run before execution.");
    const benchmarkOnly = options.benchmarkOnly ?? run.options.benchmarkOnly ?? false;
    if (run.policy.verdict === "bans") {
      throw new Error("Repository policy bans AI-assisted analysis and local execution.");
    }
    if (run.issue.availability !== "available" && !benchmarkOnly) {
      throw new Error(`Issue availability is ${run.issue.availability}; select benchmarkOnly for local verification. External publication remains blocked.`);
    }
    const existing = await this.loadExecution(runId);
    if (existing) return { run, execution: { ...existing, testCommand: options.testCommand, benchmarkOnly } };
    return { run, execution: { ...emptyExecution(run, this.worktreeDir(runId), options.testCommand), benchmarkOnly } };
  }

  private async ensureWorktree(run: StoredRun, execution: ExecutionRecord): Promise<void> {
    if (execution.headSha) return;
    const worktree = await createDisposableWorktree({
      repoPath: this.repoPath,
      baseRef: run.commit ?? "HEAD",
      worktreeDir: execution.worktreeDir,
    });
    execution.headSha = worktree.headSha;
  }

  async runRedTest(options: ExecutionPhaseOptions & { runId: string }): Promise<ExecutionRecord> {
    if (options.approvalPolicy.redTest !== true) {
      throw new Error("Explicit red-test approval is required.");
    }
    const { run, execution } = await this.prepare(options.runId, options);
    execution.status = "red_test_running";
    execution.lastError = undefined;
    await this.persist(run, execution);
    this.emit(options, { type: "phase_started", phase: "red_test", execution });
    try {
      await this.ensureWorktree(run, execution);
      const packet = compactFindingPacket(run);
      const repositoryMemory = await this.memoryPrompt();
      await this.droidTurn({
        threadId: `savant-execution:${run.runId}`,
        cwd: execution.worktreeDir,
        modelId: options.modelId,
        autonomy: "high",
        signal: options.signal,
        approvalPolicy: {
          phase: "red_test_write",
          title: "Approve regression-test-only changes",
          planContent: run.savant!.analysis.redTestPlan,
        },
        onStatus: (message) => this.emit(options, { type: "droid_status", phase: "red_test", message }),
        prompt: `Write only the regression test described in this trusted compact finding packet. Do not modify implementation files. Do not run or claim test verification; the server will run the configured command. Inspect the worktree as needed.\n\nREPOSITORY MEMORY:\n${repositoryMemory}\n\n${packet}`,
      });
      const diff = await captureWorktreeDiff(execution.worktreeDir);
      execution.diff = diff;
      if (diff.changedFiles.length === 0 || !verifyTestOnlyScope(diff.changedFiles)) {
        execution.status = "red_failed";
        execution.lastError = `Regression test scope violated: ${diff.changedFiles.join(", ") || "no files changed"}.`;
        await this.persist(run, execution);
        await this.log(run.runId, "red_test", "blocked", execution.lastError, "scope_violation");
        this.emit(options, { type: "execution", execution });
        return execution;
      }
      const evidence = await runTargetedTestCommand({
        cwd: execution.worktreeDir,
        command: parseTestCommand(options.testCommand),
        diffHash: diff.diffHash,
      });
      execution.redEvidence = evidence;
      execution.status = isRedVerified(evidence) ? "red_verified" : "red_failed";
      if (!isRedVerified(evidence)) execution.lastError = "The regression test did not produce a verified non-zero RED exit.";
      await this.persist(run, execution);
      await this.recordVerifiedTest(run, evidence, "RED");
      await this.log(run.runId, "red_test", execution.status, `${evidence.command}; exit ${String(evidence.exitCode)}; diff ${diff.diffHash}`, execution.status);
      this.emit(options, { type: "test_evidence", phase: "red_test", evidence, execution });
      this.emit(options, { type: "execution", execution });
      return execution;
    } catch (error) {
      execution.status = "red_failed";
      execution.lastError = error instanceof Error ? error.message : "RED execution failed.";
      await this.persist(run, execution);
      throw error;
    }
  }

  async runMinimalFix(options: ExecutionPhaseOptions & { runId: string }): Promise<ExecutionRecord> {
    if (options.approvalPolicy.minimalFix !== true) {
      throw new Error("Explicit minimal-fix approval is required.");
    }
    const { run, execution } = await this.prepare(options.runId, options);
    if (!execution.redEvidence || !isRedVerified(execution.redEvidence)) {
      throw new Error("A verified RED test is required before applying a fix.");
    }
    execution.status = "minimal_fix_running";
    execution.lastError = undefined;
    await this.persist(run, execution);
    this.emit(options, { type: "phase_started", phase: "minimal_fix", execution });
    try {
      const redOutput = bounded(`${execution.redEvidence.stdout}\n${execution.redEvidence.stderr}`);
      const repositoryMemory = await this.memoryPrompt();
      await this.droidTurn({
        threadId: `savant-execution:${run.runId}`,
        cwd: execution.worktreeDir,
        modelId: options.modelId,
        autonomy: "high",
        signal: options.signal,
        approvalPolicy: {
          phase: "minimal_fix_apply",
          title: "Approve the minimal cross-file fix",
          planContent: run.savant!.analysis.minimalFixPlan,
        },
        onStatus: (message) => this.emit(options, { type: "droid_status", phase: "minimal_fix", message }),
        prompt: `Resume the approved contribution. Apply the smallest compatible fix for the trusted finding, preserving the regression test. The observed RED output follows. Do not claim verification; the server reruns the same command.\n\nREPOSITORY MEMORY:\n${repositoryMemory}\n\nFINDING:\n${compactFindingPacket(run)}\n\nOBSERVED RED OUTPUT:\n${redOutput}`,
      });
      const diff = await captureWorktreeDiff(execution.worktreeDir);
      execution.diff = diff;
      const evidence = await runTargetedTestCommand({
        cwd: execution.worktreeDir,
        command: parseTestCommand(options.testCommand),
        diffHash: diff.diffHash,
      });
      execution.greenEvidence = evidence;
      execution.status = isGreenVerified(evidence) ? "green_verified" : "green_failed";
      if (!isGreenVerified(evidence)) execution.lastError = "The targeted test did not produce a verified GREEN exit code 0.";
      await this.persist(run, execution);
      await this.recordVerifiedTest(run, evidence, "GREEN");
      await this.log(run.runId, "minimal_fix", execution.status, `${evidence.command}; exit ${String(evidence.exitCode)}; diff ${diff.diffHash}`, execution.status);
      this.emit(options, { type: "test_evidence", phase: "minimal_fix", evidence, execution });
      this.emit(options, { type: "execution", execution });
      return execution;
    } catch (error) {
      execution.status = "green_failed";
      execution.lastError = error instanceof Error ? error.message : "GREEN execution failed.";
      await this.persist(run, execution);
      throw error;
    }
  }

  private gateInput(run: StoredRun, execution: ExecutionRecord, approvals: ExecutionApprovalPolicy): PublishGateInput {
    if (!execution.diff || !execution.redEvidence || !execution.greenEvidence || !execution.prTitle || !execution.prBody) {
      throw new Error("Diff, RED/GREEN evidence, title, and PR body are required for the publish gate.");
    }
    const promptTokens = run.savant?.usage.promptTokens;
    if (promptTokens === null || promptTokens === undefined) {
      throw new Error("Exact provider prompt-token usage is required for the maintainer PR body.");
    }
    return {
      policyVerdict: run.policy.verdict,
      issueAvailability: run.issue.availability,
      humanApprovedPublish: approvals.humanApprovedPolicy === true || approvals.externalPublish === true,
      diff: execution.diff,
      redEvidence: execution.redEvidence,
      greenEvidence: execution.greenEvidence,
      selfReviews: execution.selfReviews,
      deslopReport: execution.deslopReport,
      beforeAfter: execution.beforeAfter,
      title: execution.prTitle,
      body: execution.prBody,
      runId: run.runId,
      corpusHash: run.corpusHash,
      savantPromptTokens: promptTokens,
      requiredAttributions: run.policy.requiredAttributions.filter(
        (value): value is "Assisted-by" | "Co-authored-by" =>
          value === "Assisted-by" || value === "Co-authored-by",
      ),
    };
  }

  async runSelfReviewAndGate(options: ReviewAndGateOptions & { runId: string }): Promise<ExecutionRecord> {
    if (options.approvalPolicy.selfReview !== true) {
      throw new Error("Explicit self-review submission is required.");
    }
    const { run, execution } = await this.prepare(options.runId, options);
    if (!execution.diff || !execution.greenEvidence || !isGreenVerified(execution.greenEvidence)) {
      throw new Error("GREEN verification bound to the current diff is required before review.");
    }
    if (execution.greenEvidence.diffHash !== execution.diff.diffHash) {
      throw new Error("The diff changed after GREEN verification; rerun the targeted test.");
    }
    const reviewers = new Set(options.reviews.map((review) => review.reviewer));
    if (!reviewers.has("correctness") || !reviewers.has("security")) {
      throw new Error("Both correctness and security reviewer verdicts are required.");
    }
    execution.deslopReport = scanDiffForSlop(execution.diff.diff);
    execution.selfReviews = options.reviews.map((review) => ({
      ...review,
      findings: review.findings ?? [],
      reviewedAt: this.now().toISOString(),
    }));
    execution.prTitle = (options.title ?? `fix: ${run.issue.title}`).replace(/[\r\n]+/g, " ").slice(0, 140);
    execution.prBody = formatMaintainerPrBody({
      why: run.savant!.analysis.rootCause.summary,
      scope: execution.diff.changedFiles,
      blastRadius: run.savant!.analysis.crossFileInvariants.map((item) => item.description).join("; ") || "Limited to the regression test and cited implementation files.",
      runId: run.runId,
      corpusHash: run.corpusHash,
      savantPromptTokens: run.savant!.usage.promptTokens ?? 0,
      diff: execution.diff,
      redEvidence: execution.redEvidence!,
      greenEvidence: execution.greenEvidence,
      beforeAfter: execution.beforeAfter,
    });
    execution.gateResult = evaluatePublishGate(this.gateInput(run, execution, options.approvalPolicy));
    execution.status = execution.gateResult.allowed ? "gate_passed" : "gate_blocked";
    execution.lastError = execution.gateResult.allowed ? undefined : execution.gateResult.refusals.join("\n");
    await this.recordGateLessons(run, execution);
    await this.persist(run, execution);
    await this.log(run.runId, "self_review_and_gate", execution.status, `diff ${execution.diff.diffHash}; ${execution.gateResult.refusals.join(" | ")}`, execution.status);
    this.emit(options, { type: "gate_result", gateResult: execution.gateResult, execution });
    this.emit(options, { type: "execution", execution });
    return execution;
  }

  async exportBundle(options: ExportBundleOptions & { runId: string }): Promise<ExecutionRecord> {
    if (options.approvalPolicy.exportBundle !== true) {
      throw new Error("Explicit local bundle export approval is required.");
    }
    const { run, execution } = await this.prepare(options.runId, options);
    if (!execution.gateResult || !execution.diff || !execution.prTitle || !execution.prBody) {
      throw new Error("Run the exact-diff self-review and publish gate before exporting.");
    }
    const bundle = await exportPrBundle({
      outputDir: join(this.outputRoot, "runs", run.runId, "pr-bundle"),
      gateResult: execution.gateResult,
      title: execution.prTitle,
      body: execution.prBody,
      diff: execution.diff.diff,
      manifestSummary: {
        corpusHash: run.corpusHash,
        commit: run.commit,
        eligibleFiles: run.manifest.totals.fileCount,
        estimatedTokens: run.manifest.totals.estimatedTokens,
      },
    });
    execution.bundle = bundle;
    execution.status = "exported";
    await this.persist(run, execution);
    await this.log(run.runId, "export_bundle", "exported", bundle.outputDir, execution.gateResult.allowed ? "gate_passed" : "gate_blocked");
    this.emit(options, { type: "bundle_exported", bundle, execution });
    this.emit(options, { type: "execution", execution });
    return execution;
  }

  async publishDraftPr(options: PublishOptions & { runId: string }): Promise<ExecutionRecord> {
    if (options.approvalPolicy.externalPublish !== true || options.confirmExternalPublish !== true) {
      throw new Error("Final external-publish confirmation is required.");
    }
    const { run, execution } = await this.prepare(options.runId, options);
    if (!execution.gateResult?.allowed) throw new Error("The hard publish gate has not passed.");
    const result = await publishDraftPrIfApproved({
      cwd: execution.worktreeDir,
      gateInput: this.gateInput(run, execution, options.approvalPolicy),
      confirmExternalPublish: true,
      repo: options.repo,
      base: options.base,
      head: options.head,
    });
    execution.gateResult = result.gateResult;
    if (result.published) {
      execution.status = "published";
      execution.publishUrl = result.url;
    } else {
      execution.status = "gate_blocked";
      execution.lastError = "GitHub CLI did not confirm draft PR publication.";
    }
    await this.persist(run, execution);
    await this.log(run.runId, "external_publish", result.published ? "published" : "blocked", result.url ?? "No URL returned", execution.status);
    this.emit(options, { type: "publish_result", published: result.published, url: result.url, execution });
    this.emit(options, { type: "execution", execution });
    return execution;
  }

  async runBeforeAfter(
    options: BeforeAfterCommandOptions & { runId: string },
  ): Promise<ExecutionRecord> {
    if (options.approvalPolicy.beforeAfter !== true) {
      throw new Error("Explicit before-after command approval is required.");
    }
    const { run, execution } = await this.prepare(options.runId, options);
    await this.ensureWorktree(run, execution);
    execution.lastError = undefined;
    this.emit(options, {
      type: "phase_started",
      phase: "before_after",
      message: "Running the same command on the clean base and patched worktree",
      execution,
    });
    try {
      execution.beforeAfter = await captureBeforeAfterEvidence({
        repoPath: this.repoPath,
        baseRef: options.baseRef ?? run.commit ?? "HEAD",
        patchedWorktreeDir: execution.worktreeDir,
        command: parseTestCommand(options.testCommand),
        args: options.args,
        timeoutMs: options.timeoutMs,
      });
      await this.persist(run, execution);
      await this.log(
        run.runId,
        "before_after",
        "captured",
        `${execution.beforeAfter.command}; before exit ${String(execution.beforeAfter.before.exitCode)}; after exit ${String(execution.beforeAfter.after.exitCode)}`,
        execution.beforeAfter.exitStatusChanged ? "exit_status_changed" : "exit_status_unchanged",
      );
      this.emit(options, {
        type: "before_after_captured",
        beforeAfter: execution.beforeAfter,
        execution,
      });
      this.emit(options, { type: "execution", execution });
      return execution;
    } catch (error) {
      execution.lastError = error instanceof Error ? error.message : "Before-after capture failed.";
      await this.persist(run, execution);
      throw error;
    }
  }

  async runDirectCommand(options: DirectCommandOptions & { runId: string }): Promise<ExecutionRecord> {
    if (options.approvalPolicy.directCommand !== true) {
      throw new Error("Explicit test-command approval is required.");
    }
    const { run, execution } = await this.prepare(options.runId, options);
    await this.ensureWorktree(run, execution);
    execution.status = "red_test_running";
    execution.lastError = undefined;
    await this.persist(run, execution);
    this.emit(options, { type: "phase_started", phase: "direct_command", execution });
    const diff = await captureWorktreeDiff(execution.worktreeDir);
    execution.diff = diff;
    const evidence = await runTargetedTestCommand({
      cwd: execution.worktreeDir,
      command: parseTestCommand(options.testCommand),
      diffHash: diff.diffHash,
    });
    const red = isRedVerified(evidence);
    const green = isGreenVerified(evidence);
    if (red) execution.redEvidence = evidence;
    if (green) execution.greenEvidence = evidence;
    const expectation = options.expect ?? "observe";
    execution.status = expectation === "red"
      ? red ? "red_verified" : "red_failed"
      : expectation === "green"
        ? green ? "green_verified" : "green_failed"
        : red ? "red_verified" : "green_verified";
    await this.persist(run, execution);
    if (red) await this.recordVerifiedTest(run, evidence, "RED");
    if (green) await this.recordVerifiedTest(run, evidence, "GREEN");
    await this.log(run.runId, "direct_command", execution.status, `${evidence.command}; exit ${String(evidence.exitCode)}; diff ${diff.diffHash}`, execution.status);
    this.emit(options, { type: "test_evidence", phase: "direct_command", evidence, execution });
    this.emit(options, { type: "execution", execution });
    return execution;
  }
}
