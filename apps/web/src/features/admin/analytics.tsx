/*
 * Admin → Analytics (PRD 31): first-party traffic, bounces, pages, referrers
 * and every registered event with its count. All numbers come from the
 * server; the browser only lays them out. The shared demo login (a read-only
 * account) reads a labelled sample report instead.
 */
import {
  type AnalyticsCategory,
  type AnalyticsEventName,
  type AnalyticsOverview,
  type AnalyticsWindow,
  analyticsCategories,
  analyticsEvents,
  analyticsWindows,
  type RevenueWindow,
  revenueWindows,
  type SpeedWindow,
  sampleDataCopy,
  speedWindows,
} from "@repo/contracts";
import {
  Badge,
  createDataTableColumnHelper,
  DataTable,
  Segmented,
  SegmentedItem,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Sparkline,
  TrendChart,
} from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { type ReactNode, useMemo, useState } from "react";
import { Loading, QueryError } from "../../components/query-state";
import { SampleDataBadge } from "../../components/sample-data";
import { type ContentSort, overviewOptions } from "../analytics/queries";
import { analyticsSearch } from "../analytics/search";
import { count, percent, shortDay } from "../experiments/queries";
import { AdsView } from "./ads-report";
import { AiAgentsView } from "./ai-agents-report";
import { CommunityView } from "./community-report";
import { ContentView } from "./content-report";
import { EventsView } from "./events-report";
import { LinksView } from "./links-report";
import { ListToolbar, Tile } from "./list";
import { NewsletterView } from "./newsletter-report";
import { RevenueView } from "./revenue-report";
import { SpeedView } from "./speed-report";
import { StoreView } from "./store-report";
import { VideosView } from "./videos-report";

function Section({
  title,
  hint,
  children,
}: {
  title: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <section aria-label={title} className="border-border border-t">
      <div className="flex flex-wrap items-baseline gap-2.5 px-5 py-2.5">
        <h2 className="font-[550] text-foreground">{title}</h2>
        {hint && <span className="text-(--fr-text-muted)">{hint}</span>}
      </div>
      <div className="px-5 pb-5">{children}</div>
    </section>
  );
}

function Metrics({ data }: { data: AnalyticsOverview }) {
  const labels = data.daily.map((day) => shortDay(day.day));
  const { totals } = data;
  return (
    <div className="grid grid-cols-4 gap-2.5 max-xl:grid-cols-2 max-sm:grid-cols-1">
      <Tile
        label="Visitors"
        value={count(totals.visitors)}
        hint={`${count(totals.pageViews)} page views`}
      >
        <Sparkline
          label="Visitors each day"
          values={data.daily.map((day) => day.visitors)}
          labels={labels}
        />
      </Tile>
      <Tile
        label="Sessions"
        value={count(totals.sessions)}
        hint={`${totals.pagesPerSession.toFixed(1)} pages per session`}
      >
        <Sparkline
          label="Sessions each day"
          values={data.daily.map((day) => day.sessions)}
          labels={labels}
        />
      </Tile>
      <Tile
        label="Bounce rate"
        value={totals.sessions ? percent(totals.bounceRate) : "—"}
        hint={`${count(totals.bounces)} sessions left without engaging`}
      >
        <Sparkline
          label="Bounce rate each day"
          values={data.daily.map((day) =>
            day.sessions ? day.bounces / day.sessions : 0,
          )}
          labels={labels}
          format={(value) => percent(value)}
          neutral
        />
      </Tile>
      <Tile
        label="Events"
        value={count(totals.events)}
        hint="Everything captured, from the browser and the server"
      />
    </div>
  );
}

function Traffic({ data }: { data: AnalyticsOverview }) {
  const series = [
    {
      id: "visitors",
      name: "Visitors",
      index: 0,
      points: data.daily.map((day) => ({
        x: shortDay(day.day),
        y: day.visitors,
      })),
    },
    {
      id: "views",
      name: "Page views",
      index: 1,
      points: data.daily.map((day) => ({
        x: shortDay(day.day),
        y: day.pageViews,
      })),
    },
  ];
  return (
    <TrendChart
      label={`Visitors and page views each day, last ${data.days} days`}
      series={series}
      format={count}
      height={200}
    />
  );
}

type PageRow = AnalyticsOverview["pages"][number];
type ReferrerRow = AnalyticsOverview["referrers"][number];
type EventRow = {
  name: AnalyticsEventName;
  category: AnalyticsCategory;
  categoryLabel: string;
  label: string;
  description: string;
  goal: boolean;
  source: "Browser" | "Server";
  count: number;
  visitors: number;
  lastSeenAt: string | null;
};

const pageCol = createDataTableColumnHelper<PageRow>();
const referrerCol = createDataTableColumnHelper<ReferrerRow>();
const eventCol = createDataTableColumnHelper<EventRow>();

const pageColumns = [
  pageCol.accessor("path", {
    header: "Page",
    cell: (info) => (
      <span className="font-mono text-[11px] text-foreground">
        {info.getValue()}
      </span>
    ),
  }),
  pageCol.accessor("views", {
    header: "Views",
    cell: (info) => (
      <span className="block text-right tabular-nums">
        {count(info.getValue())}
      </span>
    ),
  }),
  pageCol.accessor("visitors", {
    header: "Visitors",
    cell: (info) => (
      <span className="block text-right tabular-nums">
        {count(info.getValue())}
      </span>
    ),
  }),
  pageCol.accessor("entrances", {
    header: "Entrances",
    cell: (info) => (
      <span className="block text-right tabular-nums">
        {count(info.getValue())}
      </span>
    ),
  }),
  pageCol.accessor((row) => (row.entrances ? row.bounceRate : -1), {
    id: "bounceRate",
    header: "Bounce rate",
    cell: ({ row }) => (
      <span className="block text-right tabular-nums">
        {row.original.entrances ? percent(row.original.bounceRate) : "—"}
      </span>
    ),
  }),
];

const referrerColumns = [
  referrerCol.accessor("host", {
    header: "Site",
    cell: (info) => <span className="text-foreground">{info.getValue()}</span>,
  }),
  referrerCol.accessor("sessions", {
    header: "Sessions",
    cell: (info) => (
      <span className="block text-right tabular-nums">
        {count(info.getValue())}
      </span>
    ),
  }),
];

function Pages({ data }: { data: AnalyticsOverview }) {
  return (
    <DataTable
      data={data.pages}
      columns={pageColumns}
      getRowId={(row) => row.path}
      dense
      pageSize={10}
      hideFooterWhenSinglePage
      ariaLabel="Pages"
      searchPlaceholder="Search pages…"
      searchLabel="Search pages"
      globalFilterFn={(row, query) => row.path.toLowerCase().includes(query)}
      emptyState="No page views in this window yet."
    />
  );
}

function Referrers({ data }: { data: AnalyticsOverview }) {
  return (
    <DataTable
      data={data.referrers}
      columns={referrerColumns}
      getRowId={(row) => row.host}
      dense
      pageSize={10}
      hideFooterWhenSinglePage
      ariaLabel="Referrers"
      emptyState="No visits from other sites yet. Direct visits aren't listed."
    />
  );
}

const lastSeen = (date: string | null) =>
  date
    ? new Date(date).toLocaleString("en-GB", {
        day: "numeric",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "Not yet";

const eventColumns = [
  eventCol.accessor("label", {
    header: "Event",
    cell: ({ row }) => {
      const item = row.original;
      return (
        <div className="grid gap-0.5">
          <span className="flex flex-wrap items-center gap-1.5 text-foreground">
            {item.label}
            {item.goal && <Badge variant="label">Goal</Badge>}
            <Badge variant="outline">{item.categoryLabel}</Badge>
          </span>
          <span className="block font-mono text-(--fr-text-muted) text-[11px]">
            {item.name}
          </span>
        </div>
      );
    },
  }),
  eventCol.accessor("description", {
    header: "What it means",
    enableSorting: false,
    cell: (info) => (
      <span className="block max-w-90 whitespace-normal text-(--fr-text-muted)">
        {info.getValue()}
      </span>
    ),
  }),
  eventCol.accessor("source", {
    header: "From",
    cell: (info) => info.getValue(),
  }),
  eventCol.accessor("count", {
    header: "Count",
    cell: (info) => (
      <span className="block text-right tabular-nums">
        {count(info.getValue())}
      </span>
    ),
  }),
  eventCol.accessor("visitors", {
    header: "Unique",
    cell: (info) => (
      <span className="block text-right tabular-nums">
        {count(info.getValue())}
      </span>
    ),
  }),
  eventCol.accessor((row) => row.lastSeenAt ?? "", {
    id: "lastSeenAt",
    header: "Last seen",
    cell: ({ row }) => (
      <span className="block text-right text-(--fr-text-muted) tabular-nums">
        {lastSeen(row.original.lastSeenAt)}
      </span>
    ),
  }),
];

const allCategories = "__all__";
const categoryKeys = Object.keys(analyticsCategories) as AnalyticsCategory[];
const eventNames = Object.keys(analyticsEvents) as AnalyticsEventName[];

function Events({ data }: { data: AnalyticsOverview }) {
  const [categoryFilter, setCategoryFilter] = useState<string>(allCategories);
  const rows = useMemo<EventRow[]>(() => {
    const byName = new Map(data.events.map((event) => [event.name, event]));
    const all = categoryKeys.flatMap((category) =>
      eventNames
        .filter((name) => analyticsEvents[name].category === category)
        .map((name) => {
          const definition = analyticsEvents[name];
          const seen = byName.get(name);
          return {
            name,
            category,
            categoryLabel: analyticsCategories[category],
            label: definition.label,
            description: definition.description,
            goal: Boolean(definition.goal),
            source:
              definition.source === "client"
                ? ("Browser" as const)
                : ("Server" as const),
            count: seen?.count ?? 0,
            visitors: seen?.visitors ?? 0,
            lastSeenAt: seen?.lastSeenAt ?? null,
          };
        }),
    );
    if (categoryFilter === allCategories) return all;
    return all.filter((row) => row.category === categoryFilter);
  }, [data.events, categoryFilter]);

  return (
    <DataTable
      data={rows}
      columns={eventColumns}
      getRowId={(row) => row.name}
      dense
      pageSize={10}
      hideFooterWhenSinglePage
      ariaLabel="Events"
      searchPlaceholder="Search events…"
      searchLabel="Search events"
      globalFilterFn={(row, query) =>
        row.label.toLowerCase().includes(query) ||
        row.name.toLowerCase().includes(query) ||
        row.description.toLowerCase().includes(query) ||
        row.categoryLabel.toLowerCase().includes(query)
      }
      toolbar={
        <Select value={categoryFilter} onValueChange={setCategoryFilter}>
          <SelectTrigger
            aria-label="Filter events by category"
            className="h-8 w-44 text-[12px]"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={allCategories}>All categories</SelectItem>
            {categoryKeys.map((category) => (
              <SelectItem key={category} value={category}>
                {analyticsCategories[category]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      }
      emptyState="No matching events."
    />
  );
}

export default function AdminAnalyticsPage() {
  const search = useSearch({ from: "/admin/analytics" });
  const go = useNavigate({ from: "/admin/analytics" });
  // Views, windows, sorts and filters change this page, not the page shown:
  // no page transition, which would also swallow a press on the next control
  // while it plays.
  const navigate: typeof go = (options) =>
    go({ ...options, viewTransition: false });
  const days: AnalyticsWindow = search.days ?? 30;
  const view = search.view ?? "traffic";
  const range: SpeedWindow = search.range ?? 28;
  const months: RevenueWindow = search.months ?? 12;
  const overview = useQuery({
    ...overviewOptions(days),
    enabled: view === "traffic",
  });
  const data = overview.data;
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <ListToolbar title="Analytics">
        {view === "community" ? null : view === "revenue" ? (
          <Segmented
            type="single"
            aria-label="Window"
            value={String(months)}
            className="w-auto"
            onValueChange={(value) =>
              value &&
              void navigate({
                search: (prev) => ({
                  ...prev,
                  months:
                    Number(value) === 12
                      ? undefined
                      : (Number(value) as RevenueWindow),
                }),
              })
            }
          >
            {revenueWindows.map((window) => (
              <SegmentedItem
                key={window}
                value={String(window)}
                className="flex-none whitespace-nowrap px-2.5"
              >
                {window} months
              </SegmentedItem>
            ))}
          </Segmented>
        ) : view === "speed" ? (
          <Segmented
            type="single"
            aria-label="Window"
            value={String(range)}
            className="w-auto"
            onValueChange={(value) =>
              value &&
              void navigate({
                search: (prev) => ({
                  ...prev,
                  range:
                    Number(value) === 28
                      ? undefined
                      : (Number(value) as SpeedWindow),
                }),
              })
            }
          >
            {speedWindows.map((window) => (
              <SegmentedItem
                key={window}
                value={String(window)}
                className="px-2.5"
              >
                {window} days
              </SegmentedItem>
            ))}
          </Segmented>
        ) : (
          <Segmented
            type="single"
            aria-label="Window"
            value={String(days)}
            className="w-auto"
            onValueChange={(value) =>
              value &&
              void navigate({
                search: (prev) => ({
                  ...prev,
                  days:
                    Number(value) === 30
                      ? undefined
                      : (Number(value) as AnalyticsWindow),
                }),
              })
            }
          >
            {analyticsWindows.map((window) => (
              <SegmentedItem
                key={window}
                value={String(window)}
                className="px-2.5"
              >
                {window} days
              </SegmentedItem>
            ))}
          </Segmented>
        )}
      </ListToolbar>
      <div className="min-h-0 flex-1 overflow-auto">
        <div className="px-5 pt-5">
          <Segmented
            type="single"
            aria-label="View"
            value={view}
            className="w-auto max-w-full overflow-x-auto"
            onValueChange={(value) =>
              value &&
              void navigate({
                search: (prev) => ({
                  days: prev.days,
                  // Traffic, the default, and anything unknown leave it out.
                  view: analyticsSearch.shape.view.parse(value),
                }),
              })
            }
          >
            <SegmentedItem value="traffic" className="flex-none px-2.5">
              Traffic
            </SegmentedItem>
            <SegmentedItem value="ai" className="flex-none px-2.5">
              AI agents
            </SegmentedItem>
            <SegmentedItem value="content" className="flex-none px-2.5">
              Content
            </SegmentedItem>
            <SegmentedItem value="speed" className="flex-none px-2.5">
              Speed
            </SegmentedItem>
            <SegmentedItem value="revenue" className="flex-none px-2.5">
              Revenue
            </SegmentedItem>
            <SegmentedItem value="store" className="flex-none px-2.5">
              Store
            </SegmentedItem>
            <SegmentedItem value="events" className="flex-none px-2.5">
              Events
            </SegmentedItem>
            <SegmentedItem value="ads" className="flex-none px-2.5">
              Ads
            </SegmentedItem>
            <SegmentedItem value="newsletter" className="flex-none px-2.5">
              Newsletter
            </SegmentedItem>
            <SegmentedItem value="community" className="flex-none px-2.5">
              Community
            </SegmentedItem>
            <SegmentedItem value="videos" className="flex-none px-2.5">
              Videos
            </SegmentedItem>
            <SegmentedItem value="links" className="flex-none px-2.5">
              Links
            </SegmentedItem>
          </Segmented>
        </div>
        {view === "ai" ? (
          <AiAgentsView
            days={days}
            intent={search.aiIntent}
            provider={search.aiProvider}
            bot={search.aiBot}
            path={search.aiPath}
            onChange={(patch) =>
              void navigate({
                search: (prev) => ({
                  ...prev,
                  ...patch,
                }),
              })
            }
          />
        ) : view === "community" ? (
          <CommunityView />
        ) : view === "videos" ? (
          <VideosView
            days={days}
            video={search.video}
            page={search.videoPage}
            onVideo={(video) =>
              void navigate({
                search: (prev) => ({ ...prev, video, videoPage: undefined }),
              })
            }
            onPage={(videoPage) =>
              void navigate({ search: (prev) => ({ ...prev, videoPage }) })
            }
          />
        ) : view === "newsletter" ? (
          <NewsletterView
            days={days}
            first={search.touch === "first"}
            onFirst={(first) =>
              void navigate({
                search: (prev) => ({
                  ...prev,
                  touch: first ? "first" : undefined,
                }),
              })
            }
          />
        ) : view === "revenue" ? (
          <RevenueView
            months={months}
            plan={search.plan}
            currency={search.currency}
            onPlan={(plan) =>
              void navigate({ search: (prev) => ({ ...prev, plan }) })
            }
            onCurrency={(currency) =>
              void navigate({ search: (prev) => ({ ...prev, currency }) })
            }
          />
        ) : view === "store" ? (
          <StoreView days={days} />
        ) : view === "events" ? (
          <EventsView days={days} />
        ) : view === "links" ? (
          <LinksView days={days} />
        ) : view === "ads" ? (
          <AdsView
            days={days}
            campaign={search.campaign}
            onCampaign={(campaign) =>
              void navigate({ search: (prev) => ({ ...prev, campaign }) })
            }
          />
        ) : view === "speed" ? (
          <SpeedView
            days={range}
            device={search.device}
            onDevice={(device) =>
              void navigate({ search: (prev) => ({ ...prev, device }) })
            }
          />
        ) : view === "content" ? (
          <ContentView
            days={days}
            page={search.page}
            sort={search.sort ?? "value"}
            onPage={(page) =>
              void navigate({ search: (prev) => ({ ...prev, page }) })
            }
            onSort={(sort: ContentSort) =>
              void navigate({
                search: (prev) => ({
                  ...prev,
                  sort: sort === "value" ? undefined : sort,
                }),
              })
            }
          />
        ) : overview.isError ? (
          <div className="p-5">
            <QueryError
              error={overview.error}
              retry={() => overview.refetch()}
            />
          </div>
        ) : !data ? (
          <div className="p-5">
            <Loading />
          </div>
        ) : (
          <>
            <div className="grid gap-6 p-5">
              {data.sample && (
                <p className="text-(--fr-text-muted)">
                  <SampleDataBadge className="mr-2" />
                  {sampleDataCopy.analytics}
                </p>
              )}
              <Metrics data={data} />
              <Traffic data={data} />
              <p className="text-(--fr-text-muted)">
                Measured on this site, without cookies beyond a random visitor
                id. Bots and admins aren't counted. A bounce is a session with
                one page view, under 10 seconds and nothing clicked.
              </p>
            </div>
            <div className="grid grid-cols-[2fr_1fr] max-lg:grid-cols-1">
              <Section title="Pages" hint="Top 25 by views">
                <Pages data={data} />
              </Section>
              <Section title="Referrers" hint="Sessions from other sites">
                <Referrers data={data} />
              </Section>
            </div>
            <Section
              title="Events"
              hint="Every event the product sends. Goal events can be an experiment's goal."
            >
              <Events data={data} />
            </Section>
          </>
        )}
      </div>
    </div>
  );
}
