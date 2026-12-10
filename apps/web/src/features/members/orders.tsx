/*
 * The member's orders on their home (PRD 101, part A): each with where it
 * stands, opened in place for its items, totals and tracking (the order as
 * its receipt), read from the store's own route for the buyer's orders.
 */
import {
  type AccountOrder,
  type AccountOrderRow,
  formatPrice,
  orderPlanProgress,
  orderStatusLabels,
} from "@repo/contracts";
import { useQuery } from "@tanstack/react-query";
import { ChevronDown, ExternalLink, Package } from "lucide-react";
import { useState } from "react";
import { formatDay } from "../answers/format";
import { SiteLink } from "../site/kit/editable";
import { MediaImg } from "../site/kit/media";
import { defineBlock } from "../site/kit/ui";
import { accountOrderOptions } from "../store/order-queries";
import { MembersSection, useMembersHome } from "./shared";

/** Where an order stands, in the buyer's words. */
function standing(order: Pick<AccountOrderRow, "stage" | "status" | "plan">) {
  // A payment plan's missed payment (PRD 126) says so first.
  if (order.plan?.state === "paused") return "Payment due";
  if (order.status === "refunded" || order.status === "partially_refunded")
    return orderStatusLabels[order.status];
  if (order.stage === "awaiting") return orderStatusLabels[order.status];
  if (order.stage === "fulfilled") return "Completed";
  if (order.stage === "cancelled") return "Cancelled";
  return "Paid";
}

function Receipt({ order }: { order: AccountOrder }) {
  const money = (amount: number) => formatPrice(amount, order.currency);
  const physical = order.items.some((item) => item.kind === "physical");
  return (
    <div className="mh-receipt">
      <ul className="mh-receipt-items">
        {order.items.map((item, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: the order's own lines, in order
          <li key={index}>
            <span className="min-w-0">
              {item.title}
              {item.variantTitle && (
                <span className="co-muted"> · {item.variantTitle}</span>
              )}
              {item.quantity > 1 && (
                <span className="co-muted"> × {item.quantity}</span>
              )}
            </span>
            <span className="mh-num">{money(item.total)}</span>
          </li>
        ))}
      </ul>
      <dl className="mh-receipt-sums">
        {order.discount > 0 && (
          <div>
            <dt>Discount</dt>
            <dd className="mh-num">−{money(order.discount)}</dd>
          </div>
        )}
        {physical && (
          <div>
            <dt>Shipping</dt>
            <dd className="mh-num">{money(order.shipping)}</dd>
          </div>
        )}
        {order.tax > 0 && (
          <div>
            <dt>{order.pricesIncludeTax ? "Including tax" : "Tax"}</dt>
            <dd className="mh-num">{money(order.tax)}</dd>
          </div>
        )}
        <div className="mh-receipt-total">
          <dt>{order.plan ? "Paid so far" : "Total"}</dt>
          <dd className="mh-num">{money(order.total)}</dd>
        </div>
        {order.amountRefunded > 0 && (
          <div>
            <dt>Refunded</dt>
            <dd className="mh-num">−{money(order.amountRefunded)}</dd>
          </div>
        )}
      </dl>
      {order.plan && (
        <p className="mh-tracking t-sm">
          <span>
            {orderPlanProgress(order.plan)}, {money(order.plan.amount)} each
            {order.plan.state === "paused" &&
              ". A payment didn't go through, so this order is paused until it's paid."}
          </span>
          {order.plan.state === "paused" && order.plan.payUrl && (
            <a href={order.plan.payUrl} target="_blank" rel="noreferrer">
              Pay it now <ExternalLink size={14} aria-hidden="true" />
            </a>
          )}
        </p>
      )}
      {(order.trackingNumber || order.trackingUrl) && (
        <p className="mh-tracking t-sm">
          <span>
            {order.trackingNumber
              ? `Tracking number ${order.trackingNumber}`
              : "Your parcel is on its way"}
          </span>
          {order.trackingUrl && (
            <a href={order.trackingUrl} target="_blank" rel="noreferrer">
              Track it <ExternalLink size={14} aria-hidden="true" />
            </a>
          )}
        </p>
      )}
      <p className="mh-tracking t-sm">
        <SiteLink href={`/account?tab=orders&order=${order.id}`}>
          Full receipt in your account
        </SiteLink>
        {/* Its invoice (PRD 147, part C3), to view and print. */}
        {order.invoiceUrl && (
          <a href={order.invoiceUrl} target="_blank" rel="noreferrer">
            Invoice <ExternalLink size={14} aria-hidden="true" />
          </a>
        )}
      </p>
    </div>
  );
}

function OrderRow({
  order,
  sample,
}: {
  order: AccountOrderRow;
  sample: boolean;
}) {
  const [open, setOpen] = useState(false);
  const details = useQuery({
    ...accountOrderOptions(order.id),
    enabled: open && !sample,
  });
  const panel = `order-${order.id}`;
  return (
    <li className="mh-order" data-open={open || undefined}>
      <button
        type="button"
        className="mh-order-head"
        aria-expanded={open}
        aria-controls={panel}
        onClick={() => setOpen((value) => !value)}
      >
        <span className="mh-order-thumb" aria-hidden="true">
          {order.image ? (
            <MediaImg src={order.image} alt="" sizes="48px" />
          ) : (
            <Package size={20} />
          )}
        </span>
        <span className="mh-row-main">
          <span className="mh-row-title">
            {order.title}
            {order.items > 1 && (
              <span className="co-muted"> and {order.items - 1} more</span>
            )}
          </span>
          <span className="t-sm co-muted">
            #{order.number} · {formatDay(order.paidAt ?? order.createdAt)} ·{" "}
            {formatPrice(order.total, order.currency)}
          </span>
        </span>
        <span className="co-chip mh-order-chip">{standing(order)}</span>
        <ChevronDown size={18} className="mh-order-caret" aria-hidden="true" />
      </button>
      {open && (
        <div id={panel} className="mh-order-panel">
          {sample ? (
            <p className="t-sm co-muted">
              The order's items, totals and tracking open here.
            </p>
          ) : details.data ? (
            <Receipt order={details.data} />
          ) : details.isError ? (
            <p className="t-sm co-muted" role="alert">
              This order couldn't be loaded. Try again in a moment.
            </p>
          ) : (
            <p className="t-sm co-muted" aria-busy="true">
              Loading…
            </p>
          )}
        </div>
      )}
    </li>
  );
}

function MembersOrdersView(_: { heading?: string }) {
  const { home, editing } = useMembersHome();
  if (!home?.orders.length) return null;
  return (
    <MembersSection label="heading">
      <ul className="mh-list">
        {home.orders.map((order) => (
          <OrderRow key={order.id} order={order} sample={editing} />
        ))}
      </ul>
    </MembersSection>
  );
}

export const MembersOrders = defineBlock(MembersOrdersView, {
  label: "Your orders",
  fields: [{ type: "text", key: "heading", label: "Heading" }],
});
