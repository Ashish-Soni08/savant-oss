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
  | "diff_size"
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
