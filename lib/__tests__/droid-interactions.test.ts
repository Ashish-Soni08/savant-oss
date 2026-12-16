import { describe, expect, it } from "vitest";
import { DroidInteractionBroker } from "@/lib/droid-interactions";

describe("DroidInteractionBroker", () => {
  it("registers, long-polls, sanitizes, and resolves a question interaction", async () => {
    const broker = new DroidInteractionBroker(5_000);
    const threadId = "thread-q-1";

    const waiter = broker.waitForChange(threadId, undefined, { timeoutMs: 2_000 });

    const answerPromise = broker.requestQuestion(threadId, {
      title: "Architecture check",
      questions: [
        {
          index: 0,
          header: "Strategy",
          question: "Which caching layer should we use?",
          multiSelect: false,
          options: [
            { label: "Redis", description: "Shared cluster cache" },
            { label: "In-memory", description: "Local LRU" },
          ],
        },
        {
          index: 1,
          header: "Targets",
          question: "Which environments need rollout?",
          multiSelect: true,
          options: [
            { label: "Staging" },
            { label: "Production" },
          ],
        },
      ],
    });

    const pending = await waiter;
    expect(pending?.kind).toBe("question");
    expect(broker.current(threadId)?.id).toBe(pending?.id);

    const clearWaiter = broker.waitForChange(threadId, pending?.id, { timeoutMs: 2_000 });

    const submit = broker.respond(threadId, pending!.id, {
      outcome: "accepted",
      answers: {
        "Which caching layer should we use?": ["Redis", "In-memory", "UnknownOption"],
        "Which environments need rollout?": ["Staging", "Other"],
      },
      notes: {
        "Which environments need rollout?": "Canary EU region",
      },
    });

    expect(submit.accepted).toBe(true);
    const resolved = await answerPromise;
    expect(resolved).toEqual({
      outcome: "accepted",
      answers: {
        "Which caching layer should we use?": ["Redis"],
        "Which environments need rollout?": ["Staging", "Other"],
      },
      notes: {
        "Which environments need rollout?": "Canary EU region",
      },
    });

    expect(await clearWaiter).toBeUndefined();
    expect(broker.current(threadId)).toBeUndefined();
    expect(broker.lastResolved(threadId)?.interactionId).toBe(pending?.id);
  });

  it("handles spec_approval outcomes and rejects invalid feedback", async () => {
    const broker = new DroidInteractionBroker(5_000);
    const threadId = "thread-spec-1";

    const pendingPromise = broker.requestSpecApproval(threadId, {
      title: "Review migration plan",
      planContent: "## Plan\n1. Create table\n2. Backfill",
    });

    const current = broker.current(threadId);
    expect(current?.kind).toBe("spec_approval");

    expect(() =>
      broker.respond(threadId, current!.id, {
        outcome: "changes_requested",
        feedback: "   ",
      }),
    ).toThrow(/describe the requested changes/i);

    const submit = broker.respond(threadId, current!.id, {
      outcome: "changes_requested",
      feedback: "Add rollback script before backfill.",
    });
    expect(submit.accepted).toBe(true);
    expect(await pendingPromise).toEqual({
      outcome: "changes_requested",
      feedback: "Add rollback script before backfill.",
    });
    expect(broker.lastResolved(threadId)?.response).toEqual({
      outcome: "changes_requested",
      feedback: "Add rollback script before backfill.",
    });
  });

  it.each(["red_test_write", "minimal_fix_apply", "external_publish"] as const)(
    "preserves request_changes feedback for %s phase approval",
    async (phase) => {
      const broker = new DroidInteractionBroker(5_000);
      const threadId = `thread-phase-${phase}`;
      const pendingPromise = broker.requestPhaseApproval(threadId, {
        phase,
        title: `Approve ${phase}`,
        planContent: "Review the exact scoped action.",
      });
      const current = broker.current(threadId);
      expect(current?.kind).toBe("phase_approval");
      expect(current?.kind === "phase_approval" ? current.phase : undefined).toBe(phase);

      const feedback = `Revise ${phase} before continuing.`;
      const submit = broker.respond(threadId, current!.id, {
        outcome: "changes_requested",
        feedback,
      });
      expect(submit.accepted).toBe(true);
      expect(submit.sanitized).toEqual({ outcome: "changes_requested", feedback });
      expect(await pendingPromise).toEqual({ outcome: "changes_requested", feedback });
      expect(broker.lastResolved(threadId)?.response).toEqual({
        outcome: "changes_requested",
        feedback,
      });
    },
  );

  it("cancels pending interaction on abort signal and thread cancellation", async () => {
    const broker = new DroidInteractionBroker(5_000);
    const controller = new AbortController();

    const abortedPromise = broker.requestSpecApproval(
      "thread-abort",
      { title: "Aborted plan", planContent: "Draft" },
      controller.signal,
    );
    expect(broker.current("thread-abort")).toBeDefined();
    controller.abort();
    expect(await abortedPromise).toEqual({ outcome: "cancelled" });
    expect(broker.current("thread-abort")).toBeUndefined();

    const cancelledPromise = broker.requestQuestion("thread-cancel", {
      questions: [
        {
          index: 0,
          question: "Continue?",
          options: [{ label: "Yes" }, { label: "No" }],
        },
      ],
    });
    broker.cancelThread("thread-cancel");
    expect(await cancelledPromise).toEqual({ outcome: "cancelled" });
  });

  it("rejects empty question responses and ignores mismatched thread/id", async () => {
    const broker = new DroidInteractionBroker(5_000);
    const pendingPromise = broker.requestQuestion("thread-err", {
      questions: [
        {
          index: 0,
          question: "Pick one",
          options: [{ label: "A" }, { label: "B" }],
        },
      ],
    });
    const current = broker.current("thread-err")!;

    expect(broker.respond("other-thread", current.id, { outcome: "cancelled" })).toEqual({
      accepted: false,
    });
    expect(() =>
      broker.respond("thread-err", current.id, {
        outcome: "accepted",
        answers: { "Pick one": ["Other"] },
        notes: {},
      }),
    ).toThrow(/select or enter at least one answer/i);

    broker.respond("thread-err", current.id, { outcome: "cancelled" });
    expect(await pendingPromise).toEqual({ outcome: "cancelled" });
  });
});
