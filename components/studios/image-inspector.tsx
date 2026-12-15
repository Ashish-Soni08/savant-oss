"use client";

import * as React from "react";
import { useTriggerAction } from "@openuidev/react-lang";
import {
  ImageCropper,
  ImageCropperFlip,
  ImageCropperGrid,
  ImageCropperHandle,
  ImageCropperImage,
  ImageCropperRotate,
  ImageCropperSelection,
  ImageCropperViewport,
  ImageCropperZoom,
} from "@ui-sdk/react/image-cropper";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Slider } from "@/components/ui/slider";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ArrowUpRight, Crop, FlipHorizontal2, Image as ImageIcon, MapPin, RotateCw, ZoomIn } from "lucide-react";

export interface ImagePin {
  id: string;
  label: string;
  note: string;
  xPct: number;
  yPct: number;
  severity?: "info" | "warning" | "critical";
}

export interface ImageInspectorProps {
  src: string;
  title: string;
  summary?: string;
  pins?: ImagePin[];
}

const CROP_HANDLES = ["nw", "n", "ne", "e", "se", "s", "sw", "w"] as const;

export function ImageInspector({
  src,
  title,
  summary,
  pins: initialPins = [],
}: ImageInspectorProps) {
  const triggerAction = useTriggerAction();
  const [mode, setMode] = React.useState<string>("inspect");
  const [zoom, setZoom] = React.useState<number>(100);
  const [pins, setPins] = React.useState<ImagePin[]>(initialPins);
  const [selectedPinId, setSelectedPinId] = React.useState<string | null>(
    initialPins[0]?.id ?? null,
  );
  const [cropRect, setCropRect] = React.useState<{
    x: number;
    y: number;
    width: number;
    height: number;
  }>({ x: 320, y: 120, width: 320, height: 220 });
  const [statusMessage, setStatusMessage] = React.useState<string | null>(null);

  const selectedPin = pins.find((p) => p.id === selectedPinId) ?? pins[0] ?? null;

  const handleImageClick = (event: React.MouseEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const xPct = Math.round(((event.clientX - rect.left) / rect.width) * 100);
    const yPct = Math.round(((event.clientY - rect.top) / rect.height) * 100);
    const created: ImagePin = {
      id: `pin-${Date.now()}`,
      label: `Region #${pins.length + 1}`,
      note: `Inspected coordinates (${xPct}%, ${yPct}%)`,
      xPct,
      yPct,
      severity: "info",
    };
    setPins((prev) => [...prev, created]);
    setSelectedPinId(created.id);
    setStatusMessage(`Pinned region at (${xPct}%, ${yPct}%)`);
  };

  return (
    <Card className="surface-raised border-0 ring-0" data-studio="ImageInspector">
      <CardHeader className="border-b border-border/70 pb-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge variant="secondary" className="gap-1 whitespace-nowrap font-mono text-[11px]">
                <ImageIcon className="size-3" />
                Image Inspector
              </Badge>
              <Badge variant="outline" className="whitespace-nowrap font-mono text-[11px]">
                @ui-sdk/react ImageCropper
              </Badge>
              <Badge variant="outline" className="whitespace-nowrap font-mono text-[11px] tabular-nums">
                {pins.length} pins
              </Badge>
            </div>
            <CardTitle className="text-base">{title}</CardTitle>
            {summary && <CardDescription className="text-xs">{summary}</CardDescription>}
          </div>
          <Button
            size="sm"
            variant="secondary"
            aria-label="Ask Droid about image crop"
            onClick={() => {
              const desc =
                mode === "crop"
                  ? `Analyze cropped region x=${Math.round(cropRect.x)}, y=${Math.round(cropRect.y)}, w=${Math.round(cropRect.width)}, h=${Math.round(cropRect.height)} of ${title}`
                  : selectedPin
                    ? `Investigate visual pin "${selectedPin.label}" (${selectedPin.xPct}%, ${selectedPin.yPct}%) in ${title}: ${selectedPin.note}`
                    : `Inspect ${title}`;
              setStatusMessage("Sent visual region to Droid");
              triggerAction(desc);
            }}
          >
            <ArrowUpRight className="size-3.5" />
            {mode === "crop" ? "Ask Droid About Crop" : "Ask About Pin"}
          </Button>
        </div>
      </CardHeader>

      <CardContent className="pt-4">
        <Tabs
          value={mode}
          onValueChange={(v) => setMode(v ?? "inspect")}
          aria-label="Image inspector mode"
        >
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <TabsList>
              <TabsTrigger value="inspect">
                <MapPin className="size-3.5" />
                Inspect & Pins
              </TabsTrigger>
              <TabsTrigger value="crop">
                <Crop className="size-3.5" />
                Crop & Transform
              </TabsTrigger>
            </TabsList>

            {mode === "inspect" && (
              <div className="flex items-center gap-2">
                <ZoomIn className="size-3.5 text-muted-foreground" />
                <Slider
                  aria-label="Image zoom"
                  className="w-28"
                  min={75}
                  max={200}
                  step={5}
                  value={[zoom]}
                  onValueChange={(v) => setZoom(Array.isArray(v) ? (v[0] ?? 100) : Number(v))}
                />
                <span className="w-10 font-mono text-xs text-muted-foreground tabular-nums">{zoom}%</span>
              </div>
            )}
          </div>

          <TabsContent value="inspect" className="mt-0">
            <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_280px]">
              <div className="overflow-auto rounded-lg border border-border/70 bg-neutral-950/90 p-3">
                <div
                  className="relative mx-auto inline-block cursor-crosshair overflow-hidden rounded"
                  style={{ width: `${zoom}%`, minWidth: "100%" }}
                  onClick={handleImageClick}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={src}
                    alt={title}
                    className="block h-auto w-full select-none outline-1 -outline-offset-1 outline-black/10 dark:outline-white/10"
                    draggable={false}
                  />
                  {pins.map((pin, index) => {
                    const active = selectedPin?.id === pin.id;
                    const tone =
                      pin.severity === "critical"
                        ? "bg-rose-500 border-rose-200 text-white"
                        : pin.severity === "warning"
                          ? "bg-amber-500 border-amber-100 text-neutral-950"
                          : "bg-sky-500 border-sky-100 text-white";
                    return (
                      <button
                        key={pin.id}
                        type="button"
                        aria-label={`Image pin ${pin.label}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedPinId(pin.id);
                        }}
                        style={{ left: `${pin.xPct}%`, top: `${pin.yPct}%` }}
                        className={`absolute -translate-x-1/2 -translate-y-1/2 flex size-6 items-center justify-center rounded-full border-2 font-mono text-[11px] font-bold shadow-lg transition-transform ${tone} ${
                          active ? "scale-125 ring-2 ring-white" : "hover:scale-110"
                        }`}
                      >
                        {index + 1}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex flex-col gap-2">
                <div className="text-xs font-semibold text-muted-foreground">
                  Visual Annotations (click image to add pin)
                </div>
                {pins.map((pin, index) => {
                  const active = selectedPin?.id === pin.id;
                  return (
                    <button
                      key={pin.id}
                      type="button"
                      onClick={() => setSelectedPinId(pin.id)}
                      className={`rounded-lg border p-2.5 text-left transition-colors ${
                        active
                          ? "border-primary bg-primary/5"
                          : "border-border/70 hover:bg-muted/50"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold">
                          #{index + 1} {pin.label}
                        </span>
                        <Badge
                          variant={pin.severity === "critical" ? "destructive" : "outline"}
                          className="shrink-0 whitespace-nowrap font-mono text-[10px] tabular-nums"
                        >
                          {pin.xPct}%, {pin.yPct}%
                        </Badge>
                      </div>
                      <p className="mt-1 text-xs text-muted-foreground">{pin.note}</p>
                    </button>
                  );
                })}
                {statusMessage && (
                  <p className="text-[11px] text-emerald-600 dark:text-emerald-400">
                    {statusMessage}
                  </p>
                )}
              </div>
            </div>
          </TabsContent>

          <TabsContent value="crop" className="mt-0 space-y-3">
            <ImageCropper
              aria-label="Inspect image cropper"
              src={src}
              defaultCrop={cropRect}
              minWidth={64}
              minHeight={64}
              onCropChange={(next) => {
                if (next) setCropRect(next);
              }}
              className="space-y-3"
            >
              <ImageCropperViewport className="relative h-[360px] w-full overflow-hidden rounded-lg border border-border/70 bg-neutral-950 p-4">
                <ImageCropperImage alt={title} className="select-none" />
                <ImageCropperSelection className="border-2 border-amber-400 bg-amber-500/10 shadow-[0_0_0_9999px_rgba(0,0,0,0.56)]">
                  <ImageCropperGrid className="pointer-events-none" />
                </ImageCropperSelection>
                {CROP_HANDLES.map((pos) => (
                  <ImageCropperHandle
                    key={pos}
                    position={pos}
                    className="size-3 rounded-sm border border-neutral-950 bg-amber-400"
                  />
                ))}
              </ImageCropperViewport>

              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border/70 bg-muted/30 px-3 py-2">
                <div className="flex items-center gap-2">
                  <span className="text-xs text-muted-foreground">Zoom</span>
                  <ImageCropperZoom
                    aria-label="Cropper zoom"
                    className="w-32 accent-primary"
                  />
                </div>
                <div className="flex items-center gap-2">
                  <ImageCropperRotate
                    aria-label="Rotate image 90 degrees"
                    className="inline-flex h-7 items-center gap-1 rounded-md border border-border bg-background px-2.5 text-xs font-medium hover:bg-muted"
                  >
                    <RotateCw className="size-3.5" />
                    Rotate 90°
                  </ImageCropperRotate>
                  <ImageCropperFlip
                    aria-label="Flip image horizontally"
                    className="inline-flex h-7 items-center gap-1 rounded-md border border-border bg-background px-2.5 text-xs font-medium hover:bg-muted"
                  >
                    <FlipHorizontal2 className="size-3.5" />
                    Flip
                  </ImageCropperFlip>
                  <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                    {Math.round(cropRect.width)}×{Math.round(cropRect.height)}px @ (
                    {Math.round(cropRect.x)}, {Math.round(cropRect.y)})
                  </span>
                </div>
              </div>
            </ImageCropper>
          </TabsContent>
        </Tabs>
      </CardContent>
    </Card>
  );
}
