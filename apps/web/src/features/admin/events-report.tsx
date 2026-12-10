/*
 * Admin → Analytics → Events (PRD 147, part C3): ticket sales across every
 * event in the window (by day, source, campaign and discount), the
 * check-in of the events that ended in it, and a row per event that sold
 * or took place in it, opening its Report tab. Counts and money only.
 */
import {
  type AnalyticsWindow,
  type EventsReport,
  formatPrice,
} from "@repo/contracts";
import { Table, TableBody, TableCell, TableHead, TableHeader } from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { Loading, QueryError } from "../../components/query-state";
import {
  CampaignsTable,
  DiscountsTable,
  ReportSection,
  ReportTotals,
  SalesChart,
  SourcesTable,
} from "../events/admin/report";
import { eventsReportOptions } from "../events/report-queries";
import { count, percent } from "../experiments/queries";
import { ClickableRow, EmptyRow } from "./list";

const when = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });

function Events({ data }: { data: EventsReport }) {
  const navigate = useNavigate();
  return (
    <Table>
      <TableHeader>
        <tr>
          <TableHead>Event</TableHead>
          <TableHead className="w-28 max-md:hidden">Date</TableHead>
          <TableHead className="w-24 text-right">Sold</TableHead>
          <TableHead className="w-28 text-right">Revenue</TableHead>
          <TableHead className="w-28 text-right max-sm:hidden">
            Checked in
          </TableHead>
        </tr>
      </TableHeader>
      <TableBody>
        {data.events.length === 0 ? (
          <EmptyRow columns={5}>No ticketed events in this window.</EmptyRow>
        ) : (
          data.events.map((event) => (
            <ClickableRow
              key={event.id}
              onActivate={() =>
                void navigate({
                  to: "/admin/events/$eventId",
                  params: { eventId: event.id },
                  search: { tab: "report" },
                })
              }
            >
              <TableCell className="max-w-0 truncate text-foreground">
                {event.title}
              </TableCell>
              <TableCell className="tabular-nums max-md:hidden">
                {when(event.startsAt)}
              </TableCell>
              <TableCell className="text-right tabular-nums">
                {count(event.tickets)}
              </TableCell>
              <TableCell className="text-right tabular-nums">
                {formatPrice(event.revenue, data.currency)}
              </TableCell>
              <TableCell className="text-right tabular-nums max-sm:hidden">
                {event.checkIn.rate === null
                  ? "—"
                  : event.ended
                    ? percent(event.checkIn.rate, 0)
                    : `${count(event.checkIn.checkedIn)} so far`}
              </TableCell>
            </ClickableRow>
          ))
        )}
      </TableBody>
    </Table>
  );
}

export function EventsView({ days }: { days: AnalyticsWindow }) {
  const report = useQuery(eventsReportOptions(days));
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
  return (
    <div data-testid="events-report">
      <div className="grid gap-6 p-5">
        <ReportTotals data={data} checkInHint="No event ended in this window" />
        <SalesChart
          data={data}
          label={`Tickets sold each day, last ${data.window} days`}
        />
        <p className="text-(--fr-text-muted)">
          Tickets sold in the window that are valid now; checked in counts the
          events that ended in it.
        </p>
      </div>
      <ReportSection
        title="Events"
        hint="Those that sold or took place in the window; check-in over each one's whole sale"
      >
        <Events data={data} />
      </ReportSection>
      <ReportSection
        title="Where buyers came from"
        hint="Their visit's UTM source, else the site that sent them, else their first visit"
      >
        <SourcesTable data={data} />
      </ReportSection>
      <CampaignsTable data={data} />
      <ReportSection
        title="Discounts"
        hint="Codes and the group discount; money off counts paid orders"
      >
        <DiscountsTable data={data} />
      </ReportSection>
    </div>
  );
}
