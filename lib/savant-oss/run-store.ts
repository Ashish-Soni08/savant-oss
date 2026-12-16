import { randomUUID } from "node:crypto";
import { mkdir, readFile, readdir, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { ReplayRun, RunSummary, StoredRun } from "./types";

function assertRunId(runId: string): void {
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(runId)) {
    throw new Error(`Invalid run ID: ${runId}`);
  }
}

export class RunStore {
  readonly runsDirectory: string;

  constructor(outputRoot: string) {
    this.runsDirectory = join(outputRoot, "runs");
  }

  async saveRun(run: StoredRun): Promise<string> {
    assertRunId(run.runId);
    const directory = join(this.runsDirectory, run.runId);
    await mkdir(directory, { recursive: true });
    const destination = join(directory, "run.json");
    const temporary = join(directory, `.run-${randomUUID()}.tmp`);
    await writeFile(temporary, `${JSON.stringify(run, null, 2)}\n`, "utf8");
    await rename(temporary, destination);
    return destination;
  }

  async loadRun(runId: string): Promise<StoredRun> {
    assertRunId(runId);
    const content = await readFile(join(this.runsDirectory, runId, "run.json"), "utf8");
    const run = JSON.parse(content) as StoredRun;
    if (run.runId !== runId) throw new Error(`Persisted run ID mismatch for ${runId}`);
    return run;
  }

  async replayRun(runId: string): Promise<ReplayRun> {
    const run = await this.loadRun(runId);
    return {
      replay: "REPLAY",
      originalRunId: run.runId,
      originalCreatedAt: run.createdAt,
      corpusHash: run.corpusHash,
      run,
    };
  }

  async listRuns(): Promise<RunSummary[]> {
    let entries;
    try {
      entries = await readdir(this.runsDirectory, { withFileTypes: true });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
      throw error;
    }
    const summaries: RunSummary[] = [];
    for (const entry of entries) {
      if (!entry.isDirectory() || !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(entry.name)) {
        continue;
      }
      try {
        const run = await this.loadRun(entry.name);
        summaries.push({
          runId: run.runId,
          createdAt: run.createdAt,
          status: run.status,
          corpusHash: run.corpusHash,
          issueUrl: run.issue.url,
        });
      } catch {
        // Incomplete atomic writes are not listed as completed, replayable runs.
      }
    }
    return summaries.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
}
