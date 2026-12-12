/*
 * Admin → Analytics → Links (PRD 148): the short links people followed most
 * in the window, and the ones that brought in the most (sign-ups,
 * subscriptions and orders within 30 days of the click, last click wins,
 * revenue less refunds). Each row opens the link's own stats.
 */
import type { AnalyticsWindow, LinksReport } from "@repo/contracts";
import { createDataTableColumnHelper, DataTable } from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { Loading, QueryError } from "../../components/query-state";
import { count } from "../experiments/queries";
import { linksReportOptions } from "../links/queries";
import { linkPath, moneyText, linkName as name } from "../links/shared";
import { Tile } from "./list";

type ClicksRow = LinksReport["byClicks"][number];
type RevenueRow = LinksReport["byRevenue"][number];

const clicksCol = createDataTableColumnHelper<ClicksRow>();
const revenueCol = createDataTableColumnHelper<RevenueRow>();

const clicksColumns = [
  clicksCol.accessor((row) => name(row), {
    id: "link",
    header: "Most followed",
    cell: ({ row }) => {
      const item = row.original;
      return (
        <span className="grid min-w-0">
          <span className="truncate text-foreground">{name(item)}</span>
          {name(item) !== linkPath(item) && (
            <span className="truncate font-mono text-(--fr-text-muted) text-[11px]">
              {linkPath(item)}
            </span>
          )}
        </span>
      );
    },
  }),
  clicksCol.accessor("clicks", {
    header: "Clicks",
    cell: (info) => (
      <span className="block text-right tabular-nums">
        {count(info.getValue())}
      </span>
    ),
  }),
  clicksCol.accessor("scans", {
    header: "Scans",
    cell: (info) => (
      <span className="block text-right tabular-nums">
        {count(info.getValue())}
      </span>
    ),
  }),
  clicksCol.accessor("unique", {
    header: "People",
    cell: (info) => (
      <span className="block text-right tabular-nums">
        {count(info.getValue())}
      </span>
    ),
  }),
];

const revenueColumns = [
  revenueCol.accessor((row) => name(row), {
    id: "link",
    header: "Brought in the most",
    cell: ({ row }) => (
      <span className="text-foreground">{name(row.original)}</span>
    ),
  }),
  revenueCol.accessor("signups", {
    header: "Sign-ups",
    cell: (info) => (
      <span className="block text-right tabular-nums">
        {count(info.getValue())}
      </span>
    ),
  }),
  revenueCol.accessor((row) => row.orders + row.subscriptions, {
    id: "orders",
    header: "Orders",
    cell: (info) => (
      <span className="block text-right tabular-nums">
        {count(info.getValue())}
      </span>
    ),
  }),
  revenueCol.accessor(
    (row) => row.revenue.reduce((sum, entry) => sum + entry.amount, 0),
    {
      id: "revenue",
      header: "Revenue",
      cell: ({ row }) => (
        <span className="block text-right tabular-nums">
          {moneyText(row.original.revenue)}
        </span>
      ),
    },
  ),
];

function Tables({ data }: { data: LinksReport }) {
  const go = useNavigate();
  const open = (id: string) =>
    void go({ to: "/admin/links/$linkId/stats", params: { linkId: id } });
  return (
    <div className="grid grid-cols-2 gap-x-6 gap-y-4 max-xl:grid-cols-1">
      <section aria-label="Most followed" className="min-w-0">
        <DataTable
          data={data.byClicks}
          columns={clicksColumns}
          getRowId={(row) => row.id}
          dense
          pageSize={10}
          hideFooterWhenSinglePage
          ariaLabel="Most followed"
          searchPlaceholder="Search links…"
          searchLabel="Search most followed links"
          globalFilterFn={(row, query) =>
            name(row).toLowerCase().includes(query) ||
            linkPath(row).toLowerCase().includes(query)
          }
          onRowClick={(row) => open(row.id)}
          emptyState="No visits through links yet."
        />
      </section>
      <section aria-label="Brought in the most" className="min-w-0">
        <DataTable
          data={data.byRevenue}
          columns={revenueColumns}
          getRowId={(row) => row.id}
          dense
          pageSize={10}
          hideFooterWhenSinglePage
          ariaLabel="Brought in the most"
          searchPlaceholder="Search links…"
          searchLabel="Search top revenue links"
          globalFilterFn={(row, query) =>
            name(row).toLowerCase().includes(query) ||
            linkPath(row).toLowerCase().includes(query)
          }
          onRowClick={(row) => open(row.id)}
          emptyState="Nothing bought or signed up for through a link yet."
        />
      </section>
    </div>
  );
}

export function LinksView({ days }: { days: AnalyticsWindow }) {
  const report = useQuery(linksReportOptions(days));
  if (report.isError)
    return (
      <div className="p-5">
        <QueryError error={report.error} retry={() => report.refetch()} />
      </div>
    );
  if (!report.data)
    return (
      <div className="p-5">
        <Loading />
      </div>
    );
  const { totals } = report.data;
  return (
    <div className="grid gap-6 p-5">
      <div className="grid grid-cols-4 gap-2.5 max-xl:grid-cols-2">
        <Tile
          label="Clicks"
          value={count(totals.clicks)}
          hint="Short links opened"
        />
        <Tile
          label="Scans"
          value={count(totals.scans)}
          hint="QR codes scanned"
        />
        <Tile
          label="Sign-ups and orders"
          value={count(totals.signups + totals.subscriptions + totals.orders)}
          hint="Within 30 days of a click"
        />
        <Tile
          label="Revenue"
          value={moneyText(totals.revenue)}
          hint="Less refunds"
        />
      </div>
      <Tables data={report.data} />
      <p className="text-(--fr-text-muted)">
        A sign-up or order counts for the link someone followed last, within 30
        days before it. Bots, link previews and admins aren't counted.
      </p>
    </div>
  );
}
