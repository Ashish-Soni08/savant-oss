import { execFile } from "node:child_process";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { afterEach, describe, expect, it } from "vitest";
import { packCorpus } from "../corpus-packer";
import { TOKEN_COUNT_KIND } from "../types";

const execFileAsync = promisify(execFile);
const temporaryDirectories: string[] = [];

async function fixtureRepository(): Promise<string> {
  const repo = await mkdtemp(join(tmpdir(), "savant-corpus-"));
  temporaryDirectories.push(repo);
  await execFileAsync("git", ["init", "--quiet", repo]);
  await mkdir(join(repo, "src"), { recursive: true });
  await mkdir(join(repo, "deps"), { recursive: true });
  await Promise.all([
    writeFile(join(repo, "src", "z.ts"), "const emoji = '🔥';\r\n"),
    writeFile(join(repo, "src", "a.ts"), "export const a = 1;"),
    writeFile(join(repo, "README.md"), "# Fixture\n"),
    writeFile(join(repo, "spec.txt"), "External specification\n"),
    writeFile(join(repo, ".env"), "SUBQ_API_KEY=must-not-be-packed\n"),
    writeFile(join(repo, "package-lock.json"), "{}\n"),
    writeFile(join(repo, "deps", "generated.js"), "vendored\n"),
    writeFile(join(repo, "src", "bundle.min.js"), "minified\n"),
    writeFile(join(repo, "src", "pixel.png"), Buffer.from([0, 1, 2, 3])),
  ]);
  await execFileAsync("git", ["-C", repo, "add", "-f", "."]);
  return repo;
}

afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map((directory) =>
    rm(directory, { recursive: true, force: true }),
  ));
});

describe("packCorpus", () => {
  it("builds a deterministic canonical corpus with honest counts and exclusions", async () => {
    const repo = await fixtureRepository();
    const first = await packCorpus({ repoPath: repo, extraFiles: ["spec.txt"] });
    const second = await packCorpus({ repoPath: repo, extraFiles: ["spec.txt"] });

    expect(second.manifest).toEqual(first.manifest);
    expect(await readFile(second.corpusPath, "utf8")).toBe(
      await readFile(first.corpusPath, "utf8"),
    );
    expect(first.manifest.corpusHash).toMatch(/^[a-f\d]{64}$/);
    expect(first.manifest.files.map((file) => file.path)).toEqual([
      "README.md",
      "spec.txt",
      "src/a.ts",
      "src/z.ts",
    ]);
    expect(first.manifest.totals.fileCount).toBe(4);
    expect(first.manifest.totals.excludedFileCount).toBe(5);
    expect(first.manifest.files.every((file) => file.tokenCountKind === TOKEN_COUNT_KIND)).toBe(
      true,
    );
    const emojiFile = first.manifest.files.find((file) => file.path === "src/z.ts")!;
    expect(emojiFile.chars).toBe(Array.from("const emoji = '🔥';\n").length);
    expect(emojiFile.bytes).toBe(Buffer.byteLength("const emoji = '🔥';\n"));
    expect(emojiFile.estimatedTokens).toBe(Math.round(emojiFile.chars / 4));
    expect(first.manifest.excluded).toEqual(
      expect.arrayContaining([
        { path: ".env", reason: "secret_or_credential_file" },
        { path: "deps/generated.js", reason: "vendored_or_generated_source" },
        { path: "package-lock.json", reason: "lockfile" },
      ]),
    );
    const corpus = await readFile(first.corpusPath, "utf8");
    expect(corpus).toContain("===== BEGIN FILE: src/a.ts =====");
    expect(corpus).not.toContain("must-not-be-packed");
    expect(corpus.indexOf("README.md")).toBeLessThan(corpus.indexOf("src/a.ts"));
  });
});
