"use client";

import * as React from "react";
import { useTriggerAction } from "@openuidev/react-lang";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  Highlighter,
  Plus,
  ZoomIn,
} from "lucide-react";

export interface PdfHighlight {
  id: string;
  page: number;
  label: string;
  note: string;
  quote?: string;
  severity?: "info" | "warning" | "critical";
  color?: "amber" | "rose" | "sky" | "emerald";
  topPct?: number;
  leftPct?: number;
  widthPct?: number;
  heightPct?: number;
}

export interface PdfAnnotatorProps {
  src: string;
  title: string;
  initialPage?: number;
  highlights?: PdfHighlight[];
}

const COLOR_STYLES: Record<string, { box: string; pill: string; tag: string }> = {
  amber: {
    box: "border-amber-500/75 bg-amber-400/14 hover:bg-amber-400/22",
    pill: "bg-amber-500/12 text-amber-700 dark:text-amber-300 border-amber-500/25",
    tag: "bg-amber-950/90 text-amber-100",
  },
  rose: {
    box: "border-rose-500/75 bg-rose-500/14 hover:bg-rose-500/22",
    pill: "bg-rose-500/12 text-rose-700 dark:text-rose-300 border-rose-500/25",
    tag: "bg-rose-950/90 text-rose-100",
  },
  sky: {
    box: "border-sky-500/75 bg-sky-500/14 hover:bg-sky-500/22",
    pill: "bg-sky-500/12 text-sky-700 dark:text-sky-300 border-sky-500/25",
    tag: "bg-sky-950/90 text-sky-100",
  },
  emerald: {
    box: "border-emerald-500/75 bg-emerald-500/14 hover:bg-emerald-500/22",
    pill: "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/25",
    tag: "bg-emerald-950/90 text-emerald-100",
  },
};

export function PdfAnnotator({
  src,
  title,
  initialPage = 1,
  highlights: initialHighlights = [],
}: PdfAnnotatorProps) {
  const triggerAction = useTriggerAction();
  const canvasRef = React.useRef<HTMLCanvasElement | null>(null);
  const [numPages, setNumPages] = React.useState<number>(Math.max(1, initialPage));
  const [page, setPage] = React.useState<number>(Math.max(1, initialPage));
  const [zoom, setZoom] = React.useState<number>(100);
  const [activeTab, setActiveTab] = React.useState<string>("document");
  const [severityFilter, setSeverityFilter] = React.useState<string>("all");
  const [userHighlights, setUserHighlights] = React.useState<PdfHighlight[]>([]);
  const highlights = React.useMemo(
    () => [...initialHighlights, ...userHighlights],
    [initialHighlights, userHighlights],
  );
  const [selectedId, setSelectedId] = React.useState<string | null>(
    initialHighlights[0]?.id ?? null,
  );
  const [newLabel, setNewLabel] = React.useState("");
  const [newNote, setNewNote] = React.useState("");
  const [renderStatus, setRenderStatus] = React.useState<"loading" | "ready" | "error">("loading");
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [exportStatus, setExportStatus] = React.useState<string | null>(null);

  React.useEffect(() => {
    let cancelled = false;
    let renderTask: { cancel?: () => void; promise: Promise<void> } | null = null;

    async function renderPdfPage() {
      if (!src) return;
      setRenderStatus("loading");
      setErrorMsg(null);

      try {
        const pdfjs = await import("pdfjs-dist");
        pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";

        const loadingTask = pdfjs.getDocument({ url: src });
        const pdf = await loadingTask.promise;
        if (cancelled) return;

        setNumPages(pdf.numPages);
        const safePage = Math.min(Math.max(1, page), pdf.numPages);
        if (safePage !== page) setPage(safePage);

        const pdfPage = await pdf.getPage(safePage);
        if (cancelled) return;

        const scale = (zoom / 100) * 1.18;
        const viewport = pdfPage.getViewport({ scale });
        const canvas = canvasRef.current;
        if (!canvas) return;

        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        canvas.width = Math.floor(viewport.width * dpr);
        canvas.height = Math.floor(viewport.height * dpr);
        canvas.style.width = `${Math.floor(viewport.width)}px`;
        canvas.style.height = `${Math.floor(viewport.height)}px`;

        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

        renderTask = pdfPage.render({
          canvasContext: ctx,
          viewport,
          canvas,
        }) as unknown as { cancel?: () => void; promise: Promise<void> };
        await renderTask.promise;
        if (!cancelled) {
          setRenderStatus("ready");
        }
      } catch (err) {
        if (!cancelled) {
          setRenderStatus("error");
          setErrorMsg(err instanceof Error ? err.message : "Failed to render PDF page.");
        }
      }
    }

    void renderPdfPage();
    return () => {
      cancelled = true;
      renderTask?.cancel?.();
    };
  }, [src, page, zoom, activeTab]);

  const filteredHighlights = React.useMemo(() => {
    if (severityFilter === "all") return highlights;
    return highlights.filter((h) => (h.severity ?? "info") === severityFilter);
  }, [highlights, severityFilter]);

  const pageHighlights = React.useMemo(
    () => filteredHighlights.filter((h) => h.page === page),
    [filteredHighlights, page],
  );

  const selectedHighlight =
    filteredHighlights.find((h) => h.id === selectedId) ?? pageHighlights[0] ?? null;

  const handleAddHighlight = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newLabel.trim()) return;
    const item: PdfHighlight = {
      id: `user-${Date.now()}`,
      page,
      label: newLabel.trim(),
      note: newNote.trim() || "Reviewer annotation",
      severity: "info",
      color: "emerald",
      topPct: 24 + ((pageHighlights.length * 14) % 48),
      leftPct: 7.2,
      widthPct: 85.5,
      heightPct: 8.5,
    };
    setUserHighlights((prev) => [...prev, item]);
    setSelectedId(item.id);
    setNewLabel("");
    setNewNote("");
  };

  const handleExport = async () => {
    const payload = {
      title,
      src,
      exportedAt: new Date().toISOString(),
      highlights,
    };
    try {
      await fetch("/api/actions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "export-annotations", payload }),
      });
    } catch {
      // Non-blocking audit call
    }
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-annotations.json`;
    link.click();
    URL.revokeObjectURL(url);
    setExportStatus(`Exported ${highlights.length} annotations`);
  };

  return (
    <Card className="surface-raised border-0 ring-0" data-studio="PdfAnnotator">
      <CardHeader className="border-b border-border/70 pb-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge variant="secondary" className="gap-1 whitespace-nowrap font-mono text-[11px]">
                <FileText className="size-3" />
                PDF Annotator
              </Badge>
              <Badge variant="outline" className="whitespace-nowrap font-mono text-[11px] tabular-nums">
                Page {page} / {numPages}
              </Badge>
              <Badge variant="outline" className="whitespace-nowrap font-mono text-[11px] tabular-nums">
                {filteredHighlights.length} highlights
              </Badge>
            </div>
            <CardTitle className="text-base tracking-tight">{title}</CardTitle>
            <CardDescription className="text-xs">
              PDF.js canvas with clickable highlight regions, severity filtering, and reviewer pins.
            </CardDescription>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <Select
              aria-label="Highlight severity filter"
              value={severityFilter}
              onValueChange={(v) => setSeverityFilter(v ?? "all")}
            >
              <SelectTrigger size="sm" className="w-36" aria-label="Highlight severity filter">
                <SelectValue placeholder="All severities" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All severities</SelectItem>
                <SelectItem value="critical">Critical only</SelectItem>
                <SelectItem value="warning">Warning only</SelectItem>
                <SelectItem value="info">Info only</SelectItem>
              </SelectContent>
            </Select>
            <Button
              size="sm"
              variant="outline"
              className="active:scale-[0.97] transition-transform duration-150 ease-out"
              aria-label="Export PDF annotations"
              onClick={handleExport}
            >
              <Download className="size-3.5" />
              Export JSON
            </Button>
          </div>
        </div>
      </CardHeader>

      <CardContent className="pt-3.5">
        <Tabs
          value={activeTab}
          onValueChange={(val) => setActiveTab(val ?? "document")}
          aria-label="PDF studio view"
        >
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <TabsList>
              <TabsTrigger value="document">Document Canvas</TabsTrigger>
              <TabsTrigger value="annotations" className="tabular-nums">
                All Annotations ({filteredHighlights.length})
              </TabsTrigger>
            </TabsList>

            <div className="flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-1">
                <Button
                  size="icon-sm"
                  variant="outline"
                  aria-label="Previous PDF page"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  <ChevronLeft className="size-4" />
                </Button>
                <span className="min-w-16 text-center font-mono text-xs text-muted-foreground tabular-nums">
                  p. {page} / {numPages}
                </span>
                <Button
                  size="icon-sm"
                  variant="outline"
                  aria-label="Next PDF page"
                  disabled={page >= numPages}
                  onClick={() => setPage((p) => Math.min(numPages, p + 1))}
                >
                  <ChevronRight className="size-4" />
                </Button>
              </div>

              <div className="flex items-center gap-2">
                <ZoomIn className="size-3.5 text-muted-foreground" />
                <Slider
                  aria-label="PDF zoom"
                  className="w-24"
                  min={75}
                  max={150}
                  step={5}
                  value={[zoom]}
                  onValueChange={(v) => setZoom(Array.isArray(v) ? (v[0] ?? 100) : Number(v))}
                />
                <span className="w-10 font-mono text-xs text-muted-foreground tabular-nums">
                  {zoom}%
                </span>
              </div>
            </div>
          </div>

          <TabsContent value="document" className="mt-0">
            <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_328px]">
              <div className="code-scroll relative overflow-auto rounded-lg border border-border/80 bg-muted/45 p-3.5">
                <div className="relative mx-auto w-fit">
                  <canvas
                    ref={canvasRef}
                    className="block rounded-[4px] bg-white outline-1 -outline-offset-1 outline-black/10 dark:outline-white/10"
                    data-testid="pdf-canvas"
                  />
                  {renderStatus === "ready" &&
                    pageHighlights.map((hl) => {
                      const style = COLOR_STYLES[hl.color ?? "amber"] ?? COLOR_STYLES.amber;
                      const isSelected = selectedHighlight?.id === hl.id;
                      return (
                        <button
                          key={hl.id}
                          type="button"
                          onClick={() => setSelectedId(hl.id)}
                          aria-label={`Highlight ${hl.label}`}
                          style={{
                            top: `${hl.topPct ?? 24}%`,
                            left: `${hl.leftPct ?? 7.2}%`,
                            width: `${hl.widthPct ?? 85.5}%`,
                            height: `${hl.heightPct ?? 9}%`,
                          }}
                          className={`absolute cursor-pointer rounded-[3px] border transition-colors duration-150 ease-out ${style.box} ${
                            isSelected ? "ring-2 ring-foreground/80 ring-offset-1 ring-offset-white" : ""
                          }`}
                        >
                          <span
                            className={`pointer-events-none absolute -top-5 right-0 whitespace-nowrap rounded px-1.5 py-0.5 font-mono text-[10px] font-medium shadow-xs ${style.tag}`}
                          >
                            {hl.label}
                          </span>
                        </button>
                      );
                    })}
                </div>

                {renderStatus === "loading" && (
                  <div className="mt-3 text-center text-xs text-muted-foreground tabular-nums">
                    Rendering PDF page {page}…
                  </div>
                )}
                {renderStatus === "error" && (
                  <div className="mt-3 rounded-md border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive">
                    Could not render PDF ({errorMsg}).
                  </div>
                )}
              </div>

              <div className="flex flex-col gap-3">
                <div className="rounded-lg border border-border/80 bg-card p-3">
                  <div className="mb-2.5 flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5 text-xs font-semibold">
                      <Highlighter className="size-3.5 text-amber-500" />
                      Highlights
                    </span>
                    <span className="font-mono text-[10px] text-muted-foreground">
                      Click to jump
                    </span>
                  </div>
                  <div className="code-scroll max-h-76 space-y-2 overflow-y-auto pr-1">
                    {filteredHighlights.map((hl) => {
                      const style = COLOR_STYLES[hl.color ?? "amber"] ?? COLOR_STYLES.amber;
                      const active = selectedHighlight?.id === hl.id;
                      return (
                        <button
                          key={hl.id}
                          type="button"
                          onClick={() => {
                            setPage(hl.page);
                            setSelectedId(hl.id);
                          }}
                          className={`w-full rounded-md border p-2.5 text-left transition-colors duration-150 ease-out ${
                            active
                              ? "border-foreground/50 bg-accent/60"
                              : "border-border/75 hover:bg-muted/50"
                          }`}
                        >
                          <div className="mb-1 flex items-start justify-between gap-2">
                            <span className="min-w-0 text-xs font-medium leading-snug">
                              {hl.label}
                            </span>
                            <span
                              className={`shrink-0 whitespace-nowrap rounded-full border px-1.5 py-0.5 font-mono text-[10px] tabular-nums ${style.pill}`}
                            >
                              p.{hl.page} · {hl.severity ?? "info"}
                            </span>
                          </div>
                          <p className="text-xs leading-relaxed text-muted-foreground">{hl.note}</p>
                          {hl.quote && (
                            <p className="mt-1.5 border-l-2 border-border pl-2 font-mono text-[11px] leading-snug text-foreground/80">
                              “{hl.quote}”
                            </p>
                          )}
                        </button>
                      );
                    })}
                    {filteredHighlights.length === 0 && (
                      <p className="py-6 text-center text-xs text-muted-foreground">
                        No highlights match the current filter.
                      </p>
                    )}
                  </div>
                </div>

                <form
                  onSubmit={handleAddHighlight}
                  className="rounded-lg border border-border/80 bg-muted/30 p-3 space-y-2"
                >
                  <div className="text-xs font-semibold tabular-nums">
                    Add highlight on page {page}
                  </div>
                  <label htmlFor="pdf-hl-title" className="sr-only">
                    New highlight title
                  </label>
                  <Input
                    id="pdf-hl-title"
                    aria-label="New highlight title"
                    spellCheck={false}
                    autoComplete="off"
                    className="text-base md:text-xs"
                    placeholder="Title (e.g., Redis TTL risk)"
                    value={newLabel}
                    onChange={(e) => setNewLabel(e.target.value)}
                  />
                  <label htmlFor="pdf-hl-note" className="sr-only">
                    New highlight note
                  </label>
                  <Input
                    id="pdf-hl-note"
                    aria-label="New highlight note"
                    spellCheck={false}
                    autoComplete="off"
                    className="text-base md:text-xs"
                    placeholder="Reviewer note…"
                    value={newNote}
                    onChange={(e) => setNewNote(e.target.value)}
                  />
                  <div className="flex items-center gap-2 pt-0.5">
                    <Button
                      type="submit"
                      size="sm"
                      className="flex-1 active:scale-[0.97] transition-transform duration-150 ease-out"
                      aria-label="Add PDF highlight"
                    >
                      <Plus className="size-3.5" />
                      Pin to Page {page}
                    </Button>
                    {selectedHighlight && (
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        className="active:scale-[0.97] transition-transform duration-150 ease-out"
                        aria-label="Ask Droid about selected highlight"
                        onClick={() =>
                          triggerAction(
                            `Explain how to remediate PDF highlight "${selectedHighlight.label}" on page ${selectedHighlight.page}: ${selectedHighlight.note}`,
                          )
                        }
                      >
                        <ArrowUpRight className="size-3.5" />
                        Ask Droid
                      </Button>
                    )}
                  </div>
                  {exportStatus && (
                    <p
                      role="status"
                      className="text-[11px] text-emerald-700 dark:text-emerald-400"
                    >
                      {exportStatus}
                    </p>
                  )}
                </form>
              </div>
            </div>
          </TabsContent>

          <TabsContent value="annotations" className="mt-0">
            <div className="grid gap-2.5 sm:grid-cols-2">
              {filteredHighlights.map((hl) => (
                <div
                  key={hl.id}
                  className="rounded-lg border border-border/80 bg-card p-3 space-y-1.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="min-w-0 text-sm font-medium leading-snug">{hl.label}</span>
                    <Badge
                      variant={hl.severity === "critical" ? "destructive" : "secondary"}
                      className="shrink-0 whitespace-nowrap tabular-nums"
                    >
                      Page {hl.page} · {hl.severity ?? "info"}
                    </Badge>
                  </div>
                  <p className="text-xs leading-relaxed text-muted-foreground">{hl.note}</p>
                  <Button
                    size="xs"
                    variant="outline"
                    onClick={() => {
                      setPage(hl.page);
                      setSelectedId(hl.id);
                      setActiveTab("document");
                    }}
                  >
                    Jump to page {hl.page}
                  </Button>
                </div>
              ))}
            </div>
          </TabsContent>
        </Tabs>
      </CardContent>
    </Card>
  );
}
