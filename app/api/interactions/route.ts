import type { NextRequest } from "next/server";
import {
  getDroidInteractionBroker,
  requestDroidQuestion,
  requestDroidSpecApproval,
  respondToDroidInteraction,
  waitForDroidInteractionChange,
} from "@/lib/droid-interactions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface InteractionsPostBody {
  action?: "simulate";
  kind?: "question" | "spec_approval";
  threadId?: string;
  interactionId?: string;
  response?: unknown;
}

function noStoreJson(body: unknown, init?: ResponseInit): Response {
  const headers = new Headers(init?.headers);
  headers.set("Cache-Control", "no-store");
  return Response.json(body, { ...init, headers });
}

export async function GET(request: NextRequest) {
  const threadId = request.nextUrl.searchParams.get("threadId")?.trim();
  if (!threadId) {
    return noStoreJson({ error: "threadId is required." }, { status: 400 });
  }
  const afterId = request.nextUrl.searchParams.get("after")?.trim() || undefined;
  const interaction = await waitForDroidInteractionChange(threadId, afterId, request.signal);
  return noStoreJson({ interaction: interaction ?? null });
}

export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => ({}))) as InteractionsPostBody;
  const threadId = body.threadId?.trim();
  if (!threadId) {
    return noStoreJson({ error: "threadId is required." }, { status: 400 });
  }

  // Interactive Demo Mode simulation: registers a real pending interaction on the server broker
  // so judges and E2E tests exercise the exact same long-poll + modal + resolution flow.
  if (body.action === "simulate") {
    if (body.kind === "spec_approval") {
      void requestDroidSpecApproval(threadId, {
        title: "RFC-2026-14 · Edge Checkout Idempotency Rollout Plan",
        simulated: true,
        planContent: [
          "1. Patch src/payments/webhook-verify.ts to compare HMAC digests with crypto.timingSafeEqual().",
          "2. Replace fixed 100ms fraud-client retries with circuit breaker + jittered exponential backoff.",
          "3. Scope Redis idempotency keys by tenantRegion with 24h TTL (idem:<region>:<intentId>).",
          "4. Shadow-replay 10% eu-west-1 traffic for 24h, then advance canary 5% -> 25% -> 100%.",
          "5. Verification: run Vitest suite, chaos load test (p99 < 180ms), and AppSec sign-off.",
        ].join("\n"),
      });
    } else {
      void requestDroidQuestion(threadId, {
        title: "Clarify checkout hardening rollout constraints",
        simulated: true,
        questions: [
          {
            index: 0,
            header: "Rollout",
            question: "Which rollout strategy should Droid configure for the regional Redis idempotency cache?",
            multiSelect: false,
            options: [
              {
                label: "Regional Canary + Shadow Replay (Recommended)",
                description: "10% shadow traffic in eu-west-1 for 24h before 5% → 25% → 100% cutover.",
              },
              {
                label: "Dual-Write Synchronous Cutover",
                description: "Faster global cutover; adds ~18ms p95 write overhead during migration.",
              },
              {
                label: "Direct Feature-Flag Flip",
                description: "Minimal infra overhead; highest rollback reliance if TTL eviction spikes.",
              },
            ],
          },
          {
            index: 1,
            header: "Checks",
            question: "Which verification gates should block automatic promotion?",
            multiSelect: true,
            options: [
              {
                label: "p99 latency < 180ms at 3x peak load",
                description: "Enforces regional SLO compliance before advancing past 25%.",
              },
              {
                label: "Constant-time HMAC webhook test suite",
                description: "Verifies timingSafeEqual rejects mutated and truncated signatures.",
              },
              {
                label: "EU tenant jurisdiction key isolation",
                description: "Confirms eu-west-1 records never replicate to us-east-1.",
              },
            ],
          },
        ],
      });
    }

    const current = getDroidInteractionBroker().current(threadId);
    return noStoreJson({ ok: true, interaction: current ?? null });
  }

  const interactionId = body.interactionId?.trim();
  if (!interactionId || body.response === undefined) {
    return noStoreJson(
      { error: "threadId, interactionId, and response are required." },
      { status: 400 },
    );
  }

  try {
    const result = respondToDroidInteraction(threadId, interactionId, body.response);
    if (!result.accepted) {
      return noStoreJson(
        { error: "That Droid interaction is no longer pending." },
        { status: 409 },
      );
    }
    return noStoreJson({ ok: true, response: result.sanitized });
  } catch (err) {
    return noStoreJson(
      { error: err instanceof Error ? err.message : "Invalid interaction response." },
      { status: 400 },
    );
  }
}
