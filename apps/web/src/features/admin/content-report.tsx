/*
 * Admin → Analytics → Content (PRD 38): which pages bring in strangers, send
 * them on, and end in sign-ups and payments, with stale pages flagged. The
 * funnel follows visitors from their first visit; choosing a page narrows it
 * to visitors who first landed there. Every number comes from the server.
 */
import type {
  AnalyticsContent,
  AnalyticsWindow,
  ContentPage,
} from "@repo/contracts";
import {
  Badge,
  Button,
  createDataTableColumnHelper,
  DataTable,
  Segmented,
  SegmentedItem,
} from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { X } from "lucide-react";
import { useMemo, useRef } from "react";
import { Loading, QueryError } from "../../components/query-state";
import { type ContentSort, contentOptions } from "../analytics/queries";
import { formatDate } from "../billing/copy";
import { count, percent } from "../experiments/queries";

const share = (part: number, whole: number) =>
  whole ? percent(part / whole, 0) : "—";

/** "7 months", "1 year": how long a stale page has gone unchanged. */
export function staleFor(days: number) {
  const months = Math.round(days / 30.44);
  if (months < 12) return `${months} months`;
  const years = Math.floor(months / 12);
  return years === 1 ? "1 year" : `${years} years`;
}

export function Step({
  label,
  value,
  of,
  hint,
}: {
  label: string;
  value: number;
  of: number;
  hint: string;
}) {
  const width = of ? Math.max(value ? 2 : 0, (value / of) * 100) : 0;
  return (
    <li className="grid min-w-0 content-start gap-1 rounded-(--fr-radius) bg-(--fr-input) px-3 pt-2.5 pb-3">
      <span className="text-(--fr-text-muted)">{label}</span>
      <span className="flex items-baseline gap-2">
        <span className="font-[550] text-[18px] text-foreground tabular-nums leading-6">
          {count(value)}
        </span>
        {of > 0 && value !== of && (
          <span className="text-(--fr-text-muted) tabular-nums">
            {share(value, of)}
          </span>
        )}
      </span>
      <span
        aria-hidden
        className="mt-1.5 h-1 overflow-hidden rounded-full bg-muted"
      >
        <span
          className="block h-full rounded-full bg-tint transition-[width] duration-500"
          style={{ width: `${width}%` }}
        />
      </span>
      <span className="pt-1 text-(--fr-text-muted)">{hint}</span>
    </li>
  );
}

function Funnel({
  data,
  onClear,
}: {
  data: AnalyticsContent;
  onClear: () => void;
}) {
  const { funnel } = data;
  const skipped = funnel.landed - funnel.tookStep;
  const compare =
    funnel.tookStep > 0 && skipped > 0
      ? `Visitors who tried a tool, booked a call or took a download or the newsletter signed up ${share(funnel.signedUpAfterStep, funnel.tookStep)} of the time, against ${share(funnel.signedUpWithoutStep, skipped)} for those who didn't.`
      : null;
  return (
    <div className="grid gap-2.5">
      <div className="flex min-h-7 flex-wrap items-center gap-2">
        {data.page ? (
          <>
            <span className="text-(--fr-text-muted)">
              Visitors who first landed on
            </span>
            <span className="inline-flex items-center gap-1 rounded-sm bg-tint-dimmed py-0.5 pr-0.5 pl-1.5 font-mono text-[11px] text-tint">
              {data.page}
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="size-5 text-tint"
                aria-label="Show every landing page"
                onClick={onClear}
              >
                <X />
              </Button>
            </span>
          </>
        ) : (
          <span className="text-(--fr-text-muted)">
            Every first visit in the window. Choose a page below to see only
            visitors who landed there.
          </span>
        )}
      </div>
      <ol
        aria-label="From first visit to paying"
        className="grid grid-cols-4 gap-2.5 max-xl:grid-cols-2 max-sm:grid-cols-1"
      >
        <Step
          label="First visits"
          value={funnel.landed}
          of={funnel.landed}
          hint="New visitors, counted once"
        />
        <Step
          label="Took a step"
          value={funnel.tookStep}
          of={funnel.landed}
          hint="Used a tool, booked, downloaded or subscribed"
        />
        <Step
          label="Signed up"
          value={funnel.signedUp}
          of={funnel.landed}
          hint="Made an account, any time since"
        />
        <Step
          label="Paying"
          value={funnel.paid}
          of={funnel.landed}
          hint="Their organisation paid an invoice"
        />
      </ol>
      {compare && <p className="text-foreground">{compare}</p>}
    </div>
  );
}

const sortLabels: Record<ContentSort, string> = {
  value: "Value",
  new: "New visitors",
  stale: "Needs a look",
};

function sorted(pages: ContentPage[], sort: ContentSort) {
  if (sort === "value") return pages;
  const list = [...pages];
  if (sort === "new")
    list.sort(
      (a, b) => b.newVisitors - a.newVisitors || b.sessions - a.sessions,
    );
  else
    list.sort(
      (a, b) =>
        (b.staleDays ?? -1) - (a.staleDays ?? -1) ||
        Number(b.falling) - Number(a.falling) ||
        a.path.localeCompare(b.path),
    );
  return list;
}

function PageCell({ page }: { page: ContentPage }) {
  return (
    <div className="grid min-w-0 gap-0.5">
      {page.title && (
        <span className="truncate text-foreground">{page.title}</span>
      )}
      <span className="flex min-w-0 flex-wrap items-center gap-1.5">
        <span className="truncate font-mono text-(--fr-text-muted) text-[11px]">
          {page.path}
        </span>
        {page.kind === "answer" && <Badge variant="outline">Answer</Badge>}
        {page.falling && (
          <Badge
            variant="warning"
            title={`${count(page.newVisitors)} new visitors, down from ${count(page.earlierVisitors)} in the window before`}
          >
            Falling ·{" "}
            {share(
              page.earlierVisitors - page.newVisitors,
              page.earlierVisitors,
            )}{" "}
            fewer
          </Badge>
        )}
        {page.staleDays !== null && (
          <Badge
            variant="warning"
            title={
              page.updatedAt
                ? `Last changed ${formatDate(page.updatedAt)}`
                : undefined
            }
          >
            Stale · {staleFor(page.staleDays)}
          </Badge>
        )}
      </span>
    </div>
  );
}

const contentCol = createDataTableColumnHelper<ContentPage>();

const contentColumns = [
  contentCol.accessor((row) => row.title ?? row.path, {
    id: "page",
    header: "Page",
    cell: ({ row }) => <PageCell page={row.original} />,
  }),
  contentCol.accessor("newVisitors", {
    header: "New visitors",
    cell: (info) => (
      <span className="block text-right tabular-nums">
        {count(info.getValue())}
      </span>
    ),
  }),
  contentCol.accessor(
    (row) => (row.sessions ? row.nextSteps / row.sessions : -1),
    {
      id: "wentOn",
      header: "Went on",
      cell: ({ row }) => {
        const page = row.original;
        return (
          <span
            className="block text-right tabular-nums"
            title={`${count(page.nextSteps)} of ${count(page.sessions)} sessions clicked through or took a step`}
          >
            {share(page.nextSteps, page.sessions)}
          </span>
        );
      },
    },
  ),
  contentCol.accessor((row) => (row.sessions ? row.exits / row.sessions : -1), {
    id: "exitRate",
    header: "Exit rate",
    cell: ({ row }) => {
      const page = row.original;
      return (
        <span
          className="block text-right tabular-nums"
          title={`${count(page.exits)} of ${count(page.sessions)} sessions ended here`}
        >
          {share(page.exits, page.sessions)}
        </span>
      );
    },
  }),
  contentCol.accessor("signUps", {
    header: "Sign-ups",
    cell: (info) => (
      <span className="block text-right tabular-nums">
        {count(info.getValue())}
      </span>
    ),
  }),
  contentCol.accessor("paid", {
    header: "Paying",
    cell: (info) => {
      const paid = info.getValue();
      return (
        <span className="block text-right tabular-nums">
          {paid ? (
            <span className="font-[550] text-success">{count(paid)}</span>
          ) : (
            "0"
          )}
        </span>
      );
    },
  }),
  contentCol.accessor((row) => row.updatedAt ?? "", {
    id: "updatedAt",
    header: "Changed",
    cell: ({ row }) => (
      <span className="block text-right text-(--fr-text-muted) tabular-nums">
        {row.original.updatedAt ? formatDate(row.original.updatedAt) : "—"}
      </span>
    ),
  }),
];

function Pages({
  data,
  sort,
  onPage,
}: {
  data: AnalyticsContent;
  sort: ContentSort;
  onPage: (path: string) => void;
}) {
  const pages = useMemo(() => sorted(data.pages, sort), [data.pages, sort]);
  return (
    <div className="px-5">
      <DataTable
        data={pages}
        columns={contentColumns}
        getRowId={(row) => row.path}
        dense
        pageSize={10}
        hideFooterWhenSinglePage
        ariaLabel="Pages"
        searchPlaceholder="Search pages…"
        searchLabel="Search pages"
        globalFilterFn={(row, query) =>
          row.path.toLowerCase().includes(query) ||
          (row.title ?? "").toLowerCase().includes(query)
        }
        onRowClick={(row) => onPage(row.path)}
        isRowSelected={(row) => data.page === row.path}
        emptyState="Nothing to report yet. Pages show here once they're published or visited."
      />
    </div>
  );
}

export function ContentView({
  days,
  page,
  sort,
  onPage,
  onSort,
}: {
  days: AnalyticsWindow;
  page?: string;
  sort: ContentSort;
  onPage: (page: string | undefined) => void;
  onSort: (sort: ContentSort) => void;
}) {
  const report = useQuery(contentOptions(days, page));
  const top = useRef<HTMLDivElement>(null);
  if (report.isError)
    return (
      <div className="p-5">
        <QueryError error={report.error} retry={() => report.refetch()} />
      </div>
    );
  const data = report.data;
  if (!data)
    return (
      <div className="p-5">
        <Loading />
      </div>
    );
  const stale = data.pages.filter((item) => item.staleDays !== null).length;
  const falling = data.pages.filter((item) => item.falling).length;
  return (
    <>
      <div ref={top} className="grid scroll-mt-4 gap-6 p-5">
        <Funnel data={data} onClear={() => onPage(undefined)} />
      </div>
      <section aria-label="Pages" className="border-border border-t">
        <div className="grid gap-1 px-5 py-2.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="font-[550] text-foreground">Pages</h2>
            <Segmented
              type="single"
              aria-label="Sort pages"
              value={sort}
              className="ml-auto w-auto"
              onValueChange={(value) => value && onSort(value as ContentSort)}
            >
              {(Object.keys(sortLabels) as ContentSort[]).map((key) => (
                <SegmentedItem
                  key={key}
                  value={key}
                  className="whitespace-nowrap px-2.5"
                >
                  {sortLabels[key]}
                </SegmentedItem>
              ))}
            </Segmented>
          </div>
          <p className="text-(--fr-text-muted)">
            Sign-ups and payments are credited to the page each customer first
            landed on.
            {stale > 0 &&
              ` ${stale} published ${stale === 1 ? "page hasn't" : "pages haven't"} changed in ${data.staleAfterDays} days.`}
            {falling > 0 &&
              ` ${falling} ${falling === 1 ? "page brings" : "pages bring"} in half the new visitors or fewer than in the window before.`}
          </p>
        </div>
        <Pages
          data={data}
          sort={sort}
          onPage={(path) => {
            onPage(path === data.page ? undefined : path);
            top.current?.scrollIntoView({ behavior: "smooth", block: "start" });
          }}
        />
        <p className="px-5 py-4 text-(--fr-text-muted)">
          New visitors arrived on the page for the first time. Went on is the
          share of sessions that clicked to another page or took a step there;
          exit rate is the share that ended on it. A page is stale after{" "}
          {data.staleAfterDays} days without a change, and falling when its new
          visitors halve against the window before.
        </p>
      </section>
    </>
  );
}
