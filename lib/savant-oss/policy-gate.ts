import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { promisify } from "node:util";
import type { PolicyAssessment, PolicyDocument } from "./types";
import { toPosixPath } from "./corpus-packer";

const execFileAsync = promisify(execFile);
const CLAIM_PATTERN =
  /(?:add a comment|comment on (?:the |this )?issue|claim (?:the |this )?issue|request (?:assignment|permission)|ask (?:for )?permission|indicate that you (?:are going|intend) to work|before (?:starting|working).{0,60}(?:comment|permission|assign))/i;

function normalizedText(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

function evidenceMatching(text: string, pattern: RegExp): string[] {
  const evidence: string[] = [];
  for (const paragraph of text.split(/\r?\n\s*\r?\n/)) {
    const normalized = normalizedText(paragraph);
    if (!normalized || !pattern.test(normalized)) continue;
    const sentences = normalized.match(/[^.!?]+(?:[.!?]+|$)/g) ?? [normalized];
    for (const sentence of sentences) {
      const trimmed = sentence.trim();
      if (trimmed && pattern.test(trimmed)) evidence.push(trimmed);
    }
    if (evidence.length === 0) evidence.push(normalized);
  }
  return evidence;
}

function unique(values: string[]): string[] {
  return [...new Set(values)];
}

function rstToMarkdownHeadings(text: string): string[] {
  const lines = text.split(/\r?\n/);
  const result: string[] = [];
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]!;
    const next = lines[index + 1];
    if (line.trim() && next && /^\s*(?:=+|-+|~+|\^+)\s*$/.test(next)) {
      result.push(`## ${line.trim()}`);
      index += 1;
    } else result.push(line);
  }
  return result;
}

function contributorSections(document: PolicyDocument): string[] {
  const lines = rstToMarkdownHeadings(document.text);
  const sections: Array<{ heading: string; lines: string[] }> = [
    { heading: "", lines: [] },
  ];
  for (const line of lines) {
    const heading = /^\s*#{1,6}\s+(.+?)\s*#*\s*$/.exec(line);
    if (heading) sections.push({ heading: heading[1]!, lines: [line] });
    else sections[sections.length - 1]!.lines.push(line);
  }
  return sections
    .filter(
      (section) =>
        !/(?:release|backport|maintainer|merge\/squash|changelog)/i.test(section.heading),
    )
    .map((section) => section.lines.join("\n"));
}

function isPolicyPath(path: string): boolean {
  const lower = path.toLowerCase();
  const base = lower.split("/").pop()!;
  return (
    /^contributing\.[^/]+$/.test(base) ||
    base === "agents.md" ||
    base === "claude.md" ||
    /^ai[_-]policy/.test(base) ||
    lower === "readme.md" ||
    /^\.github\/pull_request_template(?:\.|\/|$)/.test(lower)
  );
}

export function classifyPolicyDocuments(documents: PolicyDocument[]): PolicyAssessment {
  const sorted = [...documents].sort((a, b) => a.path.localeCompare(b.path));
  const combined = sorted.map((document) => document.text).join("\n\n");
  const explicitBanPattern =
    /(?:(?:ai|llm)[ -]generated.{0,100}(?:banned|prohibited|not accepted|not allowed)|(?:ai|llm) (?:contributions|pull requests|code) (?:are|is) (?:banned|prohibited|not accepted|not allowed)|(?:do not|don't|must not) (?:submit|use|accept).{0,80}\b(?:ai|llm)\b)/i;
  const humanSupervisionPattern =
    /(?:purely agentic contributions are not accepted|unattended (?:agent output|automation)|meaningful human review|human (?:review|oversight).{0,80}(?:required|must)|must understand the changes)/i;
  const aiAllowancePattern =
    /(?:welcome|allow|encourage|permit).{0,100}\b(?:ai|llm)\b|\b(?:ai|llm)\b.{0,100}(?:welcome|allowed|encouraged|permitted)/i;
  const disclosurePattern =
    /(?:co-authored-by|assisted-by|disclose|disclosure|credit (?:the )?(?:ai|tools)|attribution)/i;

  const banEvidence = evidenceMatching(combined, explicitBanPattern);
  const humanEvidence = evidenceMatching(combined, humanSupervisionPattern);
  const allowanceEvidence = evidenceMatching(combined, aiAllowancePattern);
  const disclosureEvidence = evidenceMatching(combined, disclosurePattern);
  const claimEvidence = sorted.flatMap((document) =>
    contributorSections(document).flatMap((section) =>
      evidenceMatching(section, CLAIM_PATTERN),
    ),
  );

  let verdict: PolicyAssessment["verdict"] = "unclear";
  if (banEvidence.length > 0) verdict = "bans";
  else if (humanEvidence.length > 0) verdict = "human_supervised_only";
  else if (allowanceEvidence.length > 0 && disclosureEvidence.length > 0) {
    verdict = "allows_with_disclosure";
  } else if (allowanceEvidence.length > 0) verdict = "allows";

  const requiredAttributions: string[] = [];
  if (/assisted-by/i.test(combined)) requiredAttributions.push("Assisted-by");
  if (/co-authored-by/i.test(combined)) requiredAttributions.push("Co-authored-by");
  if (/developer'?s certificate of origin|\bDCO\b/i.test(combined)) {
    requiredAttributions.push("DCO");
  }
  if (/EasyCLA|GraphQL Specification Membership/i.test(combined)) {
    requiredAttributions.push("EasyCLA");
  }

  return {
    verdict,
    claimRequired: claimEvidence.length > 0,
    requiresHumanReview: verdict === "human_supervised_only",
    requiredAttributions,
    evidence: unique([
      ...banEvidence,
      ...humanEvidence,
      ...allowanceEvidence,
      ...disclosureEvidence,
      ...claimEvidence,
    ]),
    inspectedFiles: sorted.map((document) => toPosixPath(document.path)),
  };
}

export async function checkPolicyGate(repoPath: string): Promise<PolicyAssessment> {
  const resolved = resolve(repoPath);
  const { stdout } = await execFileAsync("git", ["-C", resolved, "ls-files", "-z"], {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    windowsHide: true,
  });
  const paths = stdout
    .split("\0")
    .filter(Boolean)
    .map(toPosixPath)
    .filter(isPolicyPath)
    .sort();
  const documents: PolicyDocument[] = [];
  for (const path of paths) {
    documents.push({
      path,
      text: await readFile(resolve(resolved, ...path.split("/")), "utf8"),
    });
  }
  return classifyPolicyDocuments(documents);
}
