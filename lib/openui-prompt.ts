import type { LibraryJSONSchema, LibrarySpec } from "@openuidev/lang-core";
import { generateSystemPrompt } from "@openuidev/lang-core";
import { readFileSync } from "fs";
import { join } from "path";
import { promptOptions } from "@/src/lib/prompt-options";

let cachedSpec: LibrarySpec | null = null;

export function loadSpec(): LibrarySpec {
  if (!cachedSpec) {
    cachedSpec = JSON.parse(
      readFileSync(join(process.cwd(), "src/generated/spec.json"), "utf-8"),
    ) as LibrarySpec;
  }
  return cachedSpec;
}

export function localSystemPrompt(): string {
  return generateSystemPrompt({ library: loadSpec(), promptOptions });
}

export function librarySchema(): LibraryJSONSchema {
  const schema = loadSpec().schema;
  if (!schema) {
    throw new Error("src/generated/spec.json is missing schema — run npm run generate");
  }
  return schema;
}

export function libraryRoot(): string {
  return loadSpec().root ?? "Col";
}
