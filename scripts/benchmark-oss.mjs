#!/usr/bin/env node
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

const projectRoot = fileURLToPath(new URL("..", import.meta.url));

function usage() {
  return `Usage:\n  node scripts/benchmark-oss.mjs --repo <path> --issue <url|owner/repo#num> [--k 24] [--reasoning high] [--benchmark-only] [--dry-run]\n\nOptions:\n  --repo       Local git repository to pack and analyze\n  --issue      GitHub issue URL or owner/repo#number\n  --k          Number of Top-K RAG chunks (default: 24)\n  --reasoning  low, high, or max (default: high)\n  --benchmark-only  Allow analysis/local verification for has_pr, claimed, or closed issues; external PR remains blocked
  --dry-run    Pack, check policy/issue availability, and persist preflight without Savant calls\n  --help       Show this help`;
}

export function parseBenchmarkArgs(argv) {
  const options = { k: 24, reasoningEffort: "high", benchmarkOnly: false, dryRun: false, help: false };
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === "--help" || argument === "-h") {
      options.help = true;
      continue;
    }
    if (argument === "--benchmark-only") {
      options.benchmarkOnly = true;
      continue;
    }
    if (argument === "--dry-run") {
      options.dryRun = true;
      continue;
    }
    const value = argv[index + 1];
    if (argument === "--repo" && value) {
      options.repo = value;
      index += 1;
    } else if (argument === "--issue" && value) {
      options.issue = value;
      index += 1;
    } else if (argument === "--k" && value) {
      options.k = Number(value);
      index += 1;
    } else if (argument === "--reasoning" && value) {
      options.reasoningEffort = value;
      index += 1;
    } else {
      throw new Error(`Unknown or incomplete argument: ${argument}`);
    }
  }
  if (options.help) return options;
  if (!options.repo || !options.issue) throw new Error("--repo and --issue are required");
  if (!Number.isInteger(options.k) || options.k < 1) throw new Error("--k must be a positive integer");
  if (!["low", "high", "max"].includes(options.reasoningEffort)) {
    throw new Error("--reasoning must be low, high, or max");
  }
  return options;
}

function runId() {
  return `${new Date().toISOString().replace(/[:.]/g, "-")}-${randomUUID().slice(0, 8)}`;
}

function telemetry(result) {
  return {
    usage: result.usage,
    latency: result.latency,
    model: result.model,
    requestCount: result.requestCount,
  };
}

function printComparison(run) {
  const { savant, rag, comparison } = run;
  console.log("\nWhole-Repo Savant 1-Pass vs. Chunked Top-K RAG");
  console.table([
    {
      arm: "Savant 1-Pass",
      context: "100% canonical corpus",
      requests: savant.requestCount,
      preflightEstTokens: run.manifest.totals.estimatedTokens,
      providerPromptTokens: savant.usage.promptTokens ?? "unreported",
      cachedPromptTokens: savant.usage.cachedPromptTokens ?? "unreported",
      ttftMs: savant.latency.ttftMs ?? "unobserved",
      totalLatencyMs: savant.latency.totalLatencyMs,
      groundedFiles: comparison.savantCitations.groundedFiles.length,
      hallucinatedFiles: comparison.savantCitations.hallucinatedFiles.length,
    },
    {
      arm: `Top-K RAG (K=${rag.retrieval.k})`,
      context: `${rag.retrieval.retrievedCorpusPercentage}% canonical corpus`,
      requests: rag.requestCount,
      preflightEstTokens: rag.retrieval.retrievedEstimatedTokens,
      providerPromptTokens: rag.usage.promptTokens ?? "unreported",
      cachedPromptTokens: rag.usage.cachedPromptTokens ?? "unreported",
      ttftMs: rag.latency.ttftMs ?? "unobserved",
      totalLatencyMs: rag.latency.totalLatencyMs,
      groundedFiles: comparison.ragCitations.groundedFiles.length,
      hallucinatedFiles: comparison.ragCitations.hallucinatedFiles.length,
    },
  ]);
  console.log(`Token estimates before calls: ${run.manifest.tokenCountKind}; provider usage is reported separately.`);
  console.log(`Savant-only invariants: ${comparison.savantOnlyCrossFileInvariants.length}`);
  console.log(`Savant-only sibling sites: ${comparison.savantOnlySiblingSites.length}`);
  if (comparison.retrievalBlindspots.length > 0) {
    console.log("\nRetrieval blindspots (Savant-cited files with zero retrieved RAG chunks):");
    for (const blindspot of comparison.retrievalBlindspots) {
      console.log(`  ${blindspot.filePath} [${blindspot.citedAs.join(", ")}]`);
    }
  } else console.log("\nRetrieval blindspots: none");
  console.log(`\nPersisted run: ${join(run.repoPath, ".savant-oss", "runs", run.runId, "run.json")}`);
}

async function main() {
  const options = parseBenchmarkArgs(process.argv.slice(2));
  if (options.help) {
    console.log(usage());
    return;
  }
  const repoPath = resolve(options.repo);
  if (!existsSync(repoPath)) throw new Error(`Repository does not exist: ${repoPath}`);
  const envPath = join(projectRoot, ".env");
  if (existsSync(envPath) && typeof process.loadEnvFile === "function") {
    process.loadEnvFile(envPath);
  }

  const server = await createServer({
    root: projectRoot,
    configFile: false,
    envFile: false,
    logLevel: "silent",
    appType: "custom",
    server: { middlewareMode: true },
    optimizeDeps: { noDiscovery: true },
  });
  try {
    const [packer, policyGate, github, client, ragBaseline, comparator, storeModule, ledger] =
      await Promise.all([
        server.ssrLoadModule("/lib/savant-oss/corpus-packer.ts"),
        server.ssrLoadModule("/lib/savant-oss/policy-gate.ts"),
        server.ssrLoadModule("/lib/savant-oss/github-issue.ts"),
        server.ssrLoadModule("/lib/savant-oss/savant-client.ts"),
        server.ssrLoadModule("/lib/savant-oss/rag-baseline.ts"),
        server.ssrLoadModule("/lib/savant-oss/ablation-compare.ts"),
        server.ssrLoadModule("/lib/savant-oss/run-store.ts"),
        server.ssrLoadModule("/lib/savant-oss/ledger.ts"),
      ]);

    const id = runId();
    const outputRoot = join(repoPath, ".savant-oss");
    const ledgerPath = join(outputRoot, "ledger.tsv");
    const store = new storeModule.RunStore(outputRoot);
    console.log(`Packing ${repoPath} into one canonical corpus...`);
    const packed = await packer.packCorpus({ repoPath, outputRoot });
    const [policy, issue] = await Promise.all([
      policyGate.checkPolicyGate(repoPath),
      github.fetchIssuePreflight(options.issue),
    ]);
    console.log(`Corpus: ${packed.manifest.totals.fileCount} files, ${packed.manifest.totals.estimatedTokens} estimated tokens (${packed.manifest.tokenCountKind})`);
    console.log(`Corpus SHA-256: ${packed.manifest.corpusHash}`);
    console.log(`Policy: ${policy.verdict}; issue: ${issue.availability}`);
    if (policy.verdict === "unclear") {
      console.log("Warning: AI policy is unclear; analysis and local verification are allowed, but external publication requires explicit human policy approval.");
    }
    if (issue.availability !== "available" && options.benchmarkOnly) {
      console.log(`Benchmark Only — issue ${issue.availability}; external PR publication is blocked.`);
    }
    await ledger.appendLedgerRow(ledgerPath, {
      runId: id,
      phase: "policy",
      subject: repoPath,
      decision: policy.verdict,
      why: policy.requiresHumanReview ? "Human review and ownership are mandatory" : "Deterministic policy preflight",
      evidence: policy.evidence.join(" | "),
      result: policy.claimRequired ? "claim_required" : "no_claim_requirement_detected",
      details: { requiredAttributions: policy.requiredAttributions },
    });
    await ledger.appendLedgerRow(ledgerPath, {
      runId: id,
      phase: "issue_preflight",
      subject: issue.url,
      decision: issue.availability,
      why: "Live GitHub state",
      evidence: issue.evidence.join(" | "),
      result: issue.state,
    });

    const baseRun = {
      runId: id,
      createdAt: new Date().toISOString(),
      repoPath,
      commit: packed.manifest.commit,
      corpusHash: packed.manifest.corpusHash,
      manifest: packed.manifest,
      policy,
      issue,
      options: { k: options.k, reasoningEffort: options.reasoningEffort, benchmarkOnly: options.benchmarkOnly },
    };
    if (options.dryRun) {
      const run = { ...baseRun, status: "dry_run" };
      await store.saveRun(run);
      console.log(`Dry run complete; no Savant requests sent. Run ID: ${id}`);
      return;
    }
    if (policy.verdict === "bans") {
      throw new Error("Repository policy bans AI contributions; live benchmark stopped fail-closed.");
    }
    if (issue.availability !== "available" && !options.benchmarkOnly) {
      throw new Error(`Issue is not available (${issue.availability}); rerun with --benchmark-only for analysis/local verification. External PR publication remains blocked.`);
    }

    client.resolveSavantClientConfig(process.env);
    console.log(`Running both Savant 1.4 arms in parallel with reasoning_effort=${options.reasoningEffort}...`);
    const corpusText = await readFile(packed.corpusPath, "utf8");
    const issueTask = {
      reference: `${issue.owner}/${issue.repo}#${issue.number}`,
      url: issue.url,
      title: issue.title,
      body: issue.body,
      comments: issue.comments,
    };
    const [savant, rag] = await Promise.all([
      client.runSavantAnalysis({
        corpusHash: packed.manifest.corpusHash,
        corpusText,
        issue: issueTask,
        reasoningEffort: options.reasoningEffort,
        stream: true,
      }),
      ragBaseline.runRagBaseline({
        manifest: packed.manifest,
        corpusPath: packed.corpusPath,
        issue: issueTask,
        k: options.k,
        reasoningEffort: options.reasoningEffort,
        stream: true,
      }),
    ]);
    const comparison = comparator.compareAblation({
      manifest: packed.manifest,
      savantAnalysis: savant.analysis,
      ragAnalysis: rag.analysis,
      retrieval: rag.retrieval,
      savantTelemetry: telemetry(savant),
      ragTelemetry: telemetry(rag),
    });
    const run = { ...baseRun, status: "completed", savant, rag, comparison };
    await store.saveRun(run);
    for (const [phase, result] of [["savant_1_pass", savant], ["top_k_rag", rag]]) {
      await ledger.appendLedgerRow(ledgerPath, {
        runId: id,
        phase,
        subject: issue.url,
        decision: "completed",
        why: `Exactly ${result.requestCount} ${result.model} request`,
        evidence: packed.manifest.corpusHash,
        result: `${result.usage.promptTokens ?? "unreported"} prompt tokens`,
        details: { usage: result.usage, latency: result.latency },
      });
    }
    printComparison(run);
  } finally {
    await server.close();
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
