"use client";

import * as React from "react";
import { useTriggerAction } from "@openuidev/react-lang";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { CheckCircle2, ClipboardCheck, Layers, Send } from "lucide-react";

export interface SpecOption {
  id: string;
  title: string;
  tradeOff: string;
  effort: string;
  risk: "low" | "medium" | "high";
  recommended?: boolean;
}

export interface SpecChecklistItem {
  id: string;
  label: string;
  required?: boolean;
}

export interface SpecDecisionCardProps {
  title: string;
  rfcId?: string;
  summary: string;
  options: SpecOption[];
  checklist?: SpecChecklistItem[];
}

export function SpecDecisionCard({
  title,
  rfcId = "RFC-2026-14",
  summary,
  options = [],
  checklist = [],
}: SpecDecisionCardProps) {
  const triggerAction = useTriggerAction();
  const recommendedId = options.find((o) => o.recommended)?.id ?? options[0]?.id ?? "";
  const [selectedOption, setSelectedOption] = React.useState<string>(recommendedId);
  const [checkedMap, setCheckedMap] = React.useState<Record<string, boolean>>(() => {
    const initial: Record<string, boolean> = {};
    for (const item of checklist) {
      initial[item.id] = Boolean(item.required);
    }
    return initial;
  });
  const [note, setNote] = React.useState("");
  const [submittedState, setSubmittedState] = React.useState<"idle" | "approved" | "revisions">(
    "idle",
  );

  const chosen = options.find((o) => o.id === selectedOption);
  const allRequiredChecked = checklist
    .filter((c) => c.required)
    .every((c) => Boolean(checkedMap[c.id]));

  const submitDecision = async (decision: "approved" | "revisions") => {
    setSubmittedState(decision);
    try {
      await fetch("/api/actions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "spec-decision",
          payload: {
            rfcId,
            title,
            decision,
            selectedOption: chosen?.title ?? selectedOption,
            note,
            checklist: checkedMap,
          },
        }),
      });
    } catch {
      // Non-blocking audit
    }
    triggerAction(
      decision === "approved"
        ? `Approved ${rfcId} (${title}) with option "${chosen?.title ?? selectedOption}". ${note ? `Note: ${note}` : "Proceed to implementation."}`
        : `Requested revisions on ${rfcId} (${title}). ${note || "Clarify rollback plan."}`,
    );
  };

  return (
    <Card className="surface-raised border-0 ring-0" data-studio="SpecDecisionCard">
      <CardHeader className="border-b border-border/70 pb-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Badge variant="secondary" className="gap-1 font-mono text-[11px]">
                <Layers className="size-3" />
                Spec Decision Card
              </Badge>
              <Badge variant="outline" className="font-mono text-[11px]">
                {rfcId}
              </Badge>
              {submittedState !== "idle" && (
                <Badge
                  variant={submittedState === "approved" ? "default" : "destructive"}
                  className="font-mono text-[10px] uppercase"
                >
                  {submittedState}
                </Badge>
              )}
            </div>
            <CardTitle className="text-base">{title}</CardTitle>
            <CardDescription className="text-xs">{summary}</CardDescription>
          </div>
        </div>
      </CardHeader>

      <CardContent className="space-y-4 pt-4">
        <div className="grid gap-3 md:grid-cols-3">
          {options.map((opt) => {
            const active = selectedOption === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                aria-label={`Select architecture option ${opt.title}`}
                onClick={() => setSelectedOption(opt.id)}
                className={`flex flex-col justify-between rounded-lg border p-3 text-left transition-colors duration-150 ease-out ${
                  active
                    ? "border-foreground/60 bg-accent/60"
                    : "border-border/75 hover:bg-muted/45"
                }`}
              >
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold">{opt.title}</span>
                    {opt.recommended && (
                      <Badge variant="default" className="text-[10px]">
                        Recommended
                      </Badge>
                    )}
                  </div>
                  <p className="text-xs leading-relaxed text-muted-foreground">{opt.tradeOff}</p>
                </div>

                <div className="mt-3 flex items-center justify-between border-t border-border/50 pt-2 font-mono text-[11px]">
                  <span className="text-muted-foreground">Effort: {opt.effort}</span>
                  <Badge
                    variant={
                      opt.risk === "high"
                        ? "destructive"
                        : opt.risk === "medium"
                          ? "secondary"
                          : "outline"
                    }
                    className="text-[10px]"
                  >
                    {opt.risk} risk
                  </Badge>
                </div>
              </button>
            );
          })}
        </div>

        {checklist.length > 0 && (
          <div className="rounded-lg border border-border/70 bg-muted/25 p-3 space-y-2.5">
            <div className="flex items-center gap-1.5 text-xs font-semibold">
              <ClipboardCheck className="size-3.5 text-primary" />
              Sign-Off Gates
            </div>
            <div className="space-y-2">
              {checklist.map((item) => (
                <div key={item.id} className="flex items-center justify-between gap-3">
                  <span className="text-xs">
                    {item.label}{" "}
                    {item.required && (
                      <span className="font-mono text-[10px] text-amber-600 dark:text-amber-400">
                        (required)
                      </span>
                    )}
                  </span>
                  <Switch
                    aria-label={`Gate: ${item.label}`}
                    checked={Boolean(checkedMap[item.id])}
                    onCheckedChange={(checked) =>
                      setCheckedMap((prev) => ({ ...prev, [item.id]: checked }))
                    }
                  />
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <Input
            aria-label="Spec approval note"
            spellCheck={false}
            autoComplete="off"
            className="flex-1 min-w-56 text-base md:text-sm"
            placeholder="Optional approval note or constraint for Droid…"
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
          <Button
            size="sm"
            disabled={!allRequiredChecked}
            aria-label="Approve spec and hand off to Droid"
            onClick={() => void submitDecision("approved")}
          >
            <CheckCircle2 className="size-3.5" />
            Approve & Implement
          </Button>
          <Button
            size="sm"
            variant="outline"
            aria-label="Request spec revisions"
            onClick={() => void submitDecision("revisions")}
          >
            <Send className="size-3.5" />
            Request Revisions
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
