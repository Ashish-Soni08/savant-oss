import { resolve } from "path";
import { inferModalityFromPrompt, type Modality } from "./modality-router";
import { parseTabularFile, type UploadedFileMetadata } from "./file-store";

export interface DemoTurnResult {
  modality: Modality | "spec";
  toolSteps: Array<{ name: string; status: string; detail: string }>;
  openuiProgram: string;
}

function buildPdfDemo(upload?: UploadedFileMetadata): DemoTurnResult {
  const src = upload?.url ?? "/samples/quarterly-architecture-brief.pdf";
  const title = upload?.name ?? "Q4 Edge Checkout Architecture & Latency Brief (RFC-2026-14)";
  const highlights = [
    {
      id: "hl-1",
      page: 1,
      label: "SLO Breach (p99 610ms)",
      note: "checkout-api exceeded 250ms p99 budget in eu-west-1 (540ms) and ap-south-1 (610ms) due to Redis lock contention.",
      quote: "checkout-api p99 latency exceeded the 250ms SLO budget across eu-west-1 (540ms)",
      severity: "critical",
      color: "rose",
      topPct: 12.6,
      leftPct: 7.2,
      widthPct: 85.5,
      heightPct: 8.6,
    },
    {
      id: "hl-2",
      page: 1,
      label: "Unbounded Retry Storm",
      note: "4x fixed 100ms retries without idempotency lookup amplify downstream load by 4.2x during regional blips.",
      quote: "retries timed-out fraud checks 4 times with fixed 100ms delays",
      severity: "warning",
      color: "amber",
      topPct: 25.5,
      leftPct: 7.2,
      widthPct: 85.5,
      heightPct: 10.6,
    },
    {
      id: "hl-3",
      page: 2,
      label: "Non-Timing-Safe HMAC Compare",
      note: "AppSec blocker: webhook-verify.ts:84 uses === instead of crypto.timingSafeEqual().",
      quote: "CRITICAL: Replace === with crypto.timingSafeEqual() in webhook-verify.ts:84",
      severity: "critical",
      color: "rose",
      topPct: 12.6,
      leftPct: 7.2,
      widthPct: 85.5,
      heightPct: 8.8,
    },
    {
      id: "hl-4",
      page: 3,
      label: "Automated Canary Rollback",
      note: "Feature flag checkout.async_fraud_guard flips back within 3s if conversion drops > 0.4%.",
      quote: "flips back to legacy synchronous mode within 3 seconds",
      severity: "info",
      color: "sky",
      topPct: 24.0,
      leftPct: 7.2,
      widthPct: 85.5,
      heightPct: 6.8,
    },
  ];

  const openuiProgram = [
    `root = Col([studio])`,
    `studio = PdfAnnotator(${JSON.stringify(src)}, ${JSON.stringify(title)}, 1, ${JSON.stringify(highlights)})`,
  ].join("\n");

  return {
    modality: "pdf",
    toolSteps: [
      { name: "inspect_pdf_file", status: "done", detail: `Indexed ${title}` },
      { name: "extract_highlights", status: "done", detail: "Mapped 4 findings across 3 pages" },
    ],
    openuiProgram,
  };
}

function buildDiffDemo(upload?: UploadedFileMetadata): DemoTurnResult {
  const title = upload
    ? `Code Review Studio · ${upload.name}`
    : "Checkout Hardening & Webhook Security Diff Review";
  const hunks = [
    {
      id: "hunk-1",
      filePath: upload?.name ?? "src/payments/webhook-verify.ts",
      lineRange: "79-89",
      severity: "high",
      category: "security",
      finding: "Non-constant-time HMAC signature check enables timing side-channel",
      explanation:
        "Comparing hex digests with === short-circuits on the first mismatched byte. Use crypto.timingSafeEqual on equal-length Buffers.",
      beforeCode: `const expected = createHmac("sha256", secret).update(rawBody).digest("hex");\nif (signatureHeader !== expected) {\n  return NextResponse.json({ error: "Invalid signature" }, { status: 401 });\n}`,
      afterCode: `const expected = createHmac("sha256", secret).update(rawBody).digest();\nconst provided = Buffer.from(signatureHeader, "hex");\nif (provided.length !== expected.length || !timingSafeEqual(provided, expected)) {\n  return NextResponse.json({ error: "Invalid signature" }, { status: 401 });\n}`,
      suggestedTest: "rejects truncated and single-byte-mutated HMAC headers in constant time",
    },
    {
      id: "hunk-2",
      filePath: "src/payments/fraud-client.ts",
      lineRange: "112-128",
      severity: "high",
      category: "reliability",
      finding: "Fixed 100ms retry loop causes 4.2x traffic amplification under degradation",
      explanation:
        "All 4 retries fire synchronously without jitter or idempotency caching, saturating regional connection pools.",
      beforeCode: `for (let attempt = 0; attempt < 4; attempt++) {\n  try { return await scoreFraud(intent); }\n  catch { await sleep(100); }\n}`,
      afterCode: `const cached = await idempotencyCache.get(intent.idempotencyKey);\nif (cached) return cached;\nreturn withCircuitBreaker(() => retryWithJitter(() => scoreFraud(intent), { maxAttempts: 3, baseMs: 120 }));`,
      suggestedTest: "returns cached decision on retry and opens breaker after 5 consecutive timeouts",
    },
    {
      id: "hunk-3",
      filePath: "src/payments/idempotency-store.ts",
      lineRange: "42-51",
      severity: "medium",
      category: "compliance",
      finding: "Missing jurisdiction prefix on Redis idempotency keys",
      explanation:
        "EU checkout keys must stay pinned to the tenant's regional cluster and expire after 24h.",
      beforeCode: `const key = \`idem:\${paymentIntentId}\`;\nawait redis.set(key, JSON.stringify(result));`,
      afterCode: `const key = \`idem:\${tenantRegion}:\${paymentIntentId}\`;\nawait redis.set(key, JSON.stringify(result), "EX", 86_400);`,
      suggestedTest: "sets 86400s TTL and scopes key by tenantRegion header",
    },
  ];

  const openuiProgram = [
    `root = Col([diffStudio, specCard])`,
    `diffStudio = DiffReviewStudio(${JSON.stringify(title)}, "feat/checkout-hardening", "2 high-severity blockers and 1 compliance fix ready for one-click triage.", ${JSON.stringify(hunks)})`,
    `specCard = SpecDecisionCard("Approve Edge Idempotency Rollout Strategy", "RFC-2026-14", "Choose how checkout-api rolls out the regional Redis idempotency cache after applying the fixes above.", ${JSON.stringify([
      {
        id: "opt-canary",
        title: "Regional Canary + Shadow Replay",
        tradeOff: "10% shadow traffic in eu-west-1 for 24h before 5→25→100% ramp.",
        effort: "2 days",
        risk: "low",
        recommended: true,
      },
      {
        id: "opt-dual",
        title: "Dual-Write Synchronous Cutover",
        tradeOff: "Faster rollout across all regions, but adds +18ms p95 write overhead during migration.",
        effort: "1 day",
        risk: "medium",
      },
      {
        id: "opt-bigbang",
        title: "Direct Global Flag Flip",
        tradeOff: "Zero shadow infra cost, highest blast radius if Redis TTL eviction spikes.",
        effort: "4 hours",
        risk: "high",
      },
    ])}, ${JSON.stringify([
      { id: "gate-hmac", label: "AppSec verified timingSafeEqual webhook fix", required: true },
      { id: "gate-load", label: "Chaos staging p99 < 180ms at 3x peak load", required: true },
      { id: "gate-finops", label: "FinOps approved +$1,450/mo regional Redis delta", required: false },
    ])})`,
  ].join("\n");

  return {
    modality: "code",
    toolSteps: [
      { name: "repo_git_diff", status: "done", detail: "Scanned 3 modified files in feat/checkout-hardening" },
      { name: "security_and_slo_audit", status: "done", detail: "Generated 3 actionable hunks + rollout spec card" },
    ],
    openuiProgram,
  };
}

function buildImageDemo(upload?: UploadedFileMetadata): DemoTurnResult {
  const src = upload?.url ?? "/samples/telemetry-dashboard-ui.png";
  const title = upload?.name ?? "Production Checkout Telemetry & Service Topology";
  const pins = [
    {
      id: "pin-kpi",
      label: "Checkout p99 Alert Card",
      note: "Red KPI tile shows p99 spiked to 610ms (2.4× over the 250ms SLO threshold).",
      xPct: 61,
      yPct: 21,
      severity: "critical",
    },
    {
      id: "pin-spike",
      label: "Retry Storm Latency Burst",
      note: "Bars 11–14 breach the red SLO threshold line right as fraud-scorer retries pile up.",
      xPct: 43,
      yPct: 55,
      severity: "critical",
    },
    {
      id: "pin-topology",
      label: "Degraded Checkout → Fraud Edge",
      note: "Service map highlights red connector between checkout-api and fraud-scorer.",
      xPct: 82,
      yPct: 65,
      severity: "warning",
    },
  ];

  const openuiProgram = [
    `root = Col([inspector])`,
    `inspector = ImageInspector(${JSON.stringify(src)}, ${JSON.stringify(title)}, "Click any numbered pin, drop your own pin, or switch to Crop & Transform to send a pixel crop to Droid.", ${JSON.stringify(pins)})`,
  ].join("\n");

  return {
    modality: "image",
    toolSteps: [
      { name: "inspect_visual_regions", status: "done", detail: `Analyzed ${title}` },
      { name: "pin_anomalies", status: "done", detail: "Placed 3 coordinate pins + crop viewport" },
    ],
    openuiProgram,
  };
}

function buildAudioDemo(upload?: UploadedFileMetadata): DemoTurnResult {
  const src = upload?.url ?? "/samples/incident-standup.wav";
  const title = upload?.name ?? "Incident #418 Postmortem Standup (Checkout Latency)";
  const durationSec = upload?.extracted?.durationSec ?? 12;
  const segments = [
    {
      id: "seg-1",
      startSec: 0.2,
      endSec: 3.6,
      speaker: "Priya (SRE)",
      text: "eu-west-1 checkout p99 crossed 540ms at 14:12 UTC; connection pools saturated within 45 seconds.",
      tag: "risk",
    },
    {
      id: "seg-2",
      startSec: 4.0,
      endSec: 7.8,
      speaker: "Marcus (Payments)",
      text: "Confirmed the retry loop fired four synchronous fraud checks per request with no idempotency lookup.",
      tag: "decision",
    },
    {
      id: "seg-3",
      startSec: 8.2,
      endSec: 11.6,
      speaker: "Elena (AppSec)",
      text: "Before we ship the patch, let's also bundle the timingSafeEqual HMAC fix in webhook-verify.ts.",
      tag: "action",
    },
  ];

  const openuiProgram = [
    `root = Col([audioStudio])`,
    `audioStudio = AudioWorkbench(${JSON.stringify(src)}, ${JSON.stringify(title)}, ${durationSec}, ${JSON.stringify(segments)})`,
  ].join("\n");

  return {
    modality: "audio",
    toolSteps: [
      { name: "media_probe_and_clip", status: "done", detail: `Probed ${title} (${durationSec}s)` },
      { name: "align_transcript", status: "done", detail: "Synced 3 speaker segments to waveform" },
    ],
    openuiProgram,
  };
}

function buildVideoDemo(upload?: UploadedFileMetadata): DemoTurnResult {
  const src = upload?.url ?? "/samples/deploy-walkthrough.mp4";
  const title = upload?.name ?? "Edge Checkout Canary Rollout Walkthrough";
  const durationSec = upload?.extracted?.durationSec ?? 12;
  const chapters = [
    {
      id: "ch-1",
      title: "01 · Baseline Metrics",
      startSec: 0,
      endSec: 4,
      summary: "Pre-rollout dashboard showing healthy 62ms p99 on auth-gateway and edge-router.",
      severity: "info",
    },
    {
      id: "ch-2",
      title: "02 · Latency Spike Window",
      startSec: 4,
      endSec: 8,
      summary: "ap-south-1 checkout-api crosses 610ms p99 as retry amplification hits Redis.",
      severity: "critical",
    },
    {
      id: "ch-3",
      title: "03 · Canary Circuit Breaker",
      startSec: 8,
      endSec: 12,
      summary: "Enabling checkout.async_fraud_guard drops p99 back under 145ms within 3 seconds.",
      severity: "warning",
    },
  ];

  const openuiProgram = [
    `root = Col([videoStudio])`,
    `videoStudio = VideoStudio(${JSON.stringify(src)}, ${JSON.stringify(title)}, ${durationSec}, ${JSON.stringify(chapters)})`,
  ].join("\n");

  return {
    modality: "video",
    toolSteps: [
      { name: "media_probe_and_clip", status: "done", detail: `Indexed ${title} (${durationSec}s H.264/AAC)` },
      { name: "segment_chapters", status: "done", detail: "Generated 3 clickable timeline chapters" },
    ],
    openuiProgram,
  };
}

function buildDataDemo(upload?: UploadedFileMetadata): DemoTurnResult {
  const sourceName = upload?.name ?? "api-latency-metrics.csv";
  let columns = upload?.extracted?.columns;
  let rows = upload?.extracted?.rows;

  if (!columns || !rows || rows.length === 0) {
    const samplePath = resolve(process.cwd(), "public", "samples", "api-latency-metrics.csv");
    const parsed = parseTabularFile(samplePath);
    columns = parsed.columns;
    rows = parsed.rows;
  }

  const numericCol = columns.find((c) => c.type === "number")?.key;
  const preferredMetric = columns.some((c) => c.key === "p99_ms")
    ? "p99_ms"
    : (numericCol ?? columns[0]?.key ?? "");
  const categoryCol = columns.find((c) => c.type === "string")?.key ?? columns[0]?.key ?? "";

  const insights = [
    `Analyzed ${rows.length} rows across ${columns.length} columns from ${sourceName}.`,
    preferredMetric === "p99_ms"
      ? "Peak tail latency hits 860ms on media-transcoder (ap-south-1) and 610ms on checkout-api (ap-south-1)."
      : `Primary numeric metric "${preferredMetric}" profiled across ${rows.length} records.`,
    "Use the Chart tab or Agent UI Control ('filter to critical', 'switch to chart view') to slice anomalies live.",
  ];

  const openuiProgram = [
    `root = Col([workbench])`,
    `workbench = DataWorkbench(${JSON.stringify(`Tabular Analytics · ${sourceName}`)}, ${JSON.stringify(sourceName)}, ${JSON.stringify(columns)}, ${JSON.stringify(rows)}, ${JSON.stringify(preferredMetric)}, ${JSON.stringify(categoryCol)}, ${JSON.stringify(insights)})`,
  ].join("\n");

  return {
    modality: "data",
    toolSteps: [
      { name: "profile_tabular_data", status: "done", detail: `Parsed ${rows.length} rows × ${columns.length} cols from ${sourceName}` },
      { name: "detect_outliers", status: "done", detail: "Flagged critical/degraded latency tiers" },
    ],
    openuiProgram,
  };
}

function buildSpecDemo(): DemoTurnResult {
  const openuiProgram = [
    `root = Col([specCard])`,
    `specCard = SpecDecisionCard("Regional Idempotency & Async Fraud Guard", "RFC-2026-14", "Approve the target architecture and sign-off gates before Droid opens the implementation PR.", ${JSON.stringify([
      {
        id: "opt-regional-redis",
        title: "Regional Redis + Jittered Breaker",
        tradeOff: "Cuts global p99 from 610ms to <160ms while enforcing EU data residency with 24h TTL.",
        effort: "2 days",
        risk: "low",
        recommended: true,
      },
      {
        id: "opt-postgres-advisory",
        title: "Postgres Advisory Lock Idempotency",
        tradeOff: "Zero new infrastructure, but adds 45ms write latency under high checkout concurrency.",
        effort: "1 day",
        risk: "medium",
      },
      {
        id: "opt-edge-kv",
        title: "Edge KV Eventual Idempotency",
        tradeOff: "Sub-20ms global reads, but eventual consistency risks duplicate charges during partition.",
        effort: "3 days",
        risk: "high",
      },
    ])}, ${JSON.stringify([
      { id: "gate-sre", label: "SRE chaos test passes p99 < 180ms at 3x peak load", required: true },
      { id: "gate-appsec", label: "AppSec signs off on timingSafeEqual webhook verification", required: true },
      { id: "gate-eu", label: "EU tenant keys pinned to eu-west-1 cluster", required: true },
      { id: "gate-cost", label: "FinOps monthly delta verified under +$1,800/mo", required: false },
    ])})`,
  ].join("\n");

  return {
    modality: "spec",
    toolSteps: [
      { name: "synthesize_rfc", status: "done", detail: "Compiled 3 architecture options & 4 sign-off gates" },
    ],
    openuiProgram,
  };
}

export function buildDemoTurn(
  prompt: string,
  upload?: UploadedFileMetadata,
  explicitModality?: Modality | "spec",
): DemoTurnResult {
  const modality = explicitModality ?? upload?.modality ?? inferModalityFromPrompt(prompt);
  switch (modality) {
    case "pdf":
      return buildPdfDemo(upload);
    case "image":
      return buildImageDemo(upload);
    case "audio":
      return buildAudioDemo(upload);
    case "video":
      return buildVideoDemo(upload);
    case "data":
      return buildDataDemo(upload);
    case "spec":
      return buildSpecDemo();
    case "code":
    default:
      return buildDiffDemo(upload);
  }
}
