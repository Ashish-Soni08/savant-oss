import { z, type ZodType } from "zod";
import type { ContributionAnalysis } from "./types";

const rootCauseSchema = z
  .object({
    summary: z.string(),
    causalChain: z.array(z.string()),
    primaryFiles: z.array(z.string()),
  })
  .strict();

const crossFileInvariantSchema = z
  .object({
    description: z.string(),
    files: z.array(z.string()),
  })
  .strict();

const siblingSiteSchema = z
  .object({
    path: z.string(),
    reason: z.string(),
  })
  .strict();

export const contributionAnalysisSchema: ZodType<ContributionAnalysis> = z
  .object({
    issueSummary: z.string(),
    policyNotes: z.array(z.string()),
    rootCause: rootCauseSchema,
    crossFileInvariants: z.array(crossFileInvariantSchema),
    siblingSites: z.array(siblingSiteSchema),
    redTestPlan: z.string(),
    minimalFixPlan: z.string(),
    triageRecommendation: z.enum(["take", "skip", "ask-first", "go-directly"]),
    triageReason: z.string(),
  })
  .strict();

export const contributionJsonSchema = {
  type: "object",
  properties: {
    issueSummary: { type: "string" },
    policyNotes: { type: "array", items: { type: "string" } },
    rootCause: {
      type: "object",
      properties: {
        summary: { type: "string" },
        causalChain: { type: "array", items: { type: "string" } },
        primaryFiles: { type: "array", items: { type: "string" } },
      },
      required: ["summary", "causalChain", "primaryFiles"],
      additionalProperties: false,
    },
    crossFileInvariants: {
      type: "array",
      items: {
        type: "object",
        properties: {
          description: { type: "string" },
          files: { type: "array", items: { type: "string" } },
        },
        required: ["description", "files"],
        additionalProperties: false,
      },
    },
    siblingSites: {
      type: "array",
      items: {
        type: "object",
        properties: {
          path: { type: "string" },
          reason: { type: "string" },
        },
        required: ["path", "reason"],
        additionalProperties: false,
      },
    },
    redTestPlan: { type: "string" },
    minimalFixPlan: { type: "string" },
    triageRecommendation: {
      type: "string",
      enum: ["take", "skip", "ask-first", "go-directly"],
    },
    triageReason: { type: "string" },
  },
  required: [
    "issueSummary",
    "policyNotes",
    "rootCause",
    "crossFileInvariants",
    "siblingSites",
    "redTestPlan",
    "minimalFixPlan",
    "triageRecommendation",
    "triageReason",
  ],
  additionalProperties: false,
} as const;
