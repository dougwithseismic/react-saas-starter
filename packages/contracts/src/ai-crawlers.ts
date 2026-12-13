import { z } from "zod";
import { analyticsWindowSchema } from "./analytics.js";

/**
 * Why an AI crawler or assistant fetched a page (PRD 185):
 * - `user_fetch`: Live user-triggered lookup — a person asked an assistant to
 *   read this page right now (ChatGPT-User, Claude-User, Perplexity-User…).
 * - `search`: AI search & citation indexer (OAI-SearchBot, Claude-SearchBot,
 *   PerplexityBot, YouBot, Amazonbot, Applebot).
 * - `training`: Foundation-model training crawler (GPTBot, ClaudeBot,
 *   Google-Extended, Meta-ExternalAgent, Bytespider, CCBot…).
 */
export const aiCrawlerIntents = ["user_fetch", "search", "training"] as const;
export type AiCrawlerIntent = (typeof aiCrawlerIntents)[number];
export const aiCrawlerIntentSchema = z.enum(aiCrawlerIntents);

export const aiCrawlerIntentMeta: Readonly<
  Record<AiCrawlerIntent, { label: string; description: string }>
> = {
  user_fetch: {
    label: "Live user fetch",
    description:
      "Triggered directly when someone asks an AI assistant about your site.",
  },
  search: {
    label: "AI search",
    description:
      "Indexing your pages so assistants can cite and link to you in answers.",
  },
  training: {
    label: "Training",
    description: "Crawling public content for foundation model training.",
  },
};

export const aiCrawlerProviders = [
  "openai",
  "anthropic",
  "perplexity",
  "google",
  "meta",
  "apple",
  "mistral",
  "amazon",
  "bytedance",
  "cohere",
  "duckduckgo",
  "commoncrawl",
  "you",
  "diffbot",
  "deepseek",
  "xai",
  "microsoft",
  "other",
] as const;
export type AiCrawlerProvider = (typeof aiCrawlerProviders)[number];
export const aiCrawlerProviderSchema = z.enum(aiCrawlerProviders);

export const aiProviderLabels: Readonly<Record<AiCrawlerProvider, string>> = {
  openai: "OpenAI / ChatGPT",
  anthropic: "Anthropic / Claude",
  perplexity: "Perplexity",
  google: "Google / Gemini",
  meta: "Meta AI",
  apple: "Apple Intelligence",
  mistral: "Mistral",
  amazon: "Amazon",
  bytedance: "ByteDance",
  cohere: "Cohere",
  duckduckgo: "DuckDuckGo Assist",
  commoncrawl: "Common Crawl",
  you: "You.com",
  diffbot: "Diffbot",
  deepseek: "DeepSeek",
  xai: "xAI / Grok",
  microsoft: "Microsoft Copilot",
  other: "Other AI",
};

export const aiResourceKinds = [
  "page",
  "llms_txt",
  "sitemap",
  "robots",
  "feed",
  "other",
] as const;
export type AiResourceKind = (typeof aiResourceKinds)[number];
export const aiResourceKindSchema = z.enum(aiResourceKinds);

export const aiRobotsPolicies = [
  "welcome_all",
  "search_only",
  "block_all",
  "custom",
] as const;
export type AiRobotsPolicy = (typeof aiRobotsPolicies)[number];
export const aiRobotsPolicySchema = z.enum(aiRobotsPolicies);

export type AiCrawlerDefinition = {
  /** Stable lowercase slug stored in Postgres (`gptbot`, `chatgpt-user`, ...). */
  readonly id: string;
  /** Canonical bot token used in User-Agent and robots.txt (`GPTBot`, ...). */
  readonly name: string;
  /** Provider family (`openai`, `anthropic`, ...). */
  readonly provider: AiCrawlerProvider;
  /** Intent category (`user_fetch`, `search`, `training`). */
  readonly intent: AiCrawlerIntent;
  /** Substring tokens matched case-insensitively against User-Agent. */
  readonly tokens: readonly string[];
  /** Human-readable explanation shown in tooltips and docs. */
  readonly description: string;
};

/**
 * Curated registry of verified AI crawlers and live assistant fetchers.
 * Matching evaluates longest token first so specific agents (`Claude-SearchBot`,
 * `Applebot-Extended`, `OAI-SearchBot`) always take priority over shorter ones.
 */
export const aiCrawlers: readonly AiCrawlerDefinition[] = [
  // OpenAI
  {
    id: "chatgpt-user",
    name: "ChatGPT-User",
    provider: "openai",
    intent: "user_fetch",
    tokens: ["ChatGPT-User"],
    description:
      "Live fetch triggered when a ChatGPT user asks about or pastes a link to your site.",
  },
  {
    id: "oai-searchbot",
    name: "OAI-SearchBot",
    provider: "openai",
    intent: "search",
    tokens: ["OAI-SearchBot"],
    description:
      "OpenAI search crawler that indexes pages for ChatGPT Search citations.",
  },
  {
    id: "gptbot",
    name: "GPTBot",
    provider: "openai",
    intent: "training",
    tokens: ["GPTBot"],
    description: "OpenAI crawler collecting public web content for training.",
  },
  // Anthropic
  {
    id: "claude-user",
    name: "Claude-User",
    provider: "anthropic",
    intent: "user_fetch",
    tokens: ["Claude-User"],
    description:
      "Live fetch triggered when a Claude user asks Claude to read your page.",
  },
  {
    id: "claude-searchbot",
    name: "Claude-SearchBot",
    provider: "anthropic",
    intent: "search",
    tokens: ["Claude-SearchBot"],
    description:
      "Anthropic search indexer used to surface pages in Claude web search.",
  },
  {
    id: "claudebot",
    name: "ClaudeBot",
    provider: "anthropic",
    intent: "training",
    tokens: ["ClaudeBot", "Claude-Web"],
    description:
      "Anthropic crawler collecting public content for model training.",
  },
  {
    id: "anthropic-ai",
    name: "anthropic-ai",
    provider: "anthropic",
    intent: "training",
    tokens: ["anthropic-ai"],
    description: "Anthropic training crawler user agent.",
  },
  // Perplexity
  {
    id: "perplexity-user",
    name: "Perplexity-User",
    provider: "perplexity",
    intent: "user_fetch",
    tokens: ["Perplexity-User"],
    description:
      "Live fetch triggered by a Perplexity user asking a question that visits your page.",
  },
  {
    id: "perplexitybot",
    name: "PerplexityBot",
    provider: "perplexity",
    intent: "search",
    tokens: ["PerplexityBot"],
    description: "Perplexity search crawler indexing pages for cited answers.",
  },
  // Google
  {
    id: "google-extended",
    name: "Google-Extended",
    provider: "google",
    intent: "training",
    tokens: ["Google-Extended"],
    description:
      "Google crawler token governing Gemini & Vertex AI model training.",
  },
  {
    id: "google-cloudvertexbot",
    name: "Google-CloudVertexBot",
    provider: "google",
    intent: "search",
    tokens: ["Google-CloudVertexBot"],
    description: "Google Vertex AI Search site crawler.",
  },
  // Meta
  {
    id: "meta-externalfetcher",
    name: "Meta-ExternalFetcher",
    provider: "meta",
    intent: "user_fetch",
    tokens: ["Meta-ExternalFetcher"],
    description:
      "Live fetch triggered by Meta AI when a user asks about a page.",
  },
  {
    id: "meta-externalagent",
    name: "Meta-ExternalAgent",
    provider: "meta",
    intent: "training",
    tokens: ["Meta-ExternalAgent", "FacebookBot"],
    description: "Meta crawler collecting public content for AI training.",
  },
  // Apple
  {
    id: "applebot-extended",
    name: "Applebot-Extended",
    provider: "apple",
    intent: "training",
    tokens: ["Applebot-Extended"],
    description:
      "Apple crawler token governing Apple Intelligence model training.",
  },
  {
    id: "applebot",
    name: "Applebot",
    provider: "apple",
    intent: "search",
    tokens: ["Applebot"],
    description:
      "Apple crawler powering Siri, Spotlight and Safari AI answers.",
  },
  // Mistral
  {
    id: "mistralai-user",
    name: "MistralAI-User",
    provider: "mistral",
    intent: "user_fetch",
    tokens: ["MistralAI-User"],
    description: "Live fetch triggered by a Mistral Le Chat user.",
  },
  // DuckDuckGo
  {
    id: "duckassistbot",
    name: "DuckAssistBot",
    provider: "duckduckgo",
    intent: "user_fetch",
    tokens: ["DuckAssistBot"],
    description: "DuckDuckGo AI Assist fetcher for instant answers.",
  },
  // Amazon
  {
    id: "amazonbot",
    name: "Amazonbot",
    provider: "amazon",
    intent: "search",
    tokens: ["Amazonbot"],
    description: "Amazon crawler powering Alexa and Rufus answers.",
  },
  // You.com
  {
    id: "youbot",
    name: "YouBot",
    provider: "you",
    intent: "search",
    tokens: ["YouBot"],
    description: "You.com AI search indexer.",
  },
  // ByteDance
  {
    id: "bytespider",
    name: "Bytespider",
    provider: "bytedance",
    intent: "training",
    tokens: ["Bytespider"],
    description: "ByteDance crawler collecting web content for AI models.",
  },
  // Common Crawl
  {
    id: "ccbot",
    name: "CCBot",
    provider: "commoncrawl",
    intent: "training",
    tokens: ["CCBot"],
    description: "Common Crawl public dataset crawler used by many AI models.",
  },
  // Cohere
  {
    id: "cohere-ai",
    name: "cohere-ai",
    provider: "cohere",
    intent: "training",
    tokens: ["cohere-ai", "cohere-training-data-crawler"],
    description: "Cohere AI crawler.",
  },
  // Diffbot
  {
    id: "diffbot",
    name: "Diffbot",
    provider: "diffbot",
    intent: "training",
    tokens: ["Diffbot"],
    description: "Diffbot web knowledge-graph & AI crawler.",
  },
  // DeepSeek
  {
    id: "deepseekbot",
    name: "DeepSeekBot",
    provider: "deepseek",
    intent: "training",
    tokens: ["DeepSeekBot"],
    description: "DeepSeek crawler collecting public web content.",
  },
  // Other training crawlers
  {
    id: "omgilibot",
    name: "Omgilibot",
    provider: "other",
    intent: "training",
    tokens: ["Omgilibot", "Webz.io"],
    description: "Webz.io / Omgili crawler supplying AI training datasets.",
  },
  {
    id: "timpibot",
    name: "Timpibot",
    provider: "other",
    intent: "training",
    tokens: ["Timpibot"],
    description: "Timpi search and AI dataset crawler.",
  },
];

const botMatchOrder: readonly {
  readonly needle: string;
  readonly bot: AiCrawlerDefinition;
}[] = aiCrawlers
  .flatMap((bot) =>
    bot.tokens.map((token) => ({ needle: token.toLowerCase(), bot })),
  )
  .sort((a, b) => b.needle.length - a.needle.length);

export const aiCrawlerById: ReadonlyMap<string, AiCrawlerDefinition> = new Map(
  aiCrawlers.map((bot) => [bot.id, bot]),
);

/**
 * Matches an incoming HTTP User-Agent string against the curated AI crawler
 * registry using longest-token priority. Returns null for human browsers and
 * non-AI crawlers.
 */
export function identifyAiCrawler(
  userAgent: string | null | undefined,
): AiCrawlerDefinition | null {
  if (!userAgent) return null;
  const lower = userAgent.toLowerCase();
  for (const entry of botMatchOrder) {
    if (lower.includes(entry.needle)) return entry.bot;
  }
  return null;
}

/**
 * Human referral hostnames coming from AI assistants back to this site.
 * Matched against `analytics_events.referrer` and `first_touches.referrer`.
 */
export const aiReferrerHosts: Readonly<Record<string, AiCrawlerProvider>> = {
  "chatgpt.com": "openai",
  "chat.openai.com": "openai",
  "openai.com": "openai",
  "claude.ai": "anthropic",
  "perplexity.ai": "perplexity",
  "labs.perplexity.ai": "perplexity",
  "gemini.google.com": "google",
  "aistudio.google.com": "google",
  "copilot.microsoft.com": "microsoft",
  "edgeservices.bing.com": "microsoft",
  "meta.ai": "meta",
  "chat.mistral.ai": "mistral",
  "mistral.ai": "mistral",
  "you.com": "you",
  "grok.com": "xai",
  "x.ai": "xai",
  "chat.deepseek.com": "deepseek",
  "deepseek.com": "deepseek",
  "phind.com": "other",
  "kagi.com": "other",
};

export const aiReferrerHostList: readonly string[] =
  Object.keys(aiReferrerHosts);

/** Maps a referring host (e.g. `chatgpt.com`) to its AI provider, or null. */
export function identifyAiReferrer(
  host: string | null | undefined,
): AiCrawlerProvider | null {
  if (!host) return null;
  const clean = host
    .trim()
    .toLowerCase()
    .replace(/^www\./, "");
  if (clean in aiReferrerHosts) return aiReferrerHosts[clean] ?? null;
  for (const [domain, provider] of Object.entries(aiReferrerHosts)) {
    if (clean.endsWith(`.${domain}`)) return provider;
  }
  return null;
}

/** Classifies a public path into a machine-file or page resource kind. */
export function classifyAiResource(path: string): AiResourceKind {
  const clean = path.split(/[?#]/)[0] || "/";
  if (clean === "/llms.txt" || clean === "/llms-full.txt") return "llms_txt";
  if (clean === "/sitemap.xml" || /^\/sitemap.*\.xml$/i.test(clean))
    return "sitemap";
  if (clean === "/robots.txt") return "robots";
  if (
    clean.endsWith("/rss.xml") ||
    clean.endsWith("/podcast.xml") ||
    clean.endsWith(".xml")
  )
    return "feed";
  if (clean.startsWith("/")) return "page";
  return "other";
}

/**
 * Evaluates whether a robots.txt document allows or blocks `botName` from
 * crawling `/` (RFC 9309 group precedence: exact bot group beats `*`).
 */
export function parseRobotsAllowance(
  robotsText: string,
  botName: string,
): "allowed" | "blocked" {
  type Group = { agents: string[]; rules: { allow: boolean; path: string }[] };
  const groups: Group[] = [];
  let current: Group | null = null;
  let sawRule = false;

  for (const rawLine of robotsText.split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, "").trim();
    if (!line) continue;
    const colon = line.indexOf(":");
    if (colon === -1) continue;
    const key = line.slice(0, colon).trim().toLowerCase();
    const value = line.slice(colon + 1).trim();
    if (key === "user-agent") {
      if (!current || sawRule) {
        current = { agents: [], rules: [] };
        groups.push(current);
        sawRule = false;
      }
      if (value) current.agents.push(value.toLowerCase());
    } else if ((key === "allow" || key === "disallow") && current) {
      sawRule = true;
      current.rules.push({ allow: key === "allow", path: value });
    }
  }

  const target = botName.toLowerCase();
  const specific = groups.filter((g) => g.agents.includes(target));
  const fallback = groups.filter((g) => g.agents.includes("*"));
  const matching = specific.length ? specific : fallback;
  if (!matching.length) return "allowed";

  // Check rules that apply to root `/`: longest path match wins, Allow beats Disallow on tie.
  let bestLen = -1;
  let bestAllow = true;
  for (const group of matching) {
    for (const rule of group.rules) {
      if (!rule.path) continue; // Empty Disallow means allow all.
      if (rule.path === "/" || rule.path === "/*") {
        const len = rule.path.length;
        if (len > bestLen || (len === bestLen && rule.allow)) {
          bestLen = len;
          bestAllow = rule.allow;
        }
      }
    }
  }
  return bestAllow ? "allowed" : "blocked";
}

const POLICY_START = "# AI crawler policy (managed)";
const POLICY_END = "# End AI crawler policy";

/** Strips any managed AI crawler policy block from custom `robots` text. */
export function stripManagedAiRobotsPolicy(existingRobots: string): string {
  const escapedStart = POLICY_START.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const escapedEnd = POLICY_END.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(
    `\\n?${escapedStart}[\\s\\S]*?${escapedEnd}\\n?`,
    "g",
  );
  return existingRobots.replace(pattern, "\n").trim();
}

/**
 * Generates or removes a clean, RFC 9309-compliant `# AI crawler policy` block
 * in `site_settings.robots` while preserving all other custom robots.txt lines.
 */
export function buildAiRobotsPolicy(
  policy: Exclude<AiRobotsPolicy, "custom">,
  existingRobots = "",
): string {
  const base = stripManagedAiRobotsPolicy(existingRobots);
  if (policy === "welcome_all") return base;

  const blocked =
    policy === "search_only"
      ? aiCrawlers.filter((bot) => bot.intent === "training")
      : aiCrawlers;

  const lines = [
    POLICY_START,
    policy === "search_only"
      ? "# Allow AI search and live user fetches; block training crawlers."
      : "# Block all known AI crawlers.",
    ...blocked.flatMap((bot) => [`User-agent: ${bot.name}`, "Disallow: /"]),
    POLICY_END,
  ];
  const block = lines.join("\n");
  return base ? `${base}\n\n${block}` : block;
}

/** Detects which AI policy preset matches the site's active robots.txt text. */
export function detectAiRobotsPolicy(robotsText: string): AiRobotsPolicy {
  const training = aiCrawlers.filter((b) => b.intent === "training");
  const nonTraining = aiCrawlers.filter((b) => b.intent !== "training");
  const blockedTraining = training.filter(
    (b) => parseRobotsAllowance(robotsText, b.name) === "blocked",
  ).length;
  const blockedNonTraining = nonTraining.filter(
    (b) => parseRobotsAllowance(robotsText, b.name) === "blocked",
  ).length;

  if (blockedTraining === 0 && blockedNonTraining === 0) return "welcome_all";
  if (blockedTraining === training.length && blockedNonTraining === 0)
    return "search_only";
  if (
    blockedTraining === training.length &&
    blockedNonTraining === nonTraining.length
  )
    return "block_all";
  return "custom";
}

// ---------------------------------------------------------------------------
// Query & Response DTOs
// ---------------------------------------------------------------------------

export const aiAgentsQuerySchema = z.object({
  days: analyticsWindowSchema.default(30),
  intent: aiCrawlerIntentSchema.optional(),
  provider: aiCrawlerProviderSchema.optional(),
  bot: z.string().trim().min(1).max(60).optional(),
  path: z.string().trim().startsWith("/").max(300).optional(),
});
export type AiAgentsQuery = z.infer<typeof aiAgentsQuerySchema>;

export const aiAgentsDailySchema = z.object({
  day: z.string(),
  total: z.number().int().nonnegative(),
  userFetch: z.number().int().nonnegative(),
  search: z.number().int().nonnegative(),
  training: z.number().int().nonnegative(),
});
export type AiAgentsDaily = z.infer<typeof aiAgentsDailySchema>;

export const aiAgentBotRowSchema = z.object({
  botId: z.string(),
  botName: z.string(),
  provider: aiCrawlerProviderSchema,
  providerLabel: z.string(),
  intent: aiCrawlerIntentSchema,
  description: z.string(),
  hits: z.number().int().nonnegative(),
  uniquePages: z.number().int().nonnegative(),
  errorHits: z.number().int().nonnegative(),
  lastSeenAt: z.string().nullable(),
  robotsStatus: z.enum(["allowed", "blocked"]),
});
export type AiAgentBotRow = z.infer<typeof aiAgentBotRowSchema>;

export const aiAgentProviderRowSchema = z.object({
  provider: aiCrawlerProviderSchema,
  label: z.string(),
  hits: z.number().int().nonnegative(),
  userFetchHits: z.number().int().nonnegative(),
  searchHits: z.number().int().nonnegative(),
  trainingHits: z.number().int().nonnegative(),
  humanReferrals: z.number().int().nonnegative(),
  humanSignups: z.number().int().nonnegative(),
});
export type AiAgentProviderRow = z.infer<typeof aiAgentProviderRowSchema>;

export const aiAgentPageRowSchema = z.object({
  path: z.string(),
  resourceKind: aiResourceKindSchema,
  hits: z.number().int().nonnegative(),
  userFetchHits: z.number().int().nonnegative(),
  searchHits: z.number().int().nonnegative(),
  trainingHits: z.number().int().nonnegative(),
  uniqueBots: z.number().int().nonnegative(),
  errorHits: z.number().int().nonnegative(),
  humanReferrals: z.number().int().nonnegative(),
  lastStatus: z.number().int(),
  lastSeenAt: z.string(),
});
export type AiAgentPageRow = z.infer<typeof aiAgentPageRowSchema>;

export const aiMachineFileRowSchema = z.object({
  path: z.string(),
  label: z.string(),
  hits: z.number().int().nonnegative(),
  uniqueBots: z.number().int().nonnegative(),
  lastSeenAt: z.string().nullable(),
});
export type AiMachineFileRow = z.infer<typeof aiMachineFileRowSchema>;

export const aiAgentRecentVisitSchema = z.object({
  id: z.string(),
  botId: z.string(),
  botName: z.string(),
  provider: aiCrawlerProviderSchema,
  providerLabel: z.string(),
  intent: aiCrawlerIntentSchema,
  path: z.string(),
  resourceKind: aiResourceKindSchema,
  statusCode: z.number().int(),
  occurredAt: z.string(),
});
export type AiAgentRecentVisit = z.infer<typeof aiAgentRecentVisitSchema>;

export const aiAgentsReportSchema = z.object({
  days: z.union([z.literal(7), z.literal(30), z.literal(90)]),
  sample: z.boolean().optional(),
  robotsPolicy: aiRobotsPolicySchema,
  filters: z.object({
    intent: aiCrawlerIntentSchema.nullable(),
    provider: aiCrawlerProviderSchema.nullable(),
    bot: z.string().nullable(),
    path: z.string().nullable(),
  }),
  totals: z.object({
    hits: z.number().int().nonnegative(),
    userFetchHits: z.number().int().nonnegative(),
    searchHits: z.number().int().nonnegative(),
    trainingHits: z.number().int().nonnegative(),
    uniquePages: z.number().int().nonnegative(),
    uniqueBots: z.number().int().nonnegative(),
    llmsTxtHits: z.number().int().nonnegative(),
    errorHits: z.number().int().nonnegative(),
    errorRate: z.number().nonnegative(),
    humanReferrals: z.number().int().nonnegative(),
    humanSignups: z.number().int().nonnegative(),
  }),
  daily: z.array(aiAgentsDailySchema),
  bots: z.array(aiAgentBotRowSchema),
  providers: z.array(aiAgentProviderRowSchema),
  pages: z.array(aiAgentPageRowSchema),
  machineFiles: z.array(aiMachineFileRowSchema),
  recent: z.array(aiAgentRecentVisitSchema),
});
export type AiAgentsReport = z.infer<typeof aiAgentsReportSchema>;
