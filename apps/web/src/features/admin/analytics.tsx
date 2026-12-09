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
  Segmented,
  SegmentedItem,
  Sparkline,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  TrendChart,
} from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { Loading, QueryError } from "../../components/query-state";
import { SampleDataBadge } from "../../components/sample-data";
import { type ContentSort, overviewOptions } from "../analytics/queries";
import { count, percent, shortDay } from "../experiments/queries";
import { AdsView } from "./ads-report";
import { CommunityView } from "./community-report";
import { ContentView } from "./content-report";
import { LinksView } from "./links-report";
import { EmptyRow, ListToolbar, Tile } from "./list";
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
      {children}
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

function Pages({ data }: { data: AnalyticsOverview }) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Page</TableHead>
          <TableHead className="text-right">Views</TableHead>
          <TableHead className="text-right">Visitors</TableHead>
          <TableHead className="text-right max-md:hidden">Entrances</TableHead>
          <TableHead className="text-right">Bounce rate</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {data.pages.length === 0 && (
          <EmptyRow columns={5}>No page views in this window yet.</EmptyRow>
        )}
        {data.pages.map((page) => (
          <TableRow key={page.path}>
            <TableCell className="font-mono text-[11px]">{page.path}</TableCell>
            <TableCell className="text-right tabular-nums">
              {count(page.views)}
            </TableCell>
            <TableCell className="text-right tabular-nums">
              {count(page.visitors)}
            </TableCell>
            <TableCell className="text-right tabular-nums max-md:hidden">
              {count(page.entrances)}
            </TableCell>
            <TableCell className="text-right tabular-nums">
              {page.entrances ? percent(page.bounceRate) : "—"}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

function Referrers({ data }: { data: AnalyticsOverview }) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Site</TableHead>
          <TableHead className="text-right">Sessions</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {data.referrers.length === 0 && (
          <EmptyRow columns={2}>
            No visits from other sites yet. Direct visits aren't listed.
          </EmptyRow>
        )}
        {data.referrers.map((referrer) => (
          <TableRow key={referrer.host}>
            <TableCell>{referrer.host}</TableCell>
            <TableCell className="text-right tabular-nums">
              {count(referrer.sessions)}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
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

function Events({ data }: { data: AnalyticsOverview }) {
  const byName = new Map(data.events.map((event) => [event.name, event]));
  const categories = Object.keys(analyticsCategories) as AnalyticsCategory[];
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Event</TableHead>
          <TableHead className="max-lg:hidden">What it means</TableHead>
          <TableHead className="max-md:hidden">From</TableHead>
          <TableHead className="text-right">Count</TableHead>
          <TableHead className="text-right max-md:hidden">Unique</TableHead>
          <TableHead className="text-right max-lg:hidden">Last seen</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {categories.flatMap((category) => {
          const names = (
            Object.keys(analyticsEvents) as AnalyticsEventName[]
          ).filter((name) => analyticsEvents[name].category === category);
          return [
            <TableRow key={category} className="hover:bg-transparent">
              <TableCell
                colSpan={6}
                className="pt-4 font-[550] text-(--fr-text-muted)"
              >
                {analyticsCategories[category]}
              </TableCell>
            </TableRow>,
            ...names.map((name) => {
              const definition = analyticsEvents[name];
              const seen = byName.get(name);
              return (
                <TableRow key={name}>
                  <TableCell>
                    <span className="flex flex-wrap items-center gap-1.5">
                      {definition.label}
                      {definition.goal && <Badge variant="label">Goal</Badge>}
                    </span>
                    <span className="block font-mono text-(--fr-text-muted) text-[11px]">
                      {name}
                    </span>
                  </TableCell>
                  <TableCell className="max-w-90 whitespace-normal text-(--fr-text-muted) max-lg:hidden">
                    {definition.description}
                  </TableCell>
                  <TableCell className="max-md:hidden">
                    {definition.source === "client" ? "Browser" : "Server"}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {count(seen?.count ?? 0)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums max-md:hidden">
                    {count(seen?.visitors ?? 0)}
                  </TableCell>
                  <TableCell className="text-right text-(--fr-text-muted) max-lg:hidden">
                    {lastSeen(seen?.lastSeenAt ?? null)}
                  </TableCell>
                </TableRow>
              );
            }),
          ];
        })}
      </TableBody>
    </Table>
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
                  view:
                    value === "content" ||
                    value === "speed" ||
                    value === "revenue" ||
                    value === "store" ||
                    value === "ads" ||
                    value === "newsletter" ||
                    value === "community" ||
                    value === "videos" ||
                    value === "links"
                      ? value
                      : undefined,
                }),
              })
            }
          >
            <SegmentedItem value="traffic" className="flex-none px-2.5">
              Traffic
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
        {view === "community" ? (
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
