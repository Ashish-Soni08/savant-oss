import { ExecutionEngine, type ExecutionEvent } from "@/lib/savant-oss/execution-engine";
import type { ExecutionApprovalPolicy, SelfReviewGateRecord } from "@/lib/savant-oss/execution-types";
import { jsonError, resolveRepoPath, sseResponse } from "@/lib/savant-oss/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type ExecutionAction =
  | "red_test"
  | "minimal_fix"
  | "self_review_and_gate"
  | "direct_command"
  | "before_after"
  | "export_bundle"
  | "publish_draft_pr";

interface ExecutionRequest {
  repoPath?: string;
  runId?: string;
  action?: ExecutionAction;
  testCommand?: string | string[];
  approvalPolicy?: ExecutionApprovalPolicy;
  modelId?: string;
  reviews?: SelfReviewGateRecord[];
  title?: string;
  expect?: "red" | "green" | "observe";
  baseRef?: string;
  args?: string[];
  timeoutMs?: number;
  confirmExternalPublish?: boolean;
  benchmarkOnly?: boolean;
  repo?: string;
  base?: string;
  head?: string;
}

const ACTIONS = new Set<ExecutionAction>([
  "red_test",
  "minimal_fix",
  "self_review_and_gate",
  "direct_command",
  "before_after",
  "export_bundle",
  "publish_draft_pr",
]);

export async function POST(request: Request): Promise<Response> {
  let body: ExecutionRequest;
  try {
    body = await request.json() as ExecutionRequest;
    if (!body.runId || !body.action || !ACTIONS.has(body.action)) {
      throw new Error("A persisted runId and valid execution action are required.");
    }
    if (!body.testCommand || (Array.isArray(body.testCommand) && body.testCommand.length === 0)) {
      throw new Error("A targeted test command is required.");
    }
    if (!body.approvalPolicy || typeof body.approvalPolicy !== "object") {
      throw new Error("An explicit approvalPolicy is required.");
    }
    if (body.action === "self_review_and_gate" && (!Array.isArray(body.reviews) || body.reviews.length < 2)) {
      throw new Error("Correctness and security review verdicts are required.");
    }
  } catch (error) {
    return jsonError(error);
  }

  const engine = new ExecutionEngine(resolveRepoPath(body.repoPath));
  return sseResponse(request, async (send, signal) => {
    const common = {
      runId: body.runId!,
      testCommand: body.testCommand!,
      benchmarkOnly: body.benchmarkOnly,
      approvalPolicy: body.approvalPolicy!,
      modelId: body.modelId,
      signal,
      onEvent: (event: ExecutionEvent) => send(event.type, event),
    };
    let execution;
    switch (body.action) {
      case "red_test":
        execution = await engine.runRedTest(common);
        break;
      case "minimal_fix":
        execution = await engine.runMinimalFix(common);
        break;
      case "self_review_and_gate":
        execution = await engine.runSelfReviewAndGate({
          ...common,
          reviews: body.reviews!,
          title: body.title,
        });
        break;
      case "direct_command":
        execution = await engine.runDirectCommand({ ...common, expect: body.expect });
        break;
      case "before_after":
        execution = await engine.runBeforeAfter({
          ...common,
          baseRef: body.baseRef,
          args: body.args,
          timeoutMs: body.timeoutMs,
        });
        break;
      case "export_bundle":
        execution = await engine.exportBundle(common);
        break;
      case "publish_draft_pr":
        execution = await engine.publishDraftPr({
          ...common,
          confirmExternalPublish: body.confirmExternalPublish,
          repo: body.repo,
          base: body.base,
          head: body.head,
        });
        break;
    }
    send("complete", { action: body.action, execution });
  });
}
