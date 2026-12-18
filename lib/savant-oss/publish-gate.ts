import { execFile } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import type { BeforeAfterEvidence } from "./before-after";
import type { DeslopReport } from "./deslop-gate";
import type {
  GitDiffEvidence,
  PublishGateCheck,
  PublishGateCheckId,
  PublishGateResult,
  PublishPolicyVerdict,
  SelfReviewGateRecord,
  SelfReviewReviewer,
  TestRunEvidence,
} from "./execution-types";
import { isGreenVerified, isRedVerified } from "./worktree-runner";

const execFileAsync = promisify(execFile);

export const DEFAULT_MAX_CHANGED_LINES = 400;
export const DEFAULT_MAX_CHANGED_FILES = 20;
export const HUMAN_CERTIFICATION_NOTE =
  "Human certification required: the human contributor must review and own this change and must personally complete any CLA or DCO certification. Automation does not sign legal agreements.";

export type AttributionKind = "Assisted-by" | "Co-authored-by";

export interface PublishAttribution {
  kind: AttributionKind;
  value: string;
}

export interface PublishGateLimits {
  maxChangedLines?: number;
  maxChangedFiles?: number;
}

export type PublishIssueAvailability = "available" | "claimed" | "has_pr" | "closed";

export interface PublishGateInput {
  policyVerdict: PublishPolicyVerdict;
  issueAvailability: PublishIssueAvailability;
  humanApprovedPublish?: boolean;
  diff: GitDiffEvidence;
  limits?: PublishGateLimits;
  redEvidence?: TestRunEvidence;
  greenEvidence?: TestRunEvidence;
  selfReviews?: SelfReviewGateRecord[];
  deslopReport?: DeslopReport;
  beforeAfter?: BeforeAfterEvidence;
  title: string;
  body: string;
  runId: string;
  corpusHash: string;
  savantPromptTokens: number;
  requiredAttributions?: AttributionKind[];
  attribution?: PublishAttribution;
}

export interface MaintainerPrBodyInput {
  why: string;
  scope: string | string[];
  blastRadius: string;
  runId: string;
  corpusHash: string;
  savantPromptTokens: number;
  diff: GitDiffEvidence;
  redEvidence: TestRunEvidence;
  greenEvidence: TestRunEvidence;
  beforeAfter?: BeforeAfterEvidence;
  attribution?: PublishAttribution;
}

export interface ExportPrBundleInput {
  outputDir: string;
  gateResult: PublishGateResult;
  title: string;
  body: string;
  diff: string;
  manifestSummary?: unknown;
}

export interface PublishDraftPrInput {
  cwd: string;
  gateInput: PublishGateInput;
  confirmExternalPublish?: boolean;
  repo?: string;
  base?: string;
  head?: string;
}

export interface PublishDraftPrResult {
  published: boolean;
  gateResult: PublishGateResult;
  url?: string;
}

function disclosureRunId(runId: string): string {
  return runId.trim().replace(/[\r\n`]/g, "");
}

export function buildAiDisclosureHeader(runId: string): string {
  return [
    "> **AI-assisted contribution disclosure**",
    "> SubQ Savant 1.4 performed whole-repository analysis and Factory Droid SDK assisted execution.",
    `> A human reviewer approved this contribution workflow. Run ID: \`${disclosureRunId(runId)}\`.`,
  ].join("\n");
}

export function buildAiDisclosureFooter(runId: string): string {
  return [
    "---",
    `**AI-assisted contribution disclosure:** SubQ Savant 1.4 and Factory Droid SDK assisted this change; a human reviewer approved the workflow. Run ID: \`${disclosureRunId(runId)}\`.`,
    HUMAN_CERTIFICATION_NOTE,
  ].join("\n\n");
}

function formatScope(scope: string | string[]): string {
  return Array.isArray(scope) ? scope.map((item) => `- ${item}`).join("\n") : scope;
}

function redVerificationLine(evidence: TestRunEvidence): string {
  return `- RED: \`${evidence.command}\` (exit code ${String(evidence.exitCode)})`;
}

function greenVerificationLine(evidence: TestRunEvidence): string {
  return `- GREEN: \`${evidence.command}\` (exit code ${String(evidence.exitCode)})`;
}

export function formatMaintainerPrBody(input: MaintainerPrBodyInput): string {
  const attribution = input.attribution
    ? `\n\n${input.attribution.kind}: ${input.attribution.value}`
    : "";
  const verification = [
    `- Corpus hash: \`${input.corpusHash}\``,
    `- Savant prompt tokens: ${input.savantPromptTokens}`,
    `- Diff hash: \`${input.diff.diffHash}\``,
    redVerificationLine(input.redEvidence),
    greenVerificationLine(input.greenEvidence),
  ];
  if (input.beforeAfter) verification.push("", input.beforeAfter.markdownBlock);
  return [
    buildAiDisclosureHeader(input.runId),
    `## Why\n${input.why}`,
    `## Scope\n${formatScope(input.scope)}`,
    `## Blast Radius\n${input.blastRadius}`,
    ["## Verification", ...verification].join("\n"),
  ].join("\n\n") + attribution + `\n\n${buildAiDisclosureFooter(input.runId)}\n`;
}

function normalizePath(filePath: string): string {
  return filePath.replaceAll("\\", "/").replace(/^\.\//, "").toLowerCase();
}

function tighterLimit(requested: number | undefined, outerLimit: number): number {
  return typeof requested === "number" && Number.isInteger(requested) && requested > 0
    ? Math.min(requested, outerLimit)
    : outerLimit;
}

function hasSection(body: string, heading: string): boolean {
  return new RegExp(`^## ${heading}\\s*$`, "im").test(body);
}

function verificationSection(body: string): string {
  const match = /^## Verification\s*$/im.exec(body);
  if (!match || match.index === undefined) return "";
  const start = match.index + match[0].length;
  const remainder = body.slice(start);
  const nextHeading = /^## |^---\s*$/im.exec(remainder);
  return remainder.slice(0, nextHeading?.index ?? remainder.length);
}

function selfReviewPassed(
  reviews: SelfReviewGateRecord[],
  reviewer: SelfReviewReviewer,
  diffHash: string,
): boolean {
  const records = reviews.filter((review) => review.reviewer === reviewer);
  return (
    records.length > 0 &&
    records.every((review) => review.verdict === "pass" && review.diffHash === diffHash)
  );
}

function check(
  checks: PublishGateCheck[],
  id: PublishGateCheckId,
  passed: boolean,
  message: string,
): void {
  checks.push({ id, passed, message });
}

export function evaluatePublishGate(input: PublishGateInput): PublishGateResult {
  const checks: PublishGateCheck[] = [];
  const currentDiffHash = input.diff?.diffHash ?? "";
  const changedFiles = input.diff?.changedFiles ?? [];
  const maxChangedLines = tighterLimit(input.limits?.maxChangedLines, DEFAULT_MAX_CHANGED_LINES);
  const maxChangedFiles = tighterLimit(input.limits?.maxChangedFiles, DEFAULT_MAX_CHANGED_FILES);

  const policyAllowed =
    input.policyVerdict === "allows" ||
    input.policyVerdict === "allows_with_disclosure" ||
    ((input.policyVerdict === "human_supervised_only" || input.policyVerdict === "unclear") &&
      input.humanApprovedPublish === true);
  check(
    checks,
    "policy",
    policyAllowed,
    input.policyVerdict === "bans"
      ? "Repository policy bans AI-assisted contributions."
      : policyAllowed
        ? "Repository policy and required human approval permit publication."
        : "Human approval is required for human-supervised or unclear repository policy.",
  );

  const issueAvailable = input.issueAvailability === "available";
  check(
    checks,
    "issue_availability",
    issueAvailable,
    issueAvailable
      ? "The live GitHub issue is available for an external contribution."
      : `External publication is blocked because issue availability is ${input.issueAvailability}; local benchmark evidence may still be exported.`,
  );

  const diffSizeAllowed =
    (input.diff?.totalChangedLines ?? Number.POSITIVE_INFINITY) <= maxChangedLines &&
    changedFiles.length <= maxChangedFiles;
  check(
    checks,
    "diff_size",
    diffSizeAllowed,
    `Diff is ${input.diff?.totalChangedLines ?? "unknown"} lines across ${changedFiles.length} files; limits are ${maxChangedLines} lines and ${maxChangedFiles} files.`,
  );

  if (input.deslopReport) {
    const errors = input.deslopReport.findings.filter((item) => item.severity === "error");
    const deslopClean = input.deslopReport.passed;
    check(
      checks,
      "deslop_clean",
      deslopClean,
      deslopClean
        ? `Deslop gate passed with ${input.deslopReport.warningCount} warning(s); added comment/code ratio ${input.deslopReport.commentRatio.toFixed(2)}.`
        : `Deslop gate found ${input.deslopReport.errorCount} error(s): ${errors
            .map(
              (item) =>
                `${item.filePath}:${item.line} ${item.rule}: ${item.message}`,
            )
            .join(" | ")}`,
    );
  }

  const forbiddenFiles = changedFiles.filter((filePath) => {
    const normalized = normalizePath(filePath);
    return (
      normalized.startsWith(".github/workflows/") || normalized.startsWith(".github/actions/")
    );
  });
  check(
    checks,
    "forbidden_paths",
    forbiddenFiles.length === 0,
    forbiddenFiles.length === 0
      ? "No CI workflow or custom action paths were changed."
      : `Forbidden CI paths changed: ${forbiddenFiles.join(", ")}`,
  );

  const redObserved = Boolean(input.redEvidence && isRedVerified(input.redEvidence));
  const greenObserved = Boolean(input.greenEvidence && isGreenVerified(input.greenEvidence));
  const greenBound = Boolean(
    currentDiffHash && input.greenEvidence?.diffHash === currentDiffHash,
  );
  const observedInOrder = Boolean(
    input.redEvidence?.observedAt &&
      input.greenEvidence?.observedAt &&
      Date.parse(input.redEvidence.observedAt) <= Date.parse(input.greenEvidence.observedAt),
  ) || !input.redEvidence?.observedAt || !input.greenEvidence?.observedAt;
  check(
    checks,
    "verification",
    redObserved && greenObserved && greenBound && observedInOrder,
    `RED observed: ${redObserved}; GREEN observed: ${greenObserved}; GREEN bound to current diff: ${greenBound}; observed in order: ${observedInOrder}.`,
  );

  const reviews = input.selfReviews ?? [];
  const correctnessPassed = selfReviewPassed(reviews, "correctness", currentDiffHash);
  const securityPassed = selfReviewPassed(reviews, "security", currentDiffHash);
  check(
    checks,
    "self_review",
    Boolean(currentDiffHash) && correctnessPassed && securityPassed,
    `Correctness review bound and passing: ${correctnessPassed}; security review bound and passing: ${securityPassed}.`,
  );

  const conventionalTitle =
    /^(?:feat|fix|docs|style|refactor|perf|test|build|ci|chore|revert)(?:\([a-z0-9][a-z0-9._/-]*\))?!?: \S[^\r\n]*$/i.test(
      input.title,
    );
  check(
    checks,
    "title",
    conventionalTitle,
    conventionalTitle
      ? "PR title uses Conventional Commits."
      : "PR title must use Conventional Commits, for example fix(scope): description.",
  );

  const body = input.body ?? "";
  const header = buildAiDisclosureHeader(input.runId);
  const footer = buildAiDisclosureFooter(input.runId);
  const disclosureValid = body.startsWith(header) && body.trimEnd().endsWith(footer);
  check(
    checks,
    "disclosure",
    disclosureValid,
    disclosureValid
      ? "Server-generated AI disclosure header and footer are intact."
      : "Server-generated AI disclosure header and footer must be present and unmodified.",
  );

  const requiredHeadings = ["Why", "Scope", "Blast Radius", "Verification"];
  const missingHeadings = requiredHeadings.filter((heading) => !hasSection(body, heading));
  check(
    checks,
    "required_sections",
    missingHeadings.length === 0,
    missingHeadings.length === 0
      ? "Required PR sections are present."
      : `Missing required PR sections: ${missingHeadings.join(", ")}. Generic Summary/Test plan boilerplate is insufficient.`,
  );

  const verification = verificationSection(body);
  const expectedMetadata = [
    `- Corpus hash: \`${input.corpusHash}\``,
    `- Savant prompt tokens: ${input.savantPromptTokens}`,
    `- Diff hash: \`${currentDiffHash}\``,
    input.redEvidence ? redVerificationLine(input.redEvidence) : "",
    input.greenEvidence ? greenVerificationLine(input.greenEvidence) : "",
  ].filter(Boolean);
  const metadataValid = Boolean(
    input.corpusHash &&
      Number.isInteger(input.savantPromptTokens) &&
      input.savantPromptTokens >= 0 &&
      expectedMetadata.every((line) => verification.includes(line)),
  );
  check(
    checks,
    "verification_metadata",
    metadataValid,
    metadataValid
      ? "Verification records corpus, token, diff, command, and exit-code evidence."
      : "Verification must contain the corpus hash, Savant prompt tokens, current diff hash, and exact RED/GREEN commands with exit codes.",
  );

  const rawHtml = /<!--|<![A-Za-z\[]|<\/?[A-Za-z][^>]*>/.test(body);
  check(
    checks,
    "body_safety",
    !rawHtml,
    rawHtml
      ? "Raw HTML tags and HTML comments are forbidden because they can hide disclosure."
      : "PR body contains no raw HTML or hidden comment constructs.",
  );

  const requiredAttributions = input.requiredAttributions ?? [];
  const attributionValid = requiredAttributions.every(
    (kind) =>
      input.attribution?.kind === kind &&
      Boolean(input.attribution.value.trim()) &&
      !/[\r\n]/.test(input.attribution.value) &&
      body.includes(`${kind}: ${input.attribution.value}`),
  );
  check(
    checks,
    "attribution",
    attributionValid,
    attributionValid
      ? "Required repository attribution trailers are present."
      : "Required Assisted-by or Co-authored-by attribution is missing or malformed.",
  );

  const signedOff = /^Signed-off-by:/im.test(body);
  check(
    checks,
    "legal_certification",
    !signedOff,
    signedOff
      ? "DCO Signed-off-by trailers must be supplied personally by the human contributor, not automation."
      : "No automated CLA or DCO signature is present; human certification remains explicit.",
  );

  const allowed = checks.every((item) => item.passed);
  return {
    allowed,
    passed: allowed,
    currentDiffHash,
    checks,
    refusals: checks.filter((item) => !item.passed).map((item) => `${item.id}: ${item.message}`),
  };
}

export async function exportPrBundle(input: ExportPrBundleInput): Promise<{
  outputDir: string;
  prBodyPath: string;
  patchPath: string;
  gateReportPath: string;
}> {
  const outputDir = resolve(input.outputDir);
  await mkdir(outputDir, { recursive: true });
  const prBodyPath = join(outputDir, "PR_BODY.md");
  const patchPath = join(outputDir, "patch.diff");
  const gateReportPath = join(outputDir, "gate-report.json");
  const report = {
    title: input.title,
    gateResult: input.gateResult,
    manifestSummary: input.manifestSummary,
  };
  await Promise.all([
    writeFile(prBodyPath, input.body, "utf8"),
    writeFile(patchPath, input.diff, "utf8"),
    writeFile(gateReportPath, `${JSON.stringify(report, null, 2)}\n`, "utf8"),
  ]);
  return { outputDir, prBodyPath, patchPath, gateReportPath };
}

export async function publishDraftPrIfApproved(
  input: PublishDraftPrInput,
): Promise<PublishDraftPrResult> {
  const gateResult = evaluatePublishGate(input.gateInput);
  if (!gateResult.allowed || input.confirmExternalPublish !== true) {
    return { published: false, gateResult };
  }

  const args = [
    "pr",
    "create",
    "--draft",
    "--title",
    input.gateInput.title,
    "--body",
    input.gateInput.body,
  ];
  if (input.repo) args.push("--repo", input.repo);
  if (input.base) args.push("--base", input.base);
  if (input.head) args.push("--head", input.head);
  const { stdout } = await execFileAsync("gh", args, {
    cwd: resolve(input.cwd),
    encoding: "utf8",
    windowsHide: true,
    maxBuffer: 4 * 1024 * 1024,
  });
  return { published: true, gateResult, url: stdout.trim() };
}
