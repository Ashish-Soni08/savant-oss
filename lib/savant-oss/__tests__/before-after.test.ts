import { execFile } from "node:child_process";
import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { afterEach, describe, expect, it } from "vitest";
import { captureBeforeAfterEvidence } from "../before-after";

const execFileAsync = promisify(execFile);
const roots: string[] = [];

async function git(cwd: string, ...args: string[]): Promise<string> {
  const { stdout } = await execFileAsync("git", ["-C", cwd, ...args]);
  return stdout.trim();
}

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe("before vs after repro capture", () => {
  it("runs the same shell-free command on clean base and patched worktree, then cleans up", async () => {
    const repoPath = await mkdtemp(join(tmpdir(), "savant-before-after-test-"));
    roots.push(repoPath);
    await git(repoPath, "init");
    await git(repoPath, "config", "user.name", "Savant Test");
    await git(repoPath, "config", "user.email", "savant@example.invalid");
    await writeFile(
      join(repoPath, "repro.cjs"),
      "console.log('before <script>alert(1)</script>');\nconsole.error('base failure');\nprocess.exit(1);\n",
      "utf8",
    );
    await git(repoPath, "add", "repro.cjs");
    await git(repoPath, "commit", "-m", "test: add failing repro");
    const baseRef = await git(repoPath, "rev-parse", "HEAD");
    await writeFile(
      join(repoPath, "repro.cjs"),
      "console.log('after <b>fixed</b>');\nprocess.exit(0);\n",
      "utf8",
    );
    const temporaryBefore = (await readdir(tmpdir())).filter((name) =>
      name.startsWith("savant-before-after-"),
    );

    const evidence = await captureBeforeAfterEvidence({
      repoPath,
      baseRef,
      patchedWorktreeDir: repoPath,
      command: process.execPath,
      args: ["repro.cjs"],
      timeoutMs: 10_000,
    });

    expect(evidence.before.exitCode).toBe(1);
    expect(evidence.after.exitCode).toBe(0);
    expect(evidence.before.stdout).toContain("before");
    expect(evidence.after.stdout).toContain("after");
    expect(evidence.outputChanged).toBe(true);
    expect(evidence.exitStatusChanged).toBe(true);
    expect(evidence.command).toBe(beforeCommand(evidence.command));
    expect(evidence.markdownBlock).toContain("### Before vs. After");
    expect(evidence.markdownBlock).toContain("&lt;script&gt;");
    expect(evidence.markdownBlock).toContain("&lt;b&gt;fixed&lt;/b&gt;");
    expect(evidence.markdownBlock).not.toMatch(/<!--|<![A-Za-z\[]|<\/?[A-Za-z][^>]*>/);
    expect(evidence.markdownBlock).toContain("```text");

    const worktrees = await git(repoPath, "worktree", "list", "--porcelain");
    expect(worktrees.split("\n").filter((line) => line.startsWith("worktree "))).toEqual([
      `worktree ${repoPath}`,
    ]);
    const temporaryAfter = (await readdir(tmpdir())).filter((name) =>
      name.startsWith("savant-before-after-"),
    );
    expect(temporaryAfter).toEqual(temporaryBefore);
  });
});

function beforeCommand(command: string): string {
  expect(command).toContain("repro.cjs");
  expect(command).not.toContain("&&");
  return command;
}
