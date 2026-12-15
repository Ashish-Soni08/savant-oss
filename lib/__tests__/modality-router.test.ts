import { describe, expect, it } from "vitest";
import { classifyFile, detectModality, inferModalityFromPrompt } from "@/lib/modality-router";

describe("modality-router", () => {
  it("routes files by extension to the right studio component", () => {
    expect(classifyFile("quarterly-brief.pdf").studioComponent).toBe("PdfAnnotator");
    expect(classifyFile("dashboard.PNG").studioComponent).toBe("ImageInspector");
    expect(classifyFile("standup.wav").studioComponent).toBe("AudioWorkbench");
    expect(classifyFile("deploy.mp4").studioComponent).toBe("VideoStudio");
    expect(classifyFile("metrics.csv").studioComponent).toBe("DataWorkbench");
    expect(classifyFile("report.xlsx").studioComponent).toBe("DataWorkbench");
    expect(classifyFile("webhook-verify.ts").studioComponent).toBe("DiffReviewStudio");
    expect(classifyFile("fix.patch").studioComponent).toBe("DiffReviewStudio");
  });

  it("falls back to MIME type when extension is unknown or missing", () => {
    expect(detectModality("blob", "application/pdf")).toBe("pdf");
    expect(detectModality("capture", "image/webp")).toBe("image");
    expect(detectModality("recording", "audio/mpeg")).toBe("audio");
    expect(detectModality("stream", "video/webm")).toBe("video");
    expect(detectModality("export", "text/csv")).toBe("data");
    expect(detectModality("Makefile", "text/plain")).toBe("code");
  });

  it("infers modality from natural-language prompts", () => {
    expect(inferModalityFromPrompt("Highlight SLO risks in this PDF brief")).toBe("pdf");
    expect(inferModalityFromPrompt("Crop the anomaly card in this PNG screenshot")).toBe("image");
    expect(inferModalityFromPrompt("Extract a 4s mp4 clip with ffmpeg")).toBe("video");
    expect(inferModalityFromPrompt("Show the waveform and transcript for this wav")).toBe("audio");
    expect(inferModalityFromPrompt("Chart p99 latency from the CSV dataset")).toBe("data");
    expect(inferModalityFromPrompt("Approve the architecture spec decision card")).toBe("spec");
    expect(inferModalityFromPrompt("Review the git diff for security issues")).toBe("code");
  });
});
