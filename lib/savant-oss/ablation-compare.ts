import type {
  AblationComparison,
  ArmTelemetry,
  ContributionAnalysis,
  CorpusManifest,
  CrossFileInvariant,
  RagRetrievalReport,
  RetrievalBlindspot,
  SiblingSite,
} from "./types";

export function normalizeCitedPath(citation: string): string {
  return citation
    .trim()
    .replace(/^[(`'" ]+|[)`'" ,.;]+$/g, "")
    .replace(/#L\d+(?:-L\d+)?.*$/i, "")
    .replace(/:\d+(?::\d+)?$/, "")
    .replace(/^\.\//, "")
    .replace(/\\/g, "/");
}

export function collectCitedFiles(analysis: ContributionAnalysis): string[] {
  return [
    ...new Set(
      [
        ...analysis.rootCause.primaryFiles,
        ...analysis.crossFileInvariants.flatMap((invariant) => invariant.files),
        ...analysis.siblingSites.map((site) => site.path),
      ].map(normalizeCitedPath),
    ),
  ]
    .filter(Boolean)
    .sort();
}

function auditCitations(analysis: ContributionAnalysis, manifest: CorpusManifest) {
  const manifestFiles = new Set(manifest.files.map((file) => file.path));
  const groundedFiles: string[] = [];
  const hallucinatedFiles: string[] = [];
  for (const file of collectCitedFiles(analysis)) {
    if (manifestFiles.has(file)) groundedFiles.push(file);
    else hallucinatedFiles.push(file);
  }
  return { groundedFiles, hallucinatedFiles };
}

function invariantKey(invariant: CrossFileInvariant): string {
  return `${invariant.description.trim().toLowerCase().replace(/\s+/g, " ")}|${invariant.files
    .map(normalizeCitedPath)
    .sort()
    .join("|")}`;
}

function siblingKey(site: SiblingSite): string {
  return normalizeCitedPath(site.path);
}

export function compareAblation(input: {
  manifest: CorpusManifest;
  savantAnalysis: ContributionAnalysis;
  ragAnalysis: ContributionAnalysis;
  retrieval: RagRetrievalReport;
  savantTelemetry: ArmTelemetry;
  ragTelemetry: ArmTelemetry;
}): AblationComparison {
  const ragInvariants = new Set(input.ragAnalysis.crossFileInvariants.map(invariantKey));
  const ragSiblings = new Set(input.ragAnalysis.siblingSites.map(siblingKey));
  const retrievedFiles = new Set(input.retrieval.chunks.map((chunk) => chunk.filePath));
  const manifestFiles = new Set(input.manifest.files.map((file) => file.path));
  const blindspotMap = new Map<string, RetrievalBlindspot>();

  const addBlindspot = (path: string, citedAs: "rootCause" | "siblingSite"): void => {
    const filePath = normalizeCitedPath(path);
    if (!manifestFiles.has(filePath) || retrievedFiles.has(filePath)) return;
    const blindspot = blindspotMap.get(filePath) ?? { filePath, citedAs: [] };
    if (!blindspot.citedAs.includes(citedAs)) blindspot.citedAs.push(citedAs);
    blindspotMap.set(filePath, blindspot);
  };
  input.savantAnalysis.rootCause.primaryFiles.forEach((path) =>
    addBlindspot(path, "rootCause"),
  );
  input.savantAnalysis.siblingSites.forEach((site) => addBlindspot(site.path, "siblingSite"));

  return {
    savantCitations: auditCitations(input.savantAnalysis, input.manifest),
    ragCitations: auditCitations(input.ragAnalysis, input.manifest),
    savantOnlyCrossFileInvariants: input.savantAnalysis.crossFileInvariants.filter(
      (invariant) => !ragInvariants.has(invariantKey(invariant)),
    ),
    savantOnlySiblingSites: input.savantAnalysis.siblingSites.filter(
      (site) => !ragSiblings.has(siblingKey(site)),
    ),
    retrievalBlindspots: [...blindspotMap.values()].sort((a, b) =>
      a.filePath.localeCompare(b.filePath),
    ),
    telemetry: { savant: input.savantTelemetry, rag: input.ragTelemetry },
  };
}
