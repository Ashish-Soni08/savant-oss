import { join } from "node:path";
import { jsonError, outputRoot, readLedgerRows, resolveRepoPath } from "@/lib/savant-oss/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  try {
    const url = new URL(request.url);
    const repoPath = resolveRepoPath(url.searchParams.get("repoPath") ?? undefined);
    const requested = Number(url.searchParams.get("limit") ?? 100);
    const limit = Number.isInteger(requested) ? Math.min(Math.max(requested, 1), 500) : 100;
    const rows = await readLedgerRows(join(outputRoot(repoPath), "ledger.tsv"), limit);
    return Response.json({ rows }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return jsonError(error);
  }
}
