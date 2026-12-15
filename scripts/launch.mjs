// CLI workspace launcher for openui-droid (mirrors examples/harnesses/grok-build/scripts/launch.mjs).
//
// Usage:
//   npm run dev -- /absolute/path/to/repo     # launch pointed at any local repo
//   DROID_CWD=/path/to/repo npm run dev       # environment override
//   npm run dev -- --prompt                   # interactive TTY prompt
//   npm run dev                               # non-interactive default (process.cwd())
import { spawn } from "node:child_process";
import { existsSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { stdin, stdout } from "node:process";
import { createInterface } from "node:readline/promises";

const require = createRequire(import.meta.url);
const nextBin = require.resolve("next/dist/bin/next");

const mode = process.argv[2];
if (mode !== "dev" && mode !== "start") {
  console.error(`launch.mjs: unknown mode "${String(mode ?? "")}" (expected: dev | start)`);
  process.exit(1);
}

const rawArgs = process.argv.slice(3);
let workspaceArg;
let interactivePrompt = false;
const passthroughArgs = [];

for (let i = 0; i < rawArgs.length; i += 1) {
  const token = rawArgs[i];
  if (token === "--") continue;
  if (token === "--prompt") {
    interactivePrompt = true;
    continue;
  }
  if (token.startsWith("-")) {
    passthroughArgs.push(token);
    const next = rawArgs[i + 1];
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

async function chooseWorkspace() {
  if (workspaceArg) return workspaceArg;
  if (process.env.DROID_WORKSPACE_CWD?.trim()) return process.env.DROID_WORKSPACE_CWD.trim();
  if (process.env.DROID_CWD?.trim()) return process.env.DROID_CWD.trim();
  if (interactivePrompt && stdin.isTTY) {
    const rl = createInterface({ input: stdin, output: stdout });
    const answer = (
      await rl.question(`\nWorkspace Factory Droid may inspect and edit [${process.cwd()}]: `)
    ).trim();
    rl.close();
    return answer || process.cwd();
  }
  return process.cwd();
}

const workspace = resolve(await chooseWorkspace());
if (!existsSync(workspace) || !statSync(workspace).isDirectory()) {
  console.error(`launch.mjs: workspace is not an existing directory: ${workspace}`);
  console.error("Pass a valid directory path, e.g.: npm run dev -- /absolute/path/to/repo");
  process.exit(1);
}

console.log(`\n  openui-droid workspace: ${workspace}`);
console.log("  Pass another repo anytime with: npm run dev -- /absolute/path/to/repo\n");

const child = spawn(process.execPath, [nextBin, mode, ...passthroughArgs], {
  stdio: "inherit",
  env: {
    ...process.env,
    DROID_WORKSPACE_CWD: workspace,
    DROID_CWD: workspace,
  },
});

for (const sig of ["SIGINT", "SIGTERM"]) {
  process.on(sig, () => {
    if (!child.killed) child.kill(sig);
  });
}

child.on("error", (error) => {
  console.error(`launch.mjs: failed to start Next.js: ${error.message}`);
  process.exit(1);
});

child.on("exit", (code, signal) => {
  if (signal) process.kill(process.pid, signal);
  else process.exit(code ?? 0);
});
