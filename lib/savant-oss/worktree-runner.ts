import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { lstat, mkdir, readFile, readlink } from "node:fs/promises";
import { dirname, resolve, sep } from "node:path";
import { promisify } from "node:util";
import type {
  CleanupDisposableWorktreeOptions,
  DisposableWorktree,
  DisposableWorktreeOptions,
  GitDiffEvidence,
  RunTargetedTestCommandOptions,
  TestRunEvidence,
} from "./execution-types";

const execFileAsync = promisify(execFile);
const DEFAULT_TEST_TIMEOUT_MS = 120_000;
const GIT_MAX_BUFFER = 64 * 1024 * 1024;

interface GitError extends Error {
  code?: number | string;
  stdout?: string;
  stderr?: string;
}

async function git(
  cwd: string,
  args: string[],
  allowedExitCodes: ReadonlySet<number> = new Set(),
): Promise<string> {
  try {
    const { stdout } = await execFileAsync("git", ["-C", cwd, ...args], {
      encoding: "utf8",
      maxBuffer: GIT_MAX_BUFFER,
      windowsHide: true,
    });
    return stdout;
  } catch (error) {
    const gitError = error as GitError;
    if (typeof gitError.code === "number" && allowedExitCodes.has(gitError.code)) {
      return gitError.stdout ?? "";
    }
    throw error;
  }
}

function normalizeGitPath(filePath: string): string {
  return filePath.replaceAll("\\", "/").replace(/^\.\//, "");
}

function parseStatus(statusZ: string): { changedFiles: string[]; untrackedFiles: string[] } {
  const entries = statusZ.split("\0");
  const changedFiles = new Set<string>();
  const untrackedFiles = new Set<string>();

  for (let index = 0; index < entries.length; index += 1) {
    const entry = entries[index]!;
    if (entry.length < 4) continue;
    const state = entry.slice(0, 2);
    const filePath = normalizeGitPath(entry.slice(3));
    if (!filePath) continue;
    changedFiles.add(filePath);
    if (state === "??") untrackedFiles.add(filePath);
    if (state.includes("R") || state.includes("C")) index += 1;
  }

  return {
    changedFiles: [...changedFiles].sort(),
    untrackedFiles: [...untrackedFiles].sort(),
  };
}

function resolveWorktreeFile(worktreeDir: string, filePath: string): string {
  const root = resolve(worktreeDir);
  const absolute = resolve(root, ...normalizeGitPath(filePath).split("/"));
  if (absolute !== root && !absolute.startsWith(`${root}${sep}`)) {
    throw new Error(`Git reported a path outside the worktree: ${filePath}`);
  }
  return absolute;
}

async function readUntrackedContent(worktreeDir: string, filePath: string): Promise<Buffer> {
  const absolute = resolveWorktreeFile(worktreeDir, filePath);
  const stat = await lstat(absolute);
  if (stat.isSymbolicLink()) {
    return Buffer.from(await readlink(absolute), "utf8");
  }
  return readFile(absolute);
}

function emptyFileDiff(filePath: string): string {
  return [
    `diff --git a/${filePath} b/${filePath}`,
    "new file mode 100644",
    "--- /dev/null",
    `+++ b/${filePath}`,
    "",
  ].join("\n");
}

async function captureUntrackedDiff(worktreeDir: string, filePath: string): Promise<string> {
  const output = await git(
    worktreeDir,
    ["diff", "--no-index", "--no-ext-diff", "--no-color", "--", "/dev/null", filePath],
    new Set([1]),
  );
  return output || emptyFileDiff(filePath);
}

function withTrailingNewline(value: string): string {
  return value.endsWith("\n") ? value : `${value}\n`;
}

function countChangedLines(diff: string): { addedLines: number; removedLines: number } {
  let addedLines = 0;
  let removedLines = 0;
  for (const line of diff.split("\n")) {
    if (line.startsWith("+++ ") || line.startsWith("--- ")) continue;
    if (line.startsWith("+")) addedLines += 1;
    if (line.startsWith("-")) removedLines += 1;
  }
  return { addedLines, removedLines };
}

export async function createDisposableWorktree(
  options: DisposableWorktreeOptions,
): Promise<DisposableWorktree> {
  const repoPath = resolve(options.repoPath);
  const worktreeDir = resolve(options.worktreeDir);
  await mkdir(dirname(worktreeDir), { recursive: true });
  await git(repoPath, ["worktree", "add", "--detach", worktreeDir, options.baseRef]);
  const headSha = (await git(worktreeDir, ["rev-parse", "HEAD"])).trim();
  return { repoPath, baseRef: options.baseRef, worktreeDir, headSha };
}

export async function cleanupDisposableWorktree(
  options: CleanupDisposableWorktreeOptions,
): Promise<void> {
  await git(resolve(options.repoPath), [
    "worktree",
    "remove",
    "--force",
    resolve(options.worktreeDir),
  ]);
}

export async function captureWorktreeDiff(worktreeDir: string): Promise<GitDiffEvidence> {
  const cwd = resolve(worktreeDir);
  const [status, statusZ, trackedDiff] = await Promise.all([
    git(cwd, ["status", "--porcelain"]),
    git(cwd, ["status", "--porcelain=v1", "-z", "--untracked-files=all"]),
    git(cwd, ["diff", "HEAD", "--no-ext-diff", "--no-color"]),
  ]);
  const { changedFiles, untrackedFiles } = parseStatus(statusZ);
  const untrackedDiffs = await Promise.all(
    untrackedFiles.map((filePath) => captureUntrackedDiff(cwd, filePath)),
  );
  const diff = [trackedDiff, ...untrackedDiffs]
    .filter((part) => part.length > 0)
    .map(withTrailingNewline)
    .join("");

  const hash = createHash("sha256");
  hash.update("savant-oss-diff-v1\0", "utf8");
  hash.update(diff, "utf8");
  for (const filePath of untrackedFiles) {
    const content = await readUntrackedContent(cwd, filePath);
    hash.update("\0untracked\0", "utf8");
    hash.update(filePath, "utf8");
    hash.update("\0", "utf8");
    hash.update(String(content.byteLength), "utf8");
    hash.update("\0", "utf8");
    hash.update(content);
  }

  const { addedLines, removedLines } = countChangedLines(diff);
  return {
    status,
    diff,
    changedFiles,
    untrackedFiles,
    addedLines,
    removedLines,
    totalChangedLines: addedLines + removedLines,
    diffHash: hash.digest("hex"),
  };
}

export function verifyTestOnlyScope(changedFiles: string[]): boolean {
  return changedFiles.every((filePath) => {
    const normalized = normalizeGitPath(filePath);
    if (
      !normalized ||
      normalized.startsWith("/") ||
      /^[A-Za-z]:\//.test(normalized) ||
      normalized.split("/").includes("..")
    ) {
      return false;
    }
    const segments = normalized.split("/");
    const fileName = segments.at(-1)!;
    if (segments.some((segment) => /^(?:__tests__|tests?|specs?)$/i.test(segment))) {
      return true;
    }
    return /(?:^test_.+\.|\.(?:test|spec)\.|_(?:test|spec)\.)/i.test(fileName);
  });
}

function commandParts(command: string | string[], args: string[]): {
  executable: string;
  args: string[];
  display: string;
} {
  const supplied = Array.isArray(command) ? command : [command];
  const [executable, ...commandArgs] = supplied;
  if (!executable?.trim() || executable.includes("\0") || args.some((arg) => arg.includes("\0"))) {
    throw new Error("A non-empty executable and NUL-free arguments are required.");
  }
  const finalArgs = [...commandArgs, ...args];
  if (finalArgs.some((arg) => arg.includes("\0"))) {
    throw new Error("Command arguments must not contain NUL bytes.");
  }
  const display = [executable, ...finalArgs]
    .map((part) => (/^[A-Za-z0-9_./:=+-]+$/.test(part) ? part : JSON.stringify(part)))
    .join(" ");
  return { executable, args: finalArgs, display };
}

export async function runTargetedTestCommand(
  options: RunTargetedTestCommandOptions,
): Promise<TestRunEvidence> {
  const { executable, args, display } = commandParts(options.command, options.args ?? []);
  const cwd = resolve(options.cwd);
  const startedAt = Date.now();
  const observedAt = new Date(startedAt).toISOString();

  const result = await new Promise<{
    exitCode: number | null;
    stdout: string;
    stderr: string;
    timedOut: boolean;
  }>((resolveResult) => {
    const child = spawn(executable, args, {
      cwd,
      shell: false,
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    let spawnError: Error | undefined;

    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk: string) => {
      stderr += chunk;
    });
    child.on("error", (error) => {
      spawnError = error;
    });

    const timeoutMs = options.timeoutMs ?? DEFAULT_TEST_TIMEOUT_MS;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGKILL");
    }, timeoutMs);
    timer.unref?.();

    child.on("close", (exitCode) => {
      clearTimeout(timer);
      if (spawnError) {
        stderr += `${stderr ? "\n" : ""}${spawnError.message}`;
      }
      resolveResult({ exitCode, stdout, stderr, timedOut });
    });
  });

  const diffHash = options.diffHash ?? (await captureWorktreeDiff(cwd)).diffHash;
  return {
    command: display,
    cwd,
    durationMs: Date.now() - startedAt,
    observedAt,
    diffHash,
    ...result,
  };
}

export function isRedVerified(evidence: TestRunEvidence): boolean {
  return evidence.exitCode !== null && evidence.exitCode !== 0 && !evidence.timedOut;
}

export function isGreenVerified(evidence: TestRunEvidence): boolean {
  return evidence.exitCode === 0 && !evidence.timedOut;
}
