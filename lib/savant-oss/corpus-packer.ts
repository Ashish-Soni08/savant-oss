import { createHash, randomUUID } from "node:crypto";
import { once } from "node:events";
import { execFile } from "node:child_process";
import {
  createWriteStream,
  existsSync,
} from "node:fs";
import {
  lstat,
  mkdir,
  readFile,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { basename, join, relative, resolve, sep } from "node:path";
import { TextDecoder } from "node:util";
import { promisify } from "node:util";
import {
  TOKEN_COUNT_KIND,
  type CorpusDirectorySummary,
  type CorpusExclusion,
  type CorpusFileEntry,
  type CorpusManifest,
  type PackCorpusOptions,
  type PackCorpusResult,
} from "./types";

const execFileAsync = promisify(execFile);
const utf8Decoder = new TextDecoder("utf-8", { fatal: true });
const LOCKFILES = new Set([
  "bun.lock",
  "bun.lockb",
  "cargo.lock",
  "composer.lock",
  "gemfile.lock",
  "npm-shrinkwrap.json",
  "package-lock.json",
  "pipfile.lock",
  "pnpm-lock.yaml",
  "poetry.lock",
  "uv.lock",
  "yarn.lock",
]);
const BINARY_EXTENSIONS = new Set([
  ".7z",
  ".avi",
  ".bmp",
  ".class",
  ".dll",
  ".dylib",
  ".eot",
  ".exe",
  ".gif",
  ".gz",
  ".ico",
  ".jar",
  ".jpeg",
  ".jpg",
  ".mov",
  ".mp3",
  ".mp4",
  ".otf",
  ".pdf",
  ".png",
  ".pyc",
  ".so",
  ".tar",
  ".ttf",
  ".wav",
  ".webm",
  ".webp",
  ".woff",
  ".woff2",
  ".zip",
]);

export function toPosixPath(path: string): string {
  return path.split(sep).join("/").replace(/\\/g, "/");
}

export function estimateTokens(chars: number): number {
  return Math.round(chars / 4);
}

function countUnicodeCharacters(text: string): number {
  let count = 0;
  for (const character of text) {
    if (character.length > 0) count += 1;
  }
  return count;
}

function extensionOf(path: string): string {
  const base = basename(path).toLowerCase();
  const dot = base.lastIndexOf(".");
  return dot >= 0 ? base.slice(dot) : "";
}

export function classifyExclusionPath(path: string): string | null {
  const normalized = toPosixPath(path).replace(/^\.\//, "");
  const lower = normalized.toLowerCase();
  const base = basename(lower);
  const segments = lower.split("/");

  if (!normalized || normalized.startsWith("../") || normalized.includes("\0")) {
    return "unsafe_path";
  }
  if (/[\r\n]/.test(normalized)) return "unsupported_path";
  if (
    segments.some(
      (segment) =>
        segment === ".git" ||
        segment === "node_modules" ||
        segment === ".savant-oss" ||
        segment === ".next" ||
        segment === "coverage",
    )
  ) {
    return "repository_or_dependency_artifact";
  }
  if (
    lower === "deps" ||
    lower.startsWith("deps/") ||
    lower.includes("/deps/") ||
    lower.startsWith("vendor/") ||
    lower.includes("/vendor/") ||
    lower.startsWith("third_party/") ||
    lower.startsWith("third-party/") ||
    lower.startsWith("lib/llhttp/") ||
    lower.startsWith("lib/milo/")
  ) {
    return "vendored_or_generated_source";
  }
  if (LOCKFILES.has(base)) return "lockfile";
  if (
    base.startsWith(".env") ||
    base.endsWith(".pem") ||
    base.endsWith(".key") ||
    base.endsWith(".p12") ||
    base.endsWith(".pfx") ||
    base === "id_rsa" ||
    base === "id_dsa" ||
    base === "credentials" ||
    base === "credentials.json" ||
    base.includes("secret")
  ) {
    return "secret_or_credential_file";
  }
  if (/\.min\.(?:cjs|css|js|mjs)$/.test(base) || base.endsWith(".map")) {
    return "minified_or_source_map";
  }
  if (BINARY_EXTENSIONS.has(extensionOf(lower))) return "binary_extension";
  return null;
}

async function listTrackedFiles(repoPath: string): Promise<string[]> {
  const { stdout } = await execFileAsync("git", ["-C", repoPath, "ls-files", "-z"], {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    windowsHide: true,
  });
  return stdout.split("\0").filter(Boolean).map(toPosixPath);
}

async function currentCommit(repoPath: string): Promise<string | null> {
  try {
    const { stdout } = await execFileAsync("git", ["-C", repoPath, "rev-parse", "HEAD"], {
      encoding: "utf8",
      windowsHide: true,
    });
    return stdout.trim() || null;
  } catch {
    return null;
  }
}

async function writePart(
  stream: ReturnType<typeof createWriteStream>,
  hash: ReturnType<typeof createHash>,
  text: string,
): Promise<void> {
  hash.update(text, "utf8");
  if (!stream.write(text, "utf8")) await once(stream, "drain");
}

export async function packCorpus(options: PackCorpusOptions): Promise<PackCorpusResult> {
  const repoPath = resolve(options.repoPath);
  const outputRoot = resolve(/*turbopackIgnore: true*/ options.outputRoot ?? join(repoPath, ".savant-oss"));
  const manifestsRoot = join(outputRoot, "manifests");
  await mkdir(manifestsRoot, { recursive: true });

  const tracked = await listTrackedFiles(repoPath);
  const extraFiles = (options.extraFiles ?? []).map((file) => {
    const absolute = resolve(repoPath, file);
    const rel = toPosixPath(relative(repoPath, absolute));
    if (!rel || rel === ".." || rel.startsWith("../") || resolve(absolute) !== absolute) {
      throw new Error(`Extra corpus file must be inside the repository: ${file}`);
    }
    return rel;
  });
  const candidates = [...new Set([...tracked, ...extraFiles])].sort((a, b) =>
    a < b ? -1 : a > b ? 1 : 0,
  );
  const commit = await currentCommit(repoPath);
  const tempPath = join(manifestsRoot, `.corpus-${randomUUID()}.tmp`);
  const stream = createWriteStream(tempPath, { encoding: "utf8", flags: "wx" });
  const hash = createHash("sha256");
  const files: CorpusFileEntry[] = [];
  const excluded: CorpusExclusion[] = [];
  const directoryMap = new Map<string, CorpusDirectorySummary>();

  try {
    for (const path of candidates) {
      const pathReason = classifyExclusionPath(path);
      if (pathReason) {
        excluded.push({ path, reason: pathReason });
        continue;
      }

      const absolutePath = resolve(repoPath, ...path.split("/"));
      let info;
      try {
        info = await lstat(absolutePath);
      } catch {
        excluded.push({ path, reason: "unreadable_or_missing" });
        continue;
      }
      if (info.isSymbolicLink()) {
        excluded.push({ path, reason: "symbolic_link" });
        continue;
      }
      if (!info.isFile()) {
        excluded.push({ path, reason: "not_a_regular_file" });
        continue;
      }

      let buffer: Buffer;
      let decoded: string;
      try {
        buffer = await readFile(absolutePath);
        decoded = utf8Decoder.decode(buffer);
      } catch {
        excluded.push({ path, reason: "binary_or_non_utf8" });
        continue;
      }
      if (decoded.includes("\0")) {
        excluded.push({ path, reason: "binary_or_non_utf8" });
        continue;
      }

      const text = decoded.replace(/\r\n?/g, "\n");
      const bytes = Buffer.byteLength(text, "utf8");
      const chars = countUnicodeCharacters(text);
      const estimatedTokens = estimateTokens(chars);
      files.push({ path, bytes, chars, estimatedTokens, tokenCountKind: TOKEN_COUNT_KIND });

      const directory = path.includes("/") ? path.split("/")[0]! : ".";
      const summary = directoryMap.get(directory) ?? {
        directory,
        fileCount: 0,
        bytes: 0,
        chars: 0,
        estimatedTokens: 0,
        tokenCountKind: TOKEN_COUNT_KIND,
      };
      summary.fileCount += 1;
      summary.bytes += bytes;
      summary.chars += chars;
      summary.estimatedTokens += estimatedTokens;
      directoryMap.set(directory, summary);

      await writePart(stream, hash, `===== BEGIN FILE: ${path} =====\n`);
      await writePart(stream, hash, text);
      if (!text.endsWith("\n")) await writePart(stream, hash, "\n");
      await writePart(stream, hash, `===== END FILE: ${path} =====\n`);
    }
    stream.end();
    await once(stream, "finish");
  } catch (error) {
    stream.destroy();
    await rm(tempPath, { force: true });
    throw error;
  }

  const corpusHash = hash.digest("hex");
  const corpusDirectory = join(manifestsRoot, corpusHash);
  const corpusPath = join(corpusDirectory, "corpus.txt");
  const manifestPath = join(corpusDirectory, "manifest.json");
  await mkdir(corpusDirectory, { recursive: true });
  if (existsSync(corpusPath)) await rm(tempPath, { force: true });
  else await rename(tempPath, corpusPath);

  const totals = files.reduce(
    (sum, file) => ({
      fileCount: sum.fileCount + 1,
      excludedFileCount: 0,
      bytes: sum.bytes + file.bytes,
      chars: sum.chars + file.chars,
      estimatedTokens: sum.estimatedTokens + file.estimatedTokens,
      tokenCountKind: TOKEN_COUNT_KIND,
    }),
    {
      fileCount: 0,
      excludedFileCount: excluded.length,
      bytes: 0,
      chars: 0,
      estimatedTokens: 0,
      tokenCountKind: TOKEN_COUNT_KIND,
    },
  );
  const manifest: CorpusManifest = {
    formatVersion: 1,
    corpusHash,
    commit,
    tokenCountKind: TOKEN_COUNT_KIND,
    totals: { ...totals, excludedFileCount: excluded.length },
    directories: [...directoryMap.values()].sort((a, b) =>
      a.directory.localeCompare(b.directory),
    ),
    files,
    excluded,
  };
  await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
  return { manifest, corpusPath, manifestPath };
}
