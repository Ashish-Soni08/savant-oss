import type { DroidExecutionPhase } from "./savant-oss/execution-types";

const DEFAULT_INTERACTION_TIMEOUT_MS = 10 * 60 * 1000;
const DEFAULT_LONG_POLL_MS = 25_000;

export interface DroidQuestionOption {
  label: string;
  description?: string;
}

export interface DroidQuestionItem {
  index: number;
  header?: string;
  question: string;
  options: DroidQuestionOption[];
  multiSelect?: boolean;
}

interface DroidInteractionBase {
  id: string;
  threadId: string;
  createdAt: number;
  simulated?: boolean;
}

export interface DroidQuestionInteraction extends DroidInteractionBase {
  kind: "question";
  title?: string;
  questions: DroidQuestionItem[];
}

export interface DroidSpecApprovalInteraction extends DroidInteractionBase {
  kind: "spec_approval" | "phase_approval";
  title: string;
  planContent: string;
  phase?: DroidExecutionPhase;
}

export interface DroidPhaseApprovalInteraction extends DroidSpecApprovalInteraction {
  kind: "phase_approval";
  phase: DroidExecutionPhase;
}

export type DroidInteraction =
  | DroidQuestionInteraction
  | DroidSpecApprovalInteraction
  | DroidPhaseApprovalInteraction;

export type DroidQuestionResponse =
  | {
      outcome: "accepted";
      answers: Record<string, string[]>;
      notes?: Record<string, string>;
    }
  | { outcome: "cancelled" };

export type DroidSpecApprovalResponse =
  | { outcome: "approved" }
  | { outcome: "changes_requested"; feedback: string }
  | { outcome: "cancelled" };

export type DroidInteractionResponse = DroidQuestionResponse | DroidSpecApprovalResponse;

interface PendingInteractionEntry {
  interaction: DroidInteraction;
  resolve: (response: DroidInteractionResponse) => void;
  timer: ReturnType<typeof setTimeout>;
  onAbort?: () => void;
  signal?: AbortSignal;
}

interface InteractionWaiter {
  afterInteractionId?: string;
  resolve: (interaction: DroidInteraction | undefined) => void;
  timer: ReturnType<typeof setTimeout>;
  onAbort?: () => void;
  signal?: AbortSignal;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function cleanOptionalString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function sanitizeQuestionResponse(
  interaction: DroidQuestionInteraction,
  raw: unknown,
): DroidQuestionResponse {
  if (!isRecord(raw)) {
    throw new Error("Invalid question response payload.");
  }
  if (raw.outcome === "cancelled") {
    return { outcome: "cancelled" };
  }
  if (raw.outcome !== "accepted") {
    throw new Error(`Unsupported question response outcome: ${String(raw.outcome ?? "")}`);
  }

  const submittedAnswers = isRecord(raw.answers) ? raw.answers : {};
  const submittedNotes = isRecord(raw.notes) ? raw.notes : {};
  const answers: Record<string, string[]> = {};
  const notes: Record<string, string> = {};

  for (const q of interaction.questions) {
    const rawVal = submittedAnswers[q.question];
    const list = Array.isArray(rawVal)
      ? rawVal.filter((item): item is string => typeof item === "string" && item.trim().length > 0)
      : typeof rawVal === "string" && rawVal.trim()
        ? [rawVal.trim()]
        : [];

    const allowed = new Set([...q.options.map((o) => o.label), "Other"]);
    const unique = [...new Set(list.filter((label) => allowed.has(label)))];
    const customNote = cleanOptionalString(submittedNotes[q.question]);

    const optionLabels = unique.filter((l) => l !== "Other");
    const hasValidOther = unique.includes("Other") && Boolean(customNote);

    const selected = q.multiSelect
      ? [...optionLabels, ...(hasValidOther ? ["Other"] : [])]
      : optionLabels.length > 0
        ? [optionLabels[0]!]
        : hasValidOther
          ? ["Other"]
          : [];

    if (selected.length > 0) {
      answers[q.question] = selected;
      if (hasValidOther && customNote) {
        notes[q.question] = customNote;
      }
    }
  }

  if (Object.keys(answers).length === 0) {
    throw new Error("Select or enter at least one answer before submitting.");
  }

  return {
    outcome: "accepted",
    answers,
    ...(Object.keys(notes).length > 0 ? { notes } : {}),
  };
}

function sanitizeSpecApprovalResponse(
  raw: unknown,
  kind: "spec approval" | "phase approval" = "spec approval",
): DroidSpecApprovalResponse {
  if (!isRecord(raw)) {
    throw new Error(`Invalid ${kind} response payload.`);
  }
  if (raw.outcome === "approved") return { outcome: "approved" };
  if (raw.outcome === "cancelled") return { outcome: "cancelled" };
  if (raw.outcome === "changes_requested") {
    const feedback = cleanOptionalString(raw.feedback);
    if (!feedback) {
      throw new Error("Please describe the requested changes before submitting.");
    }
    return { outcome: "changes_requested", feedback };
  }
  throw new Error(`Unsupported ${kind} outcome: ${String(raw.outcome ?? "")}`);
}

export class DroidInteractionBroker {
  private readonly pendingById = new Map<string, PendingInteractionEntry>();
  private readonly pendingIdByThread = new Map<string, string>();
  private readonly waitersByThread = new Map<string, Set<InteractionWaiter>>();
  private readonly lastResolvedByThread = new Map<
    string,
    { interactionId: string; kind: DroidInteraction["kind"]; response: DroidInteractionResponse }
  >();

  constructor(private readonly timeoutMs = DEFAULT_INTERACTION_TIMEOUT_MS) {}

  current(threadId: string): DroidInteraction | undefined {
    const id = this.pendingIdByThread.get(threadId);
    return id ? this.pendingById.get(id)?.interaction : undefined;
  }

  lastResolved(threadId: string) {
    return this.lastResolvedByThread.get(threadId);
  }

  waitForChange(
    threadId: string,
    afterInteractionId?: string,
    options: { signal?: AbortSignal; timeoutMs?: number } = {},
  ): Promise<DroidInteraction | undefined> {
    const cur = this.current(threadId);
    if (cur?.id !== afterInteractionId || (afterInteractionId && !cur)) {
      return Promise.resolve(cur);
    }
    if (options.signal?.aborted) {
      return Promise.resolve(cur);
    }

    return new Promise((resolve) => {
      const waiter = {} as InteractionWaiter;
      const settle = (next: DroidInteraction | undefined) => {
        clearTimeout(waiter.timer);
        if (waiter.signal && waiter.onAbort) {
          waiter.signal.removeEventListener("abort", waiter.onAbort);
        }
        const set = this.waitersByThread.get(threadId);
        set?.delete(waiter);
        if (set?.size === 0) this.waitersByThread.delete(threadId);
        resolve(next);
      };

      waiter.afterInteractionId = afterInteractionId;
      waiter.resolve = resolve;
      waiter.signal = options.signal;
      waiter.onAbort = () => settle(this.current(threadId));
      waiter.timer = setTimeout(
        () => settle(this.current(threadId)),
        options.timeoutMs ?? DEFAULT_LONG_POLL_MS,
      );
      (waiter.timer as ReturnType<typeof setTimeout> & { unref?: () => void }).unref?.();

      const set = this.waitersByThread.get(threadId) ?? new Set();
      set.add(waiter);
      this.waitersByThread.set(threadId, set);
      options.signal?.addEventListener("abort", waiter.onAbort, { once: true });
    });
  }

  requestQuestion(
    threadId: string,
    payload: { title?: string; questions: DroidQuestionItem[]; simulated?: boolean },
    signal?: AbortSignal,
  ): Promise<DroidQuestionResponse> {
    if (payload.questions.length === 0) {
      return Promise.resolve({ outcome: "cancelled" });
    }
    const interaction: DroidQuestionInteraction = {
      id: crypto.randomUUID(),
      threadId,
      kind: "question",
      title: payload.title,
      questions: payload.questions,
      simulated: payload.simulated,
      createdAt: Date.now(),
    };
    return this.register(interaction, signal) as Promise<DroidQuestionResponse>;
  }

  requestSpecApproval(
    threadId: string,
    payload: { title: string; planContent: string; simulated?: boolean },
    signal?: AbortSignal,
  ): Promise<DroidSpecApprovalResponse> {
    const interaction: DroidSpecApprovalInteraction = {
      id: crypto.randomUUID(),
      threadId,
      kind: "spec_approval",
      title: payload.title,
      planContent: payload.planContent,
      simulated: payload.simulated,
      createdAt: Date.now(),
    };
    return this.register(interaction, signal) as Promise<DroidSpecApprovalResponse>;
  }

  requestPhaseApproval(
    threadId: string,
    payload: {
      phase: DroidExecutionPhase;
      title: string;
      planContent: string;
      simulated?: boolean;
    },
    signal?: AbortSignal,
  ): Promise<DroidSpecApprovalResponse> {
    const interaction: DroidPhaseApprovalInteraction = {
      id: crypto.randomUUID(),
      threadId,
      kind: "phase_approval",
      phase: payload.phase,
      title: payload.title,
      planContent: payload.planContent,
      simulated: payload.simulated,
      createdAt: Date.now(),
    };
    return this.register(interaction, signal) as Promise<DroidSpecApprovalResponse>;
  }

  respond(threadId: string, interactionId: string, rawResponse: unknown): {
    accepted: boolean;
    sanitized?: DroidInteractionResponse;
  } {
    const pending = this.pendingById.get(interactionId);
    if (!pending || pending.interaction.threadId !== threadId) {
      return { accepted: false };
    }
    const sanitized =
      pending.interaction.kind === "question"
        ? sanitizeQuestionResponse(pending.interaction, rawResponse)
        : sanitizeSpecApprovalResponse(
            rawResponse,
            pending.interaction.kind === "phase_approval" ? "phase approval" : "spec approval",
          );

    this.settle(interactionId, sanitized);
    return { accepted: true, sanitized };
  }

  cancelThread(threadId: string): void {
    const id = this.pendingIdByThread.get(threadId);
    if (id) {
      this.settle(id, { outcome: "cancelled" });
    }
  }

  cancelAll(): void {
    for (const id of [...this.pendingById.keys()]) {
      this.settle(id, { outcome: "cancelled" });
    }
  }

  private register(
    interaction: DroidInteraction,
    signal?: AbortSignal,
  ): Promise<DroidInteractionResponse> {
    this.cancelThread(interaction.threadId);
    if (signal?.aborted) {
      return Promise.resolve({ outcome: "cancelled" });
    }

    return new Promise<DroidInteractionResponse>((resolve) => {
      const timer = setTimeout(
        () => this.settle(interaction.id, { outcome: "cancelled" }),
        this.timeoutMs,
      );
      (timer as ReturnType<typeof setTimeout> & { unref?: () => void }).unref?.();

      const onAbort = () => this.settle(interaction.id, { outcome: "cancelled" });
      signal?.addEventListener("abort", onAbort, { once: true });

      this.pendingById.set(interaction.id, {
        interaction,
        resolve,
        timer,
        onAbort,
        signal,
      });
      this.pendingIdByThread.set(interaction.threadId, interaction.id);
      this.notifyWaiters(interaction.threadId);
    });
  }

  private settle(interactionId: string, response: DroidInteractionResponse): void {
    const pending = this.pendingById.get(interactionId);
    if (!pending) return;

    clearTimeout(pending.timer);
    if (pending.signal && pending.onAbort) {
      pending.signal.removeEventListener("abort", pending.onAbort);
    }

    this.pendingById.delete(interactionId);
    if (this.pendingIdByThread.get(pending.interaction.threadId) === interactionId) {
      this.pendingIdByThread.delete(pending.interaction.threadId);
    }

    this.lastResolvedByThread.set(pending.interaction.threadId, {
      interactionId,
      kind: pending.interaction.kind,
      response,
    });
    pending.resolve(response);
    this.notifyWaiters(pending.interaction.threadId);
  }

  private notifyWaiters(threadId: string): void {
    const cur = this.current(threadId);
    const waiters = this.waitersByThread.get(threadId);
    if (!waiters) return;

    for (const waiter of [...waiters]) {
      if (cur?.id !== waiter.afterInteractionId || (waiter.afterInteractionId && !cur)) {
        clearTimeout(waiter.timer);
        if (waiter.signal && waiter.onAbort) {
          waiter.signal.removeEventListener("abort", waiter.onAbort);
        }
        waiters.delete(waiter);
        waiter.resolve(cur);
      }
    }
    if (waiters.size === 0) {
      this.waitersByThread.delete(threadId);
    }
  }
}

const globalBrokerStore = globalThis as unknown as {
  __openuiDroidInteractions?: DroidInteractionBroker;
};

export function getDroidInteractionBroker(): DroidInteractionBroker {
  if (!globalBrokerStore.__openuiDroidInteractions) {
    globalBrokerStore.__openuiDroidInteractions = new DroidInteractionBroker();
  }
  return globalBrokerStore.__openuiDroidInteractions;
}

export function requestDroidQuestion(
  threadId: string,
  payload: { title?: string; questions: DroidQuestionItem[]; simulated?: boolean },
  signal?: AbortSignal,
) {
  return getDroidInteractionBroker().requestQuestion(threadId, payload, signal);
}

export function requestDroidSpecApproval(
  threadId: string,
  payload: { title: string; planContent: string; simulated?: boolean },
  signal?: AbortSignal,
) {
  return getDroidInteractionBroker().requestSpecApproval(threadId, payload, signal);
}

export function requestDroidPhaseApproval(
  threadId: string,
  payload: {
    phase: DroidExecutionPhase;
    title: string;
    planContent: string;
    simulated?: boolean;
  },
  signal?: AbortSignal,
) {
  return getDroidInteractionBroker().requestPhaseApproval(threadId, payload, signal);
}

export function waitForDroidInteractionChange(
  threadId: string,
  afterInteractionId?: string,
  signal?: AbortSignal,
) {
  return getDroidInteractionBroker().waitForChange(threadId, afterInteractionId, { signal });
}

export function respondToDroidInteraction(
  threadId: string,
  interactionId: string,
  response: unknown,
) {
  return getDroidInteractionBroker().respond(threadId, interactionId, response);
}

export function cancelDroidInteractions(threadId: string) {
  getDroidInteractionBroker().cancelThread(threadId);
}
