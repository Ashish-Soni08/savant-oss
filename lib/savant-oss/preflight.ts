import { join } from "node:path";
import { appendLedgerRow } from "./ledger";
import { packCorpus } from "./corpus-packer";
import { fetchIssuePreflight } from "./github-issue";
import { checkPolicyGate } from "./policy-gate";
import { outputRoot } from "./http";

export async function runRepositoryPreflight(input: {
  repoPath: string;
  issueRef: string;
  extraDocs?: string[];
}) {
  const root = outputRoot(input.repoPath);
  const [packed, policy, issue] = await Promise.all([
    packCorpus({ repoPath: input.repoPath, extraFiles: input.extraDocs, outputRoot: root }),
    checkPolicyGate(input.repoPath),
    fetchIssuePreflight(input.issueRef),
  ]);
  await Promise.all([
    appendLedgerRow(joinLedger(root), {
      runId: "preflight",
      phase: "policy",
      subject: issue.url,
      decision: policy.verdict,
      why: "Repository AI contribution policy",
      evidence: policy.evidence.join(" | "),
      result: policy.requiresHumanReview ? "human_review_required" : "evaluated",
    }),
    appendLedgerRow(joinLedger(root), {
      runId: "preflight",
      phase: "issue_preflight",
      subject: issue.url,
      decision: issue.availability,
      why: "Live GitHub issue availability",
      evidence: issue.evidence.join(" | "),
      result: issue.state,
    }),
  ]);
  return { packed, policy, issue };
}

function joinLedger(root: string): string {
  return join(root, "ledger.tsv");
}
