"use client";

import { z } from "zod/v4";
import { defineComponent } from "@openuidev/react-lang";
import { library as intelligentLibrary } from "@openuidev/intelligent-ui-library";
import { PdfAnnotator } from "@/components/studios/pdf-annotator";
import { ImageInspector } from "@/components/studios/image-inspector";
import { AudioWorkbench } from "@/components/studios/audio-workbench";
import { VideoStudio } from "@/components/studios/video-studio";
import { DataWorkbench } from "@/components/studios/data-workbench";
import { DiffReviewStudio } from "@/components/studios/diff-review-studio";
import { SpecDecisionCard } from "@/components/studios/spec-decision-card";
import { CorpusTelemetryStudio } from "@/components/studios/corpus-telemetry-studio";
import { ContextAblationStudio } from "@/components/studios/context-ablation-studio";
import { OssVerificationStudio } from "@/components/studios/oss-verification-studio";
export { promptOptions } from "./prompt-options";

const PdfHighlightSchema = z.object({
  id: z.string(),
  page: z.number(),
  label: z.string(),
  note: z.string(),
  quote: z.string().optional(),
  severity: z.enum(["info", "warning", "critical"]).optional(),
  color: z.enum(["amber", "rose", "sky", "emerald"]).optional(),
  topPct: z.number().optional(),
  leftPct: z.number().optional(),
  widthPct: z.number().optional(),
  heightPct: z.number().optional(),
});

export const PdfAnnotatorComponent = defineComponent({
  name: "PdfAnnotator",
  description:
    "Interactive PDF studio backed by pdfjs-dist with clickable AI highlight boxes, page jumping, severity filtering, user highlights, and JSON export.",
  props: z.object({
    src: z.string().describe("URL path to the PDF document"),
    title: z.string().describe("Document title"),
    initialPage: z.number().optional().describe("1-based initial page number"),
    highlights: z.array(PdfHighlightSchema).optional().describe("AI and user highlight regions"),
  }),
  component: ({ props }) => (
    <PdfAnnotator
      src={props.src}
      title={props.title}
      initialPage={props.initialPage}
      highlights={props.highlights}
    />
  ),
});

const ImagePinSchema = z.object({
  id: z.string(),
  label: z.string(),
  note: z.string(),
  xPct: z.number(),
  yPct: z.number(),
  severity: z.enum(["info", "warning", "critical"]).optional(),
});

export const ImageInspectorComponent = defineComponent({
  name: "ImageInspector",
  description:
    "Interactive image inspection and cropping studio with pan/zoom, clickable AI pins, user pin dropping, and @ui-sdk/react ImageCropper.",
  props: z.object({
    src: z.string().describe("URL path to the image"),
    title: z.string().describe("Image title"),
    summary: z.string().optional().describe("Short visual inspection summary"),
    pins: z.array(ImagePinSchema).optional().describe("AI pin annotations in percent coordinates"),
  }),
  component: ({ props }) => (
    <ImageInspector
      src={props.src}
      title={props.title}
      summary={props.summary}
      pins={props.pins}
    />
  ),
});

const TranscriptSegmentSchema = z.object({
  id: z.string(),
  startSec: z.number(),
  endSec: z.number(),
  speaker: z.string(),
  text: z.string(),
  tag: z.enum(["action", "risk", "decision", "note"]).optional(),
});

export const AudioWorkbenchComponent = defineComponent({
  name: "AudioWorkbench",
  description:
    "Interactive audio waveform workbench with synced clickable transcript segments, trim range handles, playback speed control, and ffmpeg clip export.",
  props: z.object({
    src: z.string().describe("URL path to the audio file"),
    title: z.string().describe("Audio recording title"),
    durationSec: z.number().optional().describe("Total duration in seconds"),
    segments: z.array(TranscriptSegmentSchema).optional().describe("Timestamped transcript segments"),
  }),
  component: ({ props }) => (
    <AudioWorkbench
      src={props.src}
      title={props.title}
      durationSec={props.durationSec}
      segments={props.segments}
    />
  ),
});

const VideoChapterSchema = z.object({
  id: z.string(),
  title: z.string(),
  startSec: z.number(),
  endSec: z.number(),
  summary: z.string(),
  severity: z.enum(["info", "warning", "critical"]).optional(),
});

export const VideoStudioComponent = defineComponent({
  name: "VideoStudio",
  description:
    "Interactive HTML5 video player with chapter timeline, clip range selector, and real ffmpeg clip extraction endpoint.",
  props: z.object({
    src: z.string().describe("URL path to the MP4/WebM video"),
    title: z.string().describe("Video studio title"),
    durationSec: z.number().optional().describe("Total duration in seconds"),
    chapters: z.array(VideoChapterSchema).optional().describe("Clickable chapter markers"),
  }),
  component: ({ props }) => (
    <VideoStudio
      src={props.src}
      title={props.title}
      durationSec={props.durationSec}
      chapters={props.chapters}
    />
  ),
});

const DataColumnSchema = z.object({
  key: z.string(),
  label: z.string(),
  type: z.enum(["string", "number", "status"]).optional(),
});

export const DataWorkbenchComponent = defineComponent({
  name: "DataWorkbench",
  description:
    "Interactive tabular dataset workbench for CSV/TSV/JSON/XLSX with sortable/filterable grid, interactive bar chart view, and numeric column profiler.",
  props: z.object({
    title: z.string().describe("Dataset workbench title"),
    sourceName: z.string().optional().describe("Source file name"),
    columns: z.array(DataColumnSchema).describe("Column definitions"),
    rows: z
      .array(z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()])))
      .describe("Data rows"),
    chartMetric: z.string().optional().describe("Default numeric column key to chart"),
    chartCategory: z.string().optional().describe("Default category label column key"),
    insights: z.array(z.string()).optional().describe("Top AI findings about the dataset"),
  }),
  component: ({ props }) => (
    <DataWorkbench
      title={props.title}
      sourceName={props.sourceName}
      columns={props.columns}
      rows={props.rows}
      chartMetric={props.chartMetric}
      chartCategory={props.chartCategory}
      insights={props.insights}
    />
  ),
});

const DiffHunkSchema = z.object({
  id: z.string(),
  filePath: z.string(),
  lineRange: z.string(),
  severity: z.enum(["high", "medium", "low"]),
  category: z.string(),
  finding: z.string(),
  explanation: z.string(),
  beforeCode: z.string(),
  afterCode: z.string(),
  suggestedTest: z.string().optional(),
});

export const DiffReviewStudioComponent = defineComponent({
  name: "DiffReviewStudio",
  description:
    "Interactive hunk-level code review studio with severity/queue filters, side-by-side diffs, and Apply Fix / Add Test / Dismiss actions.",
  props: z.object({
    title: z.string().describe("Review studio title"),
    branch: z.string().optional().describe("Git branch name"),
    summary: z.string().optional().describe("High-level review summary"),
    hunks: z.array(DiffHunkSchema).describe("Actionable code diff hunks"),
  }),
  component: ({ props }) => (
    <DiffReviewStudio
      title={props.title}
      branch={props.branch}
      summary={props.summary}
      hunks={props.hunks}
    />
  ),
});

const SpecOptionSchema = z.object({
  id: z.string(),
  title: z.string(),
  tradeOff: z.string(),
  effort: z.string(),
  risk: z.enum(["low", "medium", "high"]),
  recommended: z.boolean().optional(),
});

const SpecChecklistItemSchema = z.object({
  id: z.string(),
  label: z.string(),
  required: z.boolean().optional(),
});

export const SpecDecisionCardComponent = defineComponent({
  name: "SpecDecisionCard",
  description:
    "Interactive architecture spec approval card with selectable options, required sign-off gate switches, approval notes, and Approve/Revise handoff.",
  props: z.object({
    title: z.string().describe("Spec or RFC title"),
    rfcId: z.string().optional().describe("RFC identifier"),
    summary: z.string().describe("Decision context"),
    options: z.array(SpecOptionSchema).describe("Selectable architecture options"),
    checklist: z.array(SpecChecklistItemSchema).optional().describe("Sign-off checklist gates"),
  }),
  component: ({ props }) => (
    <SpecDecisionCard
      title={props.title}
      rfcId={props.rfcId}
      summary={props.summary}
      options={props.options}
      checklist={props.checklist}
    />
  ),
});

const TokenKindSchema = z.literal("estimated_chars_div_4");
const UsageSchema = z.object({
  promptTokens: z.number().nullable(),
  cachedPromptTokens: z.number().nullable(),
  completionTokens: z.number().nullable(),
  reasoningTokens: z.number().nullable(),
  totalTokens: z.number().nullable(),
});
const LatencySchema = z.object({ ttftMs: z.number().nullable(), firstContentMs: z.number().nullable(), totalLatencyMs: z.number() });
const CorpusTelemetrySchema = z.object({
  formatVersion: z.literal(1), corpusHash: z.string(), commit: z.string().nullable(), tokenCountKind: TokenKindSchema,
  totals: z.object({ fileCount: z.number(), excludedFileCount: z.number(), bytes: z.number(), chars: z.number(), estimatedTokens: z.number(), tokenCountKind: TokenKindSchema }),
  directories: z.array(z.object({ directory: z.string(), fileCount: z.number(), bytes: z.number(), chars: z.number(), estimatedTokens: z.number(), tokenCountKind: TokenKindSchema })),
  exclusionBreakdown: z.array(z.object({ reason: z.string(), count: z.number() })),
  excludedPreview: z.array(z.object({ path: z.string(), reason: z.string() })),
});
const PolicySchema = z.object({
  verdict: z.enum(["allows", "allows_with_disclosure", "human_supervised_only", "bans", "unclear"]),
  claimRequired: z.boolean(), requiresHumanReview: z.boolean(), requiredAttributions: z.array(z.string()), evidence: z.array(z.string()), inspectedFiles: z.array(z.string()),
});
const IssueTelemetrySchema = z.object({
  owner: z.string(), repo: z.string(), number: z.number(), url: z.string(), title: z.string(), state: z.string(), assignees: z.array(z.string()),
  linkedPullRequests: z.array(z.object({ number: z.number(), url: z.string(), state: z.string() })),
  availability: z.enum(["available", "claimed", "has_pr", "closed"]), evidence: z.array(z.string()),
});
const AnalysisSchema = z.object({
  issueSummary: z.string(), policyNotes: z.array(z.string()),
  rootCause: z.object({ summary: z.string(), causalChain: z.array(z.string()), primaryFiles: z.array(z.string()) }),
  crossFileInvariants: z.array(z.object({ description: z.string(), files: z.array(z.string()) })),
  siblingSites: z.array(z.object({ path: z.string(), reason: z.string() })),
  redTestPlan: z.string(), minimalFixPlan: z.string(),
  triageRecommendation: z.enum(["take", "skip", "ask-first", "go-directly"]), triageReason: z.string(),
});
const SavantResultSchema = z.object({
  analysis: AnalysisSchema, reasoning: z.string(), usage: UsageSchema, latency: LatencySchema,
  provider: z.enum(["subq", "vercel-ai-gateway"]), model: z.string(), stream: z.boolean(), requestCount: z.literal(1),
});
const RetrievalSchema = z.object({
  query: z.string(), k: z.number(), chunkPolicy: z.object({ chunkSizeChars: z.literal(1400), overlapChars: z.literal(200) }),
  chunks: z.array(z.object({ id: z.string(), filePath: z.string(), startLine: z.number(), endLine: z.number(), startChar: z.number(), endChar: z.number(), chars: z.number(), estimatedTokens: z.number(), tokenCountKind: TokenKindSchema, score: z.number() })),
  files: z.array(z.object({ path: z.string(), chunkIds: z.array(z.string()), lineRanges: z.array(z.object({ startLine: z.number(), endLine: z.number() })) })),
  retrievedChars: z.number(), retrievedEstimatedTokens: z.number(), eligibleChars: z.number(), eligibleEstimatedTokens: z.number(), retrievedCorpusPercentage: z.number(), tokenCountKind: TokenKindSchema, indexCache: z.enum(["hit", "miss"]),
});
const RagResultSchema = SavantResultSchema.extend({ retrieval: RetrievalSchema });
const CitationSchema = z.object({ groundedFiles: z.array(z.string()), hallucinatedFiles: z.array(z.string()) });
const ArmTelemetrySchema = z.object({ usage: UsageSchema, latency: LatencySchema, model: z.string(), requestCount: z.number() });
const ComparisonSchema = z.object({
  savantCitations: CitationSchema, ragCitations: CitationSchema,
  savantOnlyCrossFileInvariants: z.array(z.object({ description: z.string(), files: z.array(z.string()) })),
  savantOnlySiblingSites: z.array(z.object({ path: z.string(), reason: z.string() })),
  retrievalBlindspots: z.array(z.object({ filePath: z.string(), citedAs: z.array(z.enum(["rootCause", "siblingSite"])) })),
  telemetry: z.object({ savant: ArmTelemetrySchema, rag: ArmTelemetrySchema }),
});
const ReasoningSchema = z.object({ preview: z.string(), charCount: z.number(), ttftMs: z.number().nullable(), elapsedMs: z.number() });
const TestEvidenceSchema = z.object({
  command: z.string(), cwd: z.string(), exitCode: z.number().nullable(), durationMs: z.number(), stdout: z.string(), stderr: z.string(), timedOut: z.boolean(), diffHash: z.string(), observedAt: z.string().optional(),
});
const DiffEvidenceSchema = z.object({
  status: z.string(), diff: z.string(), changedFiles: z.array(z.string()), untrackedFiles: z.array(z.string()), addedLines: z.number(), removedLines: z.number(), totalChangedLines: z.number(), diffHash: z.string(),
});
const ReviewSchema = z.object({ reviewer: z.enum(["correctness", "security"]), verdict: z.enum(["pass", "fail"]), diffHash: z.string(), findings: z.array(z.string()).optional(), reviewedAt: z.string().optional() });
const DeslopReportSchema = z.object({
  passed: z.boolean(), errorCount: z.number(), warningCount: z.number(),
  findings: z.array(z.object({ rule: z.enum(["type_escape", "debug_leftover", "placeholder_marker", "empty_catch", "comment_bloat"]), severity: z.enum(["error", "warning"]), filePath: z.string(), line: z.number(), message: z.string(), excerpt: z.string() })),
  addedCodeLines: z.number(), addedCommentLines: z.number(), commentRatio: z.number(),
});
const BeforeAfterRunSchema = z.object({ exitCode: z.number().nullable(), durationMs: z.number(), stdout: z.string(), stderr: z.string() });
const BeforeAfterEvidenceSchema = z.object({
  command: z.string(), baseRef: z.string(), before: BeforeAfterRunSchema, after: BeforeAfterRunSchema,
  outputChanged: z.boolean(), exitStatusChanged: z.boolean(), markdownBlock: z.string(),
});
const GateResultSchema = z.object({
  allowed: z.boolean(), passed: z.boolean(), currentDiffHash: z.string(),
  checks: z.array(z.object({ id: z.enum(["policy", "issue_availability", "diff_size", "deslop_clean", "forbidden_paths", "verification", "self_review", "title", "disclosure", "required_sections", "verification_metadata", "body_safety", "attribution", "legal_certification"]), passed: z.boolean(), message: z.string() })),
  refusals: z.array(z.string()),
});
const ExecutionSchema = z.object({
  runId: z.string(), status: z.enum(["idle", "red_test_running", "red_verified", "red_failed", "minimal_fix_running", "green_verified", "green_failed", "gate_passed", "gate_blocked", "exported", "published"]),
  createdAt: z.string(), updatedAt: z.string(), worktreeDir: z.string(), headSha: z.string().optional(), testCommand: z.union([z.string(), z.array(z.string())]), benchmarkOnly: z.boolean().optional(),
  redEvidence: TestEvidenceSchema.optional(), greenEvidence: TestEvidenceSchema.optional(), diff: DiffEvidenceSchema.optional(), deslopReport: DeslopReportSchema.optional(), beforeAfter: BeforeAfterEvidenceSchema.optional(), selfReviews: z.array(ReviewSchema), gateResult: GateResultSchema.optional(), prTitle: z.string().optional(), prBody: z.string().optional(),
  bundle: z.object({ outputDir: z.string(), prBodyPath: z.string(), patchPath: z.string(), gateReportPath: z.string() }).optional(), publishUrl: z.string().optional(), lastError: z.string().optional(),
});
const LedgerRowSchema = z.object({ timestamp: z.string().optional(), runId: z.string(), phase: z.string(), subject: z.string(), decision: z.string(), why: z.string(), evidence: z.string(), result: z.string(), details: z.record(z.string(), z.unknown()).optional() });

export const CorpusTelemetryStudioComponent = defineComponent({
  name: "CorpusTelemetryStudio",
  description: "Deterministic corpus-hash, estimated/exact token, exclusion, AI-policy, and live issue telemetry without corpus text.",
  props: z.object({ manifest: CorpusTelemetrySchema.optional(), policy: PolicySchema.optional(), issue: IssueTelemetrySchema.optional(), providerUsage: UsageSchema.optional() }),
  component: ({ props }) => <CorpusTelemetryStudio {...props} />,
});
export const ContextAblationStudioComponent = defineComponent({
  name: "ContextAblationStudio",
  description: "Side-by-side whole-repo Savant and same-model Top-K RAG comparison with exact usage, citations, chunks, and retrieval blindspots.",
  props: z.object({ savant: SavantResultSchema.optional(), rag: RagResultSchema.optional(), comparison: ComparisonSchema.optional(), liveSavant: ReasoningSchema.optional(), liveRag: ReasoningSchema.optional(), running: z.boolean().optional() }),
  component: ({ props }) => <ContextAblationStudio {...props} />,
});
export const OssVerificationStudioComponent = defineComponent({
  name: "OssVerificationStudio",
  description: "Server-observed RED/GREEN execution, real test output and git diff, exact-hash reviews, hard PR gates, local bundle export, and decision ledger.",
  props: z.object({ runId: z.string().optional(), execution: ExecutionSchema.optional(), deslopReport: DeslopReportSchema.optional(), beforeAfter: BeforeAfterEvidenceSchema.optional(), ledgerRows: z.array(LedgerRowSchema).optional(), busy: z.boolean().optional() }),
  component: ({ props }) => <OssVerificationStudio {...props} />,
});
export const library = intelligentLibrary.extend({
  components: {
    add: [
      PdfAnnotatorComponent,
      ImageInspectorComponent,
      AudioWorkbenchComponent,
      VideoStudioComponent,
      DataWorkbenchComponent,
      DiffReviewStudioComponent,
      SpecDecisionCardComponent,
      CorpusTelemetryStudioComponent,
      ContextAblationStudioComponent,
      OssVerificationStudioComponent,
    ],
  },
});
