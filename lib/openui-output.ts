import { createParser } from "@openuidev/lang-core";
import { libraryRoot, librarySchema } from "./openui-prompt";

let cachedParser: ReturnType<typeof createParser> | null = null;

function getParser() {
  if (!cachedParser) {
    cachedParser = createParser(librarySchema(), libraryRoot());
  }
  return cachedParser;
}

const ROOT_CANDIDATE = /(?:^|[^A-Za-z0-9_$])root[\t ]*=/g;
const MAX_STREAM_CHUNKS = 64;
const MIN_STREAM_CHUNK_SIZE = 160;

function startsSingleQuotedString(value: string, index: number): boolean {
  let previous = index - 1;
  while (previous >= 0 && /[\t ]/.test(value[previous]!)) previous -= 1;
  if (previous < 0) return true;
  return /[([{:?,=+\-*/%!<>]/.test(value[previous]!);
}

function scanQuoteState(value: string, initialQuote?: '"' | "'"): '"' | "'" | undefined {
  let quote = initialQuote;
  let escaped = false;
  for (let index = 0; index < value.length; index += 1) {
    const ch = value[index]!;
    if (quote) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === quote) quote = undefined;
      continue;
    }
    if (ch === '"') quote = ch;
    else if (ch === "'" && startsSingleQuotedString(value, index)) quote = ch;
  }
  return quote;
}

interface FencedBlock {
  value: string;
  start: number;
  end: number;
}

function fencedBlocks(value: string): FencedBlock[] {
  const blocks: FencedBlock[] = [];
  const lines = value.match(/.*(?:\n|$)/g) ?? [];
  let quote: '"' | "'" | undefined;
  let block: string[] | undefined;
  let blockStart = 0;
  let offset = 0;

  for (const line of lines) {
    if (!line) continue;
    const lineStart = offset;
    offset += line.length;
    const withoutNewline = line.replace(/\r?\n$/, "");

    if (!block) {
      if (!quote && /^[\t ]{0,3}```[^`\r\n]*$/.test(withoutNewline)) {
        block = [];
        blockStart = offset;
        quote = undefined;
        continue;
      }
      quote = scanQuoteState(line, quote);
      continue;
    }

    if (!quote && /^[\t ]{0,3}```+[\t ]*$/.test(withoutNewline)) {
      blocks.push({ value: block.join(""), start: blockStart, end: lineStart });
      block = undefined;
      quote = undefined;
      continue;
    }

    block.push(line);
    quote = scanQuoteState(line, quote);
  }

  if (block) blocks.push({ value: block.join(""), start: blockStart, end: value.length });
  return blocks;
}

function isInsideLineComment(value: string, index: number): boolean {
  const lineStart = value.lastIndexOf("\n", index - 1) + 1;
  let quote: '"' | "'" | undefined;
  let escaped = false;
  for (let cursor = lineStart; cursor < index; cursor += 1) {
    const ch = value[cursor]!;
    if (quote) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === quote) quote = undefined;
      continue;
    }
    if (ch === '"' || ch === "'") quote = ch;
    else if (ch === "#") return true;
    else if (ch === "/" && value[cursor + 1] === "/") return true;
  }
  return false;
}

function rootCandidateIndexes(value: string): number[] {
  const indexes: number[] = [];
  for (const match of value.matchAll(ROOT_CANDIDATE)) {
    const rootOffset = match[0].indexOf("root");
    const idx = (match.index ?? 0) + rootOffset;
    if (!isInsideLineComment(value, idx)) indexes.push(idx);
  }
  return indexes;
}

function isRootCandidateAt(value: string, index: number): boolean {
  if (!value.startsWith("root", index)) return false;
  const previous = value[index - 1];
  if (previous && /[A-Za-z0-9_$]/.test(previous)) return false;
  let cursor = index + 4;
  while (value[cursor] === " " || value[cursor] === "\t") cursor += 1;
  return value[cursor] === "=";
}

function candidateAt(value: string, start: number): string | undefined {
  let quote: '"' | "'" | undefined;
  let escaped = false;
  let lineComment = false;
  let parens = 0;
  let brackets = 0;
  let braces = 0;

  for (let i = start; i < value.length; i += 1) {
    const ch = value[i]!;
    if (lineComment) {
      if (ch === "\n") lineComment = false;
      continue;
    }
    if (quote) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === quote) quote = undefined;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === "#" || (ch === "/" && value[i + 1] === "/")) {
      lineComment = true;
      continue;
    }
    if (ch === "\\") return undefined;

    const atTop = parens === 0 && brackets === 0 && braces === 0;
    if (i > start && atTop && (value.startsWith("```", i) || isRootCandidateAt(value, i))) {
      return value.slice(start, i);
    }

    if (ch === "(") parens += 1;
    else if (ch === ")") parens -= 1;
    else if (ch === "[") brackets += 1;
    else if (ch === "]") brackets -= 1;
    else if (ch === "{") braces += 1;
    else if (ch === "}") braces -= 1;

    if (parens < 0 || brackets < 0 || braces < 0) return undefined;
  }

  if (quote || parens !== 0 || brackets !== 0 || braces !== 0) return undefined;
  return value.slice(start);
}

function normalizeCandidate(value: string): string {
  return value
    .trim()
    .replace(/\n[\t ]*```[\t ]*$/, "")
    .trim();
}

export function isRenderableOpenUI(value: string): boolean {
  if (!value.trim()) return false;
  try {
    const result = getParser().parse(value);
    return (
      result.root?.typeName === libraryRoot() &&
      !result.meta.incomplete &&
      result.meta.errors.length === 0 &&
      result.meta.unresolved.length === 0
    );
  } catch {
    return false;
  }
}

export function createOpenUIStatus(
  title: string,
  description: string,
  tone?: "warning" | "danger",
): string {
  const lines = [
    `heading = Text(${JSON.stringify(title)}, "md", null, "semibold")`,
    `description = Text(${JSON.stringify(description)})`,
  ];
  if (!tone) return ["root = Col([heading, description])", ...lines].join("\n");
  const label = tone === "warning" ? "Warning" : "Error";
  return [
    "root = Col([badge, heading, description])",
    `badge = Badge(${JSON.stringify(label)}, ${JSON.stringify(tone)})`,
    ...lines,
  ].join("\n");
}

function issueText(value: unknown): string {
  if (typeof value === "string") return value;
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

export function describeOpenUIProblems(value: string): string[] {
  if (!value.trim()) return ["The response was empty."];
  try {
    const result = getParser().parse(value);
    const issues = result.meta.errors.map(issueText);
    issues.push(...result.meta.unresolved.map((name) => `Unresolved reference: ${name}`));
    if (!result.root) issues.push("No renderable root component was produced.");
    else if (result.root.typeName !== libraryRoot()) {
      issues.push(`The root component must be ${libraryRoot()}, not ${result.root.typeName}.`);
    }
    if (result.meta.incomplete) issues.push("The OpenUI program is incomplete.");
    return [...new Set(issues)];
  } catch (error) {
    return [error instanceof Error ? error.message : String(error)];
  }
}

function latestRenderableRootCandidate(
  value: string,
  acceptsIndex: (index: number) => boolean = () => true,
): { value: string; index: number } | undefined {
  const normalized = normalizeCandidate(value);
  const indexes = rootCandidateIndexes(normalized);
  for (let i = indexes.length - 1; i >= 0; i -= 1) {
    const idx = indexes[i]!;
    if (!acceptsIndex(idx)) continue;
    const extracted = candidateAt(normalized, idx);
    if (!extracted) continue;
    const candidate = normalizeCandidate(extracted);
    if (isRenderableOpenUI(candidate)) {
      return { value: candidate, index: idx };
    }
  }
  return undefined;
}

export function extractValidOpenUI(value: string): string | undefined {
  const normalized = normalizeCandidate(value);
  const blocks = fencedBlocks(normalized);
  const candidates: Array<{ value: string; index: number }> = [];

  for (const block of blocks) {
    const candidate = latestRenderableRootCandidate(block.value);
    if (candidate) {
      candidates.push({ value: candidate.value, index: block.start + candidate.index });
    }
  }

  const raw = latestRenderableRootCandidate(normalized, (idx) => {
    if (blocks.some((b) => idx >= b.start && idx < b.end)) return false;
    const lineStart = normalized.lastIndexOf("\n", idx - 1) + 1;
    const startsOnOwnLine = normalized.slice(lineStart, idx).trim() === "";
    const followsFence = blocks.some((b) => b.end <= idx);
    const prev = normalized[idx - 1];
    const followsExpr = Boolean(prev && /[)\]}]/.test(prev));
    return startsOnOwnLine || !followsFence || followsExpr;
  });

  if (raw) candidates.push(raw);
  candidates.sort((a, b) => b.index - a.index);
  return candidates[0]?.value;
}

export class OpenUIOutputAccumulator {
  private lastRenderable = "";
  private value = "";

  push(delta: string): void {
    this.value += delta;
  }

  resetForCorrection(): void {
    const valid = extractValidOpenUI(this.value);
    if (valid) this.lastRenderable = valid;
    this.value = "";
  }

  hasRenderable(): boolean {
    return Boolean(extractValidOpenUI(this.value) || this.lastRenderable);
  }

  needsCorrection(): boolean {
    return Boolean(this.value.trim()) && !this.hasRenderable();
  }

  correctionPrompt(): string {
    const candidate = normalizeCandidate(this.value);
    const issues = describeOpenUIProblems(candidate);
    return [
      "Your previous final response failed OpenUI Lang validation.",
      "Do not call any tools. Return ONLY one corrected OpenUI Lang program starting with `root = Col([...])`.",
      "Keep the exact same factual findings and ensure every referenced identifier is defined.",
      "Validation issues:",
      ...issues.map((i) => `- ${i}`),
      "Invalid output:",
      "```openui",
      candidate.slice(0, 12_000),
      "```",
    ].join("\n");
  }

  finish(): string {
    const valid = extractValidOpenUI(this.value);
    if (valid) return valid;
    if (this.lastRenderable) return this.lastRenderable;
    if (!this.value.trim()) {
      return createOpenUIStatus(
        "No OpenUI response produced",
        "Factory Droid completed the turn without emitting an OpenUI Lang program.",
        "warning",
      );
    }
    const detail = describeOpenUIProblems(this.value)[0] ?? "Validation failed.";
    return createOpenUIStatus(
      "Unable to render Droid OpenUI response",
      `The final OpenUI Lang program failed schema validation after retry. ${detail}`,
      "warning",
    );
  }
}

export function chunkOpenUIOutput(value: string): string[] {
  if (!value) return [];
  const target = Math.max(MIN_STREAM_CHUNK_SIZE, Math.ceil(value.length / MAX_STREAM_CHUNKS));
  const chunks: string[] = [];
  for (let start = 0; start < value.length; ) {
    let end = Math.min(start + target, value.length);
    const nl = value.indexOf("\n", end);
    if (nl !== -1 && nl - end <= 96) end = nl + 1;
    chunks.push(value.slice(start, end));
    start = end;
  }
  return chunks;
}
