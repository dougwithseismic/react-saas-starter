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
import { createDataTableColumnHelper, DataTable } from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useMemo } from "react";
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

const when = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });

type EventRow = EventsReport["events"][number];
const eventCol = createDataTableColumnHelper<EventRow>();

function Events({ data }: { data: EventsReport }) {
  const navigate = useNavigate();
  const columns = useMemo(
    () => [
      eventCol.accessor("title", {
        header: "Event",
        cell: (info) => (
          <span className="text-foreground">{info.getValue()}</span>
        ),
      }),
      eventCol.accessor("startsAt", {
        header: "Date",
        cell: (info) => (
          <span className="whitespace-nowrap tabular-nums">
            {when(info.getValue())}
          </span>
        ),
      }),
      eventCol.accessor("tickets", {
        header: "Sold",
        cell: (info) => (
          <span className="block text-right tabular-nums">
            {count(info.getValue())}
          </span>
        ),
      }),
      eventCol.accessor("revenue", {
        header: "Revenue",
        cell: (info) => (
          <span className="block text-right tabular-nums">
            {formatPrice(info.getValue(), data.currency)}
          </span>
        ),
      }),
      eventCol.accessor((row) => row.checkIn.rate ?? -1, {
        id: "checkIn",
        header: "Checked in",
        cell: ({ row }) => {
          const event = row.original;
          return (
            <span className="block text-right tabular-nums">
              {event.checkIn.rate === null
                ? "—"
                : event.ended
                  ? percent(event.checkIn.rate, 0)
                  : `${count(event.checkIn.checkedIn)} so far`}
            </span>
          );
        },
      }),
    ],
    [data.currency],
  );
  return (
    <div className="px-5 pb-5">
      <DataTable
        data={data.events}
        columns={columns}
        getRowId={(row) => row.id}
        dense
        pageSize={10}
        hideFooterWhenSinglePage
        ariaLabel="Events"
        searchPlaceholder="Search events…"
        searchLabel="Search events"
        globalFilterFn={(row, query) => row.title.toLowerCase().includes(query)}
        onRowClick={(event) =>
          void navigate({
            to: "/admin/events/$eventId",
            params: { eventId: event.id },
            search: { tab: "report" },
          })
        }
        emptyState="No ticketed events in this window."
      />
    </div>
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
