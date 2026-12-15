import type { NextRequest } from "next/server";
import { buildDemoTurn } from "@/lib/demo-programs";
import { hasDroidCredentials, runLiveDroidTurn } from "@/lib/droid-runtime";
import { getDefaultWorkspaceCwd } from "@/lib/workspace-path";
import type { UploadedFileMetadata } from "@/lib/file-store";
import type { Modality } from "@/lib/modality-router";
import {
  chunkOpenUIOutput,
  createOpenUIStatus,
  isRenderableOpenUI,
} from "@/lib/openui-output";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface ChatRequestBody {
  threadId?: string;
  prompt?: string;
  demoMode?: boolean;
  cwd?: string;
  modelId?: string;
  autonomy?: "low" | "medium" | "high";
  attachment?: UploadedFileMetadata;
  explicitModality?: Modality | "spec";
  uiSnapshotSummary?: string;
}

const encoder = new TextEncoder();

function sseEvent(payload: Record<string, unknown> | "[DONE]"): Uint8Array {
  if (payload === "[DONE]") return encoder.encode("data: [DONE]\n\n");
  return encoder.encode(`data: ${JSON.stringify(payload)}\n\n`);
}

function pause(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as ChatRequestBody;
  const prompt = (body.prompt ?? "").trim();
  if (!prompt && !body.attachment && !body.explicitModality) {
    return Response.json({ error: "Prompt or file attachment is required." }, { status: 400 });
  }

  const threadId = body.threadId?.trim() || crypto.randomUUID();
  const useDemo = body.demoMode === true || !hasDroidCredentials();

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let closed = false;
      const send = (payload: Record<string, unknown> | "[DONE]") => {
        if (closed) return;
        try {
          controller.enqueue(sseEvent(payload));
        } catch {
          closed = true;
        }
      };

      void (async () => {
        try {
          let finalProgram = "";
          let retried = false;
          let modeUsed: "demo" | "live" = useDemo ? "demo" : "live";

          if (useDemo) {
            const demo = buildDemoTurn(
              prompt || `Inspect ${body.attachment?.name ?? "workspace"}`,
              body.attachment,
              body.explicitModality,
            );
            send({ type: "status", message: "Interactive Demo Mode · Streaming validated OpenUI Lang" });

            for (const step of demo.toolSteps) {
              if (closed) return;
              send({ type: "tool_call", name: step.name, detail: step.detail });
              await pause(60);
              send({ type: "tool_result", name: step.name, ok: true, detail: step.detail });
            }

            if (!isRenderableOpenUI(demo.openuiProgram)) {
              finalProgram = createOpenUIStatus(
                "Demo schema mismatch",
                "Generated demo OpenUI program did not pass schema validation.",
                "warning",
              );
            } else {
              finalProgram = demo.openuiProgram;
            }
          } else {
            try {
              const liveResult = await runLiveDroidTurn({
                threadId,
                prompt: prompt || `Analyze attached file ${body.attachment?.name ?? ""}`,
                cwd: body.cwd || getDefaultWorkspaceCwd(),
                modelId: body.modelId,
                autonomy: body.autonomy,
                attachment: body.attachment,
                uiSnapshotSummary: body.uiSnapshotSummary,
                signal: request.signal,
                onToolCall: (name) => send({ type: "tool_call", name }),
                onToolResult: (name, isError) => send({ type: "tool_result", name, ok: !isError }),
                onStatus: (message) => send({ type: "status", message }),
              });
              finalProgram = liveResult.openuiProgram;
              retried = liveResult.retried;
            } catch (err) {
              const errMsg = err instanceof Error ? err.message : String(err);
              modeUsed = "live";
              finalProgram = createOpenUIStatus(
                "Live Droid SDK error",
                `${errMsg}. Toggle Interactive Demo Mode in the left rail to explore all studios without a local Droid daemon.`,
                "danger",
              );
            }
          }

          const chunks = chunkOpenUIOutput(finalProgram);
          for (const chunk of chunks) {
            if (closed) return;
            send({ type: "openui_delta", delta: chunk });
            await pause(12);
          }

          send({
            type: "openui_done",
            threadId,
            mode: modeUsed,
            retried,
            program: finalProgram,
          });
          send("[DONE]");
        } finally {
          if (!closed) {
            closed = true;
            try {
              controller.close();
            } catch {
              // ignore
            }
          }
        }
      })();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "x-thread-id": threadId,
    },
  });
}
