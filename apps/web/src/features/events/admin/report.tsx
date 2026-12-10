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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  TrendChart,
} from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { Download } from "lucide-react";
import type { ReactNode } from "react";
import { Loading, QueryError } from "../../../components/query-state";
import { ExportLink } from "../../admin/export-link";
import { EmptyRow, Tile } from "../../admin/list";
import { count, percent, shortDay } from "../../experiments/queries";
import { eventReportCsvHref, eventReportOptions } from "../report-queries";

type Sections = Pick<
  EventReport,
  "currency" | "totals" | "days" | "discounts" | "sources" | "campaigns"
> & { checkIn: EventReport["checkIn"] | EventsReport["checkIn"] };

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
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Discount</TableHead>
          <TableHead className="w-24 text-right">Tickets</TableHead>
          <TableHead className="w-24 text-right max-sm:hidden">
            Orders
          </TableHead>
          <TableHead className="w-28 text-right">Money off</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {data.discounts.length === 0 ? (
          <EmptyRow columns={4}>No discounts used.</EmptyRow>
        ) : (
          data.discounts.map((discount) => (
            <TableRow key={discount.code}>
              <TableCell className="max-w-0 truncate text-foreground">
                {discount.group ? (
                  discount.code
                ) : (
                  <span className="font-mono">{discount.code}</span>
                )}
              </TableCell>
              <TableCell className="text-right tabular-nums">
                {count(discount.tickets)}
              </TableCell>
              <TableCell className="text-right tabular-nums max-sm:hidden">
                {count(discount.orders)}
              </TableCell>
              <TableCell className="text-right tabular-nums">
                {discount.off ? formatPrice(discount.off, data.currency) : "—"}
              </TableCell>
            </TableRow>
          ))
        )}
      </TableBody>
    </Table>
  );
}

export function SourcesTable({ data }: { data: Sections }) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Source</TableHead>
          <TableHead className="w-24 text-right">Tickets</TableHead>
          <TableHead className="w-24 text-right max-sm:hidden">
            Orders
          </TableHead>
          <TableHead className="w-28 text-right">Revenue</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {data.sources.length === 0 ? (
          <EmptyRow columns={4}>No sales yet.</EmptyRow>
        ) : (
          data.sources.map((source) => (
            <TableRow key={`${source.via}:${source.source}`}>
              <TableCell className="max-w-0 truncate">
                <span className="text-foreground">{source.source}</span>{" "}
                <span className="text-(--fr-text-muted)">
                  {source.via === "direct" || source.via === "door"
                    ? null
                    : viaWords[source.via]}
                </span>
              </TableCell>
              <TableCell className="text-right tabular-nums">
                {count(source.tickets)}
              </TableCell>
              <TableCell className="text-right tabular-nums max-sm:hidden">
                {count(source.orders)}
              </TableCell>
              <TableCell className="text-right tabular-nums">
                {formatPrice(source.revenue, data.currency)}
              </TableCell>
            </TableRow>
          ))
        )}
      </TableBody>
    </Table>
  );
}

export function CampaignsTable({ data }: { data: Sections }) {
  if (!data.campaigns.length) return null;
  return (
    <ReportSection title="Campaigns" hint="By the UTM campaign tag">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Campaign</TableHead>
            <TableHead className="w-24 text-right">Tickets</TableHead>
            <TableHead className="w-24 text-right max-sm:hidden">
              Orders
            </TableHead>
            <TableHead className="w-28 text-right">Revenue</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {data.campaigns.map((campaign) => (
            <TableRow key={campaign.campaign}>
              <TableCell className="max-w-0 truncate text-foreground">
                {campaign.campaign}
              </TableCell>
              <TableCell className="text-right tabular-nums">
                {count(campaign.tickets)}
              </TableCell>
              <TableCell className="text-right tabular-nums max-sm:hidden">
                {count(campaign.orders)}
              </TableCell>
              <TableCell className="text-right tabular-nums">
                {formatPrice(campaign.revenue, data.currency)}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </ReportSection>
  );
}

function TiersTable({ data }: { data: EventReport }) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Tier</TableHead>
          <TableHead className="w-24 text-right">Sold</TableHead>
          <TableHead className="w-28 text-right">Revenue</TableHead>
          <TableHead className="w-28 text-right max-sm:hidden">
            Checked in
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {data.tiers.length === 0 ? (
          <EmptyRow columns={4}>No ticket tiers yet.</EmptyRow>
        ) : (
          data.tiers.map((tier) => (
            <TableRow key={tier.id}>
              <TableCell className="max-w-0 truncate text-foreground">
                {tier.name}
              </TableCell>
              <TableCell className="text-right tabular-nums">
                {count(tier.tickets)}
              </TableCell>
              <TableCell className="text-right tabular-nums">
                {formatPrice(tier.revenue, data.currency)}
              </TableCell>
              <TableCell className="text-right tabular-nums max-sm:hidden">
                {tier.tickets
                  ? `${count(tier.checkedIn)} (${percent(tier.checkedIn / tier.tickets, 0)})`
                  : "—"}
              </TableCell>
            </TableRow>
          ))
        )}
      </TableBody>
    </Table>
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
