"use client";

import * as React from "react";
import { useTriggerAction } from "@openuidev/react-lang";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Slider } from "@/components/ui/slider";
import { ArrowUpRight, Clapperboard, Download, Pause, Play, Scissors, SkipBack, SkipForward } from "lucide-react";

export interface VideoChapter {
  id: string;
  title: string;
  startSec: number;
  endSec: number;
  summary: string;
  severity?: "info" | "warning" | "critical";
}

export interface VideoStudioProps {
  src: string;
  title: string;
  durationSec?: number;
  chapters?: VideoChapter[];
}

function fmt(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
}

export function VideoStudio({
  src,
  title,
  durationSec: initialDuration = 12,
  chapters = [],
}: VideoStudioProps) {
  const triggerAction = useTriggerAction();
  const videoRef = React.useRef<HTMLVideoElement | null>(null);
  const [duration, setDuration] = React.useState(initialDuration);
  const [currentTime, setCurrentTime] = React.useState(0);
  const [isPlaying, setIsPlaying] = React.useState(false);
  const [activeChapterId, setActiveChapterId] = React.useState<string | null>(
    chapters[0]?.id ?? null,
  );
  const [clipRange, setClipRange] = React.useState<[number, number]>([
    chapters[0]?.startSec ?? 0,
    chapters[0]?.endSec ?? Math.min(initialDuration, 4),
  ]);
  const [extracting, setExtracting] = React.useState(false);
  const [clipOutput, setClipOutput] = React.useState<{
    url?: string;
    message: string;
    error?: boolean;
  } | null>(null);

  const togglePlay = () => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) {
      void v.play().catch(() => {});
    } else {
      v.pause();
    }
  };

  const jumpTo = (sec: number) => {
    const clamped = Math.max(0, Math.min(duration, sec));
    setCurrentTime(clamped);
    if (videoRef.current) videoRef.current.currentTime = clamped;
  };

  const selectChapter = (ch: VideoChapter) => {
    setActiveChapterId(ch.id);
    setClipRange([ch.startSec, ch.endSec]);
    jumpTo(ch.startSec);
  };

  const handleExtractClip = async () => {
    setExtracting(true);
    setClipOutput(null);
    try {
      const res = await fetch("/api/actions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "extract-clip",
          payload: {
            src,
            startSec: clipRange[0],
            endSec: clipRange[1],
            kind: "video",
          },
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        clipUrl?: string;
        message?: string;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        setClipOutput({
          error: true,
          message: data.error ?? data.message ?? "ffmpeg clip extraction failed",
        });
      } else {
        setClipOutput({
          url: data.clipUrl,
          message: data.message ?? `Extracted MP4 clip ${fmt(clipRange[0])}–${fmt(clipRange[1])}`,
        });
      }
    } catch (err) {
      setClipOutput({
        error: true,
        message: err instanceof Error ? err.message : "Failed to extract video clip",
      });
    } finally {
      setExtracting(false);
    }
  };

  return (
    <Card className="surface-raised border-0 ring-0" data-studio="VideoStudio">
      <CardHeader className="border-b border-border/70 pb-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge variant="secondary" className="gap-1 whitespace-nowrap font-mono text-[11px]">
                <Clapperboard className="size-3" />
                Video Studio
              </Badge>
              <Badge variant="outline" className="whitespace-nowrap font-mono text-[11px] tabular-nums">
                {fmt(currentTime)} / {fmt(duration)}
              </Badge>
              <Badge variant="outline" className="whitespace-nowrap font-mono text-[11px] tabular-nums">
                {chapters.length} chapters
              </Badge>
            </div>
            <CardTitle className="text-base">{title}</CardTitle>
            <CardDescription className="text-xs">
              HTML5 video player with chapter timeline, clip range selector, and real server-side ffmpeg MP4 extraction.
            </CardDescription>
          </div>

          <Button
            size="sm"
            aria-label="Extract video clip with ffmpeg"
            disabled={extracting}
            onClick={handleExtractClip}
          >
            <Scissors className="size-3.5" />
            {extracting ? "Cutting MP4..." : `Extract Clip (${fmt(clipRange[0])}–${fmt(clipRange[1])})`}
          </Button>
        </div>
      </CardHeader>

      <CardContent className="space-y-4 pt-4">
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_300px]">
          <div className="space-y-3">
            <div className="overflow-hidden rounded-lg bg-black outline-1 -outline-offset-1 outline-black/10 dark:outline-white/10">
              <video
                ref={videoRef}
                src={src}
                playsInline
                preload="metadata"
                onPlay={() => setIsPlaying(true)}
                onPause={() => setIsPlaying(false)}
                onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
                onLoadedMetadata={(e) => {
                  if (Number.isFinite(e.currentTarget.duration)) {
                    setDuration(e.currentTarget.duration);
                  }
                }}
                className="aspect-video w-full"
              />
            </div>

            <div className="rounded-lg border border-border/70 bg-muted/30 p-3 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <Button
                    size="icon-sm"
                    variant="outline"
                    aria-label="Rewind video 2 seconds"
                    onClick={() => jumpTo(currentTime - 2)}
                  >
                    <SkipBack className="size-3.5" />
                  </Button>
                  <Button size="sm" aria-label="Toggle video playback" onClick={togglePlay}>
                    {isPlaying ? <Pause className="size-3.5" /> : <Play className="size-3.5" />}
                    {isPlaying ? "Pause" : "Play"}
                  </Button>
                  <Button
                    size="icon-sm"
                    variant="outline"
                    aria-label="Forward video 2 seconds"
                    onClick={() => jumpTo(currentTime + 2)}
                  >
                    <SkipForward className="size-3.5" />
                  </Button>
                </div>
                <span className="font-mono text-xs text-muted-foreground tabular-nums">
                  Clip Window: {clipRange[0].toFixed(1)}s → {clipRange[1].toFixed(1)}s
                </span>
              </div>

              {/* Chapter timeline bar */}
              <div className="relative flex h-7 w-full overflow-hidden rounded-md border border-border/70 bg-background">
                {chapters.map((ch) => {
                  const leftPct = (ch.startSec / Math.max(duration, 1)) * 100;
                  const widthPct = ((ch.endSec - ch.startSec) / Math.max(duration, 1)) * 100;
                  const active = activeChapterId === ch.id;
                  const bg =
                    ch.severity === "critical"
                      ? "bg-rose-500/35 hover:bg-rose-500/50"
                      : ch.severity === "warning"
                        ? "bg-amber-500/35 hover:bg-amber-500/50"
                        : "bg-sky-500/25 hover:bg-sky-500/40";
                  return (
                    <button
                      key={ch.id}
                      type="button"
                      onClick={() => selectChapter(ch)}
                      style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                      className={`absolute inset-y-0 truncate border-r border-border/60 px-2 text-left text-[10px] font-medium transition-colors ${bg} ${
                        active ? "ring-2 ring-inset ring-primary" : ""
                      }`}
                    >
                      {ch.title}
                    </button>
                  );
                })}
              </div>

              <div className="space-y-1">
                <span className="text-[11px] font-medium text-muted-foreground">
                  ffmpeg Clip Range
                </span>
                <Slider
                  aria-label="Video clip range"
                  min={0}
                  max={Math.max(1, Number(duration.toFixed(1)))}
                  step={0.5}
                  value={clipRange}
                  onValueChange={(val) => {
                    if (Array.isArray(val) && val.length >= 2) {
                      setClipRange([val[0]!, val[1]!]);
                    }
                  }}
                />
              </div>

              {clipOutput && (
                <div
                  className={`space-y-2 rounded-md border p-2.5 text-xs ${
                    clipOutput.error
                      ? "border-destructive/40 bg-destructive/10 text-destructive"
                      : "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span>{clipOutput.message}</span>
                    {clipOutput.url && (
                      <a
                        href={clipOutput.url}
                        download
                        className="inline-flex items-center gap-1 font-semibold underline"
                      >
                        <Download className="size-3" />
                        Download MP4
                      </a>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className="space-y-2">
            <div className="text-xs font-semibold text-muted-foreground">
              Chapters (click to jump &amp; bracket clip)
            </div>
            {chapters.map((ch) => {
              const active = activeChapterId === ch.id;
              return (
                <div
                  key={ch.id}
                  className={`rounded-lg border p-2.5 transition-colors duration-150 ease-out ${
                    active
                      ? "border-foreground/50 bg-accent/60"
                      : "border-border/75 hover:bg-muted/45"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => selectChapter(ch)}
                    className="w-full text-left"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="min-w-0 truncate text-xs font-semibold">{ch.title}</span>
                      <Badge
                        variant={ch.severity === "critical" ? "destructive" : "outline"}
                        className="shrink-0 whitespace-nowrap font-mono text-[10px] tabular-nums"
                      >
                        {fmt(ch.startSec)}–{fmt(ch.endSec)}
                      </Badge>
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{ch.summary}</p>
                  </button>
                  <Button
                    size="xs"
                    variant="ghost"
                    className="mt-1.5"
                    onClick={() =>
                      triggerAction(
                        `Analyze video chapter "${ch.title}" (${fmt(ch.startSec)}–${fmt(ch.endSec)}): ${ch.summary}`,
                      )
                    }
                  >
                    <ArrowUpRight className="size-3" />
                    Inspect Chapter
                  </Button>
                </div>
              );
            })}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
