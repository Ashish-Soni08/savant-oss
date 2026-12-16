import { clientRun, issueTelemetry, jsonError, manifestTelemetry, outputRoot, resolveRepoPath } from "@/lib/savant-oss/http";
import { RunStore } from "@/lib/savant-oss/run-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  context: { params: Promise<{ runId: string }> },
): Promise<Response> {
  try {
    const { runId } = await context.params;
    const repoPath = resolveRepoPath(new URL(request.url).searchParams.get("repoPath") ?? undefined);
    const replay = await new RunStore(outputRoot(repoPath)).replayRun(runId);
    return Response.json(
      { ...replay, isReplay: true, manifest: manifestTelemetry(replay.run.manifest), issue: issueTelemetry(replay.run.issue), run: clientRun(replay.run) },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return jsonError(error, 404);
  }
}
