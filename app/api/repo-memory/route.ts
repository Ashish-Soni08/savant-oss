import { jsonError, resolveRepoPath } from "@/lib/savant-oss/http";
import { readRepoMemory } from "@/lib/savant-oss/repo-memory";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  try {
    const url = new URL(request.url);
    const repoPath = resolveRepoPath(url.searchParams.get("repoPath") ?? undefined);
    const memory = await readRepoMemory(repoPath);
    return Response.json(memory, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return jsonError(error);
  }
}
