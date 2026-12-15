import type { NextRequest } from "next/server";
import { extractMediaClip } from "@/lib/file-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface ActionRequestBody {
  action?: string;
  payload?: Record<string, unknown>;
}

const recentActions: Array<{ id: string; action: string; timestamp: string; payload: unknown }> = [];

export async function GET() {
  return Response.json({ actions: recentActions.slice(-20) });
}

export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as ActionRequestBody;
  const action = body.action;
  const payload = body.payload ?? {};

  if (!action) {
    return Response.json({ ok: false, error: "Missing action name." }, { status: 400 });
  }

  if (action === "extract-clip") {
    const src = String(payload.src ?? "");
    const startSec = Number(payload.startSec ?? 0);
    const endSec = Number(payload.endSec ?? startSec + 3);
    const kind = payload.kind === "audio" ? "audio" : "video";
    const result = await extractMediaClip({ src, startSec, endSec, kind });
    return Response.json(result, { status: result.ok ? 200 : 422 });
  }

  const record = {
    id: crypto.randomUUID(),
    action,
    timestamp: new Date().toISOString(),
    payload,
  };
  recentActions.push(record);
  if (recentActions.length > 100) recentActions.shift();

  return Response.json({
    ok: true,
    record,
    message: `Recorded ${action}`,
  });
}
