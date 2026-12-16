import { issueTelemetry, jsonError, manifestTelemetry, resolveRepoPath } from "@/lib/savant-oss/http";
import { runRepositoryPreflight } from "@/lib/savant-oss/preflight";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface PackRequest {
  repoPath?: string;
  issueRef?: string;
  extraDocs?: string[];
}

export async function POST(request: Request): Promise<Response> {
  try {
    const body = await request.json() as PackRequest;
    if (!body.issueRef?.trim()) throw new Error("A GitHub issue URL or owner/repo#number is required.");
    if (body.extraDocs && (!Array.isArray(body.extraDocs) || body.extraDocs.some((item) => typeof item !== "string"))) {
      throw new Error("extraDocs must be an array of repository-relative paths.");
    }
    const repoPath = resolveRepoPath(body.repoPath);
    const { packed, policy, issue } = await runRepositoryPreflight({
      repoPath,
      issueRef: body.issueRef,
      extraDocs: body.extraDocs,
    });
    return Response.json(
      {
        manifest: manifestTelemetry(packed.manifest),
        policy,
        issue: issueTelemetry(issue),
        corpusPath: packed.corpusPath,
        manifestPath: packed.manifestPath,
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return jsonError(error);
  }
}
