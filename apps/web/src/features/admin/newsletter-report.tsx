/*
 * Admin → Analytics → Newsletter (PRD 100, part B): for each post, the
 * visits its emails' links brought and what those visitors went on to do:
 * sign-ups, paid plans, store orders and the revenue behind them, last and
 * first touch. Counts and sums only, from the server; no reader is named.
 */
import {
  type AnalyticsWindow,
  type NewsletterRevenueReport,
  newsletterAttributionDays,
  type TouchResults,
} from "@repo/contracts";
import { createDataTableColumnHelper, DataTable } from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useMemo } from "react";
import { Loading, QueryError } from "../../components/query-state";
import { count } from "../experiments/queries";
import { money } from "../newsletter/admin/shared";
import { newsletterRevenueOptions } from "../newsletter/queries";
import { Tile } from "./list";

type Touch = "lastTouch" | "firstTouch";
type NewsletterRow = NewsletterRevenueReport["rows"][number];
const postCol = createDataTableColumnHelper<NewsletterRow>();

function Totals({ touch, visits }: { touch: TouchResults; visits: number }) {
  return (
    <div className="grid grid-cols-5 gap-2.5 max-xl:grid-cols-3 max-sm:grid-cols-2">
      <Tile label="Visits" value={count(visits)} hint="From email links" />
      <Tile label="Sign-ups" value={count(touch.signups)} hint="Accounts" />
      <Tile label="Paid" value={count(touch.paid)} hint="First paid plan" />
      <Tile label="Orders" value={count(touch.orders)} hint="Store orders" />
      <Tile label="Revenue" value={money(touch.revenue)} />
    </div>
  );
}

export function NewsletterView({
  days,
  first,
  onFirst,
}: {
  days: AnalyticsWindow;
  /** Credit the post a visitor first came from, not the latest. */
  first: boolean;
  onFirst: (first: boolean) => void;
}) {
  const navigate = useNavigate();
  const touch: Touch = first ? "firstTouch" : "lastTouch";
  const report = useQuery(newsletterRevenueOptions(days));
  const columns = useMemo(
    () => [
      postCol.accessor("title", {
        header: "Post",
        cell: (info) => (
          <span className="text-foreground">{info.getValue()}</span>
        ),
      }),
      postCol.accessor("visits", {
        header: "Visits",
        cell: (info) => (
          <span className="block text-right tabular-nums">
            {count(info.getValue())}
          </span>
        ),
      }),
      postCol.accessor((row) => row[touch].signups, {
        id: "signups",
        header: "Sign-ups",
        cell: (info) => (
          <span className="block text-right tabular-nums">
            {count(info.getValue())}
          </span>
        ),
      }),
      postCol.accessor((row) => row[touch].paid, {
        id: "paid",
        header: "Paid",
        cell: (info) => (
          <span className="block text-right tabular-nums">
            {count(info.getValue())}
          </span>
        ),
      }),
      postCol.accessor((row) => row[touch].orders, {
        id: "orders",
        header: "Orders",
        cell: (info) => (
          <span className="block text-right tabular-nums">
            {count(info.getValue())}
          </span>
        ),
      }),
      postCol.accessor(
        (row) =>
          row[touch].revenue.reduce((sum, entry) => sum + entry.amount, 0),
        {
          id: "revenue",
          header: "Revenue",
          cell: ({ row }) => (
            <span className="block text-right tabular-nums">
              {money(row.original[touch].revenue)}
            </span>
          ),
        },
      ),
    ],
    [touch],
  );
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
    <>
      <div className="grid gap-6 p-5">
        <fieldset className="flex flex-wrap items-center gap-4">
          <legend className="sr-only">Credit each sign-up or payment to</legend>
          {(
            [
              ["lastTouch", "Last touch"],
              ["firstTouch", "First touch"],
            ] as const
          ).map(([value, label]) => (
            <label key={value} className="flex items-center gap-2">
              <input
                type="radio"
                name="newsletter-touch"
                value={value}
                checked={touch === value}
                onChange={() => onFirst(value === "firstTouch")}
                className="size-3.5 accent-(--fr-tint)"
              />
              <span className="text-foreground">{label}</span>
            </label>
          ))}
        </fieldset>
        <Totals touch={data.totals[touch]} visits={data.totals.visits} />
        <p className="text-(--fr-text-muted) leading-[1.5]">
          Last touch credits the newsletter visit nearest before a sign-up or
          payment, within {newsletterAttributionDays} days. First touch credits
          the post a visitor first arrived from. Revenue is the paid invoices of
          plans those sign-ups started, before refunds, and their store orders
          less refunds. Visits count only visitors analytics counts (they
          accepted analytics, and aren't bots or admins).
        </p>
      </div>
      <section aria-label="Posts" className="border-border border-t">
        <div className="flex flex-wrap items-baseline gap-2.5 px-5 py-2.5">
          <h2 className="font-[550] text-foreground">Posts</h2>
          <span className="text-(--fr-text-muted)">
            Posts whose emails brought a visit in the window, most visits first.
          </span>
        </div>
        <div className="px-5 pb-5">
          <DataTable
            data={data.rows}
            columns={columns}
            getRowId={(row) => row.campaign}
            dense
            pageSize={10}
            hideFooterWhenSinglePage
            ariaLabel="Posts"
            searchPlaceholder="Search posts…"
            searchLabel="Search posts"
            globalFilterFn={(row, query) =>
              row.title.toLowerCase().includes(query)
            }
            onRowClick={(row) => {
              if (row.postId) {
                void navigate({
                  to: "/admin/newsletter/$postId",
                  params: { postId: row.postId },
                  search: { panel: "results" },
                });
              }
            }}
            emptyState="No visits from newsletter emails in this window yet."
          />
        </div>
      </section>
    </>
  );
}
