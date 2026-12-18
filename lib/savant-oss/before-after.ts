import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  cleanupDisposableWorktree,
  createDisposableWorktree,
  runTargetedTestCommand,
} from "./worktree-runner";

export const BEFORE_AFTER_OUTPUT_LIMIT = 1500;

export interface CaptureBeforeAfterOptions {
  repoPath: string;
  baseRef: string;
  patchedWorktreeDir: string;
  command: string | string[];
  args?: string[];
  timeoutMs?: number;
}

export interface BeforeAfterRun {
  exitCode: number | null;
  durationMs: number;
  stdout: string;
  stderr: string;
}

export interface BeforeAfterEvidence {
  command: string;
  baseRef: string;
  before: BeforeAfterRun;
  after: BeforeAfterRun;
  outputChanged: boolean;
  exitStatusChanged: boolean;
  markdownBlock: string;
}

function boundedOutput(value: string): string {
  if (value.length <= BEFORE_AFTER_OUTPUT_LIMIT) return value;
  const marker = "\n… [output truncated]";
  return `${value.slice(0, BEFORE_AFTER_OUTPUT_LIMIT - marker.length)}${marker}`;
}

function plainText(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function inlineText(value: string): string {
  return plainText(value).replace(/[\r\n`]/g, " ");
}

function outputFence(value: string): string {
  const escaped = plainText(value) || "(no output)";
  const runs = escaped.match(/`{3,}/g) ?? [];
  const longest = runs.reduce((max, run) => Math.max(max, run.length), 2);
  const fence = "`".repeat(Math.max(3, longest + 1));
  return `${fence}text\n${escaped}\n${fence}`;
}

function runMarkdown(label: string, run: BeforeAfterRun): string {
  return [
    `#### ${label}`,
    `Exit code: ${String(run.exitCode)} · Duration: ${run.durationMs} ms`,
    "stdout:",
    outputFence(run.stdout),
    "stderr:",
    outputFence(run.stderr),
  ].join("\n\n");
}

function markdownBlock(
  command: string,
  baseRef: string,
  before: BeforeAfterRun,
  after: BeforeAfterRun,
  outputChanged: boolean,
  exitStatusChanged: boolean,
): string {
  return [
    "### Before vs. After",
    `- Base ref: \`${inlineText(baseRef)}\``,
    `- Command: \`${inlineText(command)}\``,
    `- Output changed: ${outputChanged ? "yes" : "no"}`,
    `- Exit status changed: ${exitStatusChanged ? "yes" : "no"}`,
    runMarkdown("Before (clean base)", before),
    runMarkdown("After (patched worktree)", after),
  ].join("\n\n");
}

export async function captureBeforeAfterEvidence(
  options: CaptureBeforeAfterOptions,
): Promise<BeforeAfterEvidence> {
  const repoPath = resolve(options.repoPath);
  const temporaryRoot = await mkdtemp(join(tmpdir(), "savant-before-after-"));
  const worktreeDir = join(temporaryRoot, "base");
  let worktreeCreated = false;

  try {
    await createDisposableWorktree({
      repoPath,
      baseRef: options.baseRef,
      worktreeDir,
    });
    worktreeCreated = true;
    const beforeResult = await runTargetedTestCommand({
      cwd: worktreeDir,
      command: options.command,
      args: options.args,
      timeoutMs: options.timeoutMs,
    });
    const afterResult = await runTargetedTestCommand({
      cwd: resolve(options.patchedWorktreeDir),
      command: options.command,
      args: options.args,
      timeoutMs: options.timeoutMs,
    });
    const before: BeforeAfterRun = {
      exitCode: beforeResult.exitCode,
      durationMs: beforeResult.durationMs,
      stdout: boundedOutput(beforeResult.stdout),
      stderr: boundedOutput(beforeResult.stderr),
    };
    const after: BeforeAfterRun = {
      exitCode: afterResult.exitCode,
      durationMs: afterResult.durationMs,
      stdout: boundedOutput(afterResult.stdout),
      stderr: boundedOutput(afterResult.stderr),
    };
    const outputChanged =
      beforeResult.stdout !== afterResult.stdout || beforeResult.stderr !== afterResult.stderr;
    const exitStatusChanged = beforeResult.exitCode !== afterResult.exitCode;
    return {
      command: beforeResult.command,
      baseRef: options.baseRef,
      before,
      after,
      outputChanged,
      exitStatusChanged,
      markdownBlock: markdownBlock(
        beforeResult.command,
        options.baseRef,
        before,
        after,
        outputChanged,
        exitStatusChanged,
      ),
    };
  } finally {
    try {
      if (worktreeCreated) {
        await cleanupDisposableWorktree({ repoPath, worktreeDir });
      }
    } finally {
      await rm(temporaryRoot, { recursive: true, force: true });
    }
  }
}
