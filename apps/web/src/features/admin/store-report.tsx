/*
 * Admin → Analytics → Store (PRD 93, part C): how many visitors looked at a
 * product, put something in their cart, started checking out and paid, in
 * the window, with the orders and takings behind the last step and the most
 * viewed products, and how often a paid order had a bundle in it and what
 * bundles sold for (part D1). Every number comes from the server; paid
 * orders come from the store's own records, the rest from analytics events.
 */
import {
  type AnalyticsWindow,
  formatPrice,
  type StoreFunnel,
} from "@repo/contracts";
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
import { count, percent } from "../experiments/queries";
import { storeFunnelOptions } from "../store/order-queries";
import { Step } from "./content-report";
import { ClickableRow, EmptyRow, Tile } from "./list";

const share = (part: number, whole: number) =>
  whole ? percent(part / whole, 1) : "—";

function Funnel({ data }: { data: StoreFunnel }) {
  const { steps } = data;
  return (
    <ol
      aria-label="From a product page to paying"
      className="grid grid-cols-4 gap-2.5 max-xl:grid-cols-2 max-sm:grid-cols-1"
    >
      <Step
        label="Viewed a product"
        value={steps.viewed}
        of={steps.viewed}
        hint="Visitors who opened a product page"
      />
      <Step
        label="Added to cart"
        value={steps.added}
        of={steps.viewed}
        hint="Put something in their cart"
      />
      <Step
        label="Started checkout"
        value={steps.started}
        of={steps.viewed}
        hint="Opened the payment form"
      />
      <Step
        label="Purchased"
        value={steps.purchased}
        of={steps.viewed}
        hint="Paid for an order"
      />
    </ol>
  );
}

function Totals({ data }: { data: StoreFunnel }) {
  const [only] = data.revenue.length === 1 ? data.revenue : [];
  return (
    <div className="grid grid-cols-4 gap-2.5 max-xl:grid-cols-2 max-sm:grid-cols-1">
      <Tile
        label="Orders"
        value={count(data.orders)}
        hint="Paid in the window"
      />
      <Tile
        label="Takings"
        value={
          data.revenue.length === 0
            ? "—"
            : data.revenue
                .map((sum) => formatPrice(sum.amount, sum.currency))
                .join(" + ")
        }
        hint="Less refunds"
      />
      <Tile
        label="Average order"
        value={
          only && data.orders > 0
            ? formatPrice(Math.round(only.amount / data.orders), only.currency)
            : "—"
        }
        hint="Takings over orders"
      />
      <Tile
        label="Conversion"
        value={share(data.steps.purchased, data.steps.viewed)}
        hint="Of visitors who viewed a product"
      />
    </div>
  );
}

function Bundles({ data }: { data: StoreFunnel }) {
  const { bundles } = data;
  return (
    <section
      aria-label="Bundles"
      className="grid grid-cols-4 gap-2.5 max-xl:grid-cols-2 max-sm:grid-cols-1"
    >
      <Tile
        label="Orders with a bundle"
        value={count(bundles.orders)}
        hint="Paid in the window"
      />
      <Tile
        label="Bundle attach rate"
        value={data.orders ? percent(bundles.attachRate, 1) : "—"}
        hint="Of paid orders"
      />
      <Tile
        label="Bundle sales"
        value={
          bundles.revenue.length === 0
            ? "—"
            : bundles.revenue
                .map((sum) => formatPrice(sum.amount, sum.currency))
                .join(" + ")
        }
        hint="Bundle lines, before discounts"
      />
    </section>
  );
}

function Products({ data }: { data: StoreFunnel }) {
  const navigate = useNavigate();
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Product</TableHead>
          <TableHead className="w-24 text-right">Views</TableHead>
          <TableHead className="w-24 text-right">Added</TableHead>
          <TableHead className="w-24 text-right max-sm:hidden">
            Add rate
          </TableHead>
          <TableHead className="w-24 text-right">Sold</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {data.products.length === 0 ? (
          <EmptyRow columns={5}>No product views in this window yet.</EmptyRow>
        ) : (
          data.products.map((product) => (
            <ClickableRow
              key={product.id}
              onActivate={() =>
                void navigate({
                  to: "/admin/store/products/$productId",
                  params: { productId: product.id },
                })
              }
            >
              <TableCell className="max-w-0 truncate text-foreground">
                {product.title}
              </TableCell>
              <TableCell className="text-right tabular-nums">
                {count(product.views)}
              </TableCell>
              <TableCell className="text-right tabular-nums">
                {count(product.added)}
              </TableCell>
              <TableCell className="text-right tabular-nums max-sm:hidden">
                {share(product.added, product.views)}
              </TableCell>
              <TableCell className="text-right tabular-nums">
                {count(product.sold)}
              </TableCell>
            </ClickableRow>
          ))
        )}
      </TableBody>
    </Table>
  );
}

export function StoreView({ days }: { days: AnalyticsWindow }) {
  const report = useQuery(storeFunnelOptions(days));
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
        <Funnel data={data} />
        <Totals data={data} />
        <Bundles data={data} />
        <p className="text-(--fr-text-muted)">
          Each step counts a visitor once, however often they did it. Orders and
          takings come from the store's own records, so they include orders from
          visitors analytics didn't count.
        </p>
      </div>
      <section aria-label="Products" className="border-border border-t">
        <div className="flex flex-wrap items-baseline gap-2.5 px-5 py-2.5">
          <h2 className="font-[550] text-foreground">Products</h2>
          <span className="text-(--fr-text-muted)">
            The most viewed in the window. Sold counts units, less cancelled
            orders.
          </span>
        </div>
        <Products data={data} />
      </section>
    </>
  );
}
