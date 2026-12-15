import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  parseLaunchWorkspaceArgs,
  resolveWorkspaceDirectory,
} from "@/lib/workspace-path";

describe("parseLaunchWorkspaceArgs", () => {
  it("extracts workspace path and preserves Next.js flags", () => {
    expect(parseLaunchWorkspaceArgs(["dev", "/tmp/my-repo", "-p", "3005"])).toEqual({
      mode: "dev",
      workspaceArg: "/tmp/my-repo",
      interactivePrompt: false,
      passthroughArgs: ["-p", "3005"],
    });
  });

  it("handles npm `--` separator and `--prompt` flag", () => {
    expect(
      parseLaunchWorkspaceArgs(["start", "--", "--prompt", "-H", "127.0.0.1", "--port", "4010"]),
    ).toEqual({
      mode: "start",
      workspaceArg: undefined,
      interactivePrompt: true,
      passthroughArgs: ["-H", "127.0.0.1", "--port", "4010"],
    });
  });

  it("rejects unknown launch modes", () => {
    expect(() => parseLaunchWorkspaceArgs(["build"])).toThrow(/unknown launch mode/i);
  });
});

describe("resolveWorkspaceDirectory", () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop()!;
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("resolves an explicit valid directory and respects env precedence", () => {
    const dirA = mkdtempSync(join(tmpdir(), "openui-droid-a-"));
    const dirB = mkdtempSync(join(tmpdir(), "openui-droid-b-"));
    tempDirs.push(dirA, dirB);

    expect(
      resolveWorkspaceDirectory(dirA, { DROID_WORKSPACE_CWD: dirB, DROID_CWD: dirB }),
    ).toEqual({ ok: true, path: resolve(dirA) });

    expect(
      resolveWorkspaceDirectory(undefined, { DROID_WORKSPACE_CWD: dirB, DROID_CWD: dirA }),
    ).toEqual({ ok: true, path: resolve(dirB) });

    expect(resolveWorkspaceDirectory(undefined, { DROID_CWD: dirA })).toEqual({
      ok: true,
      path: resolve(dirA),
    });
  });

  it("returns structured errors for nonexistent paths or regular files", () => {
    const dir = mkdtempSync(join(tmpdir(), "openui-droid-file-"));
    tempDirs.push(dir);
    const filePath = join(dir, "README.md");
    writeFileSync(filePath, "hello");

    const missing = resolveWorkspaceDirectory(join(dir, "does-not-exist"), {});
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.error).toMatch(/does not exist/i);

    const notDir = resolveWorkspaceDirectory(filePath, {});
    expect(notDir.ok).toBe(false);
    if (!notDir.ok) expect(notDir.error).toMatch(/not a directory/i);
  });
});
