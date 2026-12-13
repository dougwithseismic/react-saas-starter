/*
 * Server-side AI agent & crawler visit capture and reporting (PRD 185).
 *
 * Captures verified AI user-agents (ChatGPT-User, OAI-SearchBot, GPTBot,
 * Claude-User, Claude-SearchBot, ClaudeBot, Perplexity-User, PerplexityBot,
 * Google-Extended, etc.) across public HTML pages, /llms.txt, /llms-full.txt,
 * /sitemap.xml, /robots.txt and RSS feeds — completely separate from human
 * analytics_events and storing zero PII.
 */
import {
  type AiAgentBotRow,
  type AiAgentPageRow,
  type AiAgentProviderRow,
  type AiAgentRecentVisit,
  type AiAgentsDaily,
  type AiAgentsQuery,
  type AiAgentsReport,
  type AiCrawlerIntent,
  type AiCrawlerProvider,
  type AiMachineFileRow,
  type AiResourceKind,
  aiCrawlerById,
  aiCrawlers,
  aiProviderLabels,
  aiReferrerHostList,
  classifyAiResource,
  detectAiRobotsPolicy,
  identifyAiCrawler,
  identifyAiReferrer,
  parseRobotsAllowance,
  sitemap,
} from "@repo/contracts";
import {
  and,
  type Database,
  desc,
  eq,
  gte,
  inArray,
  isNotNull,
  lt,
  schema,
  sql,
} from "@repo/db";
import type { Logger } from "../../lib/logger.js";
import { seeded } from "../experiments/stats.js";
import { windowDays } from "./metrics.js";

const { aiCrawlerVisits, analyticsEvents, firstTouches } = schema;

const DEFAULT_RETENTION_DAYS = 90;
const MAX_USER_AGENT_LENGTH = 300;
const MAX_PATH_LENGTH = 300;

const skippedPrefixes = [
  "/api/",
  "/admin/",
  "/health",
  "/og/",
  "/preview/",
  "/media/",
  "/r/",
  "/go/",
  "/l/",
  "/docs/api",
  "/openapi.json",
  "/assets/",
  "/_",
] as const;

const skippedExtensions =
  /\.(?:js|mjs|cjs|css|map|png|jpe?g|gif|webp|avif|svg|ico|woff2?|ttf|otf|eot|mp4|webm|mov|mp3|wav|vtt|pdf|zip)$/i;

/** Normalizes a request path: drops query/hash, collapses slashes, strips trailing slash. */
export function normalizeAiPath(
  rawPath: string | null | undefined,
): string | null {
  if (!rawPath) return null;
  const bare = rawPath.split(/[?#]/)[0] ?? "";
  if (!bare.startsWith("/")) return null;
  const collapsed = bare.replace(/\/{2,}/g, "/");
  const clean =
    collapsed.length > 1 ? collapsed.replace(/\/+$/, "") : collapsed;
  return clean.slice(0, MAX_PATH_LENGTH);
}

/** True when a public path should be tracked for AI crawler visits. */
export function shouldTrackAiPath(path: string | null): path is string {
  if (!path || !path.startsWith("/")) return false;
  const lower = path.toLowerCase();
  if (lower === "/api" || lower === "/admin") return false;
  if (skippedPrefixes.some((prefix) => lower.startsWith(prefix))) return false;
  if (skippedExtensions.test(lower)) return false;
  return true;
}

export type RecordedAiVisit = {
  botId: string;
  botName: string;
  provider: AiCrawlerProvider;
  intent: AiCrawlerIntent;
  path: string;
  resourceKind: AiResourceKind;
  statusCode: number;
  userAgent: string;
  occurredAt?: Date;
};

export type AiCrawlerTracker = ReturnType<typeof createAiCrawlerTracker>;

function csvCell(value: string | number): string {
  const raw = String(value);
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

const machineFilesList: readonly { path: string; label: string }[] = [
  { path: "/llms.txt", label: "llms.txt" },
  { path: "/llms-full.txt", label: "llms-full.txt" },
  { path: "/sitemap.xml", label: "sitemap.xml" },
  { path: "/robots.txt", label: "robots.txt" },
];

export function createAiCrawlerTracker(
  db: Database,
  options: { logger?: Pick<Logger, "warn"> } = {},
) {
  const pending = new Set<Promise<void>>();

  async function insert(visit: RecordedAiVisit) {
    await db.insert(aiCrawlerVisits).values({
      id: crypto.randomUUID(),
      botId: visit.botId,
      botName: visit.botName,
      provider: visit.provider,
      intent: visit.intent,
      path: visit.path,
      resourceKind: visit.resourceKind,
      statusCode: visit.statusCode,
      userAgent: visit.userAgent.slice(0, MAX_USER_AGENT_LENGTH),
      occurredAt: visit.occurredAt ?? new Date(),
    });
  }

  /** Fire-and-forget background insert: never delays or fails a page response. */
  function enqueue(visit: RecordedAiVisit) {
    const task = insert(visit).catch((error) =>
      options.logger?.warn(
        {
          bot: visit.botId,
          path: visit.path,
          errorName: error instanceof Error ? error.name : "Error",
        },
        "Storing AI crawler visit failed",
      ),
    );
    pending.add(task);
    void task.finally(() => pending.delete(task));
  }

  /**
   * Inspects an incoming HTTP request and, when it matches a verified AI
   * crawler on a public path, records the hit in the background.
   */
  function captureRequest(input: {
    method: string;
    path: string;
    userAgent: string | null | undefined;
    statusCode: number;
    occurredAt?: Date;
  }): boolean {
    const method = input.method.toUpperCase();
    if (method !== "GET" && method !== "HEAD") return false;
    const bot = identifyAiCrawler(input.userAgent);
    if (!bot) return false;
    const path = normalizeAiPath(input.path);
    if (!shouldTrackAiPath(path)) return false;

    enqueue({
      botId: bot.id,
      botName: bot.name,
      provider: bot.provider,
      intent: bot.intent,
      path,
      resourceKind: classifyAiResource(path),
      statusCode: input.statusCode,
      userAgent: (input.userAgent ?? bot.name).slice(0, MAX_USER_AGENT_LENGTH),
      occurredAt: input.occurredAt,
    });
    return true;
  }

  async function flush() {
    while (pending.size > 0) {
      await Promise.allSettled([...pending]);
    }
  }

  async function prune(
    retentionDays = DEFAULT_RETENTION_DAYS,
    now = new Date(),
  ) {
    const cutoff = new Date(now.getTime() - retentionDays * 86_400_000);
    await db
      .delete(aiCrawlerVisits)
      .where(lt(aiCrawlerVisits.occurredAt, cutoff));
  }

  async function report(
    query: AiAgentsQuery,
    context: { robotsText?: string; now?: Date } = {},
  ): Promise<AiAgentsReport> {
    const now = context.now ?? new Date();
    const robotsText = context.robotsText ?? "";
    const grid = windowDays(query.days, now);
    const start = new Date(`${grid[0]}T00:00:00.000Z`);

    const conditions = [gte(aiCrawlerVisits.occurredAt, start)];
    if (query.intent) conditions.push(eq(aiCrawlerVisits.intent, query.intent));
    if (query.provider)
      conditions.push(eq(aiCrawlerVisits.provider, query.provider));
    if (query.bot) conditions.push(eq(aiCrawlerVisits.botId, query.bot));
    if (query.path) conditions.push(eq(aiCrawlerVisits.path, query.path));
    const whereClause = and(...conditions);

    const [
      dailyRows,
      botRows,
      providerRows,
      pageRows,
      machineRows,
      recentRows,
      referralRows,
      signupRows,
    ] = await Promise.all([
      // 1. Daily series by intent
      db
        .select({
          day: sql<string>`to_char(${aiCrawlerVisits.occurredAt} at time zone 'UTC', 'YYYY-MM-DD')`,
          total: sql<number>`count(*)::int`,
          userFetch: sql<number>`count(*) filter (where ${aiCrawlerVisits.intent} = 'user_fetch')::int`,
          search: sql<number>`count(*) filter (where ${aiCrawlerVisits.intent} = 'search')::int`,
          training: sql<number>`count(*) filter (where ${aiCrawlerVisits.intent} = 'training')::int`,
        })
        .from(aiCrawlerVisits)
        .where(whereClause)
        .groupBy(
          sql`to_char(${aiCrawlerVisits.occurredAt} at time zone 'UTC', 'YYYY-MM-DD')`,
        ),

      // 2. Per-bot breakdown
      db
        .select({
          botId: aiCrawlerVisits.botId,
          botName: aiCrawlerVisits.botName,
          provider: aiCrawlerVisits.provider,
          intent: aiCrawlerVisits.intent,
          hits: sql<number>`count(*)::int`,
          uniquePages: sql<number>`count(distinct ${aiCrawlerVisits.path})::int`,
          errorHits: sql<number>`count(*) filter (where ${aiCrawlerVisits.statusCode} >= 400)::int`,
          lastSeenAt: sql<string>`max(${aiCrawlerVisits.occurredAt})::text`,
        })
        .from(aiCrawlerVisits)
        .where(whereClause)
        .groupBy(
          aiCrawlerVisits.botId,
          aiCrawlerVisits.botName,
          aiCrawlerVisits.provider,
          aiCrawlerVisits.intent,
        )
        .orderBy(sql`count(*) desc`, aiCrawlerVisits.botName),

      // 3. Per-provider crawler rollup
      db
        .select({
          provider: aiCrawlerVisits.provider,
          hits: sql<number>`count(*)::int`,
          userFetchHits: sql<number>`count(*) filter (where ${aiCrawlerVisits.intent} = 'user_fetch')::int`,
          searchHits: sql<number>`count(*) filter (where ${aiCrawlerVisits.intent} = 'search')::int`,
          trainingHits: sql<number>`count(*) filter (where ${aiCrawlerVisits.intent} = 'training')::int`,
        })
        .from(aiCrawlerVisits)
        .where(whereClause)
        .groupBy(aiCrawlerVisits.provider),

      // 4. Top pages (up to 100)
      db
        .select({
          path: aiCrawlerVisits.path,
          resourceKind: aiCrawlerVisits.resourceKind,
          hits: sql<number>`count(*)::int`,
          userFetchHits: sql<number>`count(*) filter (where ${aiCrawlerVisits.intent} = 'user_fetch')::int`,
          searchHits: sql<number>`count(*) filter (where ${aiCrawlerVisits.intent} = 'search')::int`,
          trainingHits: sql<number>`count(*) filter (where ${aiCrawlerVisits.intent} = 'training')::int`,
          uniqueBots: sql<number>`count(distinct ${aiCrawlerVisits.botId})::int`,
          errorHits: sql<number>`count(*) filter (where ${aiCrawlerVisits.statusCode} >= 400)::int`,
          lastStatus: sql<number>`(array_agg(${aiCrawlerVisits.statusCode} order by ${aiCrawlerVisits.occurredAt} desc))[1]::int`,
          lastSeenAt: sql<string>`max(${aiCrawlerVisits.occurredAt})::text`,
        })
        .from(aiCrawlerVisits)
        .where(whereClause)
        .groupBy(aiCrawlerVisits.path, aiCrawlerVisits.resourceKind)
        .orderBy(sql`count(*) desc`, aiCrawlerVisits.path)
        .limit(100),

      // 5. Machine-readable files (unfiltered by path so the strip always reflects site health)
      db
        .select({
          path: aiCrawlerVisits.path,
          hits: sql<number>`count(*)::int`,
          uniqueBots: sql<number>`count(distinct ${aiCrawlerVisits.botId})::int`,
          lastSeenAt: sql<string>`max(${aiCrawlerVisits.occurredAt})::text`,
        })
        .from(aiCrawlerVisits)
        .where(
          and(
            gte(aiCrawlerVisits.occurredAt, start),
            inArray(
              aiCrawlerVisits.path,
              machineFilesList.map((f) => f.path),
            ),
          ),
        )
        .groupBy(aiCrawlerVisits.path),

      // 6. Recent 50 AI visits
      db
        .select({
          id: aiCrawlerVisits.id,
          botId: aiCrawlerVisits.botId,
          botName: aiCrawlerVisits.botName,
          provider: aiCrawlerVisits.provider,
          intent: aiCrawlerVisits.intent,
          path: aiCrawlerVisits.path,
          resourceKind: aiCrawlerVisits.resourceKind,
          statusCode: aiCrawlerVisits.statusCode,
          occurredAt: aiCrawlerVisits.occurredAt,
        })
        .from(aiCrawlerVisits)
        .where(whereClause)
        .orderBy(desc(aiCrawlerVisits.occurredAt))
        .limit(50),

      // 7. Human page views referred from AI assistants
      db
        .select({
          referrer: analyticsEvents.referrer,
          path: analyticsEvents.path,
          visits: sql<number>`count(*)::int`,
        })
        .from(analyticsEvents)
        .where(
          and(
            eq(analyticsEvents.name, "page_viewed"),
            gte(analyticsEvents.occurredAt, start),
            inArray(analyticsEvents.referrer, [...aiReferrerHostList]),
          ),
        )
        .groupBy(analyticsEvents.referrer, analyticsEvents.path),

      // 8. Human sign-ups attributed to AI referrers
      db
        .select({
          referrer: firstTouches.referrer,
          signups: sql<number>`count(*)::int`,
        })
        .from(firstTouches)
        .where(
          and(
            isNotNull(firstTouches.userId),
            gte(firstTouches.firstSeenAt, start),
            inArray(firstTouches.referrer, [...aiReferrerHostList]),
          ),
        )
        .groupBy(firstTouches.referrer),
    ]);

    // Map AI-referred human traffic by provider and by landing path.
    const referralsByProvider = new Map<AiCrawlerProvider, number>();
    const referralsByPath = new Map<string, number>();
    let totalHumanReferrals = 0;

    for (const row of referralRows) {
      const provider = identifyAiReferrer(row.referrer);
      if (!provider) continue;
      if (query.provider && provider !== query.provider) continue;
      const count = Number(row.visits) || 0;
      totalHumanReferrals += count;
      referralsByProvider.set(
        provider,
        (referralsByProvider.get(provider) ?? 0) + count,
      );
      if (row.path) {
        referralsByPath.set(
          row.path,
          (referralsByPath.get(row.path) ?? 0) + count,
        );
      }
    }

    const signupsByProvider = new Map<AiCrawlerProvider, number>();
    let totalHumanSignups = 0;
    for (const row of signupRows) {
      const provider = identifyAiReferrer(row.referrer);
      if (!provider) continue;
      if (query.provider && provider !== query.provider) continue;
      const count = Number(row.signups) || 0;
      totalHumanSignups += count;
      signupsByProvider.set(
        provider,
        (signupsByProvider.get(provider) ?? 0) + count,
      );
    }

    // Build zero-filled daily grid.
    const dailyByDay = new Map(dailyRows.map((row) => [row.day, row]));
    const daily: AiAgentsDaily[] = grid.map((day) => {
      const row = dailyByDay.get(day);
      return {
        day,
        total: Number(row?.total) || 0,
        userFetch: Number(row?.userFetch) || 0,
        search: Number(row?.search) || 0,
        training: Number(row?.training) || 0,
      };
    });

    // Normalize bots with robots.txt allowance posture.
    const bots: AiAgentBotRow[] = botRows.map((row) => {
      const def = aiCrawlerById.get(row.botId);
      const provider = (def?.provider ??
        row.provider ??
        "other") as AiCrawlerProvider;
      return {
        botId: row.botId,
        botName: row.botName,
        provider,
        providerLabel: aiProviderLabels[provider] ?? "Other AI",
        intent: (def?.intent ?? row.intent ?? "training") as AiCrawlerIntent,
        description: def?.description ?? "AI crawler user agent.",
        hits: Number(row.hits) || 0,
        uniquePages: Number(row.uniquePages) || 0,
        errorHits: Number(row.errorHits) || 0,
        lastSeenAt: row.lastSeenAt
          ? new Date(row.lastSeenAt).toISOString()
          : null,
        robotsStatus: robotsText
          ? parseRobotsAllowance(robotsText, row.botName)
          : "allowed",
      };
    });

    // Combine crawler providers + AI referral providers.
    const providerMap = new Map<AiCrawlerProvider, AiAgentProviderRow>();
    for (const row of providerRows) {
      const provider = (
        row.provider in aiProviderLabels ? row.provider : "other"
      ) as AiCrawlerProvider;
      providerMap.set(provider, {
        provider,
        label: aiProviderLabels[provider],
        hits: Number(row.hits) || 0,
        userFetchHits: Number(row.userFetchHits) || 0,
        searchHits: Number(row.searchHits) || 0,
        trainingHits: Number(row.trainingHits) || 0,
        humanReferrals: referralsByProvider.get(provider) ?? 0,
        humanSignups: signupsByProvider.get(provider) ?? 0,
      });
    }
    for (const [provider, humanReferrals] of referralsByProvider) {
      if (!providerMap.has(provider)) {
        providerMap.set(provider, {
          provider,
          label: aiProviderLabels[provider],
          hits: 0,
          userFetchHits: 0,
          searchHits: 0,
          trainingHits: 0,
          humanReferrals,
          humanSignups: signupsByProvider.get(provider) ?? 0,
        });
      }
    }
    const providers = [...providerMap.values()].sort(
      (a, b) => b.hits - a.hits || b.humanReferrals - a.humanReferrals,
    );

    const pages: AiAgentPageRow[] = pageRows.map((row) => ({
      path: row.path,
      resourceKind: row.resourceKind as AiResourceKind,
      hits: Number(row.hits) || 0,
      userFetchHits: Number(row.userFetchHits) || 0,
      searchHits: Number(row.searchHits) || 0,
      trainingHits: Number(row.trainingHits) || 0,
      uniqueBots: Number(row.uniqueBots) || 0,
      errorHits: Number(row.errorHits) || 0,
      humanReferrals: referralsByPath.get(row.path) ?? 0,
      lastStatus: Number(row.lastStatus) || 200,
      lastSeenAt: new Date(row.lastSeenAt).toISOString(),
    }));

    const machineByPath = new Map(machineRows.map((row) => [row.path, row]));
    const machineFiles: AiMachineFileRow[] = machineFilesList.map((file) => {
      const row = machineByPath.get(file.path);
      return {
        path: file.path,
        label: file.label,
        hits: Number(row?.hits) || 0,
        uniqueBots: Number(row?.uniqueBots) || 0,
        lastSeenAt: row?.lastSeenAt
          ? new Date(row.lastSeenAt).toISOString()
          : null,
      };
    });

    const recent: AiAgentRecentVisit[] = recentRows.map((row) => {
      const provider = (
        row.provider in aiProviderLabels ? row.provider : "other"
      ) as AiCrawlerProvider;
      return {
        id: row.id,
        botId: row.botId,
        botName: row.botName,
        provider,
        providerLabel: aiProviderLabels[provider],
        intent: row.intent as AiCrawlerIntent,
        path: row.path,
        resourceKind: row.resourceKind as AiResourceKind,
        statusCode: row.statusCode,
        occurredAt: row.occurredAt.toISOString(),
      };
    });

    const totalHits = daily.reduce((sum, d) => sum + d.total, 0);
    const userFetchHits = daily.reduce((sum, d) => sum + d.userFetch, 0);
    const searchHits = daily.reduce((sum, d) => sum + d.search, 0);
    const trainingHits = daily.reduce((sum, d) => sum + d.training, 0);
    const errorHits = bots.reduce((sum, b) => sum + b.errorHits, 0);
    const llmsTxtHits =
      (machineByPath.get("/llms.txt")?.hits ?? 0) +
      (machineByPath.get("/llms-full.txt")?.hits ?? 0);

    // Distinct pages across the full filtered set (could exceed top-100 page list).
    const [distinctPagesRow] = await db
      .select({
        uniquePages: sql<number>`count(distinct ${aiCrawlerVisits.path})::int`,
      })
      .from(aiCrawlerVisits)
      .where(whereClause);

    return {
      days: query.days,
      robotsPolicy: robotsText
        ? detectAiRobotsPolicy(robotsText)
        : "welcome_all",
      filters: {
        intent: query.intent ?? null,
        provider: query.provider ?? null,
        bot: query.bot ?? null,
        path: query.path ?? null,
      },
      totals: {
        hits: totalHits,
        userFetchHits,
        searchHits,
        trainingHits,
        uniquePages: Number(distinctPagesRow?.uniquePages) || 0,
        uniqueBots: bots.length,
        llmsTxtHits: Number(llmsTxtHits) || 0,
        errorHits,
        errorRate: totalHits > 0 ? errorHits / totalHits : 0,
        humanReferrals: totalHumanReferrals,
        humanSignups: totalHumanSignups,
      },
      daily,
      bots,
      providers,
      pages,
      machineFiles,
      recent,
    };
  }

  function formatPagesCsv(reportData: AiAgentsReport): string {
    const header = [
      "Path",
      "Resource",
      "AI Visits",
      "Live User Fetches",
      "AI Search",
      "Training",
      "Unique Bots",
      "Error Hits",
      "Human AI Referrals",
      "Last Status",
      "Last Seen (UTC)",
    ];
    const rows = reportData.pages.map((page) =>
      [
        page.path,
        page.resourceKind,
        page.hits,
        page.userFetchHits,
        page.searchHits,
        page.trainingHits,
        page.uniqueBots,
        page.errorHits,
        page.humanReferrals,
        page.lastStatus,
        page.lastSeenAt,
      ]
        .map(csvCell)
        .join(","),
    );
    return [header.map(csvCell).join(","), ...rows].join("\n");
  }

  return {
    captureRequest,
    enqueue,
    flush,
    prune,
    report,
    formatPagesCsv,
  };
}

// ---------------------------------------------------------------------------
// Deterministic sample report for the shared read-only demo account
// ---------------------------------------------------------------------------

const sampleBotSpecs = [
  { botId: "oai-searchbot", weight: 22 },
  { botId: "chatgpt-user", weight: 16 },
  { botId: "gptbot", weight: 14 },
  { botId: "claudebot", weight: 13 },
  { botId: "claude-searchbot", weight: 10 },
  { botId: "claude-user", weight: 7 },
  { botId: "perplexitybot", weight: 9 },
  { botId: "perplexity-user", weight: 5 },
  { botId: "google-extended", weight: 4 },
] as const;

const samplePages = [
  { path: "/", weight: 22, referrals: 18 },
  { path: "/llms.txt", weight: 14, referrals: 0 },
  { path: "/llms-full.txt", weight: 9, referrals: 0 },
  { path: sitemap.pricing, weight: 13, referrals: 12 },
  { path: sitemap.features, weight: 10, referrals: 9 },
  { path: sitemap.guide.deploy, weight: 8, referrals: 7 },
  { path: sitemap.feature.pageEditor, weight: 6, referrals: 5 },
  { path: sitemap.post.affiliates, weight: 6, referrals: 6 },
  { path: "/docs/take-new-features", weight: 5, referrals: 4 },
  { path: "/sitemap.xml", weight: 4, referrals: 0 },
  { path: "/robots.txt", weight: 3, referrals: 0 },
] as const;

const hashText = (text: string) =>
  [...text].reduce(
    (h, char) => Math.imul(h ^ char.charCodeAt(0), 16777619),
    2166136261,
  );

/**
 * Deterministic, realistic sample report for the shared read-only demo login
 * (marked `sample: true`). Honors `days`, `intent`, `provider`, `bot`, `path`
 * filters so clicking filters in the demo works interactively.
 */
export function sampleAiAgentsReport(
  query: AiAgentsQuery,
  context: { robotsText?: string; now?: Date } = {},
): AiAgentsReport {
  const now = context.now ?? new Date();
  const robotsText = context.robotsText ?? "";
  const grid = windowDays(query.days, now);
  const latest = new Date(
    Math.floor(now.getTime() / 60_000) * 60_000 - 3 * 60_000,
  ).toISOString();

  const activeBots = sampleBotSpecs
    .map((spec) => {
      const def = aiCrawlerById.get(spec.botId);
      return def ? { def, weight: spec.weight } : null;
    })
    .filter((x): x is NonNullable<typeof x> => x !== null)
    .filter(
      (entry) =>
        (!query.intent || entry.def.intent === query.intent) &&
        (!query.provider || entry.def.provider === query.provider) &&
        (!query.bot || entry.def.id === query.bot),
    );

  const activePages = samplePages.filter(
    (p) => !query.path || p.path === query.path,
  );

  const totalBotWeight = activeBots.reduce((sum, b) => sum + b.weight, 0);
  const fullBotWeight = sampleBotSpecs.reduce((sum, b) => sum + b.weight, 0);
  const pageScale =
    activePages.reduce((sum, p) => sum + p.weight, 0) /
    samplePages.reduce((sum, p) => sum + p.weight, 0);

  const intentShares = {
    user_fetch:
      totalBotWeight > 0
        ? activeBots
            .filter((b) => b.def.intent === "user_fetch")
            .reduce((s, b) => s + b.weight, 0) / totalBotWeight
        : 0,
    search:
      totalBotWeight > 0
        ? activeBots
            .filter((b) => b.def.intent === "search")
            .reduce((s, b) => s + b.weight, 0) / totalBotWeight
        : 0,
    training:
      totalBotWeight > 0
        ? activeBots
            .filter((b) => b.def.intent === "training")
            .reduce((s, b) => s + b.weight, 0) / totalBotWeight
        : 0,
  };

  const daily: AiAgentsDaily[] = grid.map((day) => {
    const random = seeded(hashText(`ai:${day}`));
    const base = Math.round(
      (68 + random() * 36) * (totalBotWeight / fullBotWeight) * pageScale,
    );
    const userFetch = Math.round(base * intentShares.user_fetch);
    const search = Math.round(base * intentShares.search);
    const training = Math.max(0, base - userFetch - search);
    return {
      day,
      total: userFetch + search + training,
      userFetch,
      search,
      training,
    };
  });

  const totalHits = daily.reduce((s, d) => s + d.total, 0);
  const userFetchHits = daily.reduce((s, d) => s + d.userFetch, 0);
  const searchHits = daily.reduce((s, d) => s + d.search, 0);
  const trainingHits = daily.reduce((s, d) => s + d.training, 0);

  const bots: AiAgentBotRow[] = activeBots
    .map((entry) => {
      const hits =
        totalBotWeight > 0
          ? Math.max(1, Math.round((totalHits * entry.weight) / totalBotWeight))
          : 0;
      const errorHits = entry.def.id === "gptbot" && hits > 20 ? 2 : 0;
      return {
        botId: entry.def.id,
        botName: entry.def.name,
        provider: entry.def.provider,
        providerLabel: aiProviderLabels[entry.def.provider],
        intent: entry.def.intent,
        description: entry.def.description,
        hits,
        uniquePages: Math.min(
          activePages.length,
          Math.max(1, Math.round(activePages.length * 0.85)),
        ),
        errorHits,
        lastSeenAt: hits > 0 ? latest : null,
        robotsStatus: robotsText
          ? parseRobotsAllowance(robotsText, entry.def.name)
          : "allowed",
      };
    })
    .filter((b) => b.hits > 0)
    .sort((a, b) => b.hits - a.hits);

  const providerMap = new Map<AiCrawlerProvider, AiAgentProviderRow>();
  const sampleReferralsByProvider: Partial<
    Record<AiCrawlerProvider, { refs: number; signups: number }>
  > = {
    openai: {
      refs: Math.round(query.days * 1.4),
      signups: Math.max(1, Math.round(query.days * 0.14)),
    },
    perplexity: {
      refs: Math.round(query.days * 0.9),
      signups: Math.max(1, Math.round(query.days * 0.08)),
    },
    anthropic: {
      refs: Math.round(query.days * 0.6),
      signups: Math.max(1, Math.round(query.days * 0.06)),
    },
    google: {
      refs: Math.round(query.days * 0.35),
      signups: Math.max(0, Math.round(query.days * 0.03)),
    },
  };

  for (const bot of bots) {
    const existing = providerMap.get(bot.provider) ?? {
      provider: bot.provider,
      label: aiProviderLabels[bot.provider],
      hits: 0,
      userFetchHits: 0,
      searchHits: 0,
      trainingHits: 0,
      humanReferrals: sampleReferralsByProvider[bot.provider]?.refs ?? 0,
      humanSignups: sampleReferralsByProvider[bot.provider]?.signups ?? 0,
    };
    existing.hits += bot.hits;
    if (bot.intent === "user_fetch") existing.userFetchHits += bot.hits;
    if (bot.intent === "search") existing.searchHits += bot.hits;
    if (bot.intent === "training") existing.trainingHits += bot.hits;
    providerMap.set(bot.provider, existing);
  }
  const providers = [...providerMap.values()].sort((a, b) => b.hits - a.hits);

  const activePageWeight = activePages.reduce((s, p) => s + p.weight, 0);
  const pages: AiAgentPageRow[] = activePages
    .map((p) => {
      const hits =
        activePageWeight > 0
          ? Math.max(1, Math.round((totalHits * p.weight) / activePageWeight))
          : 0;
      const uf = Math.round(hits * intentShares.user_fetch);
      const sr = Math.round(hits * intentShares.search);
      const tr = Math.max(0, hits - uf - sr);
      return {
        path: p.path,
        resourceKind: classifyAiResource(p.path),
        hits,
        userFetchHits: uf,
        searchHits: sr,
        trainingHits: tr,
        uniqueBots: Math.min(
          bots.length,
          Math.max(1, Math.ceil(bots.length * 0.75)),
        ),
        errorHits: 0,
        humanReferrals: Math.round((p.referrals * query.days) / 30),
        lastStatus: 200,
        lastSeenAt: latest,
      };
    })
    .filter((p) => p.hits > 0)
    .sort((a, b) => b.hits - a.hits);

  const pageHitsMap = new Map(pages.map((p) => [p.path, p]));
  const machineFiles: AiMachineFileRow[] = machineFilesList.map((file) => {
    const matched = pageHitsMap.get(file.path);
    const fallbackHits = Math.round(
      query.days *
        (file.path === "/llms.txt"
          ? 9
          : file.path === "/llms-full.txt"
            ? 5
            : 3),
    );
    return {
      path: file.path,
      label: file.label,
      hits: matched?.hits ?? fallbackHits,
      uniqueBots: matched?.uniqueBots ?? Math.min(bots.length || 4, 6),
      lastSeenAt: latest,
    };
  });

  const recent: AiAgentRecentVisit[] = [];
  for (let i = 0; i < Math.min(18, Math.max(0, bots.length * 2)); i++) {
    const bot = bots[i % bots.length];
    const page = pages[i % Math.max(1, pages.length)];
    if (!bot || !page) break;
    recent.push({
      id: `sample-ai-${i + 1}`,
      botId: bot.botId,
      botName: bot.botName,
      provider: bot.provider,
      providerLabel: bot.providerLabel,
      intent: bot.intent,
      path: page.path,
      resourceKind: page.resourceKind,
      statusCode: 200,
      occurredAt: new Date(now.getTime() - (i * 11 + 3) * 60_000).toISOString(),
    });
  }

  const errorHits = bots.reduce((s, b) => s + b.errorHits, 0);
  const humanReferrals = providers.reduce((s, p) => s + p.humanReferrals, 0);
  const humanSignups = providers.reduce((s, p) => s + p.humanSignups, 0);
  const llmsTxtHits =
    (machineFiles.find((f) => f.path === "/llms.txt")?.hits ?? 0) +
    (machineFiles.find((f) => f.path === "/llms-full.txt")?.hits ?? 0);

  return {
    days: query.days,
    sample: true,
    robotsPolicy: robotsText ? detectAiRobotsPolicy(robotsText) : "welcome_all",
    filters: {
      intent: query.intent ?? null,
      provider: query.provider ?? null,
      bot: query.bot ?? null,
      path: query.path ?? null,
    },
    totals: {
      hits: totalHits,
      userFetchHits,
      searchHits,
      trainingHits,
      uniquePages: pages.length,
      uniqueBots: bots.length,
      llmsTxtHits,
      errorHits,
      errorRate: totalHits > 0 ? errorHits / totalHits : 0,
      humanReferrals,
      humanSignups,
    },
    daily,
    bots,
    providers,
    pages,
    machineFiles,
    recent,
  };
}

export { aiCrawlers };
