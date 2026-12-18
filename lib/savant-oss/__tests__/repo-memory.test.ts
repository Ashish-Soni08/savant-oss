import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  formatRepoMemoryForPrompt,
  readRepoMemory,
  recordRepoLesson,
  recordRepoMemoryFacts,
  REPO_MEMORY_PROMPT_LIMIT,
} from "../repo-memory";

const roots: string[] = [];

async function fixture(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "savant-repo-memory-"));
  roots.push(root);
  return root;
}

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe("repository lessons memory", () => {
  it("returns an empty initial state and persists lessons atomically", async () => {
    const repoPath = await fixture();
    const empty = await readRepoMemory(repoPath);
    expect(empty).toMatchObject({ version: 1, lessons: [], verifiedTestCommands: [] });

    const recorded = await recordRepoLesson(repoPath, {
      runId: "run-1",
      kind: "test_command",
      summary: "npm test -- value.test.ts",
      evidence: "GREEN exit code 0 on diff abc123",
      recordedAt: "2026-12-18T00:00:00.000Z",
    });
    expect(recorded.verifiedTestCommands).toEqual(["npm test -- value.test.ts"]);
    expect(recorded.lessons[0]).toMatchObject({ runId: "run-1", kind: "test_command" });
    expect(await readRepoMemory(repoPath)).toEqual(recorded);

    const stored = JSON.parse(
      await readFile(join(repoPath, ".savant-oss", "repo-memory.json"), "utf8"),
    ) as unknown;
    expect(stored).toEqual(recorded);
    expect(await readdir(join(repoPath, ".savant-oss"))).toEqual(["repo-memory.json"]);
  });

  it("deduplicates by kind and summary, keeps facts unique, and caps lessons at fifty", async () => {
    const repoPath = await fixture();
    await recordRepoLesson(repoPath, {
      runId: "run-1",
      kind: "convention",
      summary: "Use   named exports",
      evidence: "src/value.ts",
    });
    const deduplicated = await recordRepoLesson(repoPath, {
      runId: "run-2",
      kind: "convention",
      summary: "use named exports",
      evidence: "src/other.ts confirms the convention",
    });
    expect(deduplicated.lessons).toHaveLength(1);
    expect(deduplicated.lessons[0]).toMatchObject({
      runId: "run-2",
      summary: "use named exports",
      evidence: "src/other.ts confirms the convention",
    });
    expect(deduplicated.conventions).toEqual(["Use named exports"]);

    await recordRepoMemoryFacts(repoPath, {
      policyNotes: ["Disclose AI assistance.", "Disclose AI assistance."],
      legalRequirements: ["A human must complete the DCO."],
    });
    for (let index = 0; index < 55; index += 1) {
      await recordRepoLesson(repoPath, {
        runId: `run-${index}`,
        kind: "outcome",
        summary: `lesson-${index}`,
        evidence: `outcome-${index}`,
      });
    }
    const capped = await readRepoMemory(repoPath);
    expect(capped.lessons).toHaveLength(50);
    expect(capped.lessons[0]?.summary).toBe("lesson-5");
    expect(capped.lessons.at(-1)?.summary).toBe("lesson-54");
    expect(capped.policyNotes).toEqual(["Disclose AI assistance."]);
    expect(capped.legalRequirements).toEqual(["A human must complete the DCO."]);
  });

  it("formats a compact prompt bounded to 1200 characters", async () => {
    const repoPath = await fixture();
    let memory = await recordRepoLesson(repoPath, {
      runId: "run-long",
      kind: "test_command",
      summary: "npm test -- verification.test.ts",
      evidence: "exit 0",
    });
    for (let index = 0; index < 12; index += 1) {
      memory = await recordRepoLesson(repoPath, {
        runId: `run-${index}`,
        kind: "pitfall",
        summary: `${index}-${"x".repeat(300)}`,
        evidence: "repeatable evidence",
      });
    }
    const prompt = formatRepoMemoryForPrompt(memory);
    expect(prompt.length).toBeLessThanOrEqual(REPO_MEMORY_PROMPT_LIMIT);
    expect(prompt).toContain("Repository memory");
    expect(prompt).toContain("Verified test commands");
    expect(prompt).toContain("rerun commands");
    expect(prompt.endsWith("…")).toBe(true);
  });
});
