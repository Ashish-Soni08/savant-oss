import { mkdir, open } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import type { LedgerRow } from "./types";

const HEADER = [
  "timestamp",
  "runId",
  "phase",
  "subject",
  "decision",
  "why",
  "evidence",
  "result",
  "details",
].join("\t");
const queues = new Map<string, Promise<void>>();

export function sanitizeLedgerCell(value: unknown): string {
  const redacted = String(value ?? "")
    .replace(/Bearer\s+[^\s,;]+/gi, "Bearer [redacted]")
    .replace(
      /\b(SUBQ_API_KEY|AI_GATEWAY_API_KEY|GITHUB_TOKEN|FACTORY_API_KEY)\s*[:=]\s*[^\s,;]+/gi,
      "$1=[redacted]",
    )
    .replace(/[\t\r\n]+/g, " ")
    .trim();
  return /^[=+\-@]/.test(redacted) ? `'${redacted}` : redacted;
}

async function appendNow(filePath: string, row: LedgerRow): Promise<void> {
  await mkdir(dirname(filePath), { recursive: true });
  const handle = await open(filePath, "a+");
  try {
    const stat = await handle.stat();
    if (stat.size === 0) await handle.writeFile(`${HEADER}\n`, "utf8");
    const values = [
      row.timestamp ?? new Date().toISOString(),
      row.runId,
      row.phase,
      row.subject,
      row.decision,
      row.why,
      row.evidence,
      row.result,
      row.details ? JSON.stringify(row.details) : "",
    ].map(sanitizeLedgerCell);
    await handle.writeFile(`${values.join("\t")}\n`, "utf8");
    await handle.sync();
  } finally {
    await handle.close();
  }
}

export async function appendLedgerRow(filePath: string, row: LedgerRow): Promise<void> {
  const key = resolve(filePath);
  const previous = queues.get(key) ?? Promise.resolve();
  const operation = previous.catch(() => undefined).then(() => appendNow(key, row));
  queues.set(key, operation);
  try {
    await operation;
  } finally {
    if (queues.get(key) === operation) queues.delete(key);
  }
}
