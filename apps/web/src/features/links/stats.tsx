/*
 * Admin → Links → a link's stats (PRD 148): clicks and scans over 7 days,
 * 30 days, 12 months or all time, the people behind them, where they came
 * from and on what, QR against link, and what they went on to do (sign-ups,
 * subscriptions and orders within 30 days, last click wins, revenue less
 * refunds). The range is in the address.
 */
import {
  countryName,
  type LinkStatRange,
  type LinkStats,
  type LinkVariantResults,
  linkStatRangeLabels,
  linkStatRanges,
} from "@repo/contracts";
import {
  Button,
  ChartLegend,
  Segmented,
  SegmentedItem,
  ShareBar,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  TrendChart,
} from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import {
  Link,
  useNavigate,
  useParams,
  useSearch,
} from "@tanstack/react-router";
import { ArrowLeft } from "lucide-react";
import { Loading, QueryError } from "../../components/query-state";
import { EmptyRow, Tile } from "../admin/list";
import { count, percent, shortDay } from "../experiments/queries";
import { linkOptions, linkStatsOptions, linkVariantsOptions } from "./queries";
import { LinkState, linkName, moneyText, shortText } from "./shared";

/** "Mar 2026" from a YYYY-MM month. */
const shortMonth = (month: string) =>
  new Date(`${month}-01T00:00:00Z`).toLocaleDateString("en-GB", {
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });

function Top({
  title,
  rows,
  label = (name: string) => name,
  total,
}: {
  title: string;
  rows: LinkStats["referrers"];
  label?: (name: string) => string;
  total: number;
}) {
  return (
    <section aria-label={title} className="min-w-0">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>{title}</TableHead>
            <TableHead className="w-20 text-right">Visits</TableHead>
            <TableHead className="w-16 text-right">Share</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.length === 0 ? (
            <EmptyRow columns={3}>None in this range.</EmptyRow>
          ) : (
            rows.map((row) => (
              <TableRow key={row.name}>
                <TableCell className="max-w-0 truncate text-foreground">
                  {label(row.name)}
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {count(row.count)}
                </TableCell>
                <TableCell className="text-right text-(--fr-text-muted) tabular-nums">
                  {total ? percent(row.count / total, 0) : "—"}
                </TableCell>
              </TableRow>
            ))
          )}
        </TableBody>
      </Table>
    </section>
  );
}

/**
 * The tests on the link's pages (PRD 149), by variant: the people it
 * brought to each, how many converted, how many it pinned, and whether it
 * opens one variant. All time, as tests count.
 */
function PageTest({ test }: { test: LinkVariantResults["tests"][number] }) {
  const pinned = test.variants.find((variant) => variant.key === test.pinned);
  return (
    <section
      aria-label={`Test: ${test.name}`}
      data-link-variants=""
      className="grid min-w-0 gap-2"
    >
      <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
        <Link
          to="/admin/experiments/$experimentId"
          params={{ experimentId: test.experimentId }}
          className="min-w-0 truncate font-[550] text-foreground hover:underline"
        >
          Test: {test.name}
        </Link>
        <span className="text-(--fr-text-muted)">
          {test.status === "running" ? "" : `${test.status} · `}
          {pinned
            ? `This link opens ${pinned.key.toUpperCase()} · ${pinned.name}: the people it sends are left out of the test's results.`
            : test.pinned
              ? `This link opens variant ${test.pinned.toUpperCase()}, which is gone.`
              : "This link leaves the variant to the test."}
        </span>
      </div>
      <div className="min-w-0 overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Variant</TableHead>
              <TableHead className="w-20 text-right">People</TableHead>
              <TableHead className="w-24 text-right">Converted</TableHead>
              <TableHead className="w-16 text-right">Rate</TableHead>
              <TableHead className="w-20 text-right">Pinned</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {test.variants.map((variant) => (
              <TableRow key={variant.key}>
                <TableCell className="max-w-0 truncate text-foreground">
                  {variant.key.toUpperCase()} · {variant.name}
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {count(variant.visitors)}
                </TableCell>
                <TableCell className="text-right tabular-nums">
                  {count(variant.conversions)}
                </TableCell>
                <TableCell className="text-right text-(--fr-text-muted) tabular-nums">
                  {variant.visitors
                    ? percent(variant.conversions / variant.visitors, 1)
                    : "—"}
                </TableCell>
                <TableCell className="text-right text-(--fr-text-muted) tabular-nums">
                  {count(variant.pinnedVisitors)}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </section>
  );
}

function PageTests({ linkId }: { linkId: string }) {
  const results = useQuery(linkVariantsOptions(linkId));
  const tests = results.data?.tests ?? [];
  if (tests.length === 0) return null;
  return (
    <div className="grid gap-4">
      {tests.map((test) => (
        <PageTest key={test.experimentId} test={test} />
      ))}
      <p className="text-(--fr-text-muted)">
        People this link brought into each test, by variant, and how many
        reached the test's goal. Pinned people saw the variant the link opens,
        not the test's pick, so the test's own results leave them out.
      </p>
    </div>
  );
}

function Report({ stats }: { stats: LinkStats }) {
  const visits = stats.totals.clicks + stats.totals.scans;
  const at = stats.bucket === "day" ? shortDay : shortMonth;
  const series = [
    {
      id: "clicks",
      name: "Clicks",
      index: 0,
      points: stats.series.map((point) => ({
        x: at(point.at),
        y: point.clicks,
      })),
    },
    {
      id: "scans",
      name: "Scans",
      index: 1,
      points: stats.series.map((point) => ({
        x: at(point.at),
        y: point.scans,
      })),
    },
  ];
  const { conversions } = stats;
  return (
    <>
      <div className="grid grid-cols-4 gap-2.5 max-xl:grid-cols-2">
        <Tile
          label="Clicks"
          value={count(stats.totals.clicks)}
          hint="The link, opened"
        />
        <Tile
          label="Scans"
          value={count(stats.totals.scans)}
          hint="Its QR code, scanned"
        >
          <ShareBar
            aria-label="QR against link"
            segments={[
              {
                id: "clicks",
                name: "Clicks",
                value: stats.totals.clicks,
                index: 0,
              },
              {
                id: "scans",
                name: "Scans",
                value: stats.totals.scans,
                index: 1,
              },
            ]}
          />
        </Tile>
        <Tile
          label="People"
          value={count(stats.totals.unique)}
          hint="Through this link for the first time"
        />
        <Tile
          label="Revenue"
          value={moneyText(conversions.revenue)}
          hint="Within 30 days, less refunds"
        />
      </div>
      <div className="grid gap-2">
        <ChartLegend items={series} />
        <TrendChart
          label={`Clicks and scans each ${stats.bucket}, ${linkStatRangeLabels[stats.range].toLowerCase()}`}
          series={series}
          format={count}
          height={200}
        />
      </div>
      <div className="grid grid-cols-3 gap-2.5 max-sm:gap-1.5">
        <Tile
          label="Sign-ups"
          value={count(conversions.signups)}
          hint="Made an account"
        />
        <Tile
          label="Subscriptions"
          value={count(conversions.subscriptions)}
          hint="Paid for a plan"
        />
        <Tile
          label="Orders"
          value={count(conversions.orders)}
          hint="Products, courses and tickets"
        />
      </div>
      <p className="text-(--fr-text-muted)">
        A sign-up, subscription or order counts for the link someone followed
        last, within 30 days before it. Visits from bots, link previews and your
        admins aren't counted.
      </p>
      <div className="grid grid-cols-2 gap-x-6 gap-y-4 max-lg:grid-cols-1">
        <Top title="Referrers" rows={stats.referrers} total={visits} />
        <Top
          title="Countries"
          rows={stats.countries}
          total={visits}
          label={(code) => (code === "Unknown" ? code : countryName(code))}
        />
        <Top title="Devices" rows={stats.devices} total={visits} />
        <Top title="Systems" rows={stats.systems} total={visits} />
        <Top title="Browsers" rows={stats.browsers} total={visits} />
      </div>
    </>
  );
}

export default function AdminLinkStatsPage() {
  const { linkId } = useParams({ from: "/admin/links/$linkId/stats" });
  const search = useSearch({ from: "/admin/links/$linkId/stats" });
  const go = useNavigate({ from: "/admin/links/$linkId/stats" });
  const range: LinkStatRange = search.range ?? "30d";
  const detail = useQuery(linkOptions(linkId));
  const stats = useQuery(linkStatsOptions(linkId, range));
  const link = detail.data?.link;
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="flex h-12.75 shrink-0 items-center gap-2 border-border border-b px-2.5">
        <Button
          asChild
          variant="ghost"
          size="icon"
          aria-label="Back to the link"
        >
          <Link to="/admin/links/$linkId" params={{ linkId }}>
            <ArrowLeft />
          </Link>
        </Button>
        <h1 className="min-w-0 truncate font-[550] text-[12px] text-foreground">
          {link ? linkName(link) : "Link"}
          <span className="max-sm:hidden"> · Stats</span>
        </h1>
        {link && <LinkState link={link} />}
        <span className="flex-1" />
        <Segmented
          type="single"
          aria-label="Range"
          value={range}
          className="w-auto shrink-0"
          onValueChange={(value) =>
            value &&
            void go({
              search: {
                range: value === "30d" ? undefined : (value as LinkStatRange),
              },
              viewTransition: false,
            })
          }
        >
          {linkStatRanges.map((each) => (
            <SegmentedItem
              key={each}
              value={each}
              className="flex-none whitespace-nowrap px-2.5"
            >
              <span className="sm:hidden">{each === "all" ? "All" : each}</span>
              <span className="max-sm:hidden">{linkStatRangeLabels[each]}</span>
            </SegmentedItem>
          ))}
        </Segmented>
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        <div className="mx-auto grid w-full max-w-260 gap-6 p-5 max-sm:p-3">
          {link && (
            <p className="flex min-w-0 flex-wrap items-baseline gap-x-2 text-muted-foreground">
              <span className="font-mono text-[11px] text-foreground">
                {shortText(link.url)}
              </span>
              <span className="min-w-0 truncate font-mono text-[11px]">
                → {link.destination}
              </span>
            </p>
          )}
          {stats.isError ? (
            <QueryError error={stats.error} retry={() => stats.refetch()} />
          ) : stats.data ? (
            <Report stats={stats.data} />
          ) : (
            <Loading />
          )}
          <PageTests linkId={linkId} />
        </div>
      </div>
    </div>
  );
}
