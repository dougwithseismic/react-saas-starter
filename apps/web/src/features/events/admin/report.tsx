/*
 * An event's Report tab (PRD 147, part C3), and the sections Admin →
 * Analytics → Events shares with it: tickets sold and revenue, sales by
 * day, by tier, by discount and by where buyers came from, door sales, and
 * the check-in rate with no-shows once it has ended. Every number is the
 * server's; nobody's name is in it, so the demo viewer reads it too.
 */
import {
  type AdminCommunityEvent,
  type EventReport,
  type EventsReport,
  formatPrice,
} from "@repo/contracts";
import { createDataTableColumnHelper, DataTable, TrendChart } from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { Download } from "lucide-react";
import { type ReactNode, useMemo } from "react";
import { Loading, QueryError } from "../../../components/query-state";
import { ExportLink } from "../../admin/export-link";
import { Tile } from "../../admin/list";
import { count, percent, shortDay } from "../../experiments/queries";
import { eventReportCsvHref, eventReportOptions } from "../report-queries";

type Sections = Pick<
  EventReport,
  "currency" | "totals" | "days" | "discounts" | "sources" | "campaigns"
> & { checkIn: EventReport["checkIn"] | EventsReport["checkIn"] };

const discountCol =
  createDataTableColumnHelper<Sections["discounts"][number]>();
const sourceCol = createDataTableColumnHelper<Sections["sources"][number]>();
const campaignCol =
  createDataTableColumnHelper<Sections["campaigns"][number]>();
const tierCol = createDataTableColumnHelper<EventReport["tiers"][number]>();

const viaWords: Record<EventReport["sources"][number]["via"], string> = {
  utm: "UTM source",
  referrer: "Referring site",
  first_visit: "First visit",
  direct: "No source",
  door: "Door sale",
};

const rateText = (rate: number | null) =>
  rate === null ? "—" : percent(rate, 0);

/** A titled block of the report, with what it counts beside the title. */
export function ReportSection({
  title,
  hint,
  children,
}: {
  title: string;
  hint?: ReactNode;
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

/** Tickets, revenue, orders and check-in, as tiles. */
export function ReportTotals({
  data,
  checkInHint,
}: {
  data: Sections;
  checkInHint: string;
}) {
  const { totals, checkIn, currency } = data;
  return (
    <div className="grid grid-cols-4 gap-2.5 max-xl:grid-cols-2 max-sm:grid-cols-1">
      <Tile
        label="Tickets sold"
        value={count(totals.tickets)}
        hint={
          totals.free
            ? `${count(totals.free)} free · ${count(totals.door.tickets)} at the door`
            : `${count(totals.door.tickets)} at the door`
        }
      />
      <Tile
        label="Revenue"
        value={formatPrice(totals.revenue, currency)}
        hint={
          totals.refunded
            ? `Less ${formatPrice(totals.refunded, currency)} refunded`
            : "Tickets and booking fees, less refunds"
        }
      />
      <Tile
        label="Orders"
        value={count(totals.orders)}
        hint={
          totals.orders
            ? `${formatPrice(Math.round(totals.revenue / totals.orders), currency)} on average`
            : "Paid, online or at the door"
        }
      />
      <Tile
        label="Checked in"
        value={rateText(checkIn.rate)}
        hint={
          checkIn.noShows === null
            ? checkInHint
            : `${count(checkIn.checkedIn)} of ${count(checkIn.valid)} · ${count(checkIn.noShows)} no-show${checkIn.noShows === 1 ? "" : "s"}`
        }
      />
    </div>
  );
}

/** Tickets sold each day. */
export function SalesChart({ data, label }: { data: Sections; label: string }) {
  if (data.days.length < 2) return null;
  return (
    <TrendChart
      label={label}
      series={[
        {
          id: "tickets",
          name: "Tickets",
          index: 0,
          points: data.days.map((day) => ({
            x: shortDay(day.day),
            y: day.tickets,
          })),
        },
      ]}
      format={count}
      height={180}
    />
  );
}

export function DiscountsTable({ data }: { data: Sections }) {
  const columns = useMemo(
    () => [
      discountCol.accessor("code", {
        header: "Discount",
        cell: ({ row }) => {
          const discount = row.original;
          return (
            <span className="text-foreground">
              {discount.group ? (
                discount.code
              ) : (
                <span className="font-mono">{discount.code}</span>
              )}
            </span>
          );
        },
      }),
      discountCol.accessor("tickets", {
        header: () => <span className="block text-right">Tickets</span>,
        cell: (info) => (
          <span className="block text-right tabular-nums">
            {count(info.getValue())}
          </span>
        ),
      }),
      discountCol.accessor("orders", {
        header: () => <span className="block text-right">Orders</span>,
        cell: (info) => (
          <span className="block text-right tabular-nums">
            {count(info.getValue())}
          </span>
        ),
      }),
      discountCol.accessor("off", {
        header: () => <span className="block text-right">Money off</span>,
        cell: (info) => (
          <span className="block text-right tabular-nums">
            {info.getValue()
              ? formatPrice(info.getValue(), data.currency)
              : "—"}
          </span>
        ),
      }),
    ],
    [data.currency],
  );
  return (
    <div className="px-5 pb-4">
      <DataTable
        data={data.discounts}
        columns={columns}
        getRowId={(discount) => discount.code}
        dense
        pageSize={10}
        hideFooterWhenSinglePage
        ariaLabel="Discounts"
        emptyState="No discounts used."
      />
    </div>
  );
}

export function SourcesTable({ data }: { data: Sections }) {
  const columns = useMemo(
    () => [
      sourceCol.accessor("source", {
        header: "Source",
        cell: ({ row }) => {
          const source = row.original;
          return (
            <span>
              <span className="text-foreground">{source.source}</span>{" "}
              <span className="text-(--fr-text-muted)">
                {source.via === "direct" || source.via === "door"
                  ? null
                  : viaWords[source.via]}
              </span>
            </span>
          );
        },
      }),
      sourceCol.accessor("tickets", {
        header: () => <span className="block text-right">Tickets</span>,
        cell: (info) => (
          <span className="block text-right tabular-nums">
            {count(info.getValue())}
          </span>
        ),
      }),
      sourceCol.accessor("orders", {
        header: () => <span className="block text-right">Orders</span>,
        cell: (info) => (
          <span className="block text-right tabular-nums">
            {count(info.getValue())}
          </span>
        ),
      }),
      sourceCol.accessor("revenue", {
        header: () => <span className="block text-right">Revenue</span>,
        cell: (info) => (
          <span className="block text-right tabular-nums">
            {formatPrice(info.getValue(), data.currency)}
          </span>
        ),
      }),
    ],
    [data.currency],
  );
  return (
    <div className="px-5 pb-4">
      <DataTable
        data={data.sources}
        columns={columns}
        getRowId={(source) => `${source.via}:${source.source}`}
        dense
        pageSize={10}
        hideFooterWhenSinglePage
        ariaLabel="Where buyers came from"
        emptyState="No sales yet."
      />
    </div>
  );
}

export function CampaignsTable({ data }: { data: Sections }) {
  const columns = useMemo(
    () => [
      campaignCol.accessor("campaign", {
        header: "Campaign",
        cell: (info) => (
          <span className="text-foreground">{info.getValue()}</span>
        ),
      }),
      campaignCol.accessor("tickets", {
        header: () => <span className="block text-right">Tickets</span>,
        cell: (info) => (
          <span className="block text-right tabular-nums">
            {count(info.getValue())}
          </span>
        ),
      }),
      campaignCol.accessor("orders", {
        header: () => <span className="block text-right">Orders</span>,
        cell: (info) => (
          <span className="block text-right tabular-nums">
            {count(info.getValue())}
          </span>
        ),
      }),
      campaignCol.accessor("revenue", {
        header: () => <span className="block text-right">Revenue</span>,
        cell: (info) => (
          <span className="block text-right tabular-nums">
            {formatPrice(info.getValue(), data.currency)}
          </span>
        ),
      }),
    ],
    [data.currency],
  );
  if (!data.campaigns.length) return null;
  return (
    <ReportSection title="Campaigns" hint="By the UTM campaign tag">
      <div className="px-5 pb-4">
        <DataTable
          data={data.campaigns}
          columns={columns}
          getRowId={(campaign) => campaign.campaign}
          dense
          pageSize={10}
          hideFooterWhenSinglePage
          ariaLabel="Campaigns"
        />
      </div>
    </ReportSection>
  );
}

function TiersTable({ data }: { data: EventReport }) {
  const columns = useMemo(
    () => [
      tierCol.accessor("name", {
        header: "Tier",
        cell: (info) => (
          <span className="text-foreground">{info.getValue()}</span>
        ),
      }),
      tierCol.accessor("tickets", {
        header: () => <span className="block text-right">Sold</span>,
        cell: (info) => (
          <span className="block text-right tabular-nums">
            {count(info.getValue())}
          </span>
        ),
      }),
      tierCol.accessor("revenue", {
        header: () => <span className="block text-right">Revenue</span>,
        cell: (info) => (
          <span className="block text-right tabular-nums">
            {formatPrice(info.getValue(), data.currency)}
          </span>
        ),
      }),
      tierCol.accessor("checkedIn", {
        header: () => <span className="block text-right">Checked in</span>,
        cell: ({ row }) => {
          const tier = row.original;
          return (
            <span className="block text-right tabular-nums">
              {tier.tickets
                ? `${count(tier.checkedIn)} (${percent(tier.checkedIn / tier.tickets, 0)})`
                : "—"}
            </span>
          );
        },
      }),
    ],
    [data.currency],
  );
  return (
    <div className="px-5 pb-4">
      <DataTable
        data={data.tiers}
        columns={columns}
        getRowId={(tier) => tier.id}
        dense
        pageSize={10}
        hideFooterWhenSinglePage
        ariaLabel="Tiers"
        emptyState="No ticket tiers yet."
      />
    </div>
  );
}

export function EventReportTab({ event }: { event: AdminCommunityEvent }) {
  const report = useQuery(eventReportOptions(event.id));
  if (report.isError)
    return <QueryError error={report.error} retry={() => report.refetch()} />;
  const data = report.data;
  if (!data) return <Loading />;
  return (
    <div className="-mx-5 grid gap-0" data-testid="event-report">
      <div className="grid gap-5 px-5 pb-6">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <p className="text-(--fr-text-muted)">
            Tickets that are valid now: refunded and cancelled ones drop out.
            Days are in the event's time zone ({data.event.timeZone}).
          </p>
          <ExportLink href={eventReportCsvHref(event.id)}>
            <Download />
            Export CSV
          </ExportLink>
        </div>
        <ReportTotals
          data={data}
          checkInHint={
            data.checkIn.valid
              ? `${count(data.checkIn.checkedIn)} of ${count(data.checkIn.valid)} so far`
              : "Nobody to let in yet"
          }
        />
        <SalesChart data={data} label="Tickets sold each day" />
      </div>
      <ReportSection title="Tiers" hint="Sold, what they took and who came">
        <TiersTable data={data} />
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
