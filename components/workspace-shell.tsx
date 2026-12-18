"use client";

import * as React from "react";
import Link from "next/link";
import { useTheme } from "next-themes";
import { Renderer } from "@openuidev/react-lang";
import { ThemeProvider as OpenUIThemeProvider } from "@openuidev/intelligent-ui-library";
import type { AgentComponent } from "@ui-sdk/react/agent";
import { library as openuiLibrary } from "@/src/lib/openui-library";
import { classifyFile, type Modality } from "@/lib/modality-router";
import { getUiAgent, getUiSnapshot, runUiAgentCommand } from "@/lib/ui-agent";
import type { UploadedFileMetadata } from "@/lib/file-store";
import { DroidInteractionDialog } from "@/components/droid-interaction-dialog";
import { ContextMaxWorkspace } from "@/components/contextmax-workspace";
import { useDroidInteraction } from "@/hooks/use-droid-interaction";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Switch } from "@/components/ui/switch";
import {
  AudioWaveform,
  Clapperboard,
  Code2,
  Command,
  Cpu,
  FileCode2,
  FileText,
  FolderGit2,
  Image as ImageIcon,
  Layers,
  MessageSquarePlus,
  Moon,
  Paperclip,
  Play,
  Send,
  Sun,
  Table2,
  Terminal,
  UploadCloud,
  Wand2,
  X,
} from "lucide-react";

interface DroidModelOption {
  id: string;
  displayName: string;
  provider?: string;
}

interface ToolTraceItem {
  name: string;
  status: "running" | "done" | "error";
  detail?: string;
}

interface WorkspaceThread {
  id: string;
  title: string;
  modality: Modality | "spec";
  prompt: string;
  openuiProgram: string;
  attachment?: UploadedFileMetadata;
  toolTrace: ToolTraceItem[];
  updatedAt: string;
}

interface SamplePreset {
  id: Modality | "spec";
  label: string;
  badge: string;
  prompt: string;
  agentHint: string;
  icon: React.ComponentType<{ className?: string }>;
}

const SAMPLE_PRESETS: SamplePreset[] = [
  {
    id: "pdf",
    label: "PDF Annotator",
    badge: "RFC PDF",
    prompt:
      "Review quarterly-architecture-brief.pdf and highlight SLO risks, security issues, and rollback gates.",
    agentHint: "filter to critical",
    icon: FileText,
  },
  {
    id: "code",
    label: "Diff Review + Spec",
    badge: "Git Diff",
    prompt:
      "Review the checkout hardening git diff for security/reliability issues and prepare an architecture sign-off card.",
    agentHint: "filter to high severity",
    icon: FileCode2,
  },
  {
    id: "image",
    label: "Image Inspector",
    badge: "PNG Crop",
    prompt:
      "Inspect telemetry-dashboard-ui.png, pin visual anomalies, and enable interactive cropping.",
    agentHint: "switch to crop mode",
    icon: ImageIcon,
  },
  {
    id: "data",
    label: "Data Workbench",
    badge: "CSV Grid",
    prompt:
      "Profile api-latency-metrics.csv in a sortable/filterable DataWorkbench with a p99 latency chart.",
    agentHint: "switch to chart view",
    icon: Table2,
  },
  {
    id: "video",
    label: "Video Studio",
    badge: "MP4 ffmpeg",
    prompt:
      "Open deploy-walkthrough.mp4 with clickable chapters and ffmpeg clip extraction.",
    agentHint: "extract clip",
    icon: Clapperboard,
  },
  {
    id: "audio",
    label: "Audio Workbench",
    badge: "WAV Wave",
    prompt:
      "Load incident-standup.wav with interactive waveform, synced transcript, and trim export.",
    agentHint: "filter rows security",
    icon: AudioWaveform,
  },
  {
    id: "spec",
    label: "Spec Decision",
    badge: "RFC Gates",
    prompt:
      "Create an architecture SpecDecisionCard for RFC-2026-14 regional idempotency.",
    agentHint: "approve spec",
    icon: Layers,
  },
];

const emptySubscribe = () => () => {};

function DroidStudiosWorkspace() {
  const { resolvedTheme, setTheme } = useTheme();
  const mounted = React.useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false,
  );

  // Left rail workspace settings
  const [workspacePath, setWorkspacePath] = React.useState("");
  const [models, setModels] = React.useState<DroidModelOption[]>([
    { id: "claude-sonnet-4-5-20250929", displayName: "Claude Sonnet 4.5" },
    { id: "gpt-5.3-codex", displayName: "GPT-5.3 Codex" },
    { id: "gemini-3-pro", displayName: "Gemini 3 Pro" },
  ]);
  const [modelSource, setModelSource] = React.useState<"live" | "fallback">("fallback");
  const [hasCredentials, setHasCredentials] = React.useState(false);
  const [selectedModel, setSelectedModel] = React.useState("claude-sonnet-4-5-20250929");
  const [autonomy, setAutonomy] = React.useState<"low" | "medium" | "high">("medium");
  const [demoMode, setDemoMode] = React.useState(true);

  // Threads & streaming state
  const [threads, setThreads] = React.useState<WorkspaceThread[]>([]);
  const [activeThreadId, setActiveThreadId] = React.useState<string | null>(null);
  const [promptInput, setPromptInput] = React.useState("");
  const [pendingUpload, setPendingUpload] = React.useState<UploadedFileMetadata | null>(null);
  const [isDragging, setIsDragging] = React.useState(false);
  const [isStreaming, setIsStreaming] = React.useState(false);
  const [streamStatus, setStreamStatus] = React.useState<string | null>(null);
  const [showRawOpenUI, setShowRawOpenUI] = React.useState(false);

  // @ui-sdk/react/agent createAgent() live UI control state
  const [agentCommand, setAgentCommand] = React.useState("");
  const [agentFeedback, setAgentFeedback] = React.useState<{
    ok: boolean;
    text: string;
  } | null>(null);
  const [agentControls, setAgentControls] = React.useState<AgentComponent[]>([]);
  const [showSnapshotDrawer, setShowSnapshotDrawer] = React.useState(false);

  const fileInputRef = React.useRef<HTMLInputElement | null>(null);

  const activeThread = React.useMemo(
    () => threads.find((t) => t.id === activeThreadId) ?? null,
    [threads, activeThreadId],
  );

  const handleInteractionResolved = React.useCallback((summary: string) => {
    setAgentFeedback({ ok: true, text: summary });
  }, []);

  const {
    interaction: pendingInteraction,
    error: interactionError,
    submitting: interactionSubmitting,
    respond: respondToInteraction,
    simulate: simulateInteraction,
  } = useDroidInteraction(activeThreadId ?? undefined, handleInteractionResolved);

  // Initialize createAgent() singleton once on client and refresh snapshot periodically
  React.useEffect(() => {
    getUiAgent();
    const refresh = () => setAgentControls(getUiSnapshot());
    const initial = window.setTimeout(refresh, 120);
    const timer = window.setInterval(refresh, 1500);
    return () => {
      window.clearTimeout(initial);
      window.clearInterval(timer);
    };
  }, []);

  // Load models & workspace defaults from /api/models
  React.useEffect(() => {
    let active = true;
    void fetch("/api/models")
      .then((r) => r.json())
      .then(
        (data: {
          models?: DroidModelOption[];
          source?: "live" | "fallback";
          hasCredentials?: boolean;
          defaultWorkspace?: string;
        }) => {
          if (!active) return;
          if (data.models?.length) {
            setModels(data.models);
            setSelectedModel(data.models[0]!.id);
          }
          if (data.source) setModelSource(data.source);
          if (typeof data.hasCredentials === "boolean") {
            setHasCredentials(data.hasCredentials);
          }
          if (data.defaultWorkspace) setWorkspacePath(data.defaultWorkspace);
        },
      )
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const runStudioTurn = React.useCallback(
    async (opts: {
      prompt: string;
      explicitModality?: Modality | "spec";
      attachment?: UploadedFileMetadata | null;
      titleOverride?: string;
      reuseThreadId?: string;
    }) => {
      const threadId = opts.reuseThreadId ?? crypto.randomUUID();
      const modality = opts.explicitModality ?? opts.attachment?.modality ?? "code";
      const title =
        opts.titleOverride ??
        opts.attachment?.name ??
        (opts.prompt.length > 42 ? `${opts.prompt.slice(0, 42)}…` : opts.prompt);

      setThreads((prev) => {
        const exists = prev.some((t) => t.id === threadId);
        if (exists) {
          return prev.map((t) =>
            t.id === threadId
              ? {
                  ...t,
                  prompt: opts.prompt,
                  openuiProgram: "",
                  toolTrace: [],
                  attachment: opts.attachment ?? t.attachment,
                  updatedAt: new Date().toLocaleTimeString([], {
                    hour: "2-digit",
                    minute: "2-digit",
                  }),
                }
              : t,
          );
        }
        return [
          {
            id: threadId,
            title,
            modality,
            prompt: opts.prompt,
            openuiProgram: "",
            attachment: opts.attachment ?? undefined,
            toolTrace: [],
            updatedAt: new Date().toLocaleTimeString([], {
              hour: "2-digit",
              minute: "2-digit",
            }),
          },
          ...prev,
        ];
      });
      setActiveThreadId(threadId);
      setAgentFeedback(null);
      setIsStreaming(true);
      setStreamStatus("Streaming studio…");

      const snapshotSummary = getUiSnapshot()
        .slice(0, 12)
        .map((c) => `${c.component}(${c.label ?? c.ref})`)
        .join(", ");

      try {
        const response = await fetch("/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            threadId,
            prompt: opts.prompt,
            demoMode,
            cwd: workspacePath || undefined,
            modelId: selectedModel,
            autonomy,
            attachment: opts.attachment ?? undefined,
            explicitModality: opts.explicitModality,
            uiSnapshotSummary: snapshotSummary,
          }),
        });

        if (!response.ok || !response.body) {
          throw new Error(`Chat API failed (${response.status})`);
        }

        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";

        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });

          const parts = buffer.split("\n\n");
          buffer = parts.pop() ?? "";

          for (const part of parts) {
            const line = part.trim();
            if (!line.startsWith("data:")) continue;
            const raw = line.slice(5).trim();
            if (!raw || raw === "[DONE]") continue;

            const evt = JSON.parse(raw) as {
              type: string;
              name?: string;
              detail?: string;
              ok?: boolean;
              message?: string;
              delta?: string;
              program?: string;
            };

            if (evt.type === "status" && evt.message) {
              setStreamStatus(evt.message);
            } else if (evt.type === "tool_call" && evt.name) {
              setThreads((prev) =>
                prev.map((t) =>
                  t.id === threadId
                    ? {
                        ...t,
                        toolTrace: [
                          ...t.toolTrace,
                          { name: evt.name!, status: "running", detail: evt.detail },
                        ],
                      }
                    : t,
                ),
              );
            } else if (evt.type === "tool_result" && evt.name) {
              setThreads((prev) =>
                prev.map((t) =>
                  t.id === threadId
                    ? {
                        ...t,
                        toolTrace: t.toolTrace.map((item) =>
                          item.name === evt.name
                            ? {
                                ...item,
                                status: evt.ok === false ? "error" : "done",
                                detail: evt.detail ?? item.detail,
                              }
                            : item,
                        ),
                      }
                    : t,
                ),
              );
            } else if (evt.type === "openui_delta" && evt.delta) {
              setThreads((prev) =>
                prev.map((t) =>
                  t.id === threadId
                    ? { ...t, openuiProgram: t.openuiProgram + evt.delta }
                    : t,
                ),
              );
            } else if (evt.type === "openui_done" && evt.program) {
              setThreads((prev) =>
                prev.map((t) =>
                  t.id === threadId ? { ...t, openuiProgram: evt.program! } : t,
                ),
              );
            }
          }
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Failed to stream OpenUI studio.";
        setStreamStatus(msg);
      } finally {
        setIsStreaming(false);
        setTimeout(() => setAgentControls(getUiSnapshot()), 250);
      }
    },
    [demoMode, workspacePath, selectedModel, autonomy],
  );

  // Launch the hero PDF Annotator studio on first load so the canvas is alive immediately
  const didBootRef = React.useRef(false);
  React.useEffect(() => {
    if (didBootRef.current) return;
    didBootRef.current = true;
    const hero = SAMPLE_PRESETS[0]!;
    void runStudioTurn({
      prompt: hero.prompt,
      explicitModality: hero.id,
      titleOverride: hero.label,
    });
  }, [runStudioTurn]);

  const handleFileUpload = async (file: File) => {
    const classified = classifyFile(file.name, file.size, file.type);
    setStreamStatus(`Uploading ${file.name} (${classified.studioComponent})…`);
    const formData = new FormData();
    formData.append("file", file);

    try {
      const res = await fetch("/api/upload", { method: "POST", body: formData });
      const data = (await res.json()) as {
        ok?: boolean;
        file?: UploadedFileMetadata;
        error?: string;
      };
      if (!res.ok || !data.file) {
        setStreamStatus(data.error ?? "Upload failed.");
        return;
      }
      setPendingUpload(data.file);
      await runStudioTurn({
        prompt: `Inspect dropped file ${data.file.name} in ${data.file.studioComponent}.`,
        attachment: data.file,
        explicitModality: data.file.modality,
        titleOverride: data.file.name,
      });
      setPendingUpload(null);
    } catch (err) {
      setStreamStatus(err instanceof Error ? err.message : "Upload failed.");
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) void handleFileUpload(file);
  };

  const handlePromptSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!promptInput.trim() && !pendingUpload) return;
    const text = promptInput.trim() || `Inspect ${pendingUpload?.name ?? "file"}`;
    setPromptInput("");
    void runStudioTurn({
      prompt: text,
      attachment: pendingUpload,
    });
    setPendingUpload(null);
  };

  const handleRunAgentUiCommand = async (cmdOverride?: string) => {
    const cmd = (cmdOverride ?? agentCommand).trim();
    if (!cmd) return;
    const res = await runUiAgentCommand(cmd);
    setAgentFeedback({
      ok: res.ok,
      text: res.ok
        ? `Executed: ${res.description}`
        : `${res.description} ${res.error ?? ""}`.trim(),
    });
    setAgentControls(getUiSnapshot());
    if (!cmdOverride) setAgentCommand("");
  };

  const activePreset = SAMPLE_PRESETS.find((p) => p.id === activeThread?.modality);
  const openuiMode: "light" | "dark" =
    mounted && resolvedTheme === "dark" ? "dark" : "light";

  return (
    <div
      className="flex h-full w-full overflow-hidden bg-background text-foreground"
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragging(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setIsDragging(false);
      }}
      onDrop={handleDrop}
    >
      {/* Left Workspace Rail */}
      <aside className="flex w-72 shrink-0 flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground">
        <div className="flex h-12 shrink-0 items-center justify-between border-b border-sidebar-border px-3.5">
          <div className="flex items-center gap-2">
            <div className="flex size-6 items-center justify-center rounded-md bg-foreground text-background">
              <Command className="size-3.5" />
            </div>
            <div className="min-w-0">
              <div className="text-sm font-semibold tracking-tight leading-none">
                openui-droid
              </div>
              <div className="mt-0.5 font-mono text-[10px] text-muted-foreground leading-none">
                Factory Droid · OpenUI
              </div>
            </div>
          </div>

          <Button
            size="icon-sm"
            variant="ghost"
            className="relative before:absolute before:-inset-1.5 active:scale-[0.96] transition-transform duration-150 ease-out"
            aria-label="Toggle color theme"
            title="Toggle light/dark theme (press D)"
            onClick={() => setTheme(openuiMode === "dark" ? "light" : "dark")}
          >
            {openuiMode === "dark" ? <Sun className="size-4" /> : <Moon className="size-4" />}
          </Button>
        </div>

        <div className="flex-1 space-y-3.5 overflow-y-auto px-3 py-3">
          {/* Interactive Demo Mode toggle */}
          <div className="rounded-lg border border-sidebar-border bg-card p-2.5 space-y-1">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="demo-mode-switch"
                className="text-xs font-medium select-none cursor-pointer"
              >
                Interactive Demo Mode
              </label>
              <Switch
                id="demo-mode-switch"
                aria-label="Interactive demo mode"
                checked={demoMode}
                onCheckedChange={(checked) => setDemoMode(checked)}
              />
            </div>
            <p className="text-[11px] leading-snug text-muted-foreground">
              {demoMode
                ? "Zero-setup replay with bundled & dropped files."
                : hasCredentials
                  ? "Live @factory/droid-sdk with in-process MCP tools."
                  : "Add FACTORY_API_KEY in .env.local for live Droid SDK."}
            </p>
            {demoMode && activeThreadId && (
              <div className="flex items-center gap-1.5 pt-1">
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  data-testid="simulate-qa-btn"
                  className="h-6 flex-1 text-[11px]"
                  onClick={() => void simulateInteraction("question")}
                >
                  Mid-Turn Q&amp;A
                </Button>
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  data-testid="simulate-spec-btn"
                  className="h-6 flex-1 text-[11px]"
                  onClick={() => void simulateInteraction("spec_approval")}
                >
                  Spec Approval
                </Button>
              </div>
            )}
          </div>

          {/* Workspace Config */}
          <div className="space-y-2">
            <div className="space-y-1">
              <label
                htmlFor="workspace-path-input"
                className="flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground"
              >
                <FolderGit2 className="size-3" />
                Workspace Path
              </label>
              <Input
                id="workspace-path-input"
                aria-label="Workspace path"
                spellCheck={false}
                autoComplete="off"
                className="h-7 font-mono text-[11px]"
                value={workspacePath}
                onChange={(e) => setWorkspacePath(e.target.value)}
                placeholder="/path/to/repo"
              />
            </div>

            <div className="grid grid-cols-1 gap-2">
              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1 text-[11px] font-medium text-muted-foreground">
                    <Cpu className="size-3" />
                    Droid Model
                  </span>
                  <span className="font-mono text-[10px] text-muted-foreground">
                    {modelSource === "live" ? "listModels()" : "defaults"}
                  </span>
                </div>
                <Select
                  aria-label="Droid model selector"
                  value={selectedModel}
                  onValueChange={(v) => v && setSelectedModel(v)}
                >
                  <SelectTrigger size="sm" className="w-full" aria-label="Droid model selector">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {models.map((m) => (
                      <SelectItem key={m.id} value={m.id}>
                        {m.displayName}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1">
                <span className="text-[11px] font-medium text-muted-foreground">
                  Autonomy Level
                </span>
                <Select
                  aria-label="Autonomy selector"
                  value={autonomy}
                  onValueChange={(v) =>
                    setAutonomy((v as "low" | "medium" | "high") ?? "medium")
                  }
                >
                  <SelectTrigger size="sm" className="w-full" aria-label="Autonomy selector">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="low">Low (read &amp; propose)</SelectItem>
                    <SelectItem value="medium">Medium (edit + test)</SelectItem>
                    <SelectItem value="high">High (autonomous)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
          </div>

          <Separator />

          {/* Universal File-Drop Zone */}
          <div className="space-y-2">
            <span className="block text-[10px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">
              Studios &amp; File Drop
            </span>
            <input
              ref={fileInputRef}
              type="file"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleFileUpload(file);
                e.target.value = "";
              }}
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className={`flex w-full flex-col items-center justify-center gap-1 rounded-lg border border-dashed px-3 py-2.5 text-center transition-[background-color,border-color] duration-150 ease-out active:scale-[0.98] ${
                isDragging
                  ? "border-foreground bg-accent"
                  : "border-sidebar-border bg-card hover:bg-accent/60"
              }`}
            >
              <UploadCloud className="size-4 text-muted-foreground" />
              <span className="text-xs font-medium">Drop any file or click to upload</span>
              <span className="font-mono text-[10px] text-muted-foreground">
                PDF · PNG · WAV · MP4 · CSV · Code
              </span>
            </button>

            {/* Quick-Launch Sample Studios */}
            <nav aria-label="Studio presets" className="grid grid-cols-1 gap-0.5 pt-0.5">
              {SAMPLE_PRESETS.map((preset) => {
                const Icon = preset.icon;
                const isCurrent = activeThread?.modality === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    data-testid={`studio-preset-${preset.id}`}
                    aria-current={isCurrent ? "page" : undefined}
                    onClick={() =>
                      void runStudioTurn({
                        prompt: preset.prompt,
                        explicitModality: preset.id,
                        titleOverride: preset.label,
                      })
                    }
                    className={`flex h-8 items-center justify-between rounded-md px-2.5 text-left text-xs font-medium transition-colors duration-150 ease-out active:scale-[0.98] ${
                      isCurrent
                        ? "bg-sidebar-accent text-sidebar-accent-foreground"
                        : "text-muted-foreground hover:bg-sidebar-accent/60 hover:text-foreground"
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <Icon className="size-3.5 shrink-0" />
                      <span className="truncate">{preset.label}</span>
                    </span>
                    <span className="ml-2 shrink-0 whitespace-nowrap font-mono text-[10px] opacity-65">
                      {preset.badge}
                    </span>
                  </button>
                );
              })}
            </nav>
          </div>

          <Separator />

          {/* Thread History */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-semibold uppercase tracking-[0.06em] text-muted-foreground tabular-nums">
                Threads ({threads.length})
              </span>
              <Button
                size="icon-xs"
                variant="ghost"
                aria-label="New workspace thread"
                onClick={() => {
                  setActiveThreadId(null);
                  setPromptInput("");
                }}
              >
                <MessageSquarePlus className="size-3.5" />
              </Button>
            </div>

            <div className="space-y-0.5">
              {threads.map((thread) => (
                <button
                  key={thread.id}
                  type="button"
                  onClick={() => {
                    setActiveThreadId(thread.id);
                    setAgentFeedback(null);
                  }}
                  className={`flex h-7 w-full items-center justify-between rounded-md px-2 text-left text-xs font-medium transition-colors duration-150 ease-out ${
                    thread.id === activeThreadId
                      ? "bg-sidebar-accent text-sidebar-accent-foreground"
                      : "text-muted-foreground hover:bg-sidebar-accent/50 hover:text-foreground"
                  }`}
                >
                  <span className="truncate">{thread.title}</span>
                  <span className="ml-2 shrink-0 whitespace-nowrap font-mono text-[10px] opacity-65 tabular-nums">
                    {thread.updatedAt}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      </aside>

      {/* Main Generative-UI Canvas */}
      <main className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {/* Compact Single-Row Top Toolbar (48px) */}
        <header className="flex h-12 shrink-0 items-center justify-between gap-3 border-b border-border bg-card px-4">
          <div className="flex min-w-0 items-center gap-2.5">
            <span
              className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-border bg-muted/60 px-2 py-0.5 font-mono text-[10px] font-medium ${
                demoMode ? "text-muted-foreground" : "text-emerald-600 dark:text-emerald-400"
              }`}
            >
              <span
                className={`size-1.5 rounded-full ${
                  isStreaming
                    ? "animate-pulse bg-amber-500"
                    : demoMode
                      ? "bg-foreground/50"
                      : "bg-emerald-500"
                }`}
              />
              {demoMode ? "DEMO" : "LIVE"}
            </span>
            {activeThread && (
              <h1 className="truncate text-sm font-semibold tracking-tight">
                {activeThread.title}
              </h1>
            )}
            {activeThread && activeThread.toolTrace.length > 0 && (
              <div className="hidden items-center gap-1.5 overflow-hidden xl:flex">
                <span className="text-border">·</span>
                {activeThread.toolTrace.map((t, i) => (
                  <span
                    key={`${t.name}-${i}`}
                    title={t.detail ?? t.name}
                    className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded bg-muted/70 px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground"
                  >
                    <span
                      className={`size-1.5 rounded-full ${
                        t.status === "running"
                          ? "animate-pulse bg-amber-500"
                          : t.status === "error"
                            ? "bg-rose-500"
                            : "bg-emerald-500"
                      }`}
                    />
                    {t.name}
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Integrated Live createAgent() UI Command Bar */}
          <div className="flex shrink-0 items-center gap-1.5">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleRunAgentUiCommand();
              }}
              className="flex h-7 items-center gap-1.5 rounded-md border border-input bg-background pl-2 pr-1 focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/30"
            >
              <Wand2 className="size-3 shrink-0 text-muted-foreground" />
              <input
                aria-label="Agent UI control command"
                data-testid="agent-ui-input"
                spellCheck={false}
                autoComplete="off"
                className="w-36 bg-transparent text-xs outline-none placeholder:text-muted-foreground lg:w-44"
                placeholder={
                  activePreset ? `“${activePreset.agentHint}”` : "Drive UI…"
                }
                value={agentCommand}
                onChange={(e) => setAgentCommand(e.target.value)}
              />
              <Button
                type="submit"
                size="xs"
                variant="secondary"
                data-testid="agent-ui-run"
                aria-label="Run UI agent command"
                className="h-5 px-2 text-[11px]"
              >
                Run
              </Button>
            </form>

            {activePreset && (
              <Button
                size="xs"
                variant="outline"
                data-testid="agent-ui-quick-btn"
                className="h-7 whitespace-nowrap"
                onClick={() => void handleRunAgentUiCommand(activePreset.agentHint)}
              >
                <Play className="size-3" />
                {activePreset.agentHint}
              </Button>
            )}

            <Button
              size="xs"
              variant={showSnapshotDrawer ? "secondary" : "ghost"}
              className="h-7 whitespace-nowrap tabular-nums"
              aria-label="Inspect ui-sdk agent snapshot"
              aria-expanded={showSnapshotDrawer}
              onClick={() => {
                setAgentControls(getUiSnapshot());
                setShowSnapshotDrawer((s) => !s);
              }}
            >
              <Terminal className="size-3.5" />
              {agentControls.length}
            </Button>

            <Button
              size="xs"
              variant={showRawOpenUI ? "secondary" : "ghost"}
              className="h-7 whitespace-nowrap"
              aria-label="Toggle raw OpenUI Lang source"
              aria-expanded={showRawOpenUI}
              onClick={() => setShowRawOpenUI((v) => !v)}
            >
              <Code2 className="size-3.5" />
              Lang
            </Button>
          </div>
        </header>

        {/* Optional Single Compact Utility Strip (only when feedback or snapshot drawer is open) */}
        {(agentFeedback || showSnapshotDrawer) && (
          <div className="shrink-0 border-b border-border bg-muted/50 px-4 py-1.5 space-y-2">
            {agentFeedback && (
              <div
                data-testid="agent-ui-feedback"
                role="status"
                aria-live="polite"
                className={`flex items-center justify-between gap-2 text-xs ${
                  agentFeedback.ok
                    ? "text-emerald-700 dark:text-emerald-400"
                    : "text-amber-700 dark:text-amber-400"
                }`}
              >
                <span className="truncate font-mono text-[11px]">
                  createAgent() → {agentFeedback.text}
                </span>
                <button
                  type="button"
                  aria-label="Dismiss agent feedback"
                  className="relative inline-flex shrink-0 items-center text-muted-foreground hover:text-foreground before:absolute before:-inset-2"
                  onClick={() => setAgentFeedback(null)}
                >
                  <X className="size-3.5" />
                </button>
              </div>
            )}

            {showSnapshotDrawer && (
              <div className="code-scroll max-h-40 overflow-auto rounded-md border border-border bg-card p-2.5 font-mono text-[11px]">
                <div className="mb-1 text-[10px] font-semibold uppercase tracking-[0.05em] text-muted-foreground tabular-nums">
                  @ui-sdk/react/agent · agent.snapshot() ({agentControls.length} controls)
                </div>
                <pre className="whitespace-pre-wrap text-[11px] text-muted-foreground">
                  {JSON.stringify(
                    agentControls.map((c) => ({
                      ref: c.ref,
                      component: c.component,
                      label: c.label,
                      value: c.value,
                      actions: c.actions,
                    })),
                    null,
                    2,
                  )}
                </pre>
              </div>
            )}
          </div>
        )}

        {/* Main Studio Viewport — canvas owns maximum height */}
        <div className="flex-1 overflow-y-auto px-5 py-4">
          <div className="mx-auto max-w-6xl space-y-4">
            {activeThread?.openuiProgram ? (
              <OpenUIThemeProvider mode={openuiMode}>
                <div className="openui-canvas" data-testid="openui-canvas">
                  <Renderer
                    response={activeThread.openuiProgram}
                    library={openuiLibrary}
                    isStreaming={isStreaming}
                    onAction={(evt) => {
                      const msg =
                        typeof evt === "object" && evt && "humanFriendlyMessage" in evt
                          ? String(
                              (evt as { humanFriendlyMessage?: string }).humanFriendlyMessage ?? "",
                            )
                          : "";
                      if (msg) {
                        void runStudioTurn({
                          prompt: msg,
                          reuseThreadId: activeThread.id,
                        });
                      }
                    }}
                  />
                </div>
              </OpenUIThemeProvider>
            ) : (
              <Card className="surface-raised border-0 p-10 text-center">
                <p className="text-sm font-medium">
                  Drop a file or pick a studio from the left rail
                </p>
                <p className="mx-auto mt-1 max-w-md text-xs text-muted-foreground">
                  Factory Droid streams the interactive OpenUI studio for PDFs, code diffs, images,
                  audio, video, or CSV datasets.
                </p>
                {streamStatus && (
                  <p className="mt-3 font-mono text-[11px] text-muted-foreground">{streamStatus}</p>
                )}
              </Card>
            )}

            {showRawOpenUI && activeThread?.openuiProgram && (
              <div className="rounded-xl border border-border bg-card p-3">
                <div className="mb-1.5 font-mono text-[11px] font-semibold text-muted-foreground">
                  Validated OpenUI Lang Program
                </div>
                <pre className="code-scroll max-h-72 overflow-auto font-mono text-xs leading-relaxed text-foreground/85">
                  {activeThread.openuiProgram}
                </pre>
              </div>
            )}
          </div>
        </div>

        {/* Compact Bottom Prompt Bar */}
        <footer className="shrink-0 border-t border-border bg-card px-4 py-2.5">
          <form
            onSubmit={handlePromptSubmit}
            className="mx-auto flex max-w-6xl items-center gap-2"
          >
            <Button
              type="button"
              size="icon-sm"
              variant="outline"
              aria-label="Attach file to workspace"
              onClick={() => fileInputRef.current?.click()}
            >
              <Paperclip className="size-4" />
            </Button>
            <Input
              aria-label="Ask Factory Droid to generate a studio"
              spellCheck={false}
              autoComplete="off"
              className="flex-1 text-base md:text-sm"
              placeholder="Ask Droid anything or drop a file (e.g., “Review checkout git diff”, “Profile latency CSV”)…"
              value={promptInput}
              onChange={(e) => setPromptInput(e.target.value)}
            />
            <Button
              type="submit"
              size="sm"
              disabled={isStreaming}
              className="active:scale-[0.97] transition-transform duration-150 ease-out"
              aria-label="Send prompt to Droid"
            >
              <Send className="size-3.5" />
              {isStreaming ? "Streaming…" : "Generate UI"}
            </Button>
          </form>
        </footer>
      </main>

      {/* Mid-Turn Q&A & Spec Approval Dialog */}
      {pendingInteraction && (
        <DroidInteractionDialog
          key={pendingInteraction.id}
          interaction={pendingInteraction}
          error={interactionError}
          submitting={interactionSubmitting}
          onRespond={respondToInteraction}
        />
      )}

      {/* Drag Overlay */}
      {isDragging && (
        <div
          style={{ zIndex: "var(--z-overlay)" }}
          className="pointer-events-none fixed inset-0 flex items-center justify-center bg-background/85"
        >
          <div className="surface-raised rounded-xl border border-dashed border-foreground/40 bg-card px-10 py-8 text-center">
            <UploadCloud className="mx-auto size-9 text-foreground" />
            <div className="mt-2 text-base font-semibold">
              Drop file to launch its OpenUI Studio
            </div>
            <p className="mt-1 text-xs text-muted-foreground">
              Routed to PdfAnnotator, ImageInspector, AudioWorkbench, VideoStudio, DataWorkbench, or
              DiffReviewStudio
            </p>
          </div>
        </div>
      )}
    </div>
  );
}

export function WorkspaceShell() {
  const [mode, setMode] = React.useState<"contextmax" | "droid">("contextmax");
  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-background text-foreground">
      <header className="flex h-12 shrink-0 items-center justify-between border-b border-border bg-card px-4">
        <div className="flex items-center gap-2">
          <div className="flex size-6 items-center justify-center rounded-md bg-foreground font-mono text-[11px] font-bold text-background">S</div>
          <span className="text-sm font-semibold tracking-[-0.02em]">savant-oss</span>
          <span className="hidden font-mono text-[10px] text-muted-foreground sm:inline">SubQ Savant 1.4 + Factory Droid</span>
        </div>
        <div className="flex items-center gap-3">
          <Link href="/showcase" className="text-xs font-medium text-muted-foreground transition-colors hover:text-foreground">Live Showcase</Link>
          <nav aria-label="Workspace mode" className="flex rounded-lg border border-border bg-muted/30 p-0.5">
            <button type="button" aria-pressed={mode === "contextmax"} onClick={() => setMode("contextmax")} className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${mode === "contextmax" ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"}`}>ContextMax OSS</button>
            <button type="button" aria-pressed={mode === "droid"} onClick={() => setMode("droid")} className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${mode === "droid" ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"}`}>Droid Studios</button>
          </nav>
        </div>
      </header>
      <div className="min-h-0 flex-1">{mode === "contextmax" ? <ContextMaxWorkspace /> : <DroidStudiosWorkspace />}</div>
    </div>
  );
}
