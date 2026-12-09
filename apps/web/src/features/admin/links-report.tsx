/*
 * Admin → Analytics → Links (PRD 148): the short links people followed most
 * in the window, and the ones that brought in the most (sign-ups,
 * subscriptions and orders within 30 days of the click, last click wins,
 * revenue less refunds). Each row opens the link's own stats.
 */
import type { AnalyticsWindow, LinksReport } from "@repo/contracts";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { Loading, QueryError } from "../../components/query-state";
import { count } from "../experiments/queries";
import { linksReportOptions } from "../links/queries";
import { moneyText } from "../links/shared";
import { ClickableRow, EmptyRow, Tile } from "./list";

const name = (row: { key: string; title: string }) =>
  row.title || `/go/${row.key}`;

function Tables({ data }: { data: LinksReport }) {
  const go = useNavigate();
  const open = (id: string) =>
    void go({ to: "/admin/links/$linkId/stats", params: { linkId: id } });
  return (
    <div className="grid grid-cols-2 gap-x-6 gap-y-4 max-xl:grid-cols-1">
      <section aria-label="Most followed" className="min-w-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Most followed</TableHead>
              <TableHead className="w-20 text-right">Clicks</TableHead>
              <TableHead className="w-20 text-right">Scans</TableHead>
              <TableHead className="w-20 text-right max-sm:hidden">
                People
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.byClicks.length === 0 ? (
              <EmptyRow columns={4}>No visits through links yet.</EmptyRow>
            ) : (
              data.byClicks.map((row) => (
                <ClickableRow key={row.id} onActivate={() => open(row.id)}>
                  <TableCell className="max-w-0">
                    <span className="grid min-w-0">
                      <span className="truncate text-foreground">
                        {name(row)}
                      </span>
                      {row.title && (
                        <span className="truncate font-mono text-(--fr-text-muted) text-[11px]">
                          /go/{row.key}
                        </span>
                      )}
                    </span>
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {count(row.clicks)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {count(row.scans)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums max-sm:hidden">
                    {count(row.unique)}
                  </TableCell>
                </ClickableRow>
              ))
            )}
          </TableBody>
        </Table>
      </section>
      <section aria-label="Brought in the most" className="min-w-0">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Brought in the most</TableHead>
              <TableHead className="w-20 text-right max-sm:hidden">
                Sign-ups
              </TableHead>
              <TableHead className="w-20 text-right max-sm:hidden">
                Orders
              </TableHead>
              <TableHead className="w-28 text-right">Revenue</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.byRevenue.length === 0 ? (
              <EmptyRow columns={4}>
                Nothing bought or signed up for through a link yet.
              </EmptyRow>
            ) : (
              data.byRevenue.map((row) => (
                <ClickableRow key={row.id} onActivate={() => open(row.id)}>
                  <TableCell className="max-w-0 truncate text-foreground">
                    {name(row)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums max-sm:hidden">
                    {count(row.signups)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums max-sm:hidden">
                    {count(row.orders + row.subscriptions)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {moneyText(row.revenue)}
                  </TableCell>
                </ClickableRow>
              ))
            )}
          </TableBody>
        </Table>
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
      <div className="grid grid-cols-4 gap-2.5 max-xl:grid-cols-2 max-sm:grid-cols-1">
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
