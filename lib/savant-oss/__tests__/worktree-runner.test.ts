import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  captureWorktreeDiff,
  cleanupDisposableWorktree,
  createDisposableWorktree,
  isGreenVerified,
  isRedVerified,
  runTargetedTestCommand,
  verifyTestOnlyScope,
} from "../worktree-runner";

const execFileAsync = promisify(execFile);

async function git(cwd: string, ...args: string[]): Promise<void> {
  await execFileAsync("git", ["-C", cwd, ...args]);
}

async function write(worktreeDir: string, relativePath: string, content: string): Promise<void> {
  const filePath = join(worktreeDir, ...relativePath.split("/"));
  await mkdir(dirname(filePath), { recursive: true });
  await writeFile(filePath, content, "utf8");
}

describe("worktree runner", () => {
  let root: string;
  let repoPath: string;
  let worktreeDir: string;

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "savant-worktree-test-"));
    repoPath = join(root, "repo");
    worktreeDir = join(root, "nested", "worktrees", "run");
    await mkdir(repoPath);
    await git(repoPath, "init");
    await git(repoPath, "config", "user.name", "Savant Test");
    await git(repoPath, "config", "user.email", "savant@example.invalid");
    await write(repoPath, "index.js", "exports.value = () => 1;\n");
    await git(repoPath, "add", "index.js");
    await git(repoPath, "commit", "-m", "test: initial fixture");
    await createDisposableWorktree({ repoPath, baseRef: "HEAD", worktreeDir });
  });

  afterEach(async () => {
    await git(repoPath, "worktree", "remove", "--force", worktreeDir).catch(() => undefined);
    await rm(root, { recursive: true, force: true });
  });

  it("captures staged, unstaged, and untracked diffs with a stable content-bound hash", async () => {
    await write(worktreeDir, "index.js", "exports.value = () => 2;\n");
    await git(worktreeDir, "add", "index.js");
    await write(
      worktreeDir,
      "test/feature.test.js",
      "const assert = require('node:assert/strict');\nassert.equal(2, 2);\n",
    );

    const first = await captureWorktreeDiff(worktreeDir);
    const second = await captureWorktreeDiff(worktreeDir);

    expect(first.diffHash).toMatch(/^[a-f0-9]{64}$/);
    expect(second.diffHash).toBe(first.diffHash);
    expect(first.changedFiles).toEqual(["index.js", "test/feature.test.js"]);
    expect(first.untrackedFiles).toEqual(["test/feature.test.js"]);
    expect(first.diff).toContain("exports.value = () => 2;");
    expect(first.diff).toContain("diff --git a/test/feature.test.js b/test/feature.test.js");
    expect(first.diff).toContain("+assert.equal(2, 2);");
    expect(first.addedLines).toBeGreaterThanOrEqual(3);
    expect(first.removedLines).toBe(1);
    expect(first.totalChangedLines).toBe(first.addedLines + first.removedLines);
    expect((await captureWorktreeDiff(repoPath)).changedFiles).toEqual([]);

    await write(
      worktreeDir,
      "test/feature.test.js",
      "const assert = require('node:assert/strict');\nassert.equal(2, 3);\n",
    );
    expect((await captureWorktreeDiff(worktreeDir)).diffHash).not.toBe(first.diffHash);
  });

  it("accepts only test and spec paths during the RED phase", () => {
    expect(
      verifyTestOnlyScope([
        "test/feature.test.js",
        "src/__tests__/other.ts",
        "spec/contract.spec.py",
        "testing/test_subtests.py",
        "pkg/feature_test.go",
      ]),
    ).toBe(true);
    expect(verifyTestOnlyScope(["test/feature.test.js", "src/index.ts"])).toBe(false);
    expect(verifyTestOnlyScope(["../outside.test.ts"])).toBe(false);
    expect(verifyTestOnlyScope(["C:\\outside.test.ts"])).toBe(false);
  });

  it("observes a real RED failure and GREEN pass in the disposable worktree", async () => {
    await write(
      worktreeDir,
      "test/feature.test.js",
      [
        "const test = require('node:test');",
        "const assert = require('node:assert/strict');",
        "const { value } = require('../index');",
        "test('value is updated', () => assert.equal(value(), 2));",
        "",
      ].join("\n"),
    );
    const redDiff = await captureWorktreeDiff(worktreeDir);
    expect(verifyTestOnlyScope(redDiff.changedFiles)).toBe(true);

    const red = await runTargetedTestCommand({
      cwd: worktreeDir,
      command: process.execPath,
      args: ["--test", "test/feature.test.js"],
      timeoutMs: 10_000,
    });
    expect(red.exitCode).not.toBe(0);
    expect(red.exitCode).not.toBeNull();
    expect(red.timedOut).toBe(false);
    expect(red.diffHash).toBe(redDiff.diffHash);
    expect(isRedVerified(red)).toBe(true);
    expect(isGreenVerified(red)).toBe(false);
    expect(`${red.stdout}${red.stderr}`).toMatch(/value is updated|AssertionError|failing tests/i);

    await write(worktreeDir, "index.js", "exports.value = () => 2;\n");
    const greenDiff = await captureWorktreeDiff(worktreeDir);
    expect(greenDiff.diffHash).not.toBe(redDiff.diffHash);
    expect(verifyTestOnlyScope(greenDiff.changedFiles)).toBe(false);

    const green = await runTargetedTestCommand({
      cwd: worktreeDir,
      command: [process.execPath, "--test"],
      args: ["test/feature.test.js"],
      timeoutMs: 10_000,
    });
    expect(green.exitCode).toBe(0);
    expect(green.timedOut).toBe(false);
    expect(green.diffHash).toBe(greenDiff.diffHash);
    expect(isGreenVerified(green)).toBe(true);
    expect(isRedVerified(green)).toBe(false);
    expect(green.stdout).toMatch(/pass 1|tests 1/i);
    expect(await readFile(join(repoPath, "index.js"), "utf8")).toBe("exports.value = () => 1;\n");
  });

  it("removes the disposable worktree without changing the source checkout", async () => {
    await write(worktreeDir, "test/disposable.test.js", "// disposable\n");
    await cleanupDisposableWorktree({ repoPath, worktreeDir });
    expect(existsSync(worktreeDir)).toBe(false);
    expect((await captureWorktreeDiff(repoPath)).changedFiles).toEqual([]);
  });
});
