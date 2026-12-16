import type { ExecutionRecord } from "./execution-types";

export const TOKEN_COUNT_KIND = "estimated_chars_div_4" as const;

export type TokenCountKind = typeof TOKEN_COUNT_KIND;
export type ReasoningEffort = "low" | "high" | "max";

export interface CorpusFileEntry {
  path: string;
  bytes: number;
  chars: number;
  estimatedTokens: number;
  tokenCountKind: TokenCountKind;
}

export interface CorpusExclusion {
  path: string;
  reason: string;
}

export interface CorpusDirectorySummary {
  directory: string;
  fileCount: number;
  bytes: number;
  chars: number;
  estimatedTokens: number;
  tokenCountKind: TokenCountKind;
}

export interface CorpusTotals {
  fileCount: number;
  excludedFileCount: number;
  bytes: number;
  chars: number;
  estimatedTokens: number;
  tokenCountKind: TokenCountKind;
}

export interface CorpusManifest {
  formatVersion: 1;
  corpusHash: string;
  commit: string | null;
  tokenCountKind: TokenCountKind;
  totals: CorpusTotals;
  directories: CorpusDirectorySummary[];
  files: CorpusFileEntry[];
  excluded: CorpusExclusion[];
}

export interface PackCorpusOptions {
  repoPath: string;
  extraFiles?: string[];
  outputRoot?: string;
}

export interface PackCorpusResult {
  manifest: CorpusManifest;
  corpusPath: string;
  manifestPath: string;
}

export type PolicyVerdict =
  | "allows"
  | "allows_with_disclosure"
  | "human_supervised_only"
  | "bans"
  | "unclear";

export interface PolicyDocument {
  path: string;
  text: string;
}

export interface PolicyAssessment {
  verdict: PolicyVerdict;
  claimRequired: boolean;
  requiresHumanReview: boolean;
  requiredAttributions: string[];
  evidence: string[];
  inspectedFiles: string[];
}

export interface IssueReference {
  owner: string;
  repo: string;
  number: number;
  url: string;
}

export type IssueAvailability = "available" | "claimed" | "has_pr" | "closed";

export interface LinkedPullRequest {
  number: number;
  url: string;
  state: string;
}

export interface IssueComment {
  author: string;
  body: string;
  url: string;
}

export interface IssuePreflight extends IssueReference {
  title: string;
  body: string;
  state: string;
  assignees: string[];
  comments: IssueComment[];
  linkedPullRequests: LinkedPullRequest[];
  availability: IssueAvailability;
  evidence: string[];
}

export interface IssueTask {
  reference: string;
  url: string;
  title: string;
  body: string;
  comments?: IssueComment[];
}

export interface RootCauseAnalysis {
  summary: string;
  causalChain: string[];
  primaryFiles: string[];
}

export interface CrossFileInvariant {
  description: string;
  files: string[];
}

export interface SiblingSite {
  path: string;
  reason: string;
}

export type TriageRecommendation = "take" | "skip" | "ask-first" | "go-directly";

export interface ContributionAnalysis {
  issueSummary: string;
  policyNotes: string[];
  rootCause: RootCauseAnalysis;
  crossFileInvariants: CrossFileInvariant[];
  siblingSites: SiblingSite[];
  redTestPlan: string;
  minimalFixPlan: string;
  triageRecommendation: TriageRecommendation;
  triageReason: string;
}

export interface ProviderUsage {
  promptTokens: number | null;
  cachedPromptTokens: number | null;
  completionTokens: number | null;
  reasoningTokens: number | null;
  totalTokens: number | null;
}

export interface SavantLatency {
  ttftMs: number | null;
  firstContentMs: number | null;
  totalLatencyMs: number;
}

export interface SavantRunResult {
  analysis: ContributionAnalysis;
  content: string;
  reasoning: string;
  usage: ProviderUsage;
  latency: SavantLatency;
  provider: "subq" | "vercel-ai-gateway";
  model: string;
  stream: boolean;
  requestCount: 1;
}

export interface ChunkPolicy {
  chunkSizeChars: 1400;
  overlapChars: 200;
}

export interface CorpusChunk {
  id: string;
  filePath: string;
  startLine: number;
  endLine: number;
  startChar: number;
  endChar: number;
  chars: number;
  estimatedTokens: number;
  tokenCountKind: TokenCountKind;
  text: string;
}

export interface RetrievedChunk extends CorpusChunk {
  score: number;
}

export interface RetrievedFile {
  path: string;
  chunkIds: string[];
  lineRanges: Array<{ startLine: number; endLine: number }>;
}

export interface RagRetrievalReport {
  query: string;
  k: number;
  chunkPolicy: ChunkPolicy;
  chunks: RetrievedChunk[];
  files: RetrievedFile[];
  retrievedChars: number;
  retrievedEstimatedTokens: number;
  eligibleChars: number;
  eligibleEstimatedTokens: number;
  retrievedCorpusPercentage: number;
  tokenCountKind: TokenCountKind;
  indexCache: "hit" | "miss";
}

export interface RagRunResult extends SavantRunResult {
  retrieval: RagRetrievalReport;
}

export interface CitationAudit {
  groundedFiles: string[];
  hallucinatedFiles: string[];
}

export interface RetrievalBlindspot {
  filePath: string;
  citedAs: Array<"rootCause" | "siblingSite">;
}

export interface ArmTelemetry {
  usage: ProviderUsage;
  latency: SavantLatency;
  model: string;
  requestCount: number;
}

export interface AblationComparison {
  savantCitations: CitationAudit;
  ragCitations: CitationAudit;
  savantOnlyCrossFileInvariants: CrossFileInvariant[];
  savantOnlySiblingSites: SiblingSite[];
  retrievalBlindspots: RetrievalBlindspot[];
  telemetry: {
    savant: ArmTelemetry;
    rag: ArmTelemetry;
  };
}

export interface StoredRun {
  runId: string;
  createdAt: string;
  status: "completed" | "failed" | "dry_run";
  repoPath: string;
  commit: string | null;
  corpusHash: string;
  manifest: CorpusManifest;
  policy: PolicyAssessment;
  issue: IssuePreflight;
  options: {
    k: number;
    reasoningEffort: ReasoningEffort;
    benchmarkOnly?: boolean;
  };
  savant?: SavantRunResult;
  rag?: RagRunResult;
  comparison?: AblationComparison;
  execution?: ExecutionRecord;
  error?: string;
}

export interface CorpusManifestTelemetry {
  formatVersion: 1;
  corpusHash: string;
  commit: string | null;
  tokenCountKind: TokenCountKind;
  totals: CorpusTotals;
  directories: CorpusDirectorySummary[];
  exclusionBreakdown: Array<{ reason: string; count: number }>;
  excludedPreview: CorpusExclusion[];
}

export type IssueTelemetry = Pick<
  IssuePreflight,
  | "owner"
  | "repo"
  | "number"
  | "url"
  | "title"
  | "state"
  | "assignees"
  | "linkedPullRequests"
  | "availability"
  | "evidence"
>;

export type ClientSavantRunResult = Omit<SavantRunResult, "content">;
export type ClientRetrievedChunk = Omit<RetrievedChunk, "text">;
export type ClientRagRetrievalReport = Omit<RagRetrievalReport, "chunks"> & {
  chunks: ClientRetrievedChunk[];
};
export type ClientRagRunResult = Omit<RagRunResult, "content" | "retrieval"> & {
  retrieval: ClientRagRetrievalReport;
};
export type ClientStoredRun = Omit<StoredRun, "savant" | "rag"> & {
  savant?: ClientSavantRunResult;
  rag?: ClientRagRunResult;
};

export interface RunSummary {
  runId: string;
  createdAt: string;
  status: StoredRun["status"];
  corpusHash: string;
  issueUrl: string;
}

export interface ReplayRun {
  replay: "REPLAY";
  originalRunId: string;
  originalCreatedAt: string;
  corpusHash: string;
  run: StoredRun;
}

export interface LedgerRow {
  timestamp?: string;
  runId: string;
  phase: string;
  subject: string;
  decision: string;
  why: string;
  evidence: string;
  result: string;
  details?: Record<string, unknown>;
}
