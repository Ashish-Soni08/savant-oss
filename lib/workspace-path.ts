import { existsSync, statSync } from "fs";
import { resolve } from "path";

export type LaunchMode = "dev" | "start";

export interface ParsedLaunchArgs {
  mode: LaunchMode;
  workspaceArg?: string;
  interactivePrompt: boolean;
  passthroughArgs: string[];
}

export type WorkspaceResolution =
  | { ok: true; path: string }
  | { ok: false; error: string };

/**
 * Parses CLI args passed to `scripts/launch.mjs`:
 *   node scripts/launch.mjs dev /abs/path/to/repo
 *   node scripts/launch.mjs dev -- /abs/path/to/repo -p 3005
 *   node scripts/launch.mjs dev --prompt
 */
export function parseLaunchWorkspaceArgs(argv: string[]): ParsedLaunchArgs {
  const modeRaw = argv[0];
  if (modeRaw !== "dev" && modeRaw !== "start") {
    throw new Error(`Unknown launch mode "${String(modeRaw ?? "")}" (expected: dev | start)`);
  }

  const rest = argv.slice(1);
  let workspaceArg: string | undefined;
  let interactivePrompt = false;
  const passthroughArgs: string[] = [];

  for (let i = 0; i < rest.length; i += 1) {
    const token = rest[i]!;
    if (token === "--") continue;
    if (token === "--prompt") {
      interactivePrompt = true;
      continue;
    }
    if (token.startsWith("-")) {
      passthroughArgs.push(token);
      const next = rest[i + 1];
      // Preserve value for common Next.js value flags (-p, --port, -H, --hostname)
      if (
        (token === "-p" || token === "--port" || token === "-H" || token === "--hostname") &&
        next &&
        !next.startsWith("-")
      ) {
        passthroughArgs.push(next);
        i += 1;
      }
      continue;
    }
    if (!workspaceArg) {
      workspaceArg = token;
    } else {
      passthroughArgs.push(token);
    }
  }

  return { mode: modeRaw, workspaceArg, interactivePrompt, passthroughArgs };
}

export function resolveWorkspaceDirectory(
  candidate?: string,
  env: Record<string, string | undefined> = process.env,
  fallbackCwd = process.cwd(),
): WorkspaceResolution {
  const raw =
    candidate?.trim() ||
    env.DROID_WORKSPACE_CWD?.trim() ||
    env.DROID_CWD?.trim() ||
    fallbackCwd;

  if (!raw) {
    return { ok: false, error: "Workspace directory path cannot be empty." };
  }

  const resolved = resolve(fallbackCwd, raw);
  if (!existsSync(/*turbopackIgnore: true*/ resolved)) {
    return { ok: false, error: `Workspace directory does not exist: ${resolved}` };
  }
  try {
    if (!statSync(/*turbopackIgnore: true*/ resolved).isDirectory()) {
      return { ok: false, error: `Workspace path is not a directory: ${resolved}` };
    }
  } catch (err) {
    return {
      ok: false,
      error: `Unable to inspect workspace path ${resolved}: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
  return { ok: true, path: resolved };
}

export function getDefaultWorkspaceCwd(): string {
  const res = resolveWorkspaceDirectory(undefined, process.env, process.cwd());
  return res.ok ? res.path : process.cwd();
}
