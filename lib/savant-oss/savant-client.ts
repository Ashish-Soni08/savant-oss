import { performance } from "node:perf_hooks";
import { contributionAnalysisSchema, contributionJsonSchema } from "./contribution-schema";
import type {
  IssueTask,
  ProviderUsage,
  ReasoningEffort,
  SavantRunResult,
} from "./types";

const DEFAULT_SUBQ_BASE_URL = "https://api.subq.ai/v1";
const DEFAULT_GATEWAY_BASE_URL = "https://ai-gateway.vercel.sh/v1";
const DEFAULT_SUBQ_MODEL = "subq-savant-1.4";
const DEFAULT_GATEWAY_MODEL = "subquadratic/subq-savant-1.4";
const SYSTEM_PROMPT = `You are analyzing an open-source issue for a careful, human-supervised contribution. Use only the supplied repository context and issue evidence. Identify the root cause, cross-file invariants, sibling implementations, a minimal red regression test, and the smallest compatible fix. Cite repository-relative POSIX paths exactly. Never invent files or claim that tests were run. Respect contribution and AI policy text in the context.`;

interface SavantEnvironment {
  [key: string]: string | undefined;
  SUBQ_API_KEY?: string;
  SUBQ_BASE_URL?: string;
  SUBQ_MODEL?: string;
  AI_GATEWAY_API_KEY?: string;
}

export interface SavantClientConfig {
  apiKey: string;
  baseUrl: string;
  model: string;
  provider: "subq" | "vercel-ai-gateway";
}

export interface RunSavantAnalysisOptions {
  corpusHash: string;
  corpusText: string;
  issue: IssueTask;
  reasoningEffort?: ReasoningEffort;
  stream?: boolean;
  signal?: AbortSignal;
  env?: SavantEnvironment;
  fetchImpl?: typeof fetch;
  onReasoning?: (text: string) => void;
}

interface UsageWire {
  prompt_tokens?: number;
  prompt_tokens_details?: { cached_tokens?: number };
  completion_tokens?: number;
  completion_tokens_details?: { reasoning_tokens?: number };
  total_tokens?: number;
}

interface ChatCompletionWire {
  choices?: Array<{
    delta?: { reasoning?: string | null; content?: string | null };
    message?: { reasoning?: string | null; content?: string | null };
  }>;
  usage?: UsageWire | null;
  error?: { message?: string };
}

export class SavantApiError extends Error {
  readonly status: number;
  readonly requestCount = 1 as const;

  constructor(status: number, body: string) {
    super(`Savant API request failed with HTTP ${status}: ${body.slice(0, 1000)}`);
    this.name = "SavantApiError";
    this.status = status;
  }
}

export function resolveSavantClientConfig(
  env: SavantEnvironment = process.env,
): SavantClientConfig {
  const subqKey = env.SUBQ_API_KEY?.trim();
  if (subqKey) {
    return {
      apiKey: subqKey,
      baseUrl: (env.SUBQ_BASE_URL?.trim() || DEFAULT_SUBQ_BASE_URL).replace(/\/+$/, ""),
      model: env.SUBQ_MODEL?.trim() || DEFAULT_SUBQ_MODEL,
      provider: "subq",
    };
  }
  const gatewayKey = env.AI_GATEWAY_API_KEY?.trim();
  if (gatewayKey) {
    return {
      apiKey: gatewayKey,
      baseUrl: DEFAULT_GATEWAY_BASE_URL,
      model: env.SUBQ_MODEL?.trim() || DEFAULT_GATEWAY_MODEL,
      provider: "vercel-ai-gateway",
    };
  }
  throw new Error(
    "Set SUBQ_API_KEY (preferred) or AI_GATEWAY_API_KEY before running a live Savant benchmark.",
  );
}

function normalizeUsage(usage?: UsageWire | null): ProviderUsage {
  return {
    promptTokens: usage?.prompt_tokens ?? null,
    cachedPromptTokens: usage?.prompt_tokens_details?.cached_tokens ?? null,
    completionTokens: usage?.completion_tokens ?? null,
    reasoningTokens: usage?.completion_tokens_details?.reasoning_tokens ?? null,
    totalTokens: usage?.total_tokens ?? null,
  };
}

function issueSuffix(issue: IssueTask): string {
  const comments = (issue.comments ?? [])
    .map((comment) => `Comment by ${comment.author}:\n${comment.body}`)
    .join("\n\n");
  return `ISSUE: ${issue.reference}\nURL: ${issue.url}\nTITLE: ${issue.title}\n\nBODY:\n${issue.body}\n\n${comments ? `COMMENTS:\n${comments}\n\n` : ""}Return the requested contribution analysis using the required JSON schema.`;
}

function elapsed(start: number): number {
  return Math.round((performance.now() - start) * 1000) / 1000;
}

async function responseError(response: Response): Promise<SavantApiError> {
  const body = await response.text();
  return new SavantApiError(response.status, body);
}

export async function runSavantAnalysis(
  options: RunSavantAnalysisOptions,
): Promise<SavantRunResult> {
  const config = resolveSavantClientConfig(options.env);
  const fetchImpl = options.fetchImpl ?? fetch;
  const stream = options.stream ?? true;
  const reasoningEffort = options.reasoningEffort ?? "high";
  const started = performance.now();
  const prompt = `CANONICAL REPOSITORY CONTEXT:\n${options.corpusText}\n\n${issueSuffix(options.issue)}`;
  const requestBody = {
    model: config.model,
    messages: [
      { role: "system", content: SYSTEM_PROMPT },
      { role: "user", content: prompt },
    ],
    reasoning_effort: reasoningEffort,
    max_tokens: 24000,
    prompt_cache_key: `savant-oss:${options.corpusHash}`,
    stream,
    ...(stream ? { stream_options: { include_usage: true } } : {}),
    response_format: {
      type: "json_schema",
      json_schema: {
        name: "oss_contribution_analysis",
        strict: true,
        schema: contributionJsonSchema,
      },
    },
  };

  // One call is the ablation contract; transport and API failures are surfaced, not retried.
  const response = await fetchImpl(`${config.baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${config.apiKey}`,
      "Content-Type": "application/json",
      Accept: stream ? "text/event-stream" : "application/json",
    },
    body: JSON.stringify(requestBody),
    signal: options.signal,
  });
  if (!response.ok) throw await responseError(response);

  let content = "";
  let reasoning = "";
  let usage: UsageWire | null | undefined;
  let ttftMs: number | null = null;
  let firstContentMs: number | null = null;

  const consume = (event: ChatCompletionWire): void => {
    if (event.error) throw new Error(event.error.message || "Savant stream returned an error");
    if (event.usage) usage = event.usage;
    const choice = event.choices?.[0];
    const delta = choice?.delta;
    const reasoningDelta = delta?.reasoning ?? "";
    const contentDelta = delta?.content ?? "";
    if ((reasoningDelta || contentDelta) && ttftMs === null) ttftMs = elapsed(started);
    if (reasoningDelta) {
      reasoning += reasoningDelta;
      options.onReasoning?.(reasoningDelta);
    }
    if (contentDelta) {
      if (firstContentMs === null) firstContentMs = elapsed(started);
      content += contentDelta;
    }
  };

  if (stream) {
    if (!response.body) throw new Error("Savant streaming response had no body");
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let dataLines: string[] = [];

    const dispatch = (): void => {
      if (dataLines.length === 0) return;
      const data = dataLines.join("\n");
      dataLines = [];
      if (data.trim() === "[DONE]") return;
      consume(JSON.parse(data) as ChatCompletionWire);
    };
    const consumeLine = (line: string): void => {
      if (line === "") {
        dispatch();
        return;
      }
      if (line.startsWith(":")) return;
      if (line.startsWith("data:")) dataLines.push(line.slice(5).trimStart());
    };

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let newline = buffer.indexOf("\n");
      while (newline >= 0) {
        consumeLine(buffer.slice(0, newline).replace(/\r$/, ""));
        buffer = buffer.slice(newline + 1);
        newline = buffer.indexOf("\n");
      }
    }
    buffer += decoder.decode();
    if (buffer) consumeLine(buffer.replace(/\r$/, ""));
    dispatch();
  } else {
    const event = (await response.json()) as ChatCompletionWire;
    if (event.error) throw new Error(event.error.message || "Savant API returned an error");
    usage = event.usage;
    const message = event.choices?.[0]?.message;
    reasoning = message?.reasoning ?? "";
    content = message?.content ?? "";
    if (reasoning || content) ttftMs = elapsed(started);
    if (content) firstContentMs = elapsed(started);
    if (reasoning) options.onReasoning?.(reasoning);
  }

  const analysis = contributionAnalysisSchema.parse(JSON.parse(content));
  return {
    analysis,
    content,
    reasoning,
    usage: normalizeUsage(usage),
    latency: { ttftMs, firstContentMs, totalLatencyMs: elapsed(started) },
    provider: config.provider,
    model: config.model,
    stream,
    requestCount: 1,
  };
}
