"use client";

import { useCallback, useEffect, useState } from "react";
import type {
  DroidInteraction,
  DroidInteractionResponse,
} from "@/lib/droid-interactions";

const POLL_RETRY_MS = 1_000;

interface InteractionPollPayload {
  interaction?: DroidInteraction | null;
}

export function useDroidInteraction(
  threadId: string | undefined,
  onResolved?: (summary: string) => void,
) {
  const [interaction, setInteraction] = useState<DroidInteraction | undefined>();
  const [error, setError] = useState<string | undefined>();
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!threadId) return;

    let disposed = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let controller: AbortController | undefined;
    let observedId: string | undefined;

    const poll = async () => {
      controller = new AbortController();
      let retryDelay = 0;
      try {
        const query = new URLSearchParams({ threadId });
        if (observedId) query.set("after", observedId);
        const res = await fetch(`/api/interactions?${query}`, {
          cache: "no-store",
          signal: controller.signal,
        });
        if (!res.ok) throw new Error(`Interaction poll failed (${res.status}).`);
        const data = (await res.json()) as InteractionPollPayload;
        if (!disposed) {
          const next = data.interaction ?? undefined;
          observedId = next?.id;
          setInteraction(next);
          setError(undefined);
        }
      } catch (err) {
        if (!disposed && !(err instanceof DOMException && err.name === "AbortError")) {
          setError(err instanceof Error ? err.message : "Could not load interaction.");
          retryDelay = POLL_RETRY_MS;
        }
      } finally {
        if (!disposed) timer = setTimeout(poll, retryDelay);
      }
    };

    void poll();
    return () => {
      disposed = true;
      controller?.abort();
      if (timer) clearTimeout(timer);
    };
  }, [threadId]);

  const respond = useCallback(
    async (responseValue: DroidInteractionResponse) => {
      if (!threadId || !interaction) return;
      setSubmitting(true);
      setError(undefined);
      try {
        const res = await fetch("/api/interactions", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            threadId,
            interactionId: interaction.id,
            response: responseValue,
          }),
        });
        const payload = (await res.json().catch(() => ({}))) as {
          error?: string;
          response?: DroidInteractionResponse;
        };
        if (!res.ok) {
          throw new Error(payload.error ?? `Interaction response failed (${res.status}).`);
        }

        const summary =
          interaction.kind === "question"
            ? responseValue.outcome === "accepted"
              ? `Mid-turn Q&A resolved (${Object.keys(responseValue.answers).length} question${Object.keys(responseValue.answers).length === 1 ? "" : "s"} answered)`
              : "Mid-turn Q&A dismissed"
            : responseValue.outcome === "approved"
              ? `Approved spec plan: ${interaction.title}`
              : responseValue.outcome === "changes_requested"
                ? `Requested spec changes: ${responseValue.feedback}`
                : "Spec approval cancelled";

        setInteraction(undefined);
        onResolved?.(summary);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Could not submit interaction response.");
      } finally {
        setSubmitting(false);
      }
    },
    [interaction, threadId, onResolved],
  );

  const simulate = useCallback(
    async (kind: "question" | "spec_approval") => {
      if (!threadId) return;
      setError(undefined);
      try {
        const res = await fetch("/api/interactions", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "simulate", threadId, kind }),
        });
        const payload = (await res.json().catch(() => ({}))) as {
          interaction?: DroidInteraction | null;
          error?: string;
        };
        if (!res.ok) {
          throw new Error(payload.error ?? "Failed to launch simulated interaction.");
        }
        if (payload.interaction) {
          setInteraction(payload.interaction);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to trigger interaction.");
      }
    },
    [threadId],
  );

  return {
    error: threadId ? error : undefined,
    interaction: threadId && interaction?.threadId === threadId ? interaction : undefined,
    respond,
    simulate,
    submitting,
  };
}
