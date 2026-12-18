import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";

export const REPO_MEMORY_VERSION = 1 as const;
export const REPO_MEMORY_LIMIT = 50;
export const REPO_MEMORY_PROMPT_LIMIT = 1200;

export type RepoLessonKind = "test_command" | "policy" | "convention" | "pitfall" | "outcome";

export interface RepoLesson {
  id: string;
  recordedAt: string;
  runId: string;
  kind: RepoLessonKind;
  summary: string;
  evidence: string;
}

export type RepoLessonInput = Omit<RepoLesson, "id" | "recordedAt"> &
  Partial<Pick<RepoLesson, "id" | "recordedAt">>;

export interface RepoMemory {
  version: typeof REPO_MEMORY_VERSION;
  repoSlug: string;
  updatedAt: string;
  verifiedTestCommands: string[];
  policyNotes: string[];
  legalRequirements: string[];
  conventions: string[];
  lessons: RepoLesson[];
}

export interface RepoMemoryFacts {
  policyNotes?: string[];
  legalRequirements?: string[];
  conventions?: string[];
}

function memoryPath(repoPath: string): string {
  return join(resolve(repoPath), ".savant-oss", "repo-memory.json");
}

function emptyMemory(repoPath: string): RepoMemory {
  return {
    version: REPO_MEMORY_VERSION,
    repoSlug: basename(resolve(repoPath)),
    updatedAt: new Date(0).toISOString(),
    verifiedTestCommands: [],
    policyNotes: [],
    legalRequirements: [],
    conventions: [],
    lessons: [],
  };
}

function normalized(value: string): string {
  return value.trim().replace(/\s+/g, " ");
}

function lessonKey(kind: RepoLessonKind, summary: string): string {
  return `${kind}\0${normalized(summary).toLowerCase()}`;
}

function appendUnique(values: string[], additions: string[]): string[] {
  const result = [...values];
  const seen = new Set(values.map((value) => normalized(value).toLowerCase()));
  for (const addition of additions) {
    const value = normalized(addition);
    const key = value.toLowerCase();
    if (!value || seen.has(key)) continue;
    seen.add(key);
    result.push(value);
  }
  return result;
}

async function writeMemory(repoPath: string, memory: RepoMemory): Promise<RepoMemory> {
  const destination = memoryPath(repoPath);
  await mkdir(dirname(destination), { recursive: true });
  const temporary = join(dirname(destination), `.repo-memory-${randomUUID()}.tmp`);
  try {
    await writeFile(temporary, `${JSON.stringify(memory, null, 2)}\n`, "utf8");
    await rename(temporary, destination);
  } catch (error) {
    await rm(temporary, { force: true }).catch(() => undefined);
    throw error;
  }
  return memory;
}

export async function readRepoMemory(repoPath: string): Promise<RepoMemory> {
  try {
    const contents = await readFile(memoryPath(repoPath), "utf8");
    const memory = JSON.parse(contents) as RepoMemory;
    if (memory.version !== REPO_MEMORY_VERSION || !Array.isArray(memory.lessons)) {
      throw new Error("Unsupported repository memory format.");
    }
    return memory;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return emptyMemory(repoPath);
    throw error;
  }
}

export async function recordRepoLesson(
  repoPath: string,
  lesson: RepoLessonInput,
): Promise<RepoMemory> {
  const summary = normalized(lesson.summary);
  if (!summary) throw new Error("A repository lesson summary is required.");
  const memory = await readRepoMemory(repoPath);
  const key = lessonKey(lesson.kind, summary);
  const existing = memory.lessons.find(
    (item) => lessonKey(item.kind, item.summary) === key,
  );
  const recorded: RepoLesson = {
    id: existing?.id ?? lesson.id ?? randomUUID(),
    recordedAt: lesson.recordedAt ?? new Date().toISOString(),
    runId: lesson.runId,
    kind: lesson.kind,
    summary,
    evidence: normalized(lesson.evidence),
  };
  memory.lessons = [
    ...memory.lessons.filter((item) => lessonKey(item.kind, item.summary) !== key),
    recorded,
  ].slice(-REPO_MEMORY_LIMIT);

  if (lesson.kind === "test_command") {
    memory.verifiedTestCommands = appendUnique(memory.verifiedTestCommands, [summary]);
  } else if (lesson.kind === "policy") {
    memory.policyNotes = appendUnique(memory.policyNotes, [summary]);
  } else if (lesson.kind === "convention") {
    memory.conventions = appendUnique(memory.conventions, [summary]);
  }
  memory.updatedAt = recorded.recordedAt;
  return writeMemory(repoPath, memory);
}

export async function recordRepoMemoryFacts(
  repoPath: string,
  facts: RepoMemoryFacts,
): Promise<RepoMemory> {
  const memory = await readRepoMemory(repoPath);
  memory.policyNotes = appendUnique(memory.policyNotes, facts.policyNotes ?? []);
  memory.legalRequirements = appendUnique(
    memory.legalRequirements,
    facts.legalRequirements ?? [],
  );
  memory.conventions = appendUnique(memory.conventions, facts.conventions ?? []);
  memory.updatedAt = new Date().toISOString();
  return writeMemory(repoPath, memory);
}

function compactLine(label: string, values: string[]): string {
  return values.length > 0 ? `${label}: ${values.map(normalized).join(" | ")}` : "";
}

export function formatRepoMemoryForPrompt(memory: RepoMemory): string {
  const recentLessons = memory.lessons
    .slice(-8)
    .map((lesson) => `${lesson.kind}: ${normalized(lesson.summary)}`);
  const text = [
    `Repository memory (${memory.repoSlug})`,
    "Reuse verified facts as prior evidence, but rerun commands and re-check policy for the current diff.",
    compactLine("Verified test commands", memory.verifiedTestCommands.slice(-8)),
    compactLine("Policy", memory.policyNotes.slice(-6)),
    compactLine("Legal requirements", memory.legalRequirements.slice(-6)),
    compactLine("Conventions", memory.conventions.slice(-6)),
    compactLine("Recent lessons", recentLessons),
  ]
    .filter(Boolean)
    .join("\n");
  return text.length <= REPO_MEMORY_PROMPT_LIMIT
    ? text
    : `${text.slice(0, REPO_MEMORY_PROMPT_LIMIT - 1)}…`;
}
