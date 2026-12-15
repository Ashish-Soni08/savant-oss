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
    ],
  },
});
