"use client";

import * as React from "react";
import type {
  DroidInteraction,
  DroidInteractionResponse,
  DroidQuestionInteraction,
  DroidQuestionItem,
  DroidSpecApprovalInteraction,
} from "@/lib/droid-interactions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogBackdrop,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { CheckCircle2, ClipboardList, HelpCircle, Send, X } from "lucide-react";

interface DroidInteractionDialogProps {
  interaction: DroidInteraction;
  error?: string;
  submitting: boolean;
  onRespond: (response: DroidInteractionResponse) => Promise<void>;
}

function QuestionBody({
  interaction,
  error,
  submitting,
  onRespond,
}: {
  interaction: DroidQuestionInteraction;
  error?: string;
  submitting: boolean;
  onRespond: (response: DroidInteractionResponse) => Promise<void>;
}) {
  const [answers, setAnswers] = React.useState<Record<string, string[]>>({});
  const [notes, setNotes] = React.useState<Record<string, string>>({});

  const toggleOption = (q: DroidQuestionItem, label: string, checked: boolean) => {
    setAnswers((prev) => {
      if (!q.multiSelect) {
        return { ...prev, [q.question]: checked ? [label] : [] };
      }
      const cur = prev[q.question] ?? [];
      const next = checked
        ? [...cur.filter((item) => item !== label), label]
        : cur.filter((item) => item !== label);
      return { ...prev, [q.question]: next };
    });
    if (!q.multiSelect && label !== "Other") {
      setNotes((prev) => ({ ...prev, [q.question]: "" }));
    }
  };

  const setOtherNote = (q: DroidQuestionItem, value: string) => {
    setNotes((prev) => ({ ...prev, [q.question]: value }));
    setAnswers((prev) => {
      const cur = prev[q.question] ?? [];
      const withoutOther = cur.filter((item) => item !== "Other");
      return {
        ...prev,
        [q.question]: value.trim()
          ? q.multiSelect
            ? [...withoutOther, "Other"]
            : ["Other"]
          : q.multiSelect
            ? withoutOther
            : [],
      };
    });
  };

  const resolvedAnswers = React.useMemo(() => {
    const out: Record<string, string[]> = {};
    for (const q of interaction.questions) {
      const selected = answers[q.question] ?? [];
      const optionLabels = selected.filter((l) => l !== "Other");
      const hasOther = selected.includes("Other") && Boolean(notes[q.question]?.trim());
      const final = q.multiSelect
        ? [...optionLabels, ...(hasOther ? ["Other"] : [])]
        : optionLabels.length > 0
          ? [optionLabels[0]!]
          : hasOther
            ? ["Other"]
            : [];
      if (final.length > 0) out[q.question] = final;
    }
    return out;
  }, [answers, notes, interaction.questions]);

  const hasAnswer = Object.keys(resolvedAnswers).length > 0;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!hasAnswer || submitting) return;
    const cleanNotes: Record<string, string> = {};
    for (const q of interaction.questions) {
      const note = notes[q.question]?.trim();
      if ((resolvedAnswers[q.question] ?? []).includes("Other") && note) {
        cleanNotes[q.question] = note;
      }
    }
    void onRespond({
      outcome: "accepted",
      answers: resolvedAnswers,
      ...(Object.keys(cleanNotes).length > 0 ? { notes: cleanNotes } : {}),
    });
  };

  return (
    <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 items-start justify-between gap-3 border-b border-border/70 px-5 py-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge variant="secondary" className="gap-1 whitespace-nowrap font-mono text-[11px]">
              <HelpCircle className="size-3" />
              Droid Needs Input
            </Badge>
            {interaction.simulated && (
              <Badge variant="outline" className="whitespace-nowrap font-mono text-[10px]">
                Demo Simulation
              </Badge>
            )}
          </div>
          <DialogTitle>{interaction.title || "Answer Droid’s mid-turn questions"}</DialogTitle>
          <DialogDescription>
            The active Droid turn pauses until you submit your choices or dismiss this dialog.
          </DialogDescription>
        </div>

        <Button
          type="button"
          size="icon-sm"
          variant="ghost"
          aria-label="Dismiss mid-turn questions"
          disabled={submitting}
          onClick={() => void onRespond({ outcome: "cancelled" })}
        >
          <X className="size-4" />
        </Button>
      </div>

      <div className="min-h-0 flex-1 space-y-3.5 overflow-y-auto px-5 py-4">
        {interaction.questions.map((q, qIdx) => {
          const selected = answers[q.question] ?? [];
          return (
            <fieldset
              key={`${q.question}-${qIdx}`}
              className="rounded-lg border border-border/80 bg-muted/25 p-3 space-y-2.5"
            >
              <legend className="px-1 text-xs font-semibold leading-snug text-foreground">
                {q.question}
              </legend>
              <div className="flex items-center justify-between text-[11px] text-muted-foreground tabular-nums">
                <span>
                  Question {qIdx + 1} of {interaction.questions.length}
                </span>
                <span>{q.multiSelect ? "Select all that apply" : "Select one"}</span>
              </div>

              <div className="space-y-1.5">
                {q.options.map((opt) => {
                  const checked = selected.includes(opt.label);
                  const inputId = `droid-q-${qIdx}-${opt.label.replace(/[^a-z0-9]+/gi, "-")}`;
                  return (
                    <label
                      key={opt.label}
                      htmlFor={inputId}
                      className={`flex cursor-pointer items-start gap-2.5 rounded-md border p-2.5 transition-colors duration-150 ease-out ${
                        checked
                          ? "border-foreground/55 bg-accent/70"
                          : "border-border/75 bg-card hover:bg-muted/50"
                      }`}
                    >
                      <input
                        id={inputId}
                        type={q.multiSelect ? "checkbox" : "radio"}
                        name={`droid-q-${qIdx}`}
                        checked={checked}
                        disabled={submitting}
                        onChange={(e) => toggleOption(q, opt.label, e.target.checked)}
                        className="mt-0.5 size-3.5 shrink-0 accent-foreground"
                      />
                      <span className="min-w-0 space-y-0.5">
                        <span className="block text-xs font-medium leading-snug">{opt.label}</span>
                        {opt.description && (
                          <span className="block text-[11px] leading-relaxed text-muted-foreground">
                            {opt.description}
                          </span>
                        )}
                      </span>
                    </label>
                  );
                })}

                <div className="flex items-center gap-2 rounded-md border border-border/75 bg-card p-2">
                  <label
                    htmlFor={`droid-q-${qIdx}-other`}
                    className="flex shrink-0 cursor-pointer items-center gap-2 text-xs font-medium"
                  >
                    <input
                      id={`droid-q-${qIdx}-other`}
                      type={q.multiSelect ? "checkbox" : "radio"}
                      name={`droid-q-${qIdx}`}
                      checked={selected.includes("Other")}
                      disabled={submitting}
                      onChange={(e) => toggleOption(q, "Other", e.target.checked)}
                      className="size-3.5 accent-foreground"
                    />
                    Other
                  </label>
                  <Input
                    aria-label={`Custom answer for ${q.question}`}
                    spellCheck={false}
                    autoComplete="off"
                    className="h-7 flex-1 text-base md:text-xs"
                    placeholder="Type a custom answer…"
                    value={notes[q.question] ?? ""}
                    disabled={submitting}
                    onChange={(e) => setOtherNote(q, e.target.value)}
                  />
                </div>
              </div>
            </fieldset>
          );
        })}
      </div>

      {error && (
        <p role="alert" className="shrink-0 px-5 pt-2 text-xs text-destructive">
          {error}
        </p>
      )}

      <div className="flex shrink-0 items-center justify-end gap-2 border-t border-border/70 bg-card px-5 py-3.5">
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={submitting}
          onClick={() => void onRespond({ outcome: "cancelled" })}
        >
          Cancel
        </Button>
        <Button
          type="submit"
          size="sm"
          data-testid="interaction-submit-btn"
          disabled={submitting || !hasAnswer}
          className="active:scale-[0.97] transition-transform duration-150 ease-out"
        >
          <Send className="size-3.5" />
          {submitting ? "Submitting…" : "Submit Answers"}
        </Button>
      </div>
    </form>
  );
}

function SpecApprovalBody({
  interaction,
  error,
  submitting,
  onRespond,
}: {
  interaction: DroidSpecApprovalInteraction;
  error?: string;
  submitting: boolean;
  onRespond: (response: DroidInteractionResponse) => Promise<void>;
}) {
  const [feedback, setFeedback] = React.useState("");

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 items-start justify-between gap-3 border-b border-border/70 px-5 py-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge variant="secondary" className="gap-1 whitespace-nowrap font-mono text-[11px]">
              <ClipboardList className="size-3" />
              Spec Ready for Approval
            </Badge>
            {interaction.simulated && (
              <Badge variant="outline" className="whitespace-nowrap font-mono text-[10px]">
                Demo Simulation
              </Badge>
            )}
          </div>
          <DialogTitle>{interaction.title}</DialogTitle>
          <DialogDescription>
            Review Droid’s proposed implementation plan before execution continues.
          </DialogDescription>
        </div>

        <Button
          type="button"
          size="icon-sm"
          variant="ghost"
          aria-label="Cancel spec approval"
          disabled={submitting}
          onClick={() => void onRespond({ outcome: "cancelled" })}
        >
          <X className="size-4" />
        </Button>
      </div>

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
        <section
          aria-label="Proposed implementation plan"
          className="rounded-lg border border-border/80 bg-muted/30 p-3 space-y-1.5"
        >
          <div className="font-mono text-[10px] font-semibold uppercase tracking-[0.05em] text-muted-foreground">
            Proposed Plan
          </div>
          <pre className="code-scroll max-h-56 overflow-auto whitespace-pre-wrap font-mono text-xs leading-6 text-foreground/95">
            {interaction.planContent.trim() || "No plan content provided."}
          </pre>
        </section>

        <div className="space-y-1.5">
          <label htmlFor="spec-approval-feedback" className="block text-xs font-medium">
            Requested changes (optional unless revising)
          </label>
          <Textarea
            id="spec-approval-feedback"
            aria-label="Requested changes to spec plan"
            rows={3}
            disabled={submitting}
            className="text-base md:text-xs"
            placeholder="Describe any constraints or changes before approving…"
            value={feedback}
            onChange={(e) => setFeedback(e.target.value)}
          />
        </div>
      </div>

      {error && (
        <p role="alert" className="shrink-0 px-5 pt-2 text-xs text-destructive">
          {error}
        </p>
      )}

      <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-border/70 bg-card px-5 py-3.5">
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={submitting}
          onClick={() => void onRespond({ outcome: "cancelled" })}
        >
          Cancel
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={submitting || !feedback.trim()}
          onClick={() =>
            void onRespond({ outcome: "changes_requested", feedback: feedback.trim() })
          }
        >
          Request Changes
        </Button>
        <Button
          type="button"
          size="sm"
          data-testid="interaction-approve-btn"
          disabled={submitting}
          className="active:scale-[0.97] transition-transform duration-150 ease-out"
          onClick={() => void onRespond({ outcome: "approved" })}
        >
          <CheckCircle2 className="size-3.5" />
          {submitting ? "Approving…" : "Approve Plan"}
        </Button>
      </div>
    </div>
  );
}

export function DroidInteractionDialog(props: DroidInteractionDialogProps) {
  const { interaction, onRespond, submitting } = props;

  return (
    <Dialog
      open
      onOpenChange={(nextOpen) => {
        if (!nextOpen && !submitting) {
          void onRespond({ outcome: "cancelled" });
        }
      }}
    >
      <DialogBackdrop />
      <DialogContent data-testid="droid-interaction-dialog">
        {interaction.kind === "question" ? (
          <QuestionBody
            interaction={interaction}
            error={props.error}
            submitting={submitting}
            onRespond={onRespond}
          />
        ) : (
          <SpecApprovalBody
            interaction={interaction}
            error={props.error}
            submitting={submitting}
            onRespond={onRespond}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
