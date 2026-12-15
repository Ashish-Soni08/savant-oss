export type Modality = "pdf" | "image" | "audio" | "video" | "data" | "code";

export interface DetectedFile {
  name: string;
  size: number;
  mimeType: string;
  extension: string;
  modality: Modality;
  studioComponent:
    | "PdfAnnotator"
    | "ImageInspector"
    | "AudioWorkbench"
    | "VideoStudio"
    | "DataWorkbench"
    | "DiffReviewStudio";
}

const EXT_TO_MODALITY: Record<string, Modality> = {
  pdf: "pdf",
  png: "image",
  jpg: "image",
  jpeg: "image",
  webp: "image",
  gif: "image",
  svg: "image",
  avif: "image",
  wav: "audio",
  mp3: "audio",
  m4a: "audio",
  ogg: "audio",
  flac: "audio",
  aac: "audio",
  mp4: "video",
  webm: "video",
  mov: "video",
  mkv: "video",
  csv: "data",
  tsv: "data",
  xlsx: "data",
  xls: "data",
  json: "data",
  ts: "code",
  tsx: "code",
  js: "code",
  jsx: "code",
  py: "code",
  go: "code",
  rs: "code",
  java: "code",
  diff: "code",
  patch: "code",
  md: "code",
  sql: "code",
  yaml: "code",
  yml: "code",
  toml: "code",
  txt: "code",
};

export function studioComponentForModality(modality: Modality): DetectedFile["studioComponent"] {
  switch (modality) {
    case "pdf":
      return "PdfAnnotator";
    case "image":
      return "ImageInspector";
    case "audio":
      return "AudioWorkbench";
    case "video":
      return "VideoStudio";
    case "data":
      return "DataWorkbench";
    case "code":
      return "DiffReviewStudio";
  }
}

export function detectModality(fileName: string, mimeType = ""): Modality {
  const cleanName = fileName.split(/[\\/]/).pop() ?? fileName;
  const dot = cleanName.lastIndexOf(".");
  const ext = dot >= 0 ? cleanName.slice(dot + 1).toLowerCase() : "";

  if (ext && EXT_TO_MODALITY[ext]) {
    return EXT_TO_MODALITY[ext];
  }

  const mime = mimeType.toLowerCase();
  if (mime.includes("pdf")) return "pdf";
  if (mime.startsWith("image/")) return "image";
  if (mime.startsWith("audio/")) return "audio";
  if (mime.startsWith("video/")) return "video";
  if (
    mime.includes("csv") ||
    mime.includes("spreadsheet") ||
    mime.includes("excel") ||
    mime.includes("tab-separated") ||
    mime === "application/json"
  ) {
    return "data";
  }
  return "code";
}

export function classifyFile(fileName: string, size = 0, mimeType = ""): DetectedFile {
  const cleanName = fileName.split(/[\\/]/).pop() ?? fileName;
  const dot = cleanName.lastIndexOf(".");
  const extension = dot >= 0 ? cleanName.slice(dot + 1).toLowerCase() : "";
  const modality = detectModality(cleanName, mimeType);
  return {
    name: cleanName,
    size,
    mimeType: mimeType || "application/octet-stream",
    extension,
    modality,
    studioComponent: studioComponentForModality(modality),
  };
}

export function inferModalityFromPrompt(prompt: string): Modality | "spec" {
  const lower = prompt.toLowerCase();
  if (/\b(pdf|brief|rfc|document|highlight|page \d+)\b/.test(lower)) return "pdf";
  if (/\b(image|screenshot|crop|diagram|pin|visual|photo|png|jpg)\b/.test(lower)) return "image";
  if (/\b(audio|waveform|podcast|standup|transcript|wav|mp3)\b/.test(lower)) return "audio";
  if (/\b(video|mp4|chapter|clip|ffmpeg|walkthrough|timeline)\b/.test(lower)) return "video";
  if (/\b(csv|tsv|xlsx|spreadsheet|table|dataset|latency|metrics|chart)\b/.test(lower)) return "data";
  if (/\b(spec|architecture|decision|approve|approval|trade-?off|proposal)\b/.test(lower)) return "spec";
  return "code";
}
