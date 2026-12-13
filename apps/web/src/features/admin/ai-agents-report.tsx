/*
 * Admin → Analytics → AI agents (PRD 186): server-side AI crawler and live
 * assistant fetch visibility, paired with human referrals from AI assistants,
 * machine-readable file health (/llms.txt, /llms-full.txt, /sitemap.xml,
 * /robots.txt), and live robots.txt allowance posture.
 */
import {
  type AiAgentBotRow,
  type AiAgentPageRow,
  type AiAgentProviderRow,
  type AiAgentRecentVisit,
  type AiAgentsQuery,
  type AiAgentsReport,
  type AiCrawlerIntent,
  type AiCrawlerProvider,
  type AiRobotsPolicy,
  type AnalyticsWindow,
  aiCrawlerIntentMeta,
  aiCrawlerIntents,
  aiProviderLabels,
  sampleDataCopy,
} from "@repo/contracts";
import {
  Badge,
  Button,
  createDataTableColumnHelper,
  DataTable,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Sparkline,
  TrendChart,
} from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  Bot,
  Check,
  Copy,
  Download,
  ExternalLink,
  FileCode2,
  ShieldCheck,
  X,
} from "lucide-react";
import { type ReactNode, useMemo, useState } from "react";
import { Loading, QueryError } from "../../components/query-state";
import { SampleDataBadge } from "../../components/sample-data";
import { aiAgentsExportUrl, aiAgentsOptions } from "../analytics/queries";
import { count, percent, shortDay } from "../experiments/queries";
import { Tile } from "./list";

const intentBadgeVariant: Record<
  AiCrawlerIntent,
  "tint" | "success" | "neutral"
> = {
  user_fetch: "tint",
  search: "success",
  training: "neutral",
};

const policyMeta: Record<
  AiRobotsPolicy,
  { label: string; variant: "success" | "tint" | "warning" | "neutral" }
> = {
  welcome_all: { label: "Welcoming all AI", variant: "success" },
  search_only: { label: "AI search only", variant: "tint" },
  block_all: { label: "Blocking all AI", variant: "warning" },
  custom: { label: "Custom robots.txt", variant: "neutral" },
};

const resourceLabels: Record<string, string> = {
  page: "Page",
  llms_txt: "llms.txt",
  sitemap: "Sitemap",
  robots: "robots.txt",
  feed: "Feed",
  other: "Other",
};

function formatRelative(iso: string | null): string {
  if (!iso) return "Never";
  const diffMs = Date.now() - Date.parse(iso);
  if (Number.isNaN(diffMs)) return "—";
  const mins = Math.floor(diffMs / 60_000);
  if (mins < 1) return "Just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 30) return `${days}d ago`;
  return new Date(iso).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
  });
}

function Section({
  title,
  hint,
  action,
  children,
}: {
  title: string;
  hint?: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section aria-label={title} className="border-border border-t">
      <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-2.5">
        <div className="flex flex-wrap items-baseline gap-2.5">
          <h2 className="font-[550] text-foreground">{title}</h2>
          {hint && <span className="text-(--fr-text-muted)">{hint}</span>}
        </div>
        {action}
      </div>
      <div className="px-5 pb-5">{children}</div>
    </section>
  );
}

const botCol = createDataTableColumnHelper<AiAgentBotRow>();
const pageCol = createDataTableColumnHelper<AiAgentPageRow>();
const providerCol = createDataTableColumnHelper<AiAgentProviderRow>();
const recentCol = createDataTableColumnHelper<AiAgentRecentVisit>();

function Metrics({ data }: { data: AiAgentsReport }) {
  const labels = data.daily.map((day) => shortDay(day.day));
  const { totals } = data;
  const liveShare = totals.hits > 0 ? totals.userFetchHits / totals.hits : 0;
  return (
    <div className="grid grid-cols-4 gap-2.5 max-xl:grid-cols-2 max-sm:grid-cols-1">
      <Tile
        label="AI visits"
        value={count(totals.hits)}
        hint={
          totals.uniqueBots
            ? `${count(totals.uniqueBots)} bots · ${count(totals.searchHits)} search · ${count(totals.trainingHits)} training`
            : "No AI crawler visits recorded yet"
        }
      >
        <Sparkline
          label="AI visits each day"
          values={data.daily.map((d) => d.total)}
          labels={labels}
        />
      </Tile>
      <Tile
        label="Live user fetches"
        value={count(totals.userFetchHits)}
        hint={
          totals.hits
            ? `${percent(liveShare)} of AI visits — real-time assistant lookups`
            : "ChatGPT-User, Claude-User, Perplexity-User"
        }
      >
        <Sparkline
          label="Live user fetches each day"
          values={data.daily.map((d) => d.userFetch)}
          labels={labels}
        />
      </Tile>
      <Tile
        label="Pages read"
        value={count(totals.uniquePages)}
        hint={
          totals.errorHits > 0
            ? `${count(totals.llmsTxtHits)} llms.txt hits · ${count(totals.errorHits)} error hits (${percent(totals.errorRate)})`
            : `${count(totals.llmsTxtHits)} hits on /llms.txt & /llms-full.txt`
        }
      />
      <Tile
        label="AI → Human referrals"
        value={count(totals.humanReferrals)}
        hint={
          totals.humanSignups > 0
            ? `${count(totals.humanSignups)} sign-ups from ChatGPT, Perplexity, Claude & Gemini`
            : "Human visits clicking through from AI answers"
        }
      />
    </div>
  );
}

function IntentChart({ data }: { data: AiAgentsReport }) {
  const series = [
    {
      id: "userFetch",
      name: "Live user fetch",
      index: 0,
      points: data.daily.map((d) => ({ x: shortDay(d.day), y: d.userFetch })),
    },
    {
      id: "search",
      name: "AI search",
      index: 1,
      points: data.daily.map((d) => ({ x: shortDay(d.day), y: d.search })),
    },
    {
      id: "training",
      name: "Training",
      index: 2,
      points: data.daily.map((d) => ({ x: shortDay(d.day), y: d.training })),
    },
  ];
  return (
    <TrendChart
      label="AI crawler visits by intent over time"
      series={series}
      format={(v) => count(v)}
      height={210}
    />
  );
}

function EmptyTestCard() {
  const [copied, setCopied] = useState(false);
  const origin =
    typeof window !== "undefined"
      ? window.location.origin
      : "https://starter.withseismic.com";
  const cmd = `curl -sS -A "ChatGPT-User/1.0" "${origin}/llms.txt" > /dev/null`;
  const copy = () => {
    void navigator.clipboard?.writeText(cmd);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };
  return (
    <div className="rounded-xl border border-(--fr-card-border) bg-card p-5">
      <div className="flex items-start gap-3">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-tint-dimmed text-tint">
          <Bot className="size-4" />
        </span>
        <div className="grid min-w-0 gap-2">
          <h3 className="font-[550] text-foreground">
            Listening for AI assistants and crawlers
          </h3>
          <p className="text-(--fr-text-muted)">
            Every visit from ChatGPT, Claude, Perplexity, Gemini, Meta AI, and
            20+ other AI user agents across your public pages,{" "}
            <code className="font-mono text-foreground">/llms.txt</code>, and{" "}
            <code className="font-mono text-foreground">/sitemap.xml</code> is
            captured server-side automatically — completely separate from human
            traffic.
          </p>
          <div className="mt-1 flex flex-wrap items-center gap-2 rounded-lg border border-border bg-muted/40 px-3 py-2 font-mono text-[12px]">
            <span className="min-w-0 flex-1 overflow-x-auto text-foreground">
              {cmd}
            </span>
            <Button type="button" size="sm" variant="ghost" onClick={copy}>
              {copied ? (
                <>
                  <Check className="mr-1 size-3.5" />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="mr-1 size-3.5" />
                  Copy test
                </>
              )}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

export function AiAgentsView({
  days,
  intent,
  provider,
  bot,
  path,
  onChange,
}: {
  days: AnalyticsWindow;
  intent?: AiCrawlerIntent;
  provider?: AiCrawlerProvider;
  bot?: string;
  path?: string;
  onChange: (patch: {
    aiIntent?: AiCrawlerIntent;
    aiProvider?: AiCrawlerProvider;
    aiBot?: string;
    aiPath?: string;
  }) => void;
}) {
  const query: AiAgentsQuery = { days, intent, provider, bot, path };
  const report = useQuery(aiAgentsOptions(query));

  const botColumns = useMemo(
    () => [
      botCol.accessor("botName", {
        header: "Bot",
        cell: ({ row }) => (
          <div className="grid min-w-0">
            <span className="truncate font-[550] text-foreground">
              {row.original.botName}
            </span>
            <span className="truncate text-(--fr-text-muted) text-[11px]">
              {row.original.providerLabel}
            </span>
          </div>
        ),
      }),
      botCol.accessor("intent", {
        header: "Intent",
        cell: (info) => {
          const val = info.getValue();
          return (
            <Badge variant={intentBadgeVariant[val]}>
              {aiCrawlerIntentMeta[val].label}
            </Badge>
          );
        },
      }),
      botCol.accessor("hits", {
        header: "Visits",
        cell: (info) => (
          <span className="block text-right tabular-nums">
            {count(info.getValue())}
          </span>
        ),
      }),
      botCol.accessor("uniquePages", {
        header: "Pages",
        cell: (info) => (
          <span className="block text-right tabular-nums">
            {count(info.getValue())}
          </span>
        ),
      }),
      botCol.accessor("errorHits", {
        header: "Errors",
        cell: (info) => {
          const v = info.getValue();
          return (
            <span
              className={`block text-right tabular-nums ${v > 0 ? "font-[550] text-destructive" : "text-(--fr-text-muted)"}`}
            >
              {count(v)}
            </span>
          );
        },
      }),
      botCol.accessor("robotsStatus", {
        header: "robots.txt",
        cell: (info) => {
          const status = info.getValue();
          return (
            <Badge variant={status === "allowed" ? "success" : "warning"}>
              {status === "allowed" ? "Allowed" : "Blocked"}
            </Badge>
          );
        },
      }),
      botCol.accessor("lastSeenAt", {
        header: "Last seen",
        cell: (info) => (
          <span className="block text-right text-(--fr-text-muted) tabular-nums">
            {formatRelative(info.getValue())}
          </span>
        ),
      }),
    ],
    [],
  );

  const pageColumns = useMemo(
    () => [
      pageCol.accessor("path", {
        header: "Page",
        cell: ({ row }) => (
          <div className="flex min-w-0 items-center gap-2">
            <span className="truncate font-mono text-[12px] text-foreground">
              {row.original.path}
            </span>
            {row.original.resourceKind !== "page" && (
              <Badge variant="outline">
                {resourceLabels[row.original.resourceKind] ??
                  row.original.resourceKind}
              </Badge>
            )}
          </div>
        ),
      }),
      pageCol.accessor("hits", {
        header: "AI visits",
        cell: (info) => (
          <span className="block text-right font-[550] tabular-nums">
            {count(info.getValue())}
          </span>
        ),
      }),
      pageCol.accessor("userFetchHits", {
        header: "Live fetch",
        cell: (info) => (
          <span className="block text-right tabular-nums">
            {count(info.getValue())}
          </span>
        ),
      }),
      pageCol.accessor("searchHits", {
        header: "Search",
        cell: (info) => (
          <span className="block text-right tabular-nums">
            {count(info.getValue())}
          </span>
        ),
      }),
      pageCol.accessor("trainingHits", {
        header: "Training",
        cell: (info) => (
          <span className="block text-right tabular-nums">
            {count(info.getValue())}
          </span>
        ),
      }),
      pageCol.accessor("uniqueBots", {
        header: "Bots",
        cell: (info) => (
          <span className="block text-right tabular-nums">
            {count(info.getValue())}
          </span>
        ),
      }),
      pageCol.accessor("humanReferrals", {
        header: "Human refs",
        cell: (info) => (
          <span className="block text-right tabular-nums">
            {count(info.getValue())}
          </span>
        ),
      }),
      pageCol.accessor("lastStatus", {
        header: "Status",
        cell: (info) => {
          const code = info.getValue();
          return (
            <Badge
              variant={
                code >= 500
                  ? "destructive"
                  : code >= 400
                    ? "warning"
                    : "success"
              }
            >
              {code}
            </Badge>
          );
        },
      }),
    ],
    [],
  );

  const providerColumns = useMemo(
    () => [
      providerCol.accessor("label", {
        header: "Assistant / Provider",
        cell: (info) => (
          <span className="font-[550] text-foreground">{info.getValue()}</span>
        ),
      }),
      providerCol.accessor("hits", {
        header: "Crawler visits",
        cell: (info) => (
          <span className="block text-right tabular-nums">
            {count(info.getValue())}
          </span>
        ),
      }),
      providerCol.accessor("userFetchHits", {
        header: "Live fetches",
        cell: (info) => (
          <span className="block text-right tabular-nums">
            {count(info.getValue())}
          </span>
        ),
      }),
      providerCol.accessor("humanReferrals", {
        header: "Human visits sent",
        cell: (info) => (
          <span className="block text-right font-[550] text-foreground tabular-nums">
            {count(info.getValue())}
          </span>
        ),
      }),
      providerCol.accessor("humanSignups", {
        header: "Sign-ups",
        cell: (info) => (
          <span className="block text-right tabular-nums">
            {count(info.getValue())}
          </span>
        ),
      }),
    ],
    [],
  );

  const recentColumns = useMemo(
    () => [
      recentCol.accessor("botName", {
        header: "Bot",
        cell: ({ row }) => (
          <span className="font-[550] text-foreground">
            {row.original.botName}
          </span>
        ),
      }),
      recentCol.accessor("intent", {
        header: "Intent",
        cell: (info) => {
          const val = info.getValue();
          return (
            <Badge variant={intentBadgeVariant[val]}>
              {aiCrawlerIntentMeta[val].label}
            </Badge>
          );
        },
      }),
      recentCol.accessor("path", {
        header: "Path",
        cell: (info) => (
          <span className="font-mono text-[12px] text-foreground">
            {info.getValue()}
          </span>
        ),
      }),
      recentCol.accessor("statusCode", {
        header: "Status",
        cell: (info) => {
          const code = info.getValue();
          return (
            <Badge
              variant={
                code >= 500
                  ? "destructive"
                  : code >= 400
                    ? "warning"
                    : "success"
              }
            >
              {code}
            </Badge>
          );
        },
      }),
      recentCol.accessor("occurredAt", {
        header: "Time",
        cell: (info) => (
          <span className="block text-right text-(--fr-text-muted) tabular-nums">
            {formatRelative(info.getValue())}
          </span>
        ),
      }),
    ],
    [],
  );

  if (report.isError) {
    return (
      <div className="p-5">
        <QueryError error={report.error} retry={() => report.refetch()} />
      </div>
    );
  }
  if (!report.data) {
    return (
      <div className="p-5">
        <Loading />
      </div>
    );
  }

  const data = report.data;
  const hasFilters = Boolean(intent || provider || bot || path);
  const policy = policyMeta[data.robotsPolicy];

  return (
    <>
      <div className="grid gap-5 p-5">
        {data.sample && (
          <p className="text-(--fr-text-muted)">
            <SampleDataBadge className="mr-2" />
            {sampleDataCopy.analytics}
          </p>
        )}

        {/* Filter toolbar & live robots.txt policy pill */}
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <Select
              value={intent ?? "all"}
              onValueChange={(value) =>
                onChange({
                  aiIntent:
                    value === "all" ? undefined : (value as AiCrawlerIntent),
                })
              }
            >
              <SelectTrigger
                aria-label="Filter by intent"
                className="w-[168px]"
              >
                <SelectValue placeholder="All intents" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All intents</SelectItem>
                {aiCrawlerIntents.map((key) => (
                  <SelectItem key={key} value={key}>
                    {aiCrawlerIntentMeta[key].label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Select
              value={provider ?? "all"}
              onValueChange={(value) =>
                onChange({
                  aiProvider:
                    value === "all" ? undefined : (value as AiCrawlerProvider),
                })
              }
            >
              <SelectTrigger
                aria-label="Filter by provider"
                className="w-[185px]"
              >
                <SelectValue placeholder="All providers" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All providers</SelectItem>
                {(
                  Object.entries(aiProviderLabels) as [
                    AiCrawlerProvider,
                    string,
                  ][]
                ).map(([key, label]) => (
                  <SelectItem key={key} value={key}>
                    {label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            {bot && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => onChange({ aiBot: undefined })}
              >
                Bot: {bot}
                <X className="ml-1 size-3" />
              </Button>
            )}
            {path && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => onChange({ aiPath: undefined })}
              >
                Path: {path}
                <X className="ml-1 size-3" />
              </Button>
            )}
            {hasFilters && (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() =>
                  onChange({
                    aiIntent: undefined,
                    aiProvider: undefined,
                    aiBot: undefined,
                    aiPath: undefined,
                  })
                }
              >
                Clear filters
              </Button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Link
              to="/admin/site"
              className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-2.5 py-1.5 text-[12px] text-foreground transition-colors hover:bg-muted/50"
            >
              <ShieldCheck className="size-3.5 text-(--fr-text-muted)" />
              <span className="text-(--fr-text-muted)">Policy:</span>
              <Badge variant={policy.variant}>{policy.label}</Badge>
            </Link>
            <Button asChild size="sm" variant="outline">
              <a href={aiAgentsExportUrl(query)} download>
                <Download className="mr-1.5 size-3.5" />
                Export CSV
              </a>
            </Button>
          </div>
        </div>

        <Metrics data={data} />

        {data.totals.hits === 0 && !hasFilters ? (
          <EmptyTestCard />
        ) : (
          <IntentChart data={data} />
        )}

        {/* Machine-readable files strip */}
        <div className="grid grid-cols-4 gap-2.5 max-lg:grid-cols-2 max-sm:grid-cols-1">
          {data.machineFiles.map((file) => (
            <div
              key={file.path}
              className="flex items-center justify-between gap-2 rounded-xl border border-(--fr-card-border) bg-card px-3.5 py-2.5"
            >
              <div className="grid min-w-0">
                <a
                  href={file.path}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 font-mono font-[550] text-[12px] text-foreground hover:underline"
                >
                  <FileCode2 className="size-3.5 shrink-0 text-(--fr-text-muted)" />
                  <span className="truncate">{file.path}</span>
                  <ExternalLink className="size-3 shrink-0 text-(--fr-text-muted)" />
                </a>
                <span className="text-(--fr-text-muted) text-[11px]">
                  {file.hits > 0
                    ? `${count(file.uniqueBots)} bots · ${formatRelative(file.lastSeenAt)}`
                    : "Not fetched in window"}
                </span>
              </div>
              <span className="font-[600] text-[16px] text-foreground tabular-nums">
                {count(file.hits)}
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* Top pages & bots side-by-side / stacked */}
      <Section
        title="Pages read by AI agents"
        hint="Click any row to filter recent visits to that page"
      >
        <DataTable
          data={data.pages}
          columns={pageColumns}
          getRowId={(row) => row.path}
          dense
          searchPlaceholder="Filter pages..."
          pageSize={10}
          hideFooterWhenSinglePage
          ariaLabel="Pages read by AI agents"
          emptyState="No AI visits matched the current filters."
          onRowClick={(row) =>
            onChange({
              aiPath: path === row.path ? undefined : row.path,
            })
          }
        />
      </Section>

      <div className="grid grid-cols-[1.35fr_1fr] max-xl:grid-cols-1">
        <Section
          title="AI bots & crawlers"
          hint="Click a bot to narrow pages and recent hits"
        >
          <DataTable
            data={data.bots}
            columns={botColumns}
            getRowId={(row) => row.botId}
            dense
            searchPlaceholder="Filter bots..."
            pageSize={10}
            hideFooterWhenSinglePage
            ariaLabel="AI bots and crawlers"
            emptyState="No AI bots recorded in this window."
            onRowClick={(row) =>
              onChange({
                aiBot: bot === row.botId ? undefined : row.botId,
              })
            }
          />
        </Section>

        <Section
          title="AI-to-human referral loop"
          hint="Crawler reads vs. real humans sent back"
        >
          <DataTable
            data={data.providers}
            columns={providerColumns}
            getRowId={(row) => row.provider}
            dense
            pageSize={10}
            hideFooterWhenSinglePage
            ariaLabel="AI providers and human referrals"
            emptyState="No AI provider activity in this window."
          />
        </Section>
      </div>

      <Section
        title="Recent AI agent visits"
        hint="Latest 50 verified server-side hits"
      >
        <DataTable
          data={data.recent}
          columns={recentColumns}
          getRowId={(row) => row.id}
          dense
          pageSize={10}
          hideFooterWhenSinglePage
          ariaLabel="Recent AI agent visits"
          emptyState="No recent AI visits recorded yet."
        />
      </Section>
    </>
  );
}
