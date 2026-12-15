"use client";

import { createAgent, type AgentComponent, type AgentStep } from "@ui-sdk/react/agent";

type UiAgentInstance = ReturnType<typeof createAgent>;

let singletonAgent: UiAgentInstance | null = null;

export function getUiAgent(): UiAgentInstance {
  if (!singletonAgent) {
    singletonAgent = createAgent();
  }
  return singletonAgent;
}

export function getUiSnapshot(): AgentComponent[] {
  if (typeof window === "undefined") return [];
  try {
    return getUiAgent().snapshot();
  } catch {
    return [];
  }
}

export interface PlannedUiCommand {
  description: string;
  steps: AgentStep[];
}

function findControl(
  snapshot: AgentComponent[],
  predicate: (c: AgentComponent) => boolean,
): AgentComponent | undefined {
  return snapshot.find((c) => !c.offPage && predicate(c)) ?? snapshot.find(predicate);
}

function labelOf(c: AgentComponent): string {
  return String(c.label ?? "").toLowerCase();
}

/**
 * Translates natural-language UI instructions into concrete `@ui-sdk/react/agent`
 * steps grounded in the currently mounted component snapshot.
 */
export function planUiCommand(
  command: string,
  snapshot: AgentComponent[],
): PlannedUiCommand | null {
  const raw = command.trim();
  const lower = raw.toLowerCase();
  if (!raw || snapshot.length === 0) return null;

  // 1. Severity / status filtering (Select controls)
  const severityMatch =
    /\b(all|critical|warning|info|high|medium|low|degraded|healthy)\b/.exec(lower);
  if (/(filter|show|severity|status)/.test(lower) && severityMatch) {
    const targetVal = severityMatch[1]!;
    const selectCtrl = findControl(
      snapshot,
      (c) =>
        c.component === "select" &&
        (labelOf(c).includes("severity") || labelOf(c).includes("status")),
    );
    if (selectCtrl) {
      return {
        description: `Set "${selectCtrl.label ?? selectCtrl.ref}" → ${targetVal}`,
        steps: [{ ref: selectCtrl.ref, action: "setValue", args: [targetVal] }],
      };
    }
  }

  // 1b. Text search / filter inputs (must run before tab keywords so "filter rows <term>" hits the input)
  const searchMatch = /(?:search|find|filter rows(?:\s+for)?)\s+["']?([\w.-]+)["']?/.exec(lower);
  if (searchMatch) {
    const term = searchMatch[1]!;
    const inputCtrl = findControl(
      snapshot,
      (c) =>
        c.component === "input" &&
        (labelOf(c).includes("filter") || labelOf(c).includes("transcript")),
    );
    if (inputCtrl) {
      return {
        description: `Type "${term}" into "${inputCtrl.label ?? inputCtrl.ref}"`,
        steps: [{ ref: inputCtrl.ref, action: "setValue", args: [term] }],
      };
    }
  }

  // 2. Tab switching (Tabs controls)
  const tabKeywords: Array<{ pattern: RegExp; value: string; labelHint?: string }> = [
    { pattern: /\b(chart|graph|bars?)\b/, value: "chart", labelHint: "data view" },
    { pattern: /\b(table|grid)\b/, value: "table", labelHint: "data view" },
    { pattern: /\b(profile|stats|statistics)\b/, value: "profile", labelHint: "data view" },
    { pattern: /\b(crop|transform|rotate|flip)\b/, value: "crop", labelHint: "image inspector" },
    { pattern: /\b(inspect|pins?)\b/, value: "inspect", labelHint: "image inspector" },
    { pattern: /\b(annotations?|list)\b/, value: "annotations", labelHint: "pdf studio" },
    { pattern: /\b(document|canvas)\b/, value: "document", labelHint: "pdf studio" },
    { pattern: /\b(pending|applied|dismissed)\b/, value: "pending", labelHint: "review queue" },
  ];

  for (const tk of tabKeywords) {
    if (tk.pattern.test(lower)) {
      const value =
        tk.value === "pending"
          ? /\bapplied\b/.test(lower)
            ? "applied"
            : /\bdismissed\b/.test(lower)
              ? "dismissed"
              : "pending"
          : tk.value;
      const tabsCtrl =
        findControl(
          snapshot,
          (c) =>
            c.component === "tabs" &&
            (!tk.labelHint || labelOf(c).includes(tk.labelHint)),
        ) ?? findControl(snapshot, (c) => c.component === "tabs");
      if (tabsCtrl) {
        return {
          description: `Switch "${tabsCtrl.label ?? tabsCtrl.ref}" tab → ${value}`,
          steps: [{ ref: tabsCtrl.ref, action: "setValue", args: [value] }],
        };
      }
    }
  }

  // 3. Zoom slider control
  const zoomMatch = /zoom(?:\s+to)?\s+(\d{2,3})/.exec(lower);
  if (zoomMatch) {
    const pct = Number(zoomMatch[1]);
    const zoomSlider = findControl(
      snapshot,
      (c) => c.component === "slider" && labelOf(c).includes("zoom"),
    );
    if (zoomSlider) {
      return {
        description: `Set "${zoomSlider.label ?? zoomSlider.ref}" → ${pct}%`,
        steps: [{ ref: zoomSlider.ref, action: "setValue", args: [[pct]] }],
      };
    }
  }

  // 4. PDF next / previous page buttons
  if (/\bnext\s+page\b/.test(lower)) {
    const btn = findControl(
      snapshot,
      (c) => c.component === "button" && labelOf(c).includes("next pdf page"),
    );
    if (btn) {
      return {
        description: `Press "${btn.label ?? btn.ref}"`,
        steps: [{ ref: btn.ref, action: "press" }],
      };
    }
  }
  if (/\b(prev|previous)\s+page\b/.test(lower)) {
    const btn = findControl(
      snapshot,
      (c) => c.component === "button" && labelOf(c).includes("previous pdf page"),
    );
    if (btn) {
      return {
        description: `Press "${btn.label ?? btn.ref}"`,
        steps: [{ ref: btn.ref, action: "press" }],
      };
    }
  }

  // 5. Direct button press by label match (e.g., "apply fix", "extract clip", "export")
  const matchingBtn = findControl(
    snapshot,
    (c) =>
      c.component === "button" &&
      Boolean(c.label) &&
      (lower.includes(labelOf(c)) ||
        labelOf(c)
          .split(/\s+/)
          .filter((w) => w.length > 3)
          .some((word) => lower.includes(word) && (lower.includes("press") || lower.includes("click") || lower.includes("run") || lower.includes("apply") || lower.includes("extract")))),
  );
  if (matchingBtn) {
    return {
      description: `Press "${matchingBtn.label ?? matchingBtn.ref}"`,
      steps: [{ ref: matchingBtn.ref, action: "press" }],
    };
  }

  return null;
}

export async function runUiAgentCommand(command: string): Promise<{
  ok: boolean;
  description: string;
  steps?: AgentStep[];
  error?: string;
}> {
  const agent = getUiAgent();
  const snapshot = agent.snapshot();
  const plan = planUiCommand(command, snapshot);
  if (!plan) {
    return {
      ok: false,
      description: "No matching mounted @ui-sdk/react control found for that command.",
      error: `Try: "filter to critical", "switch to chart view", "switch to crop mode", "zoom to 130", "next page", or "filter rows checkout".`,
    };
  }

  const res = await agent.act({ steps: plan.steps });
  if (!res.ok) {
    const errText =
      typeof res.error === "string"
        ? res.error
        : res.error && typeof res.error === "object" && "message" in res.error
          ? String(res.error.message)
          : "Action rejected by component.";
    return {
      ok: false,
      description: plan.description,
      steps: plan.steps,
      error: errText,
    };
  }
  return {
    ok: true,
    description: plan.description,
    steps: plan.steps,
  };
}
