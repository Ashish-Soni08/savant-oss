import { execFile } from "child_process";
import { promisify } from "util";
import { z } from "zod";
import {
  AutonomyLevel,
  DroidMessageType,
  ToolConfirmationOutcome,
  ToolConfirmationType,
  createSdkMcpServer,
  createSession,
  listModels,
  resumeSession,
  tool,
  type ClientAskUserHandler,
  type ClientPermissionHandler,
  type DroidSession,
} from "@factory/droid-sdk/node";
import {
  cancelDroidInteractions,
  requestDroidPhaseApproval,
  requestDroidQuestion,
  requestDroidSpecApproval,
} from "./droid-interactions";
import type { DroidExecutionPhase } from "./savant-oss/execution-types";
import { getDefaultWorkspaceCwd } from "./workspace-path";
import {
  extractMediaClip,
  extractPdfHeuristic,
  parseTabularFile,
  probeMediaFile,
  resolveSafeMediaPath,
  type UploadedFileMetadata,
} from "./file-store";
import { OpenUIOutputAccumulator } from "./openui-output";
import { localSystemPrompt } from "./openui-prompt";

const execFileAsync = promisify(execFile);

export interface DroidModelOption {
  id: string;
  displayName: string;
  provider?: string;
  disabled?: boolean;
}

export const FALLBACK_MODELS: DroidModelOption[] = [
  { id: "claude-sonnet-4-5-20250929", displayName: "Claude Sonnet 4.5", provider: "anthropic" },
  { id: "gpt-5.3-codex", displayName: "GPT-5.3 Codex", provider: "openai" },
  { id: "gemini-3-pro", displayName: "Gemini 3 Pro", provider: "google" },
  { id: "claude-opus-4-6", displayName: "Claude Opus 4.6", provider: "anthropic" },
];

export function hasDroidCredentials(): boolean {
  return Boolean(process.env.FACTORY_API_KEY?.trim());
}

export async function discoverDroidModels(): Promise<{
  models: DroidModelOption[];
  source: "live" | "fallback";
}> {
  if (!hasDroidCredentials()) {
    return { models: FALLBACK_MODELS, source: "fallback" };
  }
  try {
    const live = await listModels({ includeDisabled: false });
    if (live.length > 0) {
      return {
        models: live.map((m) => ({
          id: m.id,
          displayName: m.displayName,
          provider: m.modelProvider,
          disabled: m.disabled,
        })),
        source: "live",
      };
    }
  } catch {
    // Fall back gracefully when local daemon or API key is unavailable
  }
  return { models: FALLBACK_MODELS, source: "fallback" };
}

function buildMultimodalMcpServer(workspaceCwd: string) {
  return createSdkMcpServer({
    name: "openui-multimodal-tools",
    tools: [
      tool(
        "inspect_pdf_file",
        "Inspects a PDF file (from /samples/... or /api/files/...) and returns page count and extracted text preview for PdfAnnotator highlights.",
        { srcUrl: z.string().describe("Relative URL path like /samples/quarterly-architecture-brief.pdf") },
        ({ srcUrl }) => {
          const resolved = resolveSafeMediaPath(srcUrl);
          if (!resolved) return JSON.stringify({ error: `PDF not found: ${srcUrl}` });
          return JSON.stringify(extractPdfHeuristic(resolved));
        },
        { annotations: { readOnlyHint: true } },
      ),
      tool(
        "profile_tabular_data",
        "Parses CSV, TSV, JSON, or XLSX files and returns column definitions, row count, and sample rows for DataWorkbench.",
        { srcUrl: z.string().describe("Relative URL path like /samples/api-latency-metrics.csv") },
        ({ srcUrl }) => {
          const resolved = resolveSafeMediaPath(srcUrl);
          if (!resolved) return JSON.stringify({ error: `Data file not found: ${srcUrl}` });
          const parsed = parseTabularFile(resolved);
          return JSON.stringify({
            rowCount: parsed.rowCount,
            columns: parsed.columns,
            rows: parsed.rows.slice(0, 40),
          });
        },
        { annotations: { readOnlyHint: true } },
      ),
      tool(
        "media_probe_and_clip",
        "Probes audio/video metadata via ffprobe, or extracts a trimmed clip via ffmpeg when startSec and endSec are supplied.",
        {
          srcUrl: z.string(),
          action: z.enum(["probe", "clip"]),
          kind: z.enum(["audio", "video"]).optional(),
          startSec: z.number().optional(),
          endSec: z.number().optional(),
        },
        async ({ srcUrl, action, kind, startSec, endSec }) => {
          if (action === "clip") {
            const res = await extractMediaClip({
              src: srcUrl,
              startSec: startSec ?? 0,
              endSec: endSec ?? 4,
              kind: kind ?? "video",
            });
            return JSON.stringify(res);
          }
          const resolved = resolveSafeMediaPath(srcUrl);
          if (!resolved) return JSON.stringify({ error: `Media file not found: ${srcUrl}` });
          return JSON.stringify(await probeMediaFile(resolved));
        },
        { annotations: { readOnlyHint: true } },
      ),
      tool(
        "repo_git_diff",
        "Reads git status and short unified diff from the active workspace directory for DiffReviewStudio.",
        { maxLines: z.number().optional() },
        async ({ maxLines }) => {
          try {
            const [{ stdout: status }, { stdout: diff }] = await Promise.all([
              execFileAsync("git", ["-C", workspaceCwd, "status", "--short", "--branch"], {
                timeout: 8_000,
              }),
              execFileAsync("git", ["-C", workspaceCwd, "diff", "--unified=3"], {
                timeout: 8_000,
              }),
            ]);
            const lines = diff.split("\n").slice(0, maxLines ?? 220).join("\n");
            return JSON.stringify({ cwd: workspaceCwd, status: status.trim(), diff: lines });
          } catch (err) {
            return JSON.stringify({
              cwd: workspaceCwd,
              error: err instanceof Error ? err.message : "Failed to inspect git diff",
            });
          }
        },
        { annotations: { readOnlyHint: true } },
      ),
    ],
  });
}

const sessionRegistry = new Map<string, string>();

function mapAutonomy(level?: string): AutonomyLevel {
  if (level === "high") return AutonomyLevel.High;
  if (level === "medium") return AutonomyLevel.Medium;
  return AutonomyLevel.Low;
}

export interface DroidApprovalPolicy {
  phase: DroidExecutionPhase;
  title?: string;
  planContent?: string;
}

export interface DroidApprovalFeedback {
  kind: "spec_approval" | "phase_approval";
  phase?: DroidExecutionPhase;
  feedback: string;
}

export interface LiveDroidTurnInput {
  threadId: string;
  prompt: string;
  cwd: string;
  modelId?: string;
  autonomy?: "low" | "medium" | "high";
  attachment?: UploadedFileMetadata;
  uiSnapshotSummary?: string;
  signal?: AbortSignal;
  approvalPolicy?: DroidApprovalPolicy;
  onApprovalFeedback?: (feedback: DroidApprovalFeedback) => void;
  onToolCall?: (name: string) => void;
  onToolResult?: (name: string, isError: boolean) => void;
  onStatus?: (message: string) => void;
}

export async function runLiveDroidTurn(input: LiveDroidTurnInput): Promise<{
  openuiProgram: string;
  retried: boolean;
  approvalFeedback?: DroidApprovalFeedback;
}> {
  const existingSessionId = sessionRegistry.get(input.threadId);
  const resolvedCwd = input.cwd || getDefaultWorkspaceCwd();
  const mcpServer = buildMultimodalMcpServer(resolvedCwd);

  const askUserHandler: ClientAskUserHandler = async ({ questions }) => {
    input.onStatus?.("Waiting for your answer in the Q&A dialog…");
    const response = await requestDroidQuestion(
      input.threadId,
      {
        title: "Factory Droid needs your input",
        questions: questions.map((q) => ({
          index: q.index,
          header: q.topic || undefined,
          question: q.question,
          options: q.options.map((label, idx) => ({
            label,
            description: q.optionDescriptions?.[idx],
          })),
          multiSelect: Boolean(q.multiSelect),
        })),
      },
      input.signal,
    );

    if (response.outcome !== "accepted") {
      return { answers: [], cancelled: true };
    }

    return {
      answers: questions.map((q) => {
        const picked = response.answers[q.question] ?? [];
        const customNote = response.notes?.[q.question];
        const answer = picked.includes("Other") && customNote
          ? customNote
          : picked.join(", ") || q.options[0] || "";
        return { index: q.index, question: q.question, answer };
      }),
    };
  };

  let approvalFeedback: DroidApprovalFeedback | undefined;

  const outcomeForDecision = (
    decision: { outcome: "approved" | "changes_requested" | "cancelled"; feedback?: string },
    kind: DroidApprovalFeedback["kind"],
    phase?: DroidExecutionPhase,
  ): ToolConfirmationOutcome.ProceedOnce | ToolConfirmationOutcome.Cancel => {
    if (decision.outcome === "changes_requested" && decision.feedback) {
      approvalFeedback = { kind, phase, feedback: decision.feedback };
      input.onApprovalFeedback?.(approvalFeedback);
      input.onStatus?.(`Reviewer requested changes: ${decision.feedback}`);
    }
    return decision.outcome === "approved"
      ? ToolConfirmationOutcome.ProceedOnce
      : ToolConfirmationOutcome.Cancel;
  };

  const permissionHandler: ClientPermissionHandler = async ({ toolUses }) => {
    const specExit = toolUses.find(
      (item) => item.details.type === ToolConfirmationType.ExitSpecMode,
    );
    if (specExit && specExit.details.type === ToolConfirmationType.ExitSpecMode) {
      input.onStatus?.("Waiting for spec approval…");
      const decision = await requestDroidSpecApproval(
        input.threadId,
        {
          title: specExit.details.title || "Approve Droid’s proposed plan",
          planContent: specExit.details.plan,
        },
        input.signal,
      );
      return outcomeForDecision(decision, "spec_approval");
    }
    if (input.approvalPolicy) {
      const { phase, title, planContent } = input.approvalPolicy;
      input.onStatus?.(`Waiting for ${phase} approval…`);
      const toolSummary = toolUses.map((item) => {
        const details = item.details;
        const target =
          details.type === ToolConfirmationType.Execute
            ? details.fullCommand
            : "filePath" in details
              ? details.filePath
              : details.type;
        return `- ${item.toolUse.name}: ${target}`;
      });
      const decision = await requestDroidPhaseApproval(
        input.threadId,
        {
          phase,
          title: title ?? `Approve Droid phase: ${phase}`,
          planContent: [
            planContent ?? "Review the exact tool actions before this phase continues.",
            ...toolSummary,
          ].join("\n"),
        },
        input.signal,
      );
      return outcomeForDecision(decision, "phase_approval", phase);
    }
    return ToolConfirmationOutcome.ProceedOnce;
  };

  let session: DroidSession;
  if (existingSessionId) {
    session = await resumeSession(existingSessionId, {
      askUserHandler,
      permissionHandler,
    });
  } else {
    session = await createSession({
      cwd: resolvedCwd,
      modelId: input.modelId || undefined,
      autonomyLevel: mapAutonomy(input.autonomy),
      mcpServers: [mcpServer],
      askUserHandler,
      permissionHandler,
      systemPrompt: {
        type: "preset",
        preset: "droid",
        append: `\n\n${localSystemPrompt()}`,
      },
    });
    if (session.id) {
      sessionRegistry.set(input.threadId, session.id);
    }
  }

  const contextLines: string[] = [];
  if (input.attachment) {
    contextLines.push(
      `Attached file: ${input.attachment.name} (modality: ${input.attachment.modality}, url: ${input.attachment.url}, studio: ${input.attachment.studioComponent}). Summary: ${input.attachment.summary}`,
    );
  }
  if (input.uiSnapshotSummary) {
    contextLines.push(`Mounted UI controls snapshot: ${input.uiSnapshotSummary}`);
  }
  const fullPrompt = contextLines.length
    ? `${contextLines.join("\n")}\n\nUser request: ${input.prompt}`
    : input.prompt;

  const accumulator = new OpenUIOutputAccumulator();

  async function runOnePass(promptText: string) {
    for await (const msg of session.stream(promptText, { abortSignal: input.signal })) {
      if (msg.type === DroidMessageType.ToolCall) {
        input.onToolCall?.(msg.name);
      } else if (msg.type === DroidMessageType.ToolResult) {
        input.onToolResult?.(msg.toolUseId, Boolean(msg.isError));
      } else if (msg.type === DroidMessageType.Assistant) {
        accumulator.push(msg.text);
      } else if (msg.type === DroidMessageType.Result && !msg.success && !approvalFeedback) {
        throw new Error(msg.error?.message ?? `Droid turn ended with ${msg.subtype}`);
      }
    }
  }

  try {
    input.onStatus?.("Running Factory Droid session...");
    try {
      await runOnePass(fullPrompt);
    } catch (error) {
      if (!approvalFeedback) throw error;
      input.onStatus?.("Droid paused so the reviewer’s requested changes can be applied.");
    }

    let retried = false;
    if (accumulator.needsCorrection() && !input.signal?.aborted && !approvalFeedback) {
      retried = true;
      const correction = accumulator.correctionPrompt();
      accumulator.resetForCorrection();
      input.onStatus?.("Validating OpenUI Lang (parser-guided retry)...");
      await runOnePass(correction);
    }

    return {
      openuiProgram: accumulator.finish(),
      retried,
      ...(approvalFeedback ? { approvalFeedback } : {}),
    };
  } finally {
    cancelDroidInteractions(input.threadId);
    await session.close();
  }
}
