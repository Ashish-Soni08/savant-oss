import type { BeforeAfterEvidence } from "./before-after";
import type { DeslopReport } from "./deslop-gate";

export type DroidExecutionPhase =
  | "red_test_write"
  | "minimal_fix_apply"
  | "external_publish";

export interface DisposableWorktreeOptions {
  repoPath: string;
  baseRef: string;
  worktreeDir: string;
}

export interface DisposableWorktree {
  repoPath: string;
  baseRef: string;
  worktreeDir: string;
  headSha: string;
}

export interface CleanupDisposableWorktreeOptions {
  repoPath: string;
  worktreeDir: string;
}

export interface GitDiffEvidence {
  status: string;
  diff: string;
  changedFiles: string[];
  untrackedFiles: string[];
  addedLines: number;
  removedLines: number;
  totalChangedLines: number;
  diffHash: string;
}

export interface TestRunEvidence {
  command: string;
  cwd: string;
  exitCode: number | null;
  durationMs: number;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  diffHash: string;
  observedAt?: string;
}

export interface RunTargetedTestCommandOptions {
  cwd: string;
  command: string | string[];
  args?: string[];
  timeoutMs?: number;
  diffHash?: string;
}

export type SelfReviewReviewer = "correctness" | "security";
export type SelfReviewVerdict = "pass" | "fail";

export interface SelfReviewGateRecord {
  reviewer: SelfReviewReviewer;
  verdict: SelfReviewVerdict;
  diffHash: string;
  findings?: string[];
  reviewedAt?: string;
}

export type PublishPolicyVerdict =
  | "allows"
  | "allows_with_disclosure"
  | "human_supervised_only"
  | "bans"
  | "unclear";

export type PublishGateCheckId =
  | "policy"
  | "issue_availability"
  | "diff_size"
  | "deslop_clean"
  | "forbidden_paths"
  | "verification"
  | "self_review"
  | "title"
  | "disclosure"
  | "required_sections"
  | "verification_metadata"
  | "body_safety"
  | "attribution"
  | "legal_certification";

export interface PublishGateCheck {
  id: PublishGateCheckId;
  passed: boolean;
  message: string;
}

export interface PublishGateResult {
  allowed: boolean;
  passed: boolean;
  currentDiffHash: string;
  checks: PublishGateCheck[];
  refusals: string[];
}

export type ExecutionStatus =
  | "idle"
  | "red_test_running"
  | "red_verified"
  | "red_failed"
  | "minimal_fix_running"
  | "green_verified"
  | "green_failed"
  | "gate_passed"
  | "gate_blocked"
  | "exported"
  | "published";

export interface ExecutionBundle {
  outputDir: string;
  prBodyPath: string;
  patchPath: string;
  gateReportPath: string;
}

export interface ExecutionRecord {
  runId: string;
  status: ExecutionStatus;
  createdAt: string;
  updatedAt: string;
  worktreeDir: string;
  headSha?: string;
  testCommand: string | string[];
  benchmarkOnly?: boolean;
  redEvidence?: TestRunEvidence;
  greenEvidence?: TestRunEvidence;
  diff?: GitDiffEvidence;
  deslopReport?: DeslopReport;
  beforeAfter?: BeforeAfterEvidence;
  selfReviews: SelfReviewGateRecord[];
  gateResult?: PublishGateResult;
  prTitle?: string;
  prBody?: string;
  bundle?: ExecutionBundle;
  publishUrl?: string;
  lastError?: string;
}

export interface ExecutionApprovalPolicy {
  redTest?: boolean;
  minimalFix?: boolean;
  selfReview?: boolean;
  exportBundle?: boolean;
  externalPublish?: boolean;
  directCommand?: boolean;
  beforeAfter?: boolean;
  humanApprovedPolicy?: boolean;
}
