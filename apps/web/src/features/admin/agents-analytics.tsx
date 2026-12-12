/*
 * Admin → Agents → Analytics (PRD 113): what agents do with this app's MCP
 * server. Overview (calls, error rate, p95, sessions and callers against the
 * range before), Tools (a table and a drawer per tool),
 * Clients (harness and version), Sessions (a timeline per agent session),
 * and part B's Intents and Missing (agents-intents.tsx), over 24 hours to 90
 * days. The view, range, filter, sort and open drawer
 * are in the URL. The server checks the admin and works out every number;
 * get_mcp_usage gives agents the same ones.
 */
import {
  isReadOnly,
  type McpAnalyticsSettings,
  type McpCall,
  type McpClientUsage,
  type McpRange,
  type McpSession,
  type McpSessionList,
  type McpToolUsage,
  type McpTotals,
  type McpUsage,
  type McpUsageQuery,
  mcpAnalyticsLimits,
  mcpAnalyticsSettingsSchema,
  mcpErrorTypeLabels,
  mcpOtherName,
  mcpRangeInfo,
  mcpRanges,
} from "@repo/contracts";
import {
  Badge,
  Button,
  ChartLegend,
  createDataTableColumnHelper,
  DataTable,
  Feedback,
  Segmented,
  SegmentedItem,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Sparkline,
  Switch,
  TrendChart,
} from "@repo/ui";
import {
  type UseQueryResult,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { X } from "lucide-react";
import { type ReactNode, useMemo } from "react";
import { Loading, QueryError } from "../../components/query-state";
import { post } from "../../lib/api";
import {
  adminAgentToolsOptions,
  mcpAnalyticsSettingsOptions,
  mcpSessionOptions,
  mcpSessionsOptions,
  mcpToolOptions,
  mcpUsageOptions,
} from "../agent-tools/queries";
import { sessionOptions } from "../auth/queries";
import {
  count,
  percent,
  shortDay,
  signedPercent,
} from "../experiments/queries";
import { Intents, Missing, type Navigate } from "./agents-intents";
import { SampleActivityNotice } from "./agents-samples";
import { AgentsTabs, Connection, when } from "./agents-shared";
import { Fact, Inspector, ListToolbar, Tile } from "./list";
import {
  type AgentAnalyticsSearch,
  agentAnalyticsViews,
  type McpToolSort,
} from "./search";

const viewLabels: Record<
  "overview" | (typeof agentAnalyticsViews)[number],
  string
> = {
  overview: "Overview",
  tools: "Tools",
  clients: "Clients",
  sessions: "Sessions",
  intents: "Intents",
  missing: "Missing",
};

/** 840 ms, 1.24 s, 12.5 s; a dash for nothing. */
function duration(value: number | null) {
  if (value === null) return "—";
  if (value < 1000) return `${count(value)} ms`;
  return `${(value / 1000).toFixed(value < 10_000 ? 2 : 1)} s`;
}
const rate = (entry: { calls: number; errorRate: number }) =>
  entry.calls ? percent(entry.errorRate) : "—";
/** An average a day: 2.4. */
const average = (value: number) =>
  value.toLocaleString("en-GB", { maximumFractionDigits: 1 });
const dayMs = 86_400_000;
const hourFormat = new Intl.DateTimeFormat("en-GB", {
  hour: "2-digit",
  minute: "2-digit",
});
/** A bucket's label: its hour, or its (UTC) day. */
const bucketLabel = (at: string, bucket: McpUsage["bucket"]) =>
  bucket === "hour"
    ? hourFormat.format(new Date(at))
    : shortDay(at.slice(0, 10));

/** How a figure moved: "+12.5% on the 7 days before". */
function change(
  current: number | null,
  previous: number | null,
  before: string,
  points = false,
) {
  if (current === null || previous === null) return `None in ${before}`;
  if (previous === 0 && !points)
    return current === 0 ? `None in ${before} either` : `None in ${before}`;
  const moved = points ? current - previous : (current - previous) / previous;
  // Under a tenth of a point (or percent) reads as no change.
  if (Math.abs(moved) < 0.0005) return `Same as ${before}`;
  if (points)
    return `${moved > 0 ? "+" : "−"}${(Math.abs(moved) * 100).toFixed(1)} pts on ${before}`;
  return `${signedPercent(moved)} on ${before}`;
}

function ErrorTypeBadge({ type }: { type: McpCall["errorType"] }) {
  if (!type) return <Badge variant="tint">OK</Badge>;
  return (
    <Badge variant={type === "timeout" ? "warning" : "destructive"}>
      {mcpErrorTypeLabels[type]}
    </Badge>
  );
}

// ----------------------------------------------------------------- Overview

/**
 * What the range is compared with, and the note that says how. Up to 7
 * days, the range before it, from each call, cut at the same time of day
 * (the hour or day under way meets the same part of one); past that, the
 * whole days the server compared (today isn't over) against as many days
 * before, from daily totals.
 */
function comparedWith({ range, bucket, comparison }: McpUsage) {
  if (comparison.current.counted !== "daily")
    return {
      before: `the ${mcpRangeInfo[range].label} before`,
      note:
        bucket === "hour"
          ? "Changes compare with the same hours the day before."
          : "Changes compare with the same days and hours a week before, so today so far meets the same part of that day.",
    };
  const days = Math.round(
    (Date.parse(comparison.to) - Date.parse(comparison.from)) / dayMs,
  );
  return {
    before: `the ${days} days before`,
    note: `Changes compare the ${days} whole days before today with the ${days} days before those, from daily totals: callers as the average a day, sessions counted by day.`,
  };
}

function Totals({ usage }: { usage: McpUsage }) {
  const { totals, range } = usage;
  const { current, previous } = usage.comparison;
  const { before, note } = comparedWith(usage);
  const daily = totals.counted === "daily";
  const labels = usage.series.map((point) =>
    bucketLabel(point.at, usage.bucket),
  );
  const errorRate = (value: McpTotals) =>
    value.calls ? value.errorRate : null;
  return (
    <div className="grid gap-2">
      <div className="grid grid-cols-5 gap-2.5 max-xl:grid-cols-3 max-sm:grid-cols-2">
        <Tile
          label="Calls"
          value={count(totals.calls)}
          hint={change(current.calls, previous.calls, before)}
        >
          <Sparkline
            label={`Tool calls, ${mcpRangeInfo[range].label}`}
            values={usage.series.map((point) => point.calls)}
            labels={labels}
            partial
          />
        </Tile>
        <Tile
          label="Error rate"
          value={rate(totals)}
          hint={change(errorRate(current), errorRate(previous), before, true)}
        >
          <Sparkline
            label={`Failed calls, ${mcpRangeInfo[range].label}`}
            values={usage.series.map((point) => point.errors)}
            labels={labels}
            neutral
            partial
          />
        </Tile>
        <Tile
          label="p95 latency"
          value={duration(totals.p95Ms)}
          hint={change(current.p95Ms, previous.p95Ms, before)}
        />
        <Tile
          label={daily ? "Agent sessions (counted by day)" : "Agent sessions"}
          value={count(totals.sessions)}
          hint={change(current.sessions, previous.sessions, before)}
        />
        <Tile
          label={daily ? "Callers a day (average)" : "Callers"}
          value={daily ? average(totals.callers) : count(totals.callers)}
          hint={change(current.callers, previous.callers, before)}
        />
      </div>
      <p className="text-(--fr-text-muted) leading-[1.6]">{note}</p>
    </div>
  );
}

function Trend({ usage }: { usage: McpUsage }) {
  const points = (pick: (point: McpUsage["series"][number]) => number) =>
    usage.series.map((point) => ({
      x: bucketLabel(point.at, usage.bucket),
      y: pick(point),
    }));
  const series = [
    {
      id: "calls",
      name: "Calls",
      index: 0,
      points: points((point) => point.calls),
    },
    {
      id: "errors",
      name: "Errors",
      index: 1,
      points: points((point) => point.errors),
    },
  ];
  return (
    <div className="grid gap-2.5">
      <ChartLegend items={series} />
      <TrendChart
        label={`Tool calls and errors each ${usage.bucket}, ${mcpRangeInfo[usage.range].label}`}
        series={series}
        format={count}
        height={200}
        partial
      />
    </div>
  );
}

function Overview({
  usage,
  navigate,
}: {
  usage: McpUsage;
  navigate: Navigate;
}) {
  return (
    <div className="grid gap-6 p-5">
      <Totals usage={usage} />
      <Trend usage={usage} />
      <div className="grid grid-cols-2 gap-6 max-lg:grid-cols-1">
        <section
          aria-label="Busiest tools"
          className="grid content-start gap-2"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-[550] text-foreground">Busiest tools</h2>
            <Button
              variant="ghost"
              onClick={() =>
                navigate((prev) => ({
                  ...prev,
                  view: "tools",
                  tool: undefined,
                }))
              }
            >
              All {count(usage.tools.length)}
            </Button>
          </div>
          <ToolsTable
            tools={usage.tools.slice(0, 5)}
            compact
            onSelect={(tool) =>
              navigate((prev) => ({ ...prev, view: "tools", tool }))
            }
          />
        </section>
        <section aria-label="Top clients" className="grid content-start gap-2">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-[550] text-foreground">Clients</h2>
            <Button
              variant="ghost"
              onClick={() =>
                navigate((prev) => ({
                  ...prev,
                  view: "clients",
                  tool: undefined,
                }))
              }
            >
              All {count(usage.clients.length)}
            </Button>
          </div>
          <ClientsTable
            from={usage.from}
            clients={usage.clients.slice(0, 5)}
            compact
            onSelect={(harness) => navigate((prev) => ({ ...prev, harness }))}
          />
        </section>
      </div>
      {usage.totals.counted === "daily" && (
        <p className="text-(--fr-text-muted) leading-[1.6]">
          Older than {mcpAnalyticsLimits.rawDays} days, calls are kept as daily
          totals, which don't say who called: over 90 days callers are the
          average a day, sessions are counted by day, and percentiles are within
          about a tenth. A tool's drawer and sessions reach back{" "}
          {mcpAnalyticsLimits.rawDays} days.
        </p>
      )}
    </div>
  );
}

// -------------------------------------------------------------------- Tools

const otherBadge = (
  <Badge variant="outline" title="Names past the busiest 100, added up">
    Added up
  </Badge>
);

const toolCol = createDataTableColumnHelper<McpToolUsage>();
const clientCol = createDataTableColumnHelper<McpClientUsage>();
const sessionCol = createDataTableColumnHelper<McpSession>();

/** Sync row accessibility state (`aria-selected` for Inspector focus return,
 *  and non-focusable `(other)` summary rows) onto the rendered `<tr>`. */
function syncRowAttrs(
  node: HTMLElement | null,
  { selected = false, other = false }: { selected?: boolean; other?: boolean },
) {
  const tr = node?.closest("tr");
  if (!tr) return;
  if (other) {
    tr.removeAttribute("tabindex");
    tr.classList.remove("cursor-pointer");
  }
  if (selected) tr.setAttribute("aria-selected", "true");
  else tr.removeAttribute("aria-selected");
}

const sorts: Record<
  McpToolSort | "calls",
  { label: string; order: (a: McpToolUsage, b: McpToolUsage) => number }
> = {
  calls: { label: "Calls", order: (a, b) => b.calls - a.calls },
  errors: {
    label: "Error rate",
    order: (a, b) => b.errorRate - a.errorRate || b.errors - a.errors,
  },
  p95: { label: "p95", order: (a, b) => (b.p95Ms ?? -1) - (a.p95Ms ?? -1) },
  name: { label: "Name", order: (a, b) => a.tool.localeCompare(b.tool) },
};

function ToolsTable({
  tools,
  selected,
  compact,
  onSelect,
}: {
  tools: McpToolUsage[];
  selected?: string;
  compact?: boolean;
  onSelect: (tool: string) => void;
}) {
  const columns = useMemo(() => {
    const base = [
      toolCol.accessor("tool", {
        header: "Tool",
        cell: ({ row }) => {
          const tool = row.original;
          const isOther = tool.tool === mcpOtherName;
          return (
            <span
              ref={(node) =>
                syncRowAttrs(node, {
                  selected: selected === tool.tool,
                  other: isOther,
                })
              }
              className="flex min-w-0 items-center gap-1.5"
            >
              <code className="truncate font-mono text-[11px] text-foreground">
                {tool.tool}
              </code>
              {isOther
                ? otherBadge
                : !tool.known && <Badge variant="outline">Not a tool</Badge>}
            </span>
          );
        },
      }),
      toolCol.accessor("calls", {
        header: "Calls",
        cell: (info) => (
          <span className="block text-right tabular-nums">
            {count(info.getValue())}
          </span>
        ),
      }),
      toolCol.accessor("errorRate", {
        header: "Error rate",
        cell: ({ row }) => (
          <span className="block text-right tabular-nums">
            {row.original.errors ? rate(row.original) : "—"}
          </span>
        ),
      }),
    ];
    const p95 = toolCol.accessor((row) => row.p95Ms ?? -1, {
      id: "p95Ms",
      header: "p95",
      cell: ({ row }) => (
        <span className="block text-right tabular-nums">
          {duration(row.original.p95Ms)}
        </span>
      ),
    });
    if (compact) return [...base, p95];
    return [
      ...base,
      toolCol.accessor((row) => row.p50Ms ?? -1, {
        id: "p50Ms",
        header: "p50",
        cell: ({ row }) => (
          <span className="block text-right tabular-nums">
            {duration(row.original.p50Ms)}
          </span>
        ),
      }),
      p95,
      toolCol.accessor((row) => row.topHarness ?? "", {
        id: "topHarness",
        header: "Top harness",
        cell: ({ row }) => row.original.topHarness ?? "—",
      }),
      toolCol.accessor((row) => row.lastError?.at ?? "", {
        id: "lastError",
        header: "Last error",
        cell: ({ row }) => {
          const lastError = row.original.lastError;
          return lastError ? (
            <span title={lastError.message ?? undefined}>
              {mcpErrorTypeLabels[lastError.type]} ·{" "}
              <span className="text-(--fr-text-muted)">
                {when(lastError.at)}
              </span>
            </span>
          ) : (
            <span className="text-(--fr-text-muted)">None</span>
          );
        },
      }),
      toolCol.display({
        id: "trend",
        header: "Trend",
        enableSorting: false,
        cell: ({ row }) => (
          <div className="w-20">
            <Sparkline
              label={`${row.original.tool}'s calls over the range`}
              values={row.original.series}
              height={20}
              partial
            />
          </div>
        ),
      }),
    ];
  }, [compact, selected]);

  return (
    <DataTable
      data={tools}
      columns={columns}
      getRowId={(row) => row.tool}
      dense
      pageSize={10}
      hideFooterWhenSinglePage
      ariaLabel="Tools"
      searchPlaceholder={compact ? undefined : "Search tools…"}
      searchLabel="Search tools"
      globalFilterFn={(row, query) =>
        row.tool.toLowerCase().includes(query) ||
        (row.topHarness ?? "").toLowerCase().includes(query)
      }
      onRowClick={(row) => {
        if (row.tool !== mcpOtherName) onSelect(row.tool);
      }}
      isRowSelected={(row) => selected === row.tool}
      emptyState="No calls in this range."
    />
  );
}

function Tools({
  usage,
  search,
  navigate,
}: {
  usage: McpUsage;
  search: AgentAnalyticsSearch;
  navigate: Navigate;
}) {
  const sort = search.sort ?? "calls";
  const tools = useMemo(
    () =>
      [...usage.tools].sort(
        (a, b) => sorts[sort].order(a, b) || a.tool.localeCompare(b.tool),
      ),
    [usage.tools, sort],
  );
  return (
    <section aria-label="Tools">
      <div className="flex flex-wrap items-center gap-2.5 px-5 py-2.5">
        <span className="text-(--fr-text-muted)">Sort by</span>
        <Segmented
          type="single"
          aria-label="Sort tools by"
          value={sort}
          className="w-auto"
          onValueChange={(value) =>
            value &&
            navigate((prev) => ({
              ...prev,
              sort: value === "calls" ? undefined : (value as McpToolSort),
            }))
          }
        >
          {(Object.keys(sorts) as (keyof typeof sorts)[]).map((key) => (
            <SegmentedItem
              key={key}
              value={key}
              className="whitespace-nowrap px-2.5"
            >
              {sorts[key].label}
            </SegmentedItem>
          ))}
        </Segmented>
      </div>
      <div className="px-5 pb-5">
        <ToolsTable
          tools={tools}
          selected={search.tool}
          onSelect={(tool) => navigate((prev) => ({ ...prev, tool }))}
        />
      </div>
    </section>
  );
}

function List({
  label,
  items,
  empty,
  wrap,
}: {
  label: string;
  items: { key: string; label: ReactNode; value: ReactNode }[];
  empty: string;
  // Long labels wrap instead of being cut.
  wrap?: boolean;
}) {
  return (
    <section aria-label={label} className="grid gap-1 px-2.5 pb-3">
      <h3 className="px-2.5 pt-2 text-label">{label}</h3>
      {items.length === 0 ? (
        <p className="px-2.5 text-(--fr-text-muted)">{empty}</p>
      ) : (
        <ul className="grid">
          {items.map((item) => (
            <li
              key={item.key}
              className={`flex min-h-8 justify-between gap-2.5 px-2.5 ${wrap ? "items-start py-1.5" : "items-center"}`}
            >
              <span
                className={`min-w-0 text-foreground ${wrap ? "leading-[1.5] break-words" : "truncate"}`}
              >
                {item.label}
              </span>
              <span className="shrink-0 text-(--fr-text-muted) tabular-nums">
                {item.value}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Captured({ call }: { call: McpCall }) {
  return (
    <div className="grid gap-1 rounded-(--fr-radius) bg-(--fr-input) p-2.5">
      <span className="text-(--fr-text-muted)">
        {when(call.at)} · {call.harness ?? "Unknown"}
      </span>
      <pre className="overflow-x-auto font-mono text-[11px] text-foreground whitespace-pre-wrap break-all">
        {call.arguments}
      </pre>
      {call.response && (
        <pre className="overflow-x-auto font-mono text-[11px] text-muted-foreground whitespace-pre-wrap break-all">
          {call.response}
        </pre>
      )}
    </div>
  );
}

function ToolDrawer({
  name,
  query,
  navigate,
}: {
  name: string;
  query: McpUsageQuery;
  navigate: Navigate;
}) {
  const detail = useQuery(mcpToolOptions(name, query));
  const data = detail.data;
  return (
    <Inspector
      title={<code className="font-mono">{name}</code>}
      onClose={() => navigate((prev) => ({ ...prev, tool: undefined }))}
      className="w-90 max-sm:w-full"
    >
      <div className="min-h-0 flex-1 overflow-y-auto">
        {detail.isError ? (
          <div className="p-2.5">
            <QueryError error={detail.error} retry={() => detail.refetch()} />
          </div>
        ) : !data ? (
          <div className="p-2.5">
            <Loading />
          </div>
        ) : (
          <>
            <Fact label="Calls">
              <span className="tabular-nums">{count(data.calls)}</span>{" "}
              <span className="text-(--fr-text-muted)">
                in {data.days === 1 ? "24 hours" : `${data.days} days`}
              </span>
            </Fact>
            {!data.known && (
              <p className="px-2.5 pb-2 text-(--fr-text-muted) leading-[1.6]">
                No tool has this name: agents asked for it anyway. It may be a
                tool they expected to find.
              </p>
            )}
            <div className="px-2.5 pb-2">
              <Button
                variant="ghost"
                onClick={() =>
                  navigate((prev) => ({ ...prev, view: "sessions" }))
                }
              >
                Sessions that called it
              </Button>
            </div>
            <section aria-label="Errors" className="grid gap-1 px-2.5 pb-3">
              <h3 className="px-2.5 pt-2 text-label">Errors by type</h3>
              {data.errors.length === 0 ? (
                <p className="px-2.5 text-(--fr-text-muted)">None.</p>
              ) : (
                data.errors.map((error) => (
                  <div key={error.type} className="grid gap-0.5 px-2.5 py-1.5">
                    <span className="flex items-center justify-between gap-2">
                      <ErrorTypeBadge type={error.type} />
                      <span className="text-(--fr-text-muted) tabular-nums">
                        {count(error.count)} · {when(error.lastAt)}
                      </span>
                    </span>
                    {error.lastMessage && (
                      <span className="text-muted-foreground leading-[1.5] break-words">
                        {error.lastMessage}
                      </span>
                    )}
                  </div>
                ))
              )}
            </section>
            <List
              label="Slowest calls"
              empty="No calls."
              items={data.slowest.map((call) => ({
                key: call.id,
                label: (
                  <span className="flex items-center gap-1.5">
                    {call.errorType && <ErrorTypeBadge type={call.errorType} />}
                    <span>{call.harness ?? "Unknown"}</span>
                    <span className="text-(--fr-text-muted)">
                      {when(call.at)}
                    </span>
                  </span>
                ),
                value: duration(call.durationMs),
              }))}
            />
            <List
              label="Harnesses"
              empty="No calls."
              items={data.harnesses.map((row) => ({
                key: row.harness,
                label: row.harness,
                value: count(row.calls),
              }))}
            />
            <List
              label="Parameters sent"
              empty="No call sent any."
              items={data.parameters.map((row) => ({
                key: row.key,
                label: <code className="font-mono text-[11px]">{row.key}</code>,
                value: count(row.calls),
              }))}
            />
            <List
              label="Top intents"
              empty="No call said what it was for."
              wrap
              items={data.intents.map((cluster, index) => ({
                key: `${index}`,
                label: cluster.label,
                value: count(cluster.calls),
              }))}
            />
            {data.samples.length > 0 && (
              <section
                aria-label="Captured calls"
                className="grid gap-2 px-5 pb-5"
              >
                <h3 className="pt-2 text-label">Captured calls</h3>
                {data.samples.map((call) => (
                  <Captured key={call.id} call={call} />
                ))}
              </section>
            )}
          </>
        )}
      </div>
    </Inspector>
  );
}

// ------------------------------------------------------------------ Clients

function ClientsTable({
  from,
  clients,
  compact,
  onSelect,
}: {
  // When the range starts.
  from: string;
  clients: McpClientUsage[];
  compact?: boolean;
  onSelect: (harness: string) => void;
}) {
  // Listings are counted by UTC day, so from the start of `from`'s.
  const since = from.endsWith("T00:00:00.000Z")
    ? ""
    : ` since ${shortDay(from.slice(0, 10))}`;
  const columns = useMemo(() => {
    const base = [
      clientCol.accessor("harness", {
        header: "Harness",
        cell: ({ row }) => {
          const client = row.original;
          const isOther = client.harness === mcpOtherName;
          return (
            <span
              ref={(node) => syncRowAttrs(node, { other: isOther })}
              className="text-foreground"
            >
              {client.harness}
              {isOther && <> {otherBadge}</>}
            </span>
          );
        },
      }),
      clientCol.accessor((row) => row.clientVersion ?? "", {
        id: "clientVersion",
        header: "Version",
        cell: ({ row }) => (
          <span className="font-mono text-[11px]">
            {row.original.clientVersion ?? "—"}
          </span>
        ),
      }),
      clientCol.accessor("calls", {
        header: "Calls",
        cell: (info) => (
          <span className="block text-right tabular-nums">
            {count(info.getValue())}
          </span>
        ),
      }),
      clientCol.accessor("errorRate", {
        header: "Error rate",
        cell: ({ row }) => (
          <span className="block text-right tabular-nums">
            {row.original.errors ? rate(row.original) : "—"}
          </span>
        ),
      }),
    ];
    if (compact) return base;
    return [
      ...base,
      clientCol.accessor((row) => row.p95Ms ?? -1, {
        id: "p95Ms",
        header: "p95",
        cell: ({ row }) => (
          <span className="block text-right tabular-nums">
            {duration(row.original.p95Ms)}
          </span>
        ),
      }),
      clientCol.accessor("lists", {
        header: () => (
          <span
            title={
              since
                ? "tools/list, server/discover and initialize, counted per UTC day"
                : undefined
            }
          >
            Listings{since}
          </span>
        ),
        cell: (info) => (
          <span className="block text-right tabular-nums">
            {count(info.getValue())}
          </span>
        ),
      }),
      clientCol.accessor((row) => row.failingTool?.errors ?? 0, {
        id: "failingTool",
        header: "Fails most on",
        cell: ({ row }) => {
          const failing = row.original.failingTool;
          return failing ? (
            <span>
              <code className="font-mono text-[11px]">{failing.tool}</code>{" "}
              <span className="text-(--fr-text-muted) tabular-nums">
                ({count(failing.errors)})
              </span>
            </span>
          ) : (
            <span className="text-(--fr-text-muted)">—</span>
          );
        },
      }),
      clientCol.accessor("lastSeen", {
        header: "Last seen",
        cell: (info) => (
          <span className="tabular-nums">{when(info.getValue())}</span>
        ),
      }),
    ];
  }, [compact, since]);

  return (
    <DataTable
      data={clients}
      columns={columns}
      getRowId={(row) => `${row.harness}\n${row.clientVersion ?? ""}`}
      dense
      pageSize={10}
      hideFooterWhenSinglePage
      ariaLabel="Clients"
      searchPlaceholder={compact ? undefined : "Search clients…"}
      searchLabel="Search clients"
      globalFilterFn={(row, query) =>
        row.harness.toLowerCase().includes(query) ||
        (row.clientVersion ?? "").toLowerCase().includes(query)
      }
      onRowClick={(row) => {
        if (row.harness !== mcpOtherName) onSelect(row.harness);
      }}
      emptyState="No clients in this range."
    />
  );
}

// ----------------------------------------------------------------- Sessions

const lengthOf = (session: McpSession) => {
  const seconds = Math.round(
    (Date.parse(session.endedAt) - Date.parse(session.startedAt)) / 1000,
  );
  if (seconds < 60) return `${seconds} s`;
  const minutes = Math.round(seconds / 60);
  return minutes < 60
    ? `${minutes} min`
    : `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
};
const callerOf = (session: McpSession) =>
  session.user ? session.user.email : "Visitor";

function Sessions({
  sessions,
  search,
  navigate,
}: {
  sessions: UseQueryResult<McpSessionList>;
  search: AgentAnalyticsSearch;
  navigate: Navigate;
}) {
  const columns = useMemo(
    () => [
      sessionCol.accessor("endedAt", {
        header: "Last call",
        cell: ({ row }) => (
          <span
            ref={(node) =>
              syncRowAttrs(node, {
                selected: search.session === row.original.key,
              })
            }
            className="whitespace-nowrap tabular-nums"
          >
            {when(row.original.endedAt)}
          </span>
        ),
      }),
      sessionCol.accessor((row) => row.harness ?? "Unknown", {
        id: "harness",
        header: "Harness",
        cell: ({ row }) => (
          <span>
            {row.original.harness ?? "Unknown"}
            {row.original.clientVersion && (
              <span className="text-(--fr-text-muted)">
                {" "}
                {row.original.clientVersion}
              </span>
            )}
          </span>
        ),
      }),
      sessionCol.accessor((row) => callerOf(row), {
        id: "caller",
        header: "Caller",
        cell: (info) => info.getValue(),
      }),
      sessionCol.accessor((row) => row.intent ?? "", {
        id: "intent",
        header: "Intent",
        cell: ({ row }) =>
          row.original.intent ? (
            <span
              className="block max-w-64 truncate"
              title={row.original.intent}
            >
              {row.original.intent}
            </span>
          ) : (
            <span className="text-(--fr-text-muted)">—</span>
          ),
      }),
      sessionCol.accessor("calls", {
        header: "Calls",
        cell: (info) => (
          <span className="block text-right tabular-nums">
            {count(info.getValue())}
          </span>
        ),
      }),
      sessionCol.accessor("errors", {
        header: "Errors",
        cell: (info) => (
          <span className="block text-right tabular-nums">
            {info.getValue() ? count(info.getValue()) : "—"}
          </span>
        ),
      }),
      sessionCol.accessor((row) => row.tools.join(", "), {
        id: "tools",
        header: "Tools",
        cell: (info) => (
          <span className="block max-w-56 truncate font-mono text-[11px]">
            {info.getValue()}
          </span>
        ),
      }),
      sessionCol.accessor(
        (row) => Date.parse(row.endedAt) - Date.parse(row.startedAt),
        {
          id: "length",
          header: "Length",
          cell: ({ row }) => (
            <span className="block text-right whitespace-nowrap tabular-nums">
              {lengthOf(row.original)}
            </span>
          ),
        },
      ),
    ],
    [search.session],
  );
  if (sessions.isError)
    return (
      <div className="p-5">
        <QueryError error={sessions.error} retry={() => sessions.refetch()} />
      </div>
    );
  if (!sessions.data)
    return (
      <div className="p-5">
        <Loading />
      </div>
    );
  return (
    <section
      aria-label="Sessions"
      aria-busy={sessions.isPlaceholderData}
      className={sessions.isPlaceholderData ? "opacity-60" : undefined}
    >
      <div className="flex flex-wrap items-center gap-2.5 px-5 py-2.5">
        <span className="text-(--fr-text-muted)">
          The {mcpAnalyticsLimits.sessionsPageSize} with the latest calls: the
          client's own conversation, or one caller's calls from one harness less
          than 30 minutes apart
          {search.range === "90d" ? ` (last ${sessions.data.days} days)` : ""}.
        </span>
        {search.tool && (
          <Badge variant="neutral" className="gap-1">
            Called <code className="font-mono">{search.tool}</code>
            <button
              type="button"
              aria-label="Show every session"
              className="inline-flex"
              onClick={() => navigate((prev) => ({ ...prev, tool: undefined }))}
            >
              <X className="size-3" />
            </button>
          </Badge>
        )}
      </div>
      <div className="px-5 pb-5">
        <DataTable
          data={sessions.data.sessions}
          columns={columns}
          getRowId={(row) => row.key}
          dense
          pageSize={10}
          hideFooterWhenSinglePage
          ariaLabel="Sessions"
          searchPlaceholder="Search harness, caller, intent or tool…"
          searchLabel="Search sessions"
          globalFilterFn={(row, query) =>
            (row.harness ?? "Unknown").toLowerCase().includes(query) ||
            callerOf(row).toLowerCase().includes(query) ||
            (row.intent ?? "").toLowerCase().includes(query) ||
            row.tools.some((tool) => tool.toLowerCase().includes(query))
          }
          onRowClick={(row) =>
            navigate((prev) => ({ ...prev, session: row.key }))
          }
          isRowSelected={(row) => search.session === row.key}
          emptyState="No agent sessions in this range."
        />
      </div>
    </section>
  );
}

function SessionDrawer({
  sessionKey,
  navigate,
}: {
  sessionKey: string;
  navigate: Navigate;
}) {
  const detail = useQuery(mcpSessionOptions(sessionKey));
  const data = detail.data;
  const close = () => navigate((prev) => ({ ...prev, session: undefined }));
  const slowest = Math.max(1, ...(data?.calls.map((c) => c.durationMs) ?? []));
  const start = data ? Date.parse(data.session.startedAt) : 0;
  // What the agent said with each call, where it said something new: the
  // first intent is the session's, and a call without one changes nothing.
  let last = data?.session.intent ?? null;
  const said = (data?.calls ?? []).map((call) => {
    const changed = call.intent && call.intent !== last ? call.intent : null;
    last = call.intent ?? last;
    return changed;
  });
  return (
    <Inspector
      title="Agent session"
      onClose={close}
      className="w-90 max-sm:w-full"
    >
      <div className="min-h-0 flex-1 overflow-y-auto">
        {detail.isError ? (
          <div className="p-2.5">
            <QueryError error={detail.error} retry={() => detail.refetch()} />
          </div>
        ) : !data ? (
          <div className="p-2.5">
            <Loading />
          </div>
        ) : (
          <>
            <Fact label="Harness">
              {data.session.harness ?? "Unknown"}
              {data.session.clientVersion && ` ${data.session.clientVersion}`}
            </Fact>
            <Fact label="Caller">{callerOf(data.session)}</Fact>
            {data.session.intent && (
              <Fact label="Intent">
                {/* Wraps: a Fact cuts its value to one line. */}
                <span className="block whitespace-normal py-2 leading-[1.5] break-words">
                  {data.session.intent}
                </span>
              </Fact>
            )}
            <Fact label="Started">{when(data.session.startedAt)}</Fact>
            <Fact label="Length">{lengthOf(data.session)}</Fact>
            <Fact label="Grouped by">
              {data.session.explicit
                ? "The client's conversation"
                : "Calls under 30 minutes apart"}
            </Fact>
            <section aria-label="Calls" className="grid gap-1 px-2.5 pt-2 pb-5">
              <h3 className="px-2.5 text-label">
                {count(data.session.calls)}{" "}
                {data.session.calls === 1 ? "call" : "calls"}
                {data.calls.length < data.session.calls &&
                  ` (the first ${data.calls.length})`}
              </h3>
              <ol className="grid">
                {data.calls.map((call, index) => {
                  const offset = Math.round(
                    (Date.parse(call.at) - start) / 1000,
                  );
                  return (
                    <li
                      key={call.id}
                      className="grid gap-1 border-border border-b px-2.5 py-2 last:border-b-0"
                    >
                      <span className="flex items-center justify-between gap-2">
                        <code className="min-w-0 truncate font-mono text-[11px] text-foreground">
                          {call.tool}
                        </code>
                        <span className="shrink-0 text-(--fr-text-muted) tabular-nums">
                          +{Math.floor(offset / 60)}:
                          {String(offset % 60).padStart(2, "0")}
                        </span>
                      </span>
                      <span className="flex items-center gap-2">
                        <span
                          aria-hidden
                          className="h-1.5 min-w-1 rounded-full"
                          style={{
                            width: `${Math.max(2, (call.durationMs / slowest) * 100)}%`,
                            background: call.ok
                              ? "var(--fr-tint)"
                              : "var(--color-destructive, #e5484d)",
                          }}
                        />
                        <span className="shrink-0 text-(--fr-text-muted) tabular-nums">
                          {duration(call.durationMs)}
                        </span>
                      </span>
                      {!call.ok && (
                        <span className="flex flex-wrap items-center gap-1.5">
                          <ErrorTypeBadge type={call.errorType} />
                          {call.errorMessage && (
                            <span className="text-muted-foreground break-words">
                              {call.errorMessage}
                            </span>
                          )}
                        </span>
                      )}
                      {said[index] && (
                        <span className="text-muted-foreground leading-[1.5] break-words">
                          {said[index]}
                        </span>
                      )}
                      {call.argKeys.length > 0 && (
                        <span className="truncate font-mono text-[11px] text-(--fr-text-muted)">
                          {call.argKeys.join(", ")}
                        </span>
                      )}
                    </li>
                  );
                })}
              </ol>
            </section>
          </>
        )}
      </div>
    </Inspector>
  );
}

// ----------------------------------------------------------------- Settings

function Settings() {
  const queryClient = useQueryClient();
  const settings = useQuery(mcpAnalyticsSettingsOptions);
  const session = useQuery(sessionOptions);
  const readOnly = isReadOnly(session.data?.user.role);
  const save = useMutation({
    mutationFn: (change: Partial<McpAnalyticsSettings>) =>
      post(
        "/api/admin/mcp-analytics/settings",
        mcpAnalyticsSettingsSchema,
        change,
        "PATCH",
      ),
    onSuccess: (saved) =>
      queryClient.setQueryData(mcpAnalyticsSettingsOptions.queryKey, saved),
  });
  const data = settings.data;
  if (!data)
    return (
      <section
        aria-label="Analytics settings"
        className="grid gap-4 border-border border-t p-5"
      >
        <h2 className="font-[550] text-foreground">Settings</h2>
        {settings.isError ? (
          <QueryError error={settings.error} retry={() => settings.refetch()} />
        ) : (
          <Loading />
        )}
      </section>
    );
  const row = (
    label: string,
    checked: boolean,
    disabled: boolean,
    onChange: (value: boolean) => void,
    help: ReactNode,
  ) => (
    <div className="grid grid-cols-[1fr_auto] items-start gap-x-4 gap-y-1">
      <span className="font-[550] text-foreground">{label}</span>
      <Switch
        aria-label={label}
        checked={checked}
        disabled={disabled || readOnly || save.isPending}
        onCheckedChange={onChange}
      />
      <p className="col-span-2 text-(--fr-text-muted) leading-[1.6]">{help}</p>
    </div>
  );
  return (
    <section
      aria-label="Analytics settings"
      data-find="mcpAnalytics"
      className="grid gap-4 border-border border-t p-5"
    >
      <h2 className="font-[550] text-foreground">Settings</h2>
      {row(
        "Keep arguments and responses",
        data.captureArguments,
        false,
        (captureArguments) => save.mutate({ captureArguments }),
        <>
          Off: only the names of the arguments agents send are kept. On: each
          call's arguments and response are kept too, for{" "}
          {mcpAnalyticsLimits.rawDays} days, cut to 2 KB. Never for admin tools.
          Taken out first: values under names with a word like password, pass,
          secret, token, key, cookie, session, account, IBAN, PIN, CVV or SSN,
          or a code that isn't a zip, country, status or other plain one
          (licenseKey and smsCode go; zipCode and sortBy stay); bearer and Basic
          credentials, API keys, AWS key ids, JWTs, webhook URLs and secrets in
          links; long hex, base64 and random-looking ids; email addresses, card
          numbers and IP addresses; and phone numbers written as 9 to 15 digits
          with spaces, dots, dashes, brackets or a slash. Numbers in words or
          under 9 digits, names, postal addresses and other free text stay as
          sent. A change reaches every server within 10 seconds.
        </>,
      )}
      {row(
        "Send MCP events to PostHog",
        data.posthogConfigured && data.sendToPostHog,
        !data.posthogConfigured,
        (sendToPostHog) => save.mutate({ sendToPostHog }),
        data.posthogConfigured ? (
          <>
            Each call, listing and handshake goes to PostHog's MCP Analytics as
            $mcp_* events, under the user's id or a hashed caller key, never an
            email. Arguments go only when they're kept here, and PostHog keeps
            them for as long as your PostHog project keeps events. Turning this
            off drops events still waiting to go; other servers stop within 10
            seconds.
          </>
        ) : (
          <>
            Set POSTHOG_PROJECT_KEY to send them; until then no MCP data leaves
            the server.
          </>
        ),
      )}
      {row(
        "Ask agents what they're doing",
        data.contextParameter,
        false,
        (contextParameter) => save.mutate({ contextParameter }),
        <>
          On: every tool offers agents an optional context argument, a 15 to 25
          word summary of what the person they're helping is trying to do. Tools
          never see it; it's kept with the call, cleaned like arguments are, for
          the Intents view, and goes to PostHog as $mcp_intent when events go
          there. Nothing is guessed when an agent leaves it out. Off: tools stop
          offering it and any sent is dropped. Agents see the change when they
          next list the tools.
        </>,
      )}
      <Feedback error={save.error?.message} />
    </section>
  );
}

// --------------------------------------------------------------------- Page

export default function AdminAgentAnalyticsPage() {
  const search = useSearch({ from: "/admin/agents/analytics" });
  const navigateTo = useNavigate({ from: "/admin/agents/analytics" });
  const navigate: Navigate = (change) =>
    void navigateTo({ search: (prev) => change(prev) });
  const view = search.view ?? "overview";
  const query: McpUsageQuery = {
    range: search.range ?? "7d",
    harness: search.harness,
  };
  const usage = useQuery(mcpUsageOptions(query));
  // Sessions load beside the totals, not after them.
  const sessions = useQuery({
    ...mcpSessionsOptions({ ...query, tool: search.tool }),
    enabled: view === "sessions",
  });
  const data = usage.data;
  // Nothing at all in the range, unfiltered: say how to connect an agent.
  const empty =
    !search.harness && data?.totals.calls === 0 && data.clients.length === 0;
  const harnesses = [
    ...new Set([
      ...(data?.harnesses ?? []),
      ...(search.harness ? [search.harness] : []),
    ]),
  ];
  return (
    <div className="flex min-h-0 flex-1">
      <div className="flex min-w-0 flex-1 flex-col">
        <ListToolbar title="Agents" titleOnPhones={false}>
          <AgentsTabs />
        </ListToolbar>
        <div className="min-h-0 flex-1 overflow-auto">
          <div className="flex flex-wrap items-center gap-2 px-5 pt-5">
            <Segmented
              type="single"
              aria-label="View"
              value={view}
              // Six views fit a phone's width only edge to edge.
              className="w-auto max-sm:w-full"
              onValueChange={(value) =>
                value &&
                navigate((prev) => ({
                  ...prev,
                  view: agentAnalyticsViews.find((each) => each === value),
                  tool: undefined,
                  session: undefined,
                }))
              }
            >
              {(Object.keys(viewLabels) as (keyof typeof viewLabels)[]).map(
                (each) => (
                  <SegmentedItem
                    key={each}
                    value={each}
                    className="whitespace-nowrap px-2.5 max-sm:flex-auto max-sm:px-1"
                  >
                    {viewLabels[each]}
                  </SegmentedItem>
                ),
              )}
            </Segmented>
            <Segmented
              type="single"
              aria-label="Range"
              value={query.range}
              className="w-auto"
              onValueChange={(value) =>
                value &&
                navigate((prev) => ({
                  ...prev,
                  range: value === "7d" ? undefined : (value as McpRange),
                }))
              }
            >
              {mcpRanges.map((range) => (
                <SegmentedItem
                  key={range}
                  value={range}
                  className="whitespace-nowrap px-2.5"
                >
                  {range}
                </SegmentedItem>
              ))}
            </Segmented>
            <Select
              value={search.harness ?? "__all__"}
              onValueChange={(value) =>
                navigate((prev) => ({
                  ...prev,
                  harness: value === "__all__" ? undefined : value,
                }))
              }
            >
              <SelectTrigger
                aria-label="Harness"
                className="h-8 w-auto min-w-36 max-w-56 text-[12px]"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__all__">Every harness</SelectItem>
                {harnesses.map((harness) => (
                  <SelectItem key={harness} value={harness}>
                    {harness}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {!!data?.sampleCalls && (
            <div className="px-5 pt-4">
              <SampleActivityNotice calls={data.sampleCalls} />
            </div>
          )}
          {usage.isError ? (
            <div className="p-5">
              <QueryError error={usage.error} retry={() => usage.refetch()} />
            </div>
          ) : !data ? (
            <div className="p-5">
              <Loading />
            </div>
          ) : empty ? (
            <EmptyState range={query.range} />
          ) : view === "sessions" ? (
            <Sessions sessions={sessions} search={search} navigate={navigate} />
          ) : view === "intents" ? (
            <Intents query={query} navigate={navigate} />
          ) : view === "missing" ? (
            <Missing query={query} navigate={navigate} />
          ) : (
            <div
              aria-busy={usage.isPlaceholderData}
              className={
                usage.isPlaceholderData
                  ? "opacity-60 transition-opacity"
                  : "transition-opacity"
              }
            >
              {view === "tools" ? (
                <Tools usage={data} search={search} navigate={navigate} />
              ) : view === "clients" ? (
                <section aria-label="Clients" className="px-5 pt-2.5 pb-5">
                  <ClientsTable
                    from={data.from}
                    clients={data.clients}
                    onSelect={(harness) =>
                      navigate((prev) => ({ ...prev, harness }))
                    }
                  />
                </section>
              ) : (
                <Overview usage={data} navigate={navigate} />
              )}
            </div>
          )}
          {view === "overview" && <Settings />}
        </div>
      </div>
      {view === "tools" && search.tool && (
        <ToolDrawer name={search.tool} query={query} navigate={navigate} />
      )}
      {search.session && (
        <SessionDrawer sessionKey={search.session} navigate={navigate} />
      )}
    </div>
  );
}

function EmptyState({ range }: { range: McpRange }) {
  const connection = useQuery(adminAgentToolsOptions).data;
  return (
    <div className="grid gap-4 p-5">
      <div className="grid gap-1">
        <h2 className="font-[550] text-foreground">
          No agent has called in the last {mcpRangeInfo[range].label}
        </h2>
        <p className="text-muted-foreground leading-[1.6]">
          Connect Claude Code, Cursor or any MCP client to this app's endpoint
          and each call shows here: which tools agents use, how fast they
          answer, which fail and in which client.{" "}
          <Link to="/admin/agents" className="underline underline-offset-2">
            See the tools
          </Link>
          .
        </p>
      </div>
      {connection ? (
        <Connection mcpPath={connection.mcpPath} mcpUrl={connection.mcpUrl} />
      ) : (
        <Loading />
      )}
    </div>
  );
}
