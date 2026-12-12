/*
 * An overlay's results (PRD 88, part C): its shows, closes, conversions
 * and rate over 7, 30 or 90 days, by day, and split by what opened it, the
 * page, the device and where the visit came from; how it was closed; and
 * its form's answers, in the inbox filtered to it. Counted as Admin →
 * Analytics counts events, so the two agree. The window is in the URL; the
 * same numbers download as CSV. Viewers read it all.
 */
import {
  type AnalyticsWindow,
  analyticsWindows,
  isPopupKind,
  isReadOnly,
  type OverlayCloseHow,
  type OverlayResults,
  type OverlayShowTrigger,
  type OverlaySource,
  type OverlaySummary,
  overlayCloseHowLabels,
  overlayHref,
  overlayRate,
  overlaySourceLabels,
  overlayStatusLabels,
  overlayStatusOf,
  overlayTriggerLabels,
} from "@repo/contracts";
import {
  Badge,
  Button,
  ChartLegend,
  createDataTableColumnHelper,
  DataTable,
  Segmented,
  SegmentedItem,
  Sparkline,
  TrendChart,
} from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import {
  Link,
  useNavigate,
  useParams,
  useSearch,
} from "@tanstack/react-router";
import { ArrowLeft, BarChart3, Download, Inbox } from "lucide-react";
import { type ReactNode, useMemo, useState } from "react";
import { Loading, QueryError } from "../../components/query-state";
import { sessionOptions } from "../auth/queries";
import { count, percent, shortDay } from "../experiments/queries";
import { FormScoresSection } from "../forms/admin/scores";
import { PaywallReport } from "../paywalls/results";
import { ExportLink } from "./export-link";
import { Tile } from "./list";
import {
  DeleteOverlayDialog,
  OverlayActions,
  overlayStatusBadge,
  PauseButton,
} from "./overlay-actions";
import { overlayResultsOptions, overlaysOptions } from "./queries";
import { ShowsLabel, showsLabel } from "./shows-label";

type Split = OverlayResults["triggers"][number];

const deviceLabels: Record<string, string> = {
  desktop: "Computer",
  tablet: "Tablet",
  phone: "Phone",
};
const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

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

function Tiles({ data }: { data: OverlayResults }) {
  const labels = data.daily.map((day) => shortDay(day.day));
  const { totals } = data;
  return (
    <div className="grid grid-cols-4 gap-2.5 max-xl:grid-cols-2 max-sm:grid-cols-1">
      <Tile
        label={<ShowsLabel />}
        value={count(totals.shows)}
        hint="Times it opened"
      >
        <Sparkline
          label="Shows each day"
          values={data.daily.map((day) => day.shows)}
          labels={labels}
        />
      </Tile>
      <Tile
        label="Conversions"
        value={count(totals.conversions)}
        hint="Acted on it: a link or button, or sent its form"
      >
        <Sparkline
          label="Conversions each day"
          values={data.daily.map((day) => day.conversions)}
          labels={labels}
        />
      </Tile>
      <Tile
        label="Conversion rate"
        value={totals.shows ? percent(totals.rate) : "—"}
        hint="Conversions per show"
      >
        <Sparkline
          label="Conversion rate each day"
          values={data.daily.map((day) =>
            overlayRate(day.shows, day.conversions),
          )}
          labels={labels}
          format={(value) => percent(value)}
        />
      </Tile>
      <Tile
        label="Closes"
        value={count(totals.closes)}
        hint={
          totals.shows
            ? `${percent(totals.closes / totals.shows, 0)} of shows`
            : "Closed without acting"
        }
      >
        <Sparkline
          label="Closes each day"
          values={data.daily.map((day) => day.closes)}
          labels={labels}
          neutral
        />
      </Tile>
    </div>
  );
}

function Daily({ data }: { data: OverlayResults }) {
  const series = (
    [
      ["shows", showsLabel],
      ["conversions", "Conversions"],
      ["closes", "Closes"],
    ] as const
  ).map(([id, name], index) => ({
    id,
    name,
    index,
    points: data.daily.map((day) => ({ x: shortDay(day.day), y: day[id] })),
  }));
  return (
    <div className="grid gap-2.5">
      <ChartLegend items={series} />
      <TrendChart
        label={`Shows, conversions and closes each day, last ${data.days} days`}
        series={series}
        format={count}
        height={200}
      />
    </div>
  );
}

type CloseRow = OverlayResults["closes"][number];

const splitCol = createDataTableColumnHelper<Split>();
const closeCol = createDataTableColumnHelper<CloseRow>();

function SplitTable({
  rows,
  heading,
  label,
  mono = false,
  searchable = false,
  empty,
}: {
  rows: Split[];
  heading: string;
  label: (key: string | null) => string;
  mono?: boolean;
  searchable?: boolean;
  empty: string;
}) {
  const columns = useMemo(
    () => [
      splitCol.accessor((row) => label(row.key), {
        id: "key",
        header: heading,
        cell: ({ row }) => (
          <span
            className={
              mono && row.original.key
                ? "font-mono text-[11px] text-foreground"
                : "text-foreground"
            }
          >
            {label(row.original.key)}
          </span>
        ),
      }),
      splitCol.accessor("shows", {
        header: () => <ShowsLabel short />,
        cell: (info) => (
          <span className="block text-right tabular-nums">
            {count(info.getValue())}
          </span>
        ),
      }),
      splitCol.accessor("conversions", {
        header: "Conversions",
        cell: (info) => (
          <span className="block text-right tabular-nums">
            {count(info.getValue())}
          </span>
        ),
      }),
      splitCol.accessor(
        (row) => (row.shows ? overlayRate(row.shows, row.conversions) : -1),
        {
          id: "rate",
          header: "Rate",
          cell: ({ row }) => (
            <span className="block text-right tabular-nums">
              {row.original.shows
                ? percent(
                    overlayRate(row.original.shows, row.original.conversions),
                  )
                : "—"}
            </span>
          ),
        },
      ),
    ],
    [heading, label, mono],
  );
  return (
    <div className="px-5 pb-5">
      <DataTable
        data={rows}
        columns={columns}
        getRowId={(row) => row.key ?? "unknown"}
        dense
        pageSize={10}
        hideFooterWhenSinglePage
        ariaLabel={heading}
        searchPlaceholder={searchable ? "Search pages…" : undefined}
        searchLabel={searchable ? `Search ${heading.toLowerCase()}` : undefined}
        globalFilterFn={
          searchable
            ? (row, query) => label(row.key).toLowerCase().includes(query)
            : undefined
        }
        emptyState={empty}
      />
    </div>
  );
}

function Closes({ data }: { data: OverlayResults }) {
  const total = data.totals.closes;
  const columns = useMemo(
    () => [
      closeCol.accessor(
        (row) =>
          row.how
            ? (overlayCloseHowLabels[row.how as OverlayCloseHow] ??
              capital(row.how))
            : "Not recorded",
        {
          id: "how",
          header: "Closed with",
          cell: (info) => (
            <span className="text-foreground">{info.getValue()}</span>
          ),
        },
      ),
      closeCol.accessor("closes", {
        header: "Closes",
        cell: (info) => (
          <span className="block text-right tabular-nums">
            {count(info.getValue())}
          </span>
        ),
      }),
      closeCol.accessor((row) => (total ? row.closes / total : -1), {
        id: "share",
        header: "Share",
        cell: ({ row }) => (
          <span className="block text-right tabular-nums">
            {total ? percent(row.original.closes / total, 0) : "—"}
          </span>
        ),
      }),
    ],
    [total],
  );
  return (
    <div className="px-5 pb-5">
      <DataTable
        data={data.closes}
        columns={columns}
        getRowId={(row) => row.how ?? "unknown"}
        dense
        pageSize={10}
        hideFooterWhenSinglePage
        ariaLabel="How it was closed"
        emptyState="Nobody has closed it in this window."
      />
    </div>
  );
}

function Answers({ data }: { data: OverlayResults }) {
  if (!data.forms.length)
    return (
      <p className="px-5 pb-5 text-muted-foreground">
        It has no form, so there are no answers to show.
      </p>
    );
  return (
    <div className="grid gap-5 px-5 pb-5">
      <ul className="grid gap-2">
        {data.forms.map((form) => (
          <li key={form.id} className="flex min-w-0 items-center gap-2.5">
            <span className="min-w-0 flex-1 truncate text-foreground">
              {form.name}
            </span>
            <Button size="sm" variant="secondary" asChild>
              <Link
                to="/admin/forms/$formId"
                params={{ formId: form.id }}
                search={{ tab: "submissions", overlay: data.id }}
              >
                <Inbox />
                Answers from this overlay
              </Link>
            </Button>
          </li>
        ))}
      </ul>
      {/* Its questions' NPS, CSAT and so on, from answers sent here (PRD 95). */}
      {data.forms.map((form) => (
        <FormScoresSection
          key={form.id}
          formId={form.id}
          days={data.days}
          overlayId={data.id}
          title={data.forms.length > 1 ? `Scores: ${form.name}` : "Scores"}
        />
      ))}
    </div>
  );
}

function Report({ data }: { data: OverlayResults }) {
  const nothing =
    !data.totals.shows && !data.totals.closes && !data.totals.conversions;
  const since = shortDay(data.daily[0]?.day ?? "");
  return (
    <>
      <div className="grid gap-2.5 p-5">
        <Tiles data={data} />
        <p className="text-(--fr-text-muted) text-[12px]">
          Since {since} (UTC), counted as{" "}
          <Link
            to="/admin/analytics"
            search={{ days: data.days as AnalyticsWindow }}
            className="underline underline-offset-2 hover:text-foreground"
          >
            Analytics
          </Link>{" "}
          counts them: only visitors who accepted analytics are counted.
        </p>
      </div>
      {nothing ? (
        <div className="grid justify-items-center gap-2 border-border border-t px-5 py-14 text-center">
          <BarChart3 className="size-5 text-(--fr-text-muted)" />
          <p className="font-[550] text-foreground">
            No shows in the last {data.days} days
          </p>
          <p className="max-w-[420px] text-muted-foreground leading-[1.6]">
            Once it's live and visitors see it, its shows, closes and
            conversions appear here, by day, page, device and source.
          </p>
        </div>
      ) : (
        <>
          <Section title="Each day">
            <div className="px-5 pb-5">
              <Daily data={data} />
            </div>
          </Section>
          <Section
            title="What opened it"
            hint="A link to it, its teaser, or what opened it by itself"
          >
            <SplitTable
              rows={data.triggers}
              heading="Opened by"
              label={(key) =>
                key
                  ? (overlayTriggerLabels[key as OverlayShowTrigger] ??
                    capital(key))
                  : "Not recorded"
              }
              empty="Nothing opened it in this window."
            />
          </Section>
          <Section title="Pages" hint="The 25 where it showed most">
            <SplitTable
              rows={data.pages}
              heading="Page"
              mono
              searchable
              label={(key) => key ?? "Not recorded"}
              empty="It hasn't shown on a page in this window."
            />
          </Section>
          <div className="grid lg:grid-cols-2">
            <Section title="Devices">
              <SplitTable
                rows={data.devices}
                heading="Device"
                label={(key) =>
                  key ? (deviceLabels[key] ?? capital(key)) : "Not recorded"
                }
                empty="No devices recorded in this window."
              />
            </Section>
            <Section title="Where visitors came from">
              <SplitTable
                rows={data.sources}
                heading="Source"
                label={(key) =>
                  key
                    ? capital(overlaySourceLabels[key as OverlaySource] ?? key)
                    : "Not recorded"
                }
                empty="No sources recorded in this window."
              />
            </Section>
          </div>
          <Section title="How it was closed">
            <Closes data={data} />
          </Section>
        </>
      )}
      <Section title="Answers" hint="Sent from its form, inside this overlay">
        <Answers data={data} />
      </Section>
    </>
  );
}

function Header({
  overlay,
  days,
  readOnly,
  onDays,
  onDelete,
}: {
  overlay: OverlaySummary | undefined;
  days: AnalyticsWindow;
  readOnly: boolean;
  onDays: (days: AnalyticsWindow) => void;
  onDelete: () => void;
}) {
  const status = overlay ? overlayStatusOf(overlay) : null;
  // A paywall (PRD 94) has no link: locks show it. Nor has one in place
  // (PRD 95), though its results are an overlay's.
  const popup = !overlay?.settings || isPopupKind(overlay.settings.kind);
  const paywall = overlay?.settings?.kind === "paywall";
  return (
    <div className="flex min-h-12.75 shrink-0 flex-wrap items-center gap-2.5 border-border border-b px-2.5 py-2">
      <Button variant="ghost" size="icon" asChild>
        <Link to="/admin/overlays" aria-label="All overlays">
          <ArrowLeft />
        </Link>
      </Button>
      {/* On a phone its name has the first row (with its status); the
          controls wrap under it. */}
      <div className="grid min-w-0 flex-1 max-sm:basis-[calc(100%-6rem)]">
        <h1 className="truncate font-[550] text-[12px] text-foreground">
          {overlay ? `Results: ${overlay.title}` : "Results"}
        </h1>
        {overlay && popup && (
          <span className="truncate font-mono text-(--fr-text-muted) text-[11px]">
            {overlayHref(overlay.name)}
          </span>
        )}
      </div>
      {status && (
        <Badge variant={overlayStatusBadge[status]}>
          {overlayStatusLabels[status]}
        </Badge>
      )}
      <Segmented
        type="single"
        aria-label="Window"
        value={String(days)}
        className="w-auto"
        onValueChange={(value) =>
          value && onDays(Number(value) as AnalyticsWindow)
        }
      >
        {analyticsWindows.map((window) => (
          <SegmentedItem
            key={window}
            value={String(window)}
            className="whitespace-nowrap px-2.5"
          >
            {window} days
          </SegmentedItem>
        ))}
      </Segmented>
      {overlay && (
        <>
          {!paywall && (
            <ExportLink
              href={`/api/admin/overlays/${encodeURIComponent(overlay.id)}/results/export?days=${days}`}
            >
              <Download />
              <span className="max-sm:sr-only">Export CSV</span>
            </ExportLink>
          )}
          {!readOnly && <PauseButton overlay={overlay} />}
          <OverlayActions
            overlay={overlay}
            readOnly={readOnly}
            onDelete={onDelete}
            results={false}
          />
        </>
      )}
    </div>
  );
}

export default function OverlayResultsPage() {
  const { overlayId } = useParams({ from: "/admin/overlays/$overlayId" });
  const search = useSearch({ from: "/admin/overlays/$overlayId" });
  const navigate = useNavigate({ from: "/admin/overlays/$overlayId" });
  const days: AnalyticsWindow = search.days ?? 30;
  const session = useQuery(sessionOptions);
  const readOnly = isReadOnly(session.data?.user.role);
  const list = useQuery(overlaysOptions);
  const overlay = list.data?.overlays.find((item) => item.id === overlayId);
  // A paywall's results are its own (PRD 94): clicks, subscriptions, revenue.
  const paywall = overlay?.settings?.kind === "paywall";
  const results = useQuery({
    ...overlayResultsOptions(overlayId, days),
    enabled: list.isSuccess && !paywall,
  });
  const [deleting, setDeleting] = useState<OverlaySummary | null>(null);
  const gone =
    (list.isSuccess && !overlay) ||
    (results.isError &&
      /doesn't exist|no such overlay/i.test(results.error.message));
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <Header
        overlay={overlay}
        days={days}
        readOnly={readOnly}
        onDays={(next) =>
          void navigate({
            search: (prev) => ({
              ...prev,
              days: next === 30 ? undefined : next,
            }),
            replace: true,
          })
        }
        onDelete={() => overlay && setDeleting(overlay)}
      />
      <div className="min-h-0 flex-1 overflow-auto">
        {gone ? (
          <div className="grid justify-items-center gap-3 px-5 py-16 text-center">
            <p className="font-[550] text-foreground">
              That overlay doesn't exist
            </p>
            <p className="text-muted-foreground">It may have been deleted.</p>
            <Button variant="secondary" asChild>
              <Link to="/admin/overlays">All overlays</Link>
            </Button>
          </div>
        ) : paywall ? (
          <PaywallReport id={overlayId} days={days} />
        ) : results.isError ? (
          <div className="p-5">
            <QueryError error={results.error} retry={() => results.refetch()} />
          </div>
        ) : list.isError ? (
          <div className="p-5">
            <QueryError error={list.error} retry={() => list.refetch()} />
          </div>
        ) : results.data ? (
          <div aria-busy={results.isPlaceholderData || undefined}>
            <Report data={results.data} />
          </div>
        ) : (
          <div className="p-5">
            <Loading />
          </div>
        )}
      </div>
      <DeleteOverlayDialog
        overlay={deleting}
        onClose={() => setDeleting(null)}
        onDeleted={() => void navigate({ to: "/admin/overlays" })}
      />
    </div>
  );
}
