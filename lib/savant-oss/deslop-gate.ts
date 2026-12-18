export type DeslopSeverity = "error" | "warning";

export type DeslopRule =
  | "type_escape"
  | "debug_leftover"
  | "placeholder_marker"
  | "empty_catch"
  | "comment_bloat";

export interface DeslopFinding {
  rule: DeslopRule;
  severity: DeslopSeverity;
  filePath: string;
  line: number;
  message: string;
  excerpt: string;
}

export interface DeslopReport {
  passed: boolean;
  errorCount: number;
  warningCount: number;
  findings: DeslopFinding[];
  addedCodeLines: number;
  addedCommentLines: number;
  commentRatio: number;
}

interface AddedLine {
  filePath: string;
  line: number;
  text: string;
}

interface FileDiff {
  filePath: string;
  addedLines: AddedLine[];
}

const SOURCE_FILE = /\.(?:[cm]?[jt]sx?|py|rb|go|rs|java|kt|php)$/i;
const TYPESCRIPT_OR_JAVASCRIPT = /\.(?:[cm]?[jt]sx?)$/i;
const TEST_FILE = /test|spec|__tests__/i;
const COMMENT_START = /\/\/|#|\/\*|^\s*\*|<!--/;
const PLACEHOLDER = /\b(?:TODO|FIXME|XXX|HACK)\b/;

function filePathFromHeader(line: string): string {
  let filePath = line.slice(4).trim();
  if (filePath.startsWith('"') && filePath.endsWith('"')) {
    filePath = filePath.slice(1, -1);
  }
  return filePath.startsWith("b/") ? filePath.slice(2) : filePath;
}

function parseDiff(unifiedDiff: string): FileDiff[] {
  const files = new Map<string, FileDiff>();
  let currentFile = "";
  let newLine = 0;

  for (const rawLine of unifiedDiff.split("\n")) {
    if (rawLine.startsWith("diff --git ")) {
      currentFile = "";
      continue;
    }
    if (rawLine.startsWith("+++ ")) {
      const headerPath = filePathFromHeader(rawLine);
      currentFile = headerPath === "/dev/null" ? "" : headerPath;
      if (currentFile && !files.has(currentFile)) {
        files.set(currentFile, { filePath: currentFile, addedLines: [] });
      }
      continue;
    }
    if (rawLine.startsWith("@@")) {
      const match = /\+(\d+)(?:,\d+)?/.exec(rawLine);
      newLine = match ? Number(match[1]) : 0;
      continue;
    }
    if (rawLine.startsWith("+") && !rawLine.startsWith("+++")) {
      if (currentFile) {
        files.get(currentFile)!.addedLines.push({
          filePath: currentFile,
          line: newLine,
          text: rawLine.slice(1),
        });
      }
      newLine += 1;
      continue;
    }
    if (!rawLine.startsWith("-") && !rawLine.startsWith("\\")) {
      newLine += 1;
    }
  }

  return [...files.values()];
}

function finding(
  file: FileDiff,
  line: AddedLine,
  rule: DeslopRule,
  severity: DeslopSeverity,
  message: string,
): DeslopFinding {
  return {
    rule,
    severity,
    filePath: file.filePath,
    line: line.line,
    message,
    excerpt: line.text.trim().slice(0, 240),
  };
}

function lineForOffset(lines: AddedLine[], offset: number): AddedLine {
  let consumed = 0;
  for (const line of lines) {
    if (offset <= consumed + line.text.length) return line;
    consumed += line.text.length + 1;
  }
  return lines.at(-1)!;
}

function scanFile(file: FileDiff): {
  findings: DeslopFinding[];
  codeLines: number;
  commentLines: number;
} {
  const findings: DeslopFinding[] = [];
  const sourceFile = SOURCE_FILE.test(file.filePath);
  const testFile = TEST_FILE.test(file.filePath);
  const codeFile = TYPESCRIPT_OR_JAVASCRIPT.test(file.filePath);
  let codeLines = 0;
  let commentLines = 0;

  for (const line of file.addedLines) {
    const trimmed = line.text.trim();
    const comment = COMMENT_START.test(line.text);
    if (!trimmed) continue;
    if (sourceFile) {
      if (comment) commentLines += 1;
      else codeLines += 1;
    }

    if (codeFile) {
      const escapes = [
        /\bas\s+any\b/.test(line.text) ? "as any" : "",
        /:\s*any\b/.test(line.text) ? ": any" : "",
        /@ts-ignore/.test(line.text) ? "@ts-ignore" : "",
        /@ts-expect-error/.test(line.text) ? "@ts-expect-error" : "",
      ].filter(Boolean);
      if (escapes.length > 0) {
        findings.push(
          finding(
            file,
            line,
            "type_escape",
            testFile ? "warning" : "error",
            `Type-safety escape added: ${escapes.join(", ")}.`,
          ),
        );
      }
    }

    if (sourceFile && !testFile) {
      const debugPatterns = [
        /console\.log\s*\(/.test(line.text) ? "console.log" : "",
        /console\.debug\s*\(/.test(line.text) ? "console.debug" : "",
        /\bdebugger\b/.test(line.text) ? "debugger" : "",
        /\bprint\s*\(/.test(line.text) ? "print" : "",
      ].filter(Boolean);
      if (debugPatterns.length > 0) {
        findings.push(
          finding(
            file,
            line,
            "debug_leftover",
            "error",
            `Debug leftover added: ${debugPatterns.join(", ")}.`,
          ),
        );
      }
    }

    if (comment && PLACEHOLDER.test(line.text)) {
      findings.push(
        finding(
          file,
          line,
          "placeholder_marker",
          "error",
          "Placeholder marker added in a comment; resolve it before publication.",
        ),
      );
    }
  }

  if (sourceFile) {
    const consecutiveGroups: AddedLine[][] = [];
    for (const line of file.addedLines) {
      const group = consecutiveGroups.at(-1);
      if (group && group.at(-1)!.line + 1 === line.line) group.push(line);
      else consecutiveGroups.push([line]);
    }
    for (const group of consecutiveGroups) {
      const addedText = group.map((line) => line.text).join("\n");
      const emptyCatch = /catch\s*(?:\([^)]*\))?\s*\{\s*\}/g;
      for (let match = emptyCatch.exec(addedText); match; match = emptyCatch.exec(addedText)) {
        const line = lineForOffset(group, match.index);
        findings.push(
          finding(file, line, "empty_catch", "error", "Empty catch block swallows failures."),
        );
      }
    }
  }

  if (sourceFile && !testFile && codeLines >= 8 && commentLines / codeLines > 0.6) {
    const line = file.addedLines.find((added) => COMMENT_START.test(added.text)) ?? file.addedLines[0]!;
    findings.push(
      finding(
        file,
        line,
        "comment_bloat",
        "warning",
        `Added comments exceed 60% of added code lines (${commentLines} comments, ${codeLines} code lines).`,
      ),
    );
  }

  return { findings, codeLines, commentLines };
}

export function scanDiffForSlop(unifiedDiff: string): DeslopReport {
  const files = parseDiff(unifiedDiff);
  const scanned = files.map(scanFile);
  const findings = scanned.flatMap((file) => file.findings);
  const errorCount = findings.filter((item) => item.severity === "error").length;
  const warningCount = findings.filter((item) => item.severity === "warning").length;
  const addedCodeLines = scanned.reduce((total, file) => total + file.codeLines, 0);
  const addedCommentLines = scanned.reduce((total, file) => total + file.commentLines, 0);

  return {
    passed: errorCount === 0,
    errorCount,
    warningCount,
    findings,
    addedCodeLines,
    addedCommentLines,
    commentRatio: addedCodeLines === 0 ? 0 : addedCommentLines / addedCodeLines,
  };
}
