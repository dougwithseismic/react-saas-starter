/*
 * AI agent & crawler analytics for connected MCP agents (PRD 186): lets
 * admins' coding/marketing agents inspect which AI assistants crawl the site,
 * which pages & /llms.txt files are read most, crawler errors, robots.txt
 * posture, and paired human referrals from ChatGPT/Perplexity/Claude/Gemini.
 */
import {
  type AiAgentsQuery,
  type AiAgentsReport,
  aiCrawlerIntentSchema,
  aiCrawlerProviderSchema,
  analyticsWindows,
} from "@repo/contracts";
import { z } from "zod";
import { type AgentTool, AgentToolFailure, defineTool } from "./registry.js";

const inputSchema = z
  .object({
    days: z
      .literal(analyticsWindows)
      .default(30)
      .describe("Lookback window in UTC days: 7, 30, or 90."),
    intent: aiCrawlerIntentSchema
      .optional()
      .describe(
        "Optional intent filter: user_fetch (live user lookup), search (AI search indexer), or training.",
      ),
    provider: aiCrawlerProviderSchema
      .optional()
      .describe(
        "Optional AI provider filter (openai, anthropic, perplexity, google, meta, apple, mistral, etc.).",
      ),
    bot: z
      .string()
      .trim()
      .min(1)
      .max(60)
      .optional()
      .describe(
        "Optional bot id filter (e.g. chatgpt-user, claudebot, perplexitybot).",
      ),
    path: z
      .string()
      .trim()
      .startsWith("/")
      .max(300)
      .optional()
      .describe(
        "Optional normalized path filter (e.g. /pricing or /llms.txt).",
      ),
  })
  .strict();

export type AiAgentsReader = (query: AiAgentsQuery) => Promise<AiAgentsReport>;

export function aiAgentsTools({
  aiAgents,
}: {
  aiAgents?: AiAgentsReader;
}): AgentTool[] {
  return [
    defineTool({
      name: "analytics_ai_agents",
      title: "Read AI agent & crawler analytics",
      description:
        "Server-side AI crawler and live assistant fetch analytics over the last 7, 30, or 90 UTC days. Returns totals (visits, live user fetches, AI search hits, training hits, unique pages, /llms.txt hits, error hits/rate, and human referrals/sign-ups from AI chat platforms), daily trend series by intent, per-bot breakdown with live robots.txt allowed/blocked status, top pages read, machine-readable file health (/llms.txt, /llms-full.txt, /sitemap.xml, /robots.txt), and the latest 50 AI agent hits. Zero PII. Reads only.",
      audience: "admin",
      input: inputSchema,
      annotations: { readOnlyHint: true, destructiveHint: false },
      async handler(input) {
        if (!aiAgents) {
          throw new AgentToolFailure(
            "TOOL_ERROR",
            "AI agent analytics is not available here",
            503,
          );
        }
        return aiAgents(input);
      },
    }),
  ];
}
