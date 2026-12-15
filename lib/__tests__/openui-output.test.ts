import { describe, expect, it } from "vitest";
import { buildDemoTurn } from "@/lib/demo-programs";
import {
  OpenUIOutputAccumulator,
  chunkOpenUIOutput,
  describeOpenUIProblems,
  extractValidOpenUI,
  isRenderableOpenUI,
} from "@/lib/openui-output";

describe("OpenUI Lang validation, demo programs & parser-guided retry", () => {
  it("validates every bundled demo modality program against src/generated/spec.json", () => {
    const modalities = ["pdf", "code", "image", "audio", "video", "data", "spec"] as const;
    for (const mod of modalities) {
      const demo = buildDemoTurn(`Open ${mod} studio`, undefined, mod);
      expect(
        isRenderableOpenUI(demo.openuiProgram),
        `${mod} failed validation: ${describeOpenUIProblems(demo.openuiProgram).join("; ")}`,
      ).toBe(true);
    }
  });

  it("extracts a valid fenced OpenUI Lang program wrapped in prose", () => {
    const wrapped = [
      "I inspected the file and built the studio:",
      "```openui",
      'root = Col([heading])',
      'heading = Text("Ready")',
      "```",
    ].join("\n");

    const extracted = extractValidOpenUI(wrapped);
    expect(extracted).toBeDefined();
    expect(isRenderableOpenUI(extracted!)).toBe(true);
  });

  it("triggers parser-guided retry when an output has unresolved references and recovers on retry", () => {
    const acc = new OpenUIOutputAccumulator();
    acc.push("root = Col([missingStudio])\n");

    expect(acc.needsCorrection()).toBe(true);
    const correction = acc.correctionPrompt();
    expect(correction).toContain("Unresolved reference: missingStudio");

    acc.resetForCorrection();
    acc.push('root = Col([ok])\nok = Text("Fixed after parser retry")');

    expect(acc.needsCorrection()).toBe(false);
    const final = acc.finish();
    expect(isRenderableOpenUI(final)).toBe(true);
    expect(final).toContain("Fixed after parser retry");
  });

  it("produces a valid fallback warning UI if output stays invalid", () => {
    const acc = new OpenUIOutputAccumulator();
    acc.push("This is plain markdown without any OpenUI root.");
    expect(acc.needsCorrection()).toBe(true);

    const fallback = acc.finish();
    expect(isRenderableOpenUI(fallback)).toBe(true);
    expect(fallback).toContain("Warning");
  });

  it("chunks validated OpenUI output without dropping characters", () => {
    const demo = buildDemoTurn("Inspect pdf", undefined, "pdf").openuiProgram;
    const chunks = chunkOpenUIOutput(demo);
    expect(chunks.length).toBeGreaterThan(0);
    expect(chunks.join("")).toBe(demo);
  });
});
