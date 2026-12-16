import { describe, expect, it } from "vitest";
import { runSavantAnalysis, SavantApiError } from "../savant-client";
import type { ContributionAnalysis, IssueTask } from "../types";

const analysis: ContributionAnalysis = {
  issueSummary: "Body stream hangs",
  policyNotes: ["Human approval required"],
  rootCause: {
    summary: "A listener is registered too late",
    causalChain: ["dispatch starts", "response errors synchronously"],
    primaryFiles: ["lib/web/fetch/index.js"],
  },
  crossFileInvariants: [
    { description: "Termination must settle the body", files: ["lib/core/request.js"] },
  ],
  siblingSites: [{ path: "lib/core/request.js", reason: "Shared lifecycle" }],
  redTestPlan: "Run a deterministic timeout regression test",
  minimalFixPlan: "Register cleanup before dispatch",
  triageRecommendation: "go-directly",
  triageReason: "The issue is reproducible",
};
const issue: IssueTask = {
  reference: "nodejs/undici#6372",
  url: "https://github.com/nodejs/undici/issues/6372",
  title: "Body never settles",
  body: "A synchronous onResponseError hangs the response body",
};
const content = JSON.stringify(analysis);

function streamingResponse(events: string[]): Response {
  const encoded = events.map((event) => `data: ${event}\n\n`).join("") + "data: [DONE]\n\n";
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const bytes = new TextEncoder().encode(encoded);
      controller.enqueue(bytes.slice(0, 17));
      controller.enqueue(bytes.slice(17, 83));
      controller.enqueue(bytes.slice(83));
      controller.close();
    },
  });
  return new Response(stream, { status: 200 });
}

describe("runSavantAnalysis", () => {
  it("parses reasoning/content SSE deltas and usage with exactly one request", async () => {
    let requestCount = 0;
    let body: Record<string, unknown> = {};
    let url = "";
    const reasoning: string[] = [];
    const fetchImpl: typeof fetch = async (input, init) => {
      requestCount += 1;
      url = String(input);
      body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return streamingResponse([
        JSON.stringify({ choices: [{ delta: { reasoning: "Inspecting " } }] }),
        JSON.stringify({ choices: [{ delta: { reasoning: "dispatch" } }] }),
        JSON.stringify({ choices: [{ delta: { content: content.slice(0, 31) } }] }),
        JSON.stringify({ choices: [{ delta: { content: content.slice(31) } }] }),
        JSON.stringify({
          choices: [],
          usage: {
            prompt_tokens: 1200,
            prompt_tokens_details: { cached_tokens: 900 },
            completion_tokens: 300,
            completion_tokens_details: { reasoning_tokens: 180 },
            total_tokens: 1500,
          },
        }),
      ]);
    };

    const result = await runSavantAnalysis({
      corpusHash: "abc123",
      corpusText: "canonical corpus",
      issue,
      env: { SUBQ_API_KEY: "test-key" },
      fetchImpl,
      onReasoning: (delta) => reasoning.push(delta),
    });

    expect(requestCount).toBe(1);
    expect(result.requestCount).toBe(1);
    expect(url).toBe("https://api.subq.ai/v1/chat/completions");
    expect(body.model).toBe("subq-savant-1.4");
    expect(body.reasoning_effort).toBe("high");
    expect(body.max_tokens).toBe(24000);
    expect(body.prompt_cache_key).toBe("savant-oss:abc123");
    expect(body).not.toHaveProperty("temperature");
    expect(body.response_format).toMatchObject({
      type: "json_schema",
      json_schema: { name: "oss_contribution_analysis", strict: true },
    });
    expect(result.analysis).toEqual(analysis);
    expect(result.reasoning).toBe("Inspecting dispatch");
    expect(reasoning).toEqual(["Inspecting ", "dispatch"]);
    expect(result.usage).toEqual({
      promptTokens: 1200,
      cachedPromptTokens: 900,
      completionTokens: 300,
      reasoningTokens: 180,
      totalTokens: 1500,
    });
    expect(result.latency.ttftMs).not.toBeNull();
    expect(result.latency.firstContentMs).not.toBeNull();
  });

  it("handles non-streaming JSON and never adds temperature", async () => {
    let body: Record<string, unknown> = {};
    const fetchImpl: typeof fetch = async (_input, init) => {
      body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return Response.json({
        choices: [{ message: { reasoning: "checked", content } }],
        usage: { prompt_tokens: 50, completion_tokens: 20, total_tokens: 70 },
      });
    };
    const result = await runSavantAnalysis({
      corpusHash: "hash",
      corpusText: "corpus",
      issue,
      stream: false,
      env: { AI_GATEWAY_API_KEY: "gateway-key" },
      fetchImpl,
    });
    expect(body.stream).toBe(false);
    expect(body).not.toHaveProperty("stream_options");
    expect(body).not.toHaveProperty("temperature");
    expect(body.model).toBe("subquadratic/subq-savant-1.4");
    expect(result.provider).toBe("vercel-ai-gateway");
    expect(result.usage.promptTokens).toBe(50);
    expect(result.analysis).toEqual(analysis);
  });

  it("surfaces a 400 without retrying the one-pass request", async () => {
    let requestCount = 0;
    let body: Record<string, unknown> = {};
    const fetchImpl: typeof fetch = async (_input, init) => {
      requestCount += 1;
      body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return new Response(
        JSON.stringify({ error: { message: "unsupported_value: temperature" } }),
        { status: 400 },
      );
    };
    const promise = runSavantAnalysis({
      corpusHash: "hash",
      corpusText: "corpus",
      issue,
      env: { SUBQ_API_KEY: "test-key" },
      fetchImpl,
    });
    await expect(promise).rejects.toBeInstanceOf(SavantApiError);
    await expect(promise).rejects.toMatchObject({ status: 400, requestCount: 1 });
    expect(requestCount).toBe(1);
    expect(body).not.toHaveProperty("temperature");
  });
});
