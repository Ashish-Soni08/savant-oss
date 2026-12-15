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
import { ArrowUpRight, AudioWaveform, Download, Pause, Play, Scissors } from "lucide-react";

export interface TranscriptSegment {
  id: string;
  startSec: number;
  endSec: number;
  speaker: string;
  text: string;
  tag?: "action" | "risk" | "decision" | "note";
}

export interface AudioWorkbenchProps {
  src: string;
  title: string;
  durationSec?: number;
  segments?: TranscriptSegment[];
}

function formatTime(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  const ms = Math.floor((sec % 1) * 10);
  return `${m}:${String(s).padStart(2, "0")}.${ms}`;
}

export function AudioWorkbench({
  src,
  title,
  durationSec: initialDuration = 12,
  segments = [],
}: AudioWorkbenchProps) {
  const triggerAction = useTriggerAction();
  const waveformContainerRef = React.useRef<HTMLDivElement | null>(null);
  const fallbackCanvasRef = React.useRef<HTMLCanvasElement | null>(null);
  const audioRef = React.useRef<HTMLAudioElement | null>(null);
  const wavesurferRef = React.useRef<{
    playPause: () => void;
    setTime: (t: number) => void;
    setPlaybackRate: (r: number) => void;
    destroy: () => void;
  } | null>(null);

  const [isPlaying, setIsPlaying] = React.useState(false);
  const [currentTime, setCurrentTime] = React.useState(0);
  const [duration, setDuration] = React.useState(initialDuration);
  const [trimRange, setTrimRange] = React.useState<[number, number]>([
    0,
    Math.max(1, Math.min(initialDuration, 4.5)),
  ]);
  const [playbackRate, setPlaybackRate] = React.useState("1");
  const [search, setSearch] = React.useState("");
  const [waveMode, setWaveMode] = React.useState<"wavesurfer" | "canvas">("wavesurfer");
  const [clipResult, setClipResult] = React.useState<{
    url?: string;
    message: string;
    error?: boolean;
  } | null>(null);
  const [exporting, setExporting] = React.useState(false);

  // Draw deterministic fallback canvas waveform so headless browsers without audio hardware always see a rich waveform
  const drawFallbackCanvas = React.useCallback(
    (progressSec: number, dur: number, range: [number, number]) => {
      const canvas = fallbackCanvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      const w = canvas.width;
      const h = canvas.height;
      ctx.clearRect(0, 0, w, h);

      const startX = (range[0] / Math.max(dur, 0.1)) * w;
      const endX = (range[1] / Math.max(dur, 0.1)) * w;
      ctx.fillStyle = "rgba(234, 88, 12, 0.16)";
      ctx.fillRect(startX, 0, Math.max(2, endX - startX), h);

      const bars = 96;
      const barW = w / bars;
      const progRatio = progressSec / Math.max(dur, 0.1);

      for (let i = 0; i < bars; i++) {
        const ratio = i / bars;
        const envelope =
          0.22 +
          0.62 *
            Math.abs(Math.sin(ratio * Math.PI * 3.1 + 0.4)) *
            (0.45 + 0.55 * Math.abs(Math.cos(ratio * 27)));
        const barH = Math.max(6, envelope * (h - 14));
        const x = i * barW + 1;
        const y = (h - barH) / 2;
        ctx.fillStyle =
          ratio <= progRatio
            ? "rgb(234, 88, 12)"
            : ratio * dur >= range[0] && ratio * dur <= range[1]
              ? "rgb(245, 158, 11)"
              : "rgba(148, 163, 184, 0.52)";
        ctx.fillRect(x, y, Math.max(2, barW - 2), barH);
      }
    },
    [],
  );

  React.useEffect(() => {
    let cancelled = false;
    async function initWave() {
      const container = waveformContainerRef.current;
      if (!container || !src) return;
      try {
        const WaveSurfer = (await import("wavesurfer.js")).default;
        if (cancelled) return;
        const ws = WaveSurfer.create({
          container,
          waveColor: "rgba(148, 163, 184, 0.55)",
          progressColor: "#ea580c",
          cursorColor: "#f43f5e",
          barWidth: 3,
          barGap: 2,
          barRadius: 3,
          height: 84,
          url: src,
        });
        wavesurferRef.current = ws;
        ws.on("ready", (d: number) => {
          if (cancelled) return;
          if (d > 0) {
            setDuration(d);
            setTrimRange([0, Number(Math.min(d, 4.5).toFixed(1))]);
          }
          setWaveMode("wavesurfer");
        });
        ws.on("timeupdate", (t: number) => {
          if (!cancelled) setCurrentTime(t);
        });
        ws.on("play", () => !cancelled && setIsPlaying(true));
        ws.on("pause", () => !cancelled && setIsPlaying(false));
        ws.on("error", () => {
          if (!cancelled) setWaveMode("canvas");
        });
      } catch {
        if (!cancelled) setWaveMode("canvas");
      }
    }
    void initWave();
    return () => {
      cancelled = true;
      wavesurferRef.current?.destroy();
      wavesurferRef.current = null;
    };
  }, [src]);

  React.useEffect(() => {
    drawFallbackCanvas(currentTime, duration, trimRange);
  }, [currentTime, duration, trimRange, waveMode, drawFallbackCanvas]);

  const togglePlay = () => {
    if (waveMode === "wavesurfer" && wavesurferRef.current) {
      wavesurferRef.current.playPause();
    } else if (audioRef.current) {
      if (audioRef.current.paused) {
        void audioRef.current.play().catch(() => {});
        setIsPlaying(true);
      } else {
        audioRef.current.pause();
        setIsPlaying(false);
      }
    }
  };

  const seekTo = (sec: number) => {
    setCurrentTime(sec);
    if (waveMode === "wavesurfer" && wavesurferRef.current) {
      wavesurferRef.current.setTime(sec);
    } else if (audioRef.current) {
      audioRef.current.currentTime = sec;
    }
  };

  const handleRateChange = (val: string | null) => {
    const rate = val ?? "1";
    setPlaybackRate(rate);
    const num = Number(rate) || 1;
    wavesurferRef.current?.setPlaybackRate(num);
    if (audioRef.current) audioRef.current.playbackRate = num;
  };

  const handleExportClip = async () => {
    setExporting(true);
    setClipResult(null);
    try {
      const res = await fetch("/api/actions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "extract-clip",
          payload: {
            src,
            startSec: trimRange[0],
            endSec: trimRange[1],
            kind: "audio",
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
        setClipResult({
          error: true,
          message: data.error ?? data.message ?? "Clip extraction failed",
        });
      } else {
        setClipResult({
          url: data.clipUrl,
          message: data.message ?? `Extracted ${formatTime(trimRange[0])} – ${formatTime(trimRange[1])}`,
        });
      }
    } catch (err) {
      setClipResult({
        error: true,
        message: err instanceof Error ? err.message : "Network error",
      });
    } finally {
      setExporting(false);
    }
  };

  const filteredSegments = React.useMemo(() => {
    if (!search.trim()) return segments;
    const q = search.toLowerCase();
    return segments.filter(
      (s) =>
        (s.text ?? "").toLowerCase().includes(q) ||
        (s.speaker ?? "").toLowerCase().includes(q),
    );
  }, [segments, search]);

  return (
    <Card className="surface-raised border-0 ring-0" data-studio="AudioWorkbench">
      <CardHeader className="border-b border-border/70 pb-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge variant="secondary" className="gap-1 whitespace-nowrap font-mono text-[11px]">
                <AudioWaveform className="size-3" />
                Audio Workbench
              </Badge>
              <Badge variant="outline" className="whitespace-nowrap font-mono text-[11px] tabular-nums">
                {formatTime(currentTime)} / {formatTime(duration)}
              </Badge>
            </div>
            <CardTitle className="text-base">{title}</CardTitle>
            <CardDescription className="text-xs">
              Interactive waveform with synced transcript jumping, trim handles, and server-side ffmpeg clip export.
            </CardDescription>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Select
              aria-label="Audio playback rate"
              value={playbackRate}
              onValueChange={handleRateChange}
            >
              <SelectTrigger size="sm" className="w-24" aria-label="Audio playback rate">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="0.75">0.75×</SelectItem>
                <SelectItem value="1">1.0×</SelectItem>
                <SelectItem value="1.25">1.25×</SelectItem>
                <SelectItem value="1.5">1.5×</SelectItem>
              </SelectContent>
            </Select>
            <Button
              size="sm"
              aria-label="Export trimmed audio clip"
              disabled={exporting}
              onClick={handleExportClip}
            >
              <Scissors className="size-3.5" />
              {exporting ? "Extracting..." : "Export Clip"}
            </Button>
          </div>
        </div>
      </CardHeader>

      <CardContent className="space-y-4 pt-4">
        <div className="rounded-lg border border-border/70 bg-muted/30 p-3 space-y-3">
          <div className="relative">
            <div
              ref={waveformContainerRef}
              className={waveMode === "wavesurfer" ? "w-full min-h-[84px]" : "hidden"}
            />
            {waveMode === "canvas" && (
              <canvas
                ref={fallbackCanvasRef}
                width={760}
                height={84}
                onClick={(e) => {
                  const rect = e.currentTarget.getBoundingClientRect();
                  const ratio = (e.clientX - rect.left) / rect.width;
                  seekTo(Number((ratio * duration).toFixed(2)));
                }}
                className="h-[84px] w-full cursor-pointer rounded"
              />
            )}
            <audio
              ref={audioRef}
              src={src}
              onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
              onLoadedMetadata={(e) => {
                if (Number.isFinite(e.currentTarget.duration)) {
                  setDuration(e.currentTarget.duration);
                }
              }}
              className="hidden"
            />
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <Button size="sm" variant="outline" aria-label="Toggle audio playback" onClick={togglePlay}>
              {isPlaying ? <Pause className="size-3.5" /> : <Play className="size-3.5" />}
              {isPlaying ? "Pause" : "Play"}
            </Button>

            <div className="flex flex-1 min-w-48 items-center gap-3">
              <span className="font-mono text-[11px] text-muted-foreground whitespace-nowrap tabular-nums">
                Trim: {formatTime(trimRange[0])} – {formatTime(trimRange[1])}
              </span>
              <Slider
                aria-label="Audio trim range"
                min={0}
                max={Math.max(1, Number(duration.toFixed(1)))}
                step={0.1}
                value={trimRange}
                onValueChange={(val) => {
                  if (Array.isArray(val) && val.length >= 2) {
                    setTrimRange([val[0]!, val[1]!]);
                  }
                }}
              />
            </div>
          </div>

          {clipResult && (
            <div
              className={`flex flex-wrap items-center justify-between gap-2 rounded-md border px-3 py-2 text-xs ${
                clipResult.error
                  ? "border-destructive/40 bg-destructive/10 text-destructive"
                  : "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
              }`}
            >
              <span>{clipResult.message}</span>
              {clipResult.url && (
                <a
                  href={clipResult.url}
                  download
                  className="inline-flex items-center gap-1 font-medium underline"
                >
                  <Download className="size-3" />
                  Download clip
                </a>
              )}
            </div>
          )}
        </div>

        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold">Synced Transcript ({filteredSegments.length})</span>
            <Input
              aria-label="Filter transcript"
              spellCheck={false}
              autoComplete="off"
              className="w-60 text-base md:text-xs"
              placeholder="Search speaker or phrase…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          <div className="space-y-2">
            {filteredSegments.map((seg) => {
              const isCurrent = currentTime >= seg.startSec && currentTime <= seg.endSec;
              return (
                <div
                  key={seg.id}
                  className={`flex items-start justify-between gap-3 rounded-lg border p-2.5 transition-colors duration-150 ease-out ${
                    isCurrent
                      ? "border-foreground/50 bg-accent/60"
                      : "border-border/75 hover:bg-muted/45"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      seekTo(seg.startSec);
                      setTrimRange([seg.startSec, seg.endSec]);
                    }}
                    className="min-w-0 flex-1 text-left"
                  >
                    <div className="mb-1 flex flex-wrap items-center gap-2">
                      <span className="font-mono text-[11px] text-foreground tabular-nums">
                        {formatTime(seg.startSec)} – {formatTime(seg.endSec)}
                      </span>
                      <span className="text-xs font-semibold">{seg.speaker}</span>
                      {seg.tag && (
                        <Badge
                          variant={seg.tag === "risk" ? "destructive" : "secondary"}
                          className="whitespace-nowrap text-[10px] uppercase"
                        >
                          {seg.tag}
                        </Badge>
                      )}
                    </div>
                    <p className="text-xs leading-relaxed text-muted-foreground">{seg.text}</p>
                  </button>
                  <Button
                    size="xs"
                    variant="ghost"
                    className="shrink-0"
                    onClick={() =>
                      triggerAction(
                        `Create a follow-up ticket from transcript segment (${formatTime(seg.startSec)}): ${seg.speaker} said "${seg.text}"`,
                      )
                    }
                  >
                    <ArrowUpRight className="size-3" />
                    Action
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
