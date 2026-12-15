import { execFile } from "child_process";
import { randomUUID } from "crypto";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "fs";
import { basename, extname, join, resolve } from "path";
import { promisify } from "util";
import Papa from "papaparse";
import * as XLSX from "xlsx";
import { classifyFile, type DetectedFile } from "./modality-router";

const execFileAsync = promisify(execFile);

const UPLOADS_ROOT = resolve(process.cwd(), ".openui-uploads");
const CLIPS_ROOT = join(UPLOADS_ROOT, "clips");

export function ensureUploadDirs() {
  if (!existsSync(UPLOADS_ROOT)) mkdirSync(UPLOADS_ROOT, { recursive: true });
  if (!existsSync(CLIPS_ROOT)) mkdirSync(CLIPS_ROOT, { recursive: true });
}

export interface UploadedFileMetadata extends DetectedFile {
  id: string;
  url: string;
  diskPath: string;
  summary: string;
  extracted?: {
    pageCount?: number;
    textPreview?: string;
    columns?: Array<{ key: string; label: string; type: "string" | "number" | "status" }>;
    rows?: Array<Record<string, string | number | boolean | null>>;
    rowCount?: number;
    durationSec?: number;
    mediaCodec?: string;
    lineCount?: number;
    codeSnippet?: string;
  };
}

export function resolveSafeMediaPath(srcUrl: string): string | null {
  ensureUploadDirs();
  if (srcUrl.startsWith("/samples/")) {
    const fileName = basename(srcUrl);
    const candidate = resolve(process.cwd(), "public", "samples", fileName);
    if (candidate.startsWith(resolve(process.cwd(), "public", "samples")) && existsSync(candidate)) {
      return candidate;
    }
    return null;
  }
  if (srcUrl.startsWith("/api/files/")) {
    const rel = srcUrl.slice("/api/files/".length);
    const clean = rel.replace(/^clips\//, "clips/");
    const candidate = resolve(UPLOADS_ROOT, clean);
    if (candidate.startsWith(UPLOADS_ROOT) && existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}

export function parseTabularFile(filePath: string) {
  const ext = extname(filePath).toLowerCase();
  let rawRows: Array<Record<string, unknown>> = [];

  if (ext === ".xlsx" || ext === ".xls") {
    const workbook = XLSX.readFile(filePath);
    const firstSheet = workbook.SheetNames[0];
    if (firstSheet) {
      rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(workbook.Sheets[firstSheet]!);
    }
  } else if (ext === ".json") {
    const parsed = JSON.parse(readFileSync(filePath, "utf-8")) as unknown;
    if (Array.isArray(parsed)) {
      rawRows = parsed.filter((r): r is Record<string, unknown> => Boolean(r && typeof r === "object"));
    } else if (parsed && typeof parsed === "object") {
      const obj = parsed as Record<string, unknown>;
      const firstArr = Object.values(obj).find((v) => Array.isArray(v));
      if (Array.isArray(firstArr)) {
        rawRows = firstArr.filter((r): r is Record<string, unknown> => Boolean(r && typeof r === "object"));
      } else {
        rawRows = [obj];
      }
    }
  } else {
    const text = readFileSync(filePath, "utf-8");
    const parsed = Papa.parse<Record<string, unknown>>(text, {
      header: true,
      dynamicTyping: true,
      skipEmptyLines: true,
    });
    rawRows = parsed.data;
  }

  const keys = rawRows[0] ? Object.keys(rawRows[0]) : [];
  const columns = keys.map((key) => {
    const sampleVal = rawRows.find((r) => r[key] !== null && r[key] !== undefined)?.[key];
    const type: "string" | "number" | "status" =
      key.toLowerCase().includes("status") || key.toLowerCase().includes("severity")
        ? "status"
        : typeof sampleVal === "number"
          ? "number"
          : "string";
    return {
      key,
      label: key.replace(/_/g, " "),
      type,
    };
  });

  const rows = rawRows.slice(0, 100).map((row) => {
    const clean: Record<string, string | number | boolean | null> = {};
    for (const k of keys) {
      const v = row[k];
      if (typeof v === "string" || typeof v === "number" || typeof v === "boolean" || v === null) {
        clean[k] = v;
      } else if (v === undefined) {
        clean[k] = null;
      } else {
        clean[k] = JSON.stringify(v);
      }
    }
    return clean;
  });

  return { columns, rows, rowCount: rawRows.length };
}

export function extractPdfHeuristic(filePath: string): { pageCount: number; textPreview: string } {
  const buf = readFileSync(filePath);
  const latin = buf.toString("latin1");
  const pageMatches = latin.match(/\/Type\s*\/Page\b/g);
  const pageCount = Math.max(1, pageMatches ? pageMatches.length : 1);

  const textRuns: string[] = [];
  const regex = /\(([^()]{4,140})\)\s*Tj/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(latin)) !== null && textRuns.length < 40) {
    const cleaned = match[1]!.replace(/\\\(/g, "(").replace(/\\\)/g, ")").trim();
    if (cleaned && /[a-zA-Z]{2,}/.test(cleaned)) {
      textRuns.push(cleaned);
    }
  }
  return {
    pageCount,
    textPreview: textRuns.join("\n").slice(0, 1800) || "PDF binary uploaded (rendered via PDF.js).",
  };
}

export async function probeMediaFile(
  filePath: string,
): Promise<{ durationSec?: number; mediaCodec?: string }> {
  try {
    const { stdout } = await execFileAsync(
      "ffprobe",
      [
        "-v",
        "quiet",
        "-print_format",
        "json",
        "-show_format",
        "-show_streams",
        filePath,
      ],
      { timeout: 10_000 },
    );
    const parsed = JSON.parse(stdout) as {
      format?: { duration?: string };
      streams?: Array<{ codec_name?: string; codec_type?: string }>;
    };
    const durationSec = parsed.format?.duration ? Number(parsed.format.duration) : undefined;
    const codecs = (parsed.streams ?? [])
      .map((s) => s.codec_name)
      .filter(Boolean)
      .join(" / ");
    return {
      durationSec: Number.isFinite(durationSec) ? Number(durationSec!.toFixed(2)) : undefined,
      mediaCodec: codecs || undefined,
    };
  } catch {
    return {};
  }
}

export async function extractMediaClip(params: {
  src: string;
  startSec: number;
  endSec: number;
  kind: "audio" | "video";
}): Promise<{ ok: boolean; clipUrl?: string; message: string; bytes?: number }> {
  ensureUploadDirs();
  const sourcePath = resolveSafeMediaPath(params.src);
  if (!sourcePath) {
    return { ok: false, message: `Source media not found for ${params.src}.` };
  }

  const start = Math.max(0, Number(params.startSec) || 0);
  const duration = Math.max(0.5, (Number(params.endSec) || start + 2) - start);
  const ext = params.kind === "audio" ? ".wav" : ".mp4";
  const outName = `clip-${Date.now()}-${randomUUID().slice(0, 6)}${ext}`;
  const outPath = join(CLIPS_ROOT, outName);

  const args =
    params.kind === "audio"
      ? [
          "-y",
          "-hide_banner",
          "-loglevel",
          "error",
          "-ss",
          String(start),
          "-t",
          String(duration),
          "-i",
          sourcePath,
          "-c:a",
          "pcm_s16le",
          outPath,
        ]
      : [
          "-y",
          "-hide_banner",
          "-loglevel",
          "error",
          "-ss",
          String(start),
          "-t",
          String(duration),
          "-i",
          sourcePath,
          "-c:v",
          "libx264",
          "-preset",
          "ultrafast",
          "-pix_fmt",
          "yuv420p",
          "-c:a",
          "aac",
          outPath,
        ];

  try {
    await execFileAsync("ffmpeg", args, { timeout: 30_000 });
    const size = statSync(outPath).size;
    return {
      ok: true,
      clipUrl: `/api/files/clips/${outName}`,
      bytes: size,
      message: `ffmpeg extracted ${duration.toFixed(1)}s ${params.kind} clip (${(size / 1024).toFixed(1)} KB).`,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes("ENOENT")) {
      return {
        ok: false,
        message: "ffmpeg is not installed on this machine. Install ffmpeg to enable server-side clip export.",
      };
    }
    return { ok: false, message: `ffmpeg clip extraction failed: ${msg}` };
  }
}

export async function saveAndInspectUpload(
  fileName: string,
  mimeType: string,
  buffer: Buffer,
): Promise<UploadedFileMetadata> {
  ensureUploadDirs();
  const classified = classifyFile(fileName, buffer.byteLength, mimeType);
  const safeExt = classified.extension ? `.${classified.extension.replace(/[^a-z0-9]/gi, "")}` : "";
  const id = `${Date.now()}-${randomUUID().slice(0, 8)}${safeExt}`;
  const diskPath = join(UPLOADS_ROOT, id);
  writeFileSync(diskPath, buffer);

  const url = `/api/files/${id}`;
  const extracted: UploadedFileMetadata["extracted"] = {};
  let summary = `${classified.name} (${(buffer.byteLength / 1024).toFixed(1)} KB)`;

  if (classified.modality === "data") {
    try {
      const parsed = parseTabularFile(diskPath);
      extracted.columns = parsed.columns;
      extracted.rows = parsed.rows;
      extracted.rowCount = parsed.rowCount;
      summary = `${classified.name}: ${parsed.rowCount} rows × ${parsed.columns.length} columns`;
    } catch {
      summary = `${classified.name}: tabular file uploaded`;
    }
  } else if (classified.modality === "pdf") {
    const pdfInfo = extractPdfHeuristic(diskPath);
    extracted.pageCount = pdfInfo.pageCount;
    extracted.textPreview = pdfInfo.textPreview;
    summary = `${classified.name}: ${pdfInfo.pageCount} page(s) extracted`;
  } else if (classified.modality === "audio" || classified.modality === "video") {
    const probed = await probeMediaFile(diskPath);
    extracted.durationSec = probed.durationSec;
    extracted.mediaCodec = probed.mediaCodec;
    summary = `${classified.name}: ${probed.durationSec ? `${probed.durationSec}s` : "media ready"} ${probed.mediaCodec ? `(${probed.mediaCodec})` : ""}`.trim();
  } else if (classified.modality === "code") {
    const text = buffer.toString("utf-8");
    const lines = text.split(/\r?\n/);
    extracted.lineCount = lines.length;
    extracted.codeSnippet = lines.slice(0, 80).join("\n");
    summary = `${classified.name}: ${lines.length} lines of ${classified.extension || "text"}`;
  }

  return {
    ...classified,
    id,
    url,
    diskPath,
    summary,
    extracted,
  };
}

export function getUploadDiskPath(relId: string): string | null {
  ensureUploadDirs();
  const normalized = relId.replace(/^\/+/, "");
  const full = resolve(UPLOADS_ROOT, normalized);
  if (!full.startsWith(UPLOADS_ROOT) || !existsSync(full)) return null;
  return full;
}
