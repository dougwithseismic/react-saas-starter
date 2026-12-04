/*
 * Admin → Analytics → Ads (PRD 103, part B): Meta ad spend beside the
 * Stripe revenue its visitors brought, and return on ad spend from that
 * revenue, in total, each day and by campaign and ad. Meta's own reported
 * purchases sit beside it for comparison. Every number comes from the
 * server; "Import now" reads Meta at once (admins only).
 */
import {
  type AdResults,
  type AdReturnsReport,
  type AnalyticsWindow,
  adLimits,
  formatPrice,
  isReadOnly,
  metaAdUrlParameters,
} from "@repo/contracts";
import {
  Alert,
  Button,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  TrendChart,
  toast,
} from "@repo/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loading, QueryError } from "../../components/query-state";
import { relativeTime } from "../account/shared";
import {
  adReturnsOptions,
  analyticsKey,
  importAdSpend,
} from "../analytics/queries";
import { sessionOptions } from "../auth/queries";
import { count, shortDay } from "../experiments/queries";
import { CopyButton, money } from "../newsletter/admin/shared";
import { ClickableRow, EmptyRow, Tile } from "./list";

/** Return on ad spend as people say it: "3.20×". */
const times = (roas: number | null) =>
  roas === null ? "—" : `${roas.toFixed(2)}×`;

function Setup({ data }: { data: AdReturnsReport }) {
  const { setup } = data;
  return (
    <div className="grid gap-3">
      {!setup.connected && (
        <Alert tone="info" title="Connect your Meta ad account">
          Set{" "}
          {setup.missing.map((name, index) => (
            <span key={name}>
              {index > 0 && " and "}
              <code className="font-mono text-[11px] text-foreground">
                {name}
              </code>
            </span>
          ))}{" "}
          on the server (a system user token with <code>ads_read</code>), then
          restart it. Spend is imported every day from 04:00 UTC.
        </Alert>
      )}
      {setup.error && (
        <Alert tone="danger" title="The latest import failed">
          {setup.error}
        </Alert>
      )}
      <div className="grid gap-1.5">
        <span className="text-(--fr-text-muted)">
          So each sale names its campaign and ad, paste these URL parameters
          into every Meta ad (Ads Manager, the ad's Tracking section):
        </span>
        <div className="flex min-w-0 items-center gap-1.5 rounded-(--fr-radius) bg-(--fr-input) px-3 py-1.5">
          <code className="min-w-0 flex-1 truncate font-mono text-[11px] text-foreground">
            {metaAdUrlParameters}
          </code>
          <CopyButton value={metaAdUrlParameters} label="URL parameters" />
        </div>
      </div>
    </div>
  );
}

function Status({ data }: { data: AdReturnsReport }) {
  const client = useQueryClient();
  const session = useQuery(sessionOptions);
  const readOnly = isReadOnly(session.data?.user.role);
  const run = useMutation({
    mutationFn: importAdSpend,
    onSuccess: (done) => {
      toast.success(
        `Imported ${count(done.rows)} ${done.rows === 1 ? "row" : "rows"} of spend`,
      );
      void client.invalidateQueries({ queryKey: [...analyticsKey, "ads"] });
    },
    onError: (error) => {
      toast.error(error.message);
      void client.invalidateQueries({ queryKey: [...analyticsKey, "ads"] });
    },
  });
  const { setup } = data;
  if (!setup.connected) return null;
  return (
    <div className="flex flex-wrap items-center justify-between gap-2.5">
      <span className="text-(--fr-text-muted)">
        Ad account{" "}
        <span className="text-foreground">act_{setup.accountId}</span>
        {setup.accountCurrency ? ` (${setup.accountCurrency})` : ""}
        {setup.importedAt
          ? `, imported ${relativeTime(setup.importedAt)}. The last ${adLimits.refetchDays} days are read again each day: Meta revises them.`
          : ", not imported yet."}
      </span>
      {!readOnly && (
        <Button
          variant="secondary"
          size="sm"
          disabled={run.isPending}
          onClick={() => run.mutate()}
        >
          {run.isPending ? "Importing…" : "Import now"}
        </Button>
      )}
    </div>
  );
}

function Totals({ data }: { data: AdReturnsReport }) {
  const { totals, currency } = data;
  const billed = totals.accountSpend.filter(
    (each) => each.currency !== currency,
  );
  return (
    <div className="grid grid-cols-4 gap-2.5 max-xl:grid-cols-2 max-sm:grid-cols-1">
      <Tile
        label="Spend"
        value={formatPrice(totals.spend, currency)}
        hint={
          billed.length
            ? `${money(billed)} as Meta billed it`
            : `${count(totals.clicks)} clicks, ${count(totals.impressions)} impressions`
        }
      />
      <Tile
        label="Revenue"
        value={formatPrice(totals.revenue, currency)}
        hint={
          totals.refunded
            ? `${count(totals.sales)} sales, less ${formatPrice(totals.refunded, currency)} refunded`
            : `${count(totals.sales)} ${totals.sales === 1 ? "sale" : "sales"} from Meta visits`
        }
      />
      <Tile
        label="Return on ad spend"
        value={times(totals.roas)}
        hint="Stripe revenue over spend"
      />
      <Tile
        label="Meta reported"
        value={times(totals.meta.roas)}
        hint={`${count(totals.meta.purchases)} purchases worth ${formatPrice(totals.meta.value, currency)}, by Meta's count`}
      />
    </div>
  );
}

function Daily({ data }: { data: AdReturnsReport }) {
  const series = [
    {
      id: "spend",
      name: "Spend",
      index: 0,
      points: data.daily.map((day) => ({ x: shortDay(day.day), y: day.spend })),
    },
    {
      id: "revenue",
      name: "Revenue",
      index: 1,
      points: data.daily.map((day) => ({
        x: shortDay(day.day),
        y: day.revenue,
      })),
    },
  ];
  return (
    <TrendChart
      label={`Spend and revenue each day, last ${data.days} days`}
      series={series}
      format={(value) => formatPrice(Math.round(value), data.currency)}
      height={200}
    />
  );
}

function Cells({ row, currency }: { row: AdResults; currency: string }) {
  return (
    <>
      <TableCell className="text-right tabular-nums">
        {formatPrice(row.spend, currency)}
      </TableCell>
      <TableCell className="text-right tabular-nums max-md:hidden">
        {count(row.clicks)}
      </TableCell>
      <TableCell className="text-right tabular-nums max-sm:hidden">
        {count(row.sales)}
      </TableCell>
      <TableCell className="text-right tabular-nums">
        {formatPrice(row.revenue, currency)}
      </TableCell>
      <TableCell className="text-right tabular-nums text-foreground">
        {times(row.roas)}
      </TableCell>
      <TableCell className="text-right tabular-nums max-lg:hidden">
        {times(row.meta.roas)}
      </TableCell>
    </>
  );
}

function Heads({ first }: { first: string }) {
  return (
    <TableHeader>
      <TableRow>
        <TableHead>{first}</TableHead>
        <TableHead className="w-28 text-right max-sm:w-20">Spend</TableHead>
        <TableHead className="w-20 text-right max-md:hidden">Clicks</TableHead>
        <TableHead className="w-20 text-right max-sm:hidden">Sales</TableHead>
        <TableHead className="w-28 text-right max-sm:w-20">Revenue</TableHead>
        <TableHead className="w-20 text-right max-sm:w-16">ROAS</TableHead>
        <TableHead className="w-24 text-right max-lg:hidden">
          Meta's ROAS
        </TableHead>
      </TableRow>
    </TableHeader>
  );
}

const campaignKey = (id: string | null) => id ?? "none";

export function AdsView({
  days,
  campaign,
  onCampaign,
}: {
  days: AnalyticsWindow;
  /** The open campaign, by id ("none" for visits matched to no campaign). */
  campaign: string | undefined;
  onCampaign: (campaign: string | undefined) => void;
}) {
  const report = useQuery(adReturnsOptions(days));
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
  const open = data.campaigns.find((row) => campaignKey(row.id) === campaign);
  const spentApart = data.unconverted.filter((each) => each.kind === "spend");
  const earnedApart = data.unconverted.filter(
    (each) => each.kind === "revenue",
  );
  return (
    <>
      <div className="grid gap-6 p-5">
        {/* Not connected yet: how to connect comes first. */}
        {!data.setup.connected && <Setup data={data} />}
        <Status data={data} />
        <Totals data={data} />
        <Daily data={data} />
        {data.unconverted.length > 0 && (
          <Alert tone="warning" title="Some amounts have no exchange rate yet">
            {[
              spentApart.length ? `${money(spentApart)} of spend` : null,
              earnedApart.length ? `${money(earnedApart)} of revenue` : null,
            ]
              .filter(Boolean)
              .join(" and ")}{" "}
            couldn't be converted to {data.currency}, so they're left out of the
            totals.{" "}
            {data.setup.connected
              ? "The next import fetches the rates."
              : "Rates are fetched with the ad spend import, once Meta is connected."}
          </Alert>
        )}
        <p className="text-(--fr-text-muted) leading-[1.5]">
          Revenue is what Stripe took for paid store orders and plan invoices,
          less refunds and lost chargebacks, credited to the Meta visit nearest
          before the payment within {adLimits.attributionDays} days, or to
          Meta's click cookie on the order. Spend is converted to{" "}
          {data.currency} at each day's European Central Bank rate. Meta's own
          count is shown for comparison: it models conversions it can't see, so
          it usually reads higher. Visits count only visitors analytics counts.
        </p>
        {data.setup.connected && <Setup data={data} />}
      </div>
      <section aria-label="Campaigns" className="border-border border-t">
        <div className="flex flex-wrap items-baseline gap-2.5 px-5 py-2.5">
          <h2 className="font-[550] text-foreground">Campaigns</h2>
          <span className="text-(--fr-text-muted)">
            Most spend first. Choose one for its ads.
          </span>
        </div>
        <Table>
          <Heads first="Campaign" />
          <TableBody>
            {data.campaigns.length === 0 ? (
              <EmptyRow columns={7}>
                {data.setup.connected
                  ? "No spend or Meta sales in this window yet."
                  : "Connect your ad account to see spend here."}
              </EmptyRow>
            ) : (
              data.campaigns.map((row) => (
                <ClickableRow
                  key={campaignKey(row.id)}
                  aria-selected={open === row}
                  className={open === row ? "bg-(--fr-hover)" : undefined}
                  onActivate={() =>
                    onCampaign(open === row ? undefined : campaignKey(row.id))
                  }
                >
                  <TableCell className="max-w-0 truncate text-foreground max-sm:whitespace-normal">
                    {row.name}
                  </TableCell>
                  <Cells row={row} currency={data.currency} />
                </ClickableRow>
              ))
            )}
          </TableBody>
        </Table>
      </section>
      {open && (
        <section aria-label="Ads" className="border-border border-t">
          <div className="flex flex-wrap items-baseline gap-2.5 px-5 py-2.5">
            <h2 className="font-[550] text-foreground">Ads in {open.name}</h2>
            <span className="text-(--fr-text-muted)">
              Sales name their ad by the visit's utm_content.
            </span>
          </div>
          <Table>
            <Heads first="Ad" />
            <TableBody>
              {open.ads.map((ad) => (
                <TableRow key={ad.id ?? "none"}>
                  <TableCell className="max-w-0 truncate max-sm:whitespace-normal">
                    <span className="text-foreground">{ad.name}</span>
                    {ad.adSetName && (
                      <span className="text-(--fr-text-muted)">
                        {" "}
                        · {ad.adSetName}
                      </span>
                    )}
                  </TableCell>
                  <Cells row={ad} currency={data.currency} />
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </section>
      )}
    </>
  );
}
