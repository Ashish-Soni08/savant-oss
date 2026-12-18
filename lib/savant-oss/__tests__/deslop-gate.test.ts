import { describe, expect, it } from "vitest";
import type { PublishGateInput } from "../publish-gate";
import { evaluatePublishGate } from "../publish-gate";
import { scanDiffForSlop } from "../deslop-gate";

function addedDiff(filePath: string, lines: string[]): string {
  return [
    `diff --git a/${filePath} b/${filePath}`,
    "--- /dev/null",
    `+++ b/${filePath}`,
    `@@ -0,0 +1,${lines.length} @@`,
    ...lines.map((line) => `+${line}`),
    "",
  ].join("\n");
}

describe("deslop diff gate", () => {
  it("flags TypeScript escape hatches as errors in production and warnings in tests", () => {
    const production = scanDiffForSlop(
      addedDiff("src/value.ts", [
        "const first = input as any;",
        "const second: any = input;",
        "// @ts-ignore",
        "// @ts-expect-error",
      ]),
    );
    expect(production.findings.filter((item) => item.rule === "type_escape")).toHaveLength(4);
    expect(production.errorCount).toBe(4);
    expect(production.passed).toBe(false);

    const test = scanDiffForSlop(
      addedDiff("src/value.test.ts", ["const first = input as any;", "console.log(first);"]),
    );
    expect(test.findings).toHaveLength(1);
    expect(test.findings[0]).toMatchObject({ rule: "type_escape", severity: "warning" });
    expect(test.errorCount).toBe(0);
    expect(test.warningCount).toBe(1);
    expect(test.passed).toBe(true);
  });

  it("rejects debug leftovers only in production source files", () => {
    const report = scanDiffForSlop(
      addedDiff("src/debug.js", [
        "console.log('value');",
        "console.debug('value');",
        "debugger;",
        "print('value');",
      ]),
    );
    expect(report.findings.map((item) => item.rule)).toEqual([
      "debug_leftover",
      "debug_leftover",
      "debug_leftover",
      "debug_leftover",
    ]);
    expect(report.errorCount).toBe(4);
  });

  it("rejects placeholder comments but not placeholders in string literals", () => {
    const report = scanDiffForSlop(
      addedDiff("src/todos.ts", [
        "// TODO handle the edge case",
        "/* FIXME choose a real value */",
        "# XXX temporary",
        "const message = 'HACK is mentioned in this string';",
      ]),
    );
    expect(report.findings.map((item) => item.rule)).toEqual([
      "placeholder_marker",
      "placeholder_marker",
      "placeholder_marker",
    ]);
    expect(report.errorCount).toBe(3);

    const documentation = scanDiffForSlop(
      addedDiff("docs/note.md", ["<!-- TODO replace this placeholder -->"]),
    );
    expect(documentation.findings[0]?.rule).toBe("placeholder_marker");
    expect(documentation.passed).toBe(false);
  });

  it("detects empty catch blocks across added lines", () => {
    const report = scanDiffForSlop(
      addedDiff("src/catch.ts", ["try {", "  run();", "} catch (error) {", "}", "catch {}"]),
    );
    expect(report.findings.filter((item) => item.rule === "empty_catch")).toHaveLength(2);
    expect(report.passed).toBe(false);
  });

  it("warns when added comment lines exceed sixty percent of added code", () => {
    const report = scanDiffForSlop(
      addedDiff("src/comments.ts", [
        "// one",
        "// two",
        "// three",
        "// four",
        "// five",
        "const a = 1;",
        "const b = 2;",
        "const c = 3;",
        "const d = 4;",
        "const e = 5;",
        "const f = 6;",
        "const g = 7;",
        "const h = 8;",
      ]),
    );
    expect(report).toMatchObject({
      passed: true,
      errorCount: 0,
      warningCount: 1,
      addedCodeLines: 8,
      addedCommentLines: 5,
      commentRatio: 5 / 8,
    });
    expect(report.findings[0]?.rule).toBe("comment_bloat");
  });

  it("passes a clean diff and ignores removed lines and diff headers", () => {
    const clean = addedDiff("src/clean.ts", ["const value: number = 1;", "export { value };"])
      .replace("const value: number = 1;", "const value: number = 1;\n-console.log('old');");
    const report = scanDiffForSlop(clean);
    expect(report.findings).toEqual([]);
    expect(report.passed).toBe(true);
    expect(report.addedCodeLines).toBe(2);
  });

  it("fails the publish gate closed and names every error finding", () => {
    const deslopReport = scanDiffForSlop(
      addedDiff("src/slop.ts", ["const value = input as any;", "console.log(value);"]),
    );
    const result = evaluatePublishGate({ deslopReport, runId: "run-deslop" } as PublishGateInput);
    const check = result.checks.find((item) => item.id === "deslop_clean");
    expect(result.allowed).toBe(false);
    expect(check?.passed).toBe(false);
    expect(check?.message).toContain("src/slop.ts:1");
    expect(check?.message).toContain("type_escape");
    expect(check?.message).toContain("src/slop.ts:2");
    expect(check?.message).toContain("debug_leftover");
    expect(result.refusals.some((refusal) => refusal.startsWith("deslop_clean:"))).toBe(true);
  });
});
