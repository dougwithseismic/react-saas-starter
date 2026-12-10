/*
 * Account → Orders (PRD 93, part C): the store orders this account placed,
 * newest first, and one order's items, where it is (with tracking) and
 * fresh download links for what it bought to download. The server answers
 * with the signed-in person's orders only; an order placed signed out
 * isn't here (its emails have its links). An order paid in instalments
 * (PRD 126) shows its payments, and a missed one's link to pay it.
 * Packages of sessions (PRD 153, part B2) sit above the orders, each
 * with the sessions left and a link to book one.
 */
import {
  type AccountBookingCredit,
  type AccountOrder,
  type AccountOrderRow,
  bookingCreditsLeftWords,
  bookingPackageWords,
  firstPeriodTitle,
  formatPrice,
  type OrderPlan,
  type OrderStage,
  orderPlanProgress,
  orderPlanStateLabels,
  orderStageLabels,
  orderStatusLabels,
} from "@repo/contracts";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  ListRow,
  Skeleton,
} from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import {
  ArrowLeft,
  CalendarPlus,
  Download,
  ExternalLink,
  FileText,
  ImageOff,
  Package,
  Receipt,
} from "lucide-react";
import { QueryError } from "../../components/query-state";
import { accountBookingCreditsOptions } from "../bookings/queries";
import { AccountOrderLicenses } from "../licenses/buyer-keys";
import {
  accountOrderOptions,
  accountOrdersOptions,
} from "../store/order-queries";

const day = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, {
    day: "numeric",
    month: "long",
    year: "numeric",
  });

/** Where an order is, in the buyer's words. */
function stageText(stage: OrderStage, physical: boolean) {
  if (stage === "fulfilled") return physical ? "Sent" : "Delivered";
  if (stage === "unfulfilled") return physical ? "Being prepared" : "Paid";
  return orderStageLabels[stage];
}

function StageBadge({
  order,
  physical = true,
}: {
  order: Pick<AccountOrderRow, "stage" | "status">;
  physical?: boolean;
}) {
  if (order.status === "refunded")
    return <Badge variant="neutral">{orderStatusLabels.refunded}</Badge>;
  return (
    <Badge
      variant={
        order.stage === "fulfilled"
          ? "success"
          : order.stage === "cancelled"
            ? "outline"
            : "neutral"
      }
    >
      {stageText(order.stage, physical)}
    </Badge>
  );
}

/** A payment plan's state, beside the order's own (PRD 126). */
function PlanBadge({ plan }: { plan: OrderPlan | undefined }) {
  if (!plan) return null;
  return (
    <Badge
      variant={
        plan.state === "paused"
          ? "warning"
          : plan.state === "stopped"
            ? "neutral"
            : plan.state === "complete"
              ? "success"
              : "tint"
      }
    >
      {orderPlanStateLabels[plan.state]}
    </Badge>
  );
}

/**
 * A payment plan's payments: how many are made, what each is, and while
 * one is missed, that what it bought is paused until it's paid.
 */
function PlanDetails({
  plan,
  currency,
}: {
  plan: OrderPlan;
  currency: string;
}) {
  const left = plan.payments - plan.paid;
  return (
    <div className="grid gap-2 rounded-lg bg-(--fr-input) px-3 py-2.5">
      <span className="text-foreground">
        {orderPlanProgress(plan)}, {formatPrice(plan.amount, currency)} each
        {plan.state === "paying" &&
          `: ${left} more to come, taken from the same card each month`}
        {plan.state === "stopped" && ": no more will be taken"}
      </span>
      {plan.state === "paused" && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-foreground">
            A payment didn't go through, so what this order bought is paused
            until it's paid.
          </span>
          {plan.payUrl && (
            <Button asChild size="sm">
              <a href={plan.payUrl} target="_blank" rel="noreferrer">
                Pay it now
                <ExternalLink />
              </a>
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

function Thumb({ src }: { src: string | null }) {
  return (
    <span className="grid size-10 shrink-0 place-items-center overflow-hidden rounded-md border border-(--fr-card-border) bg-muted">
      {src ? (
        <img
          src={src}
          alt=""
          className="size-full object-cover"
          loading="lazy"
        />
      ) : (
        <ImageOff className="size-3.5 text-(--fr-text-muted)" aria-hidden />
      )}
    </span>
  );
}

function OrderList() {
  const query = useQuery(accountOrdersOptions);
  return (
    <Card>
      <CardHeader
        icon={<Receipt />}
        title="Orders"
        description="What you've bought from the shop while signed in, with tracking and downloads."
      />
      <CardContent className="pt-3">
        {query.isError ? (
          <QueryError error={query.error} retry={() => query.refetch()} />
        ) : !query.data ? (
          <Skeleton className="h-26" />
        ) : query.data.items.length === 0 ? (
          <p className="text-muted-foreground leading-[1.6]">
            No orders yet. Orders you place while signed in show here; the email
            for an order placed signed out has its own links.
          </p>
        ) : (
          <div className="rounded-lg border border-(--fr-card-border)">
            {query.data.items.map((order) => (
              <Link
                key={order.id}
                to="/account"
                search={{ tab: "orders", order: order.id }}
                className="block outline-none hover:bg-(--fr-input)/60 focus-visible:bg-(--fr-input)/60 [&:not(:last-child)>div]:border-b"
              >
                <ListRow
                  className="border-b-0"
                  leading={<Thumb src={order.image} />}
                  title={
                    order.items > 1
                      ? `${order.title} and ${order.items - 1} more`
                      : order.title
                  }
                  description={`Order #${order.number} · ${day(order.paidAt ?? order.createdAt)}`}
                  trailing={
                    <>
                      <StageBadge order={order} />
                      <PlanBadge plan={order.plan} />
                      <span className="tabular-nums text-foreground">
                        {formatPrice(order.total, order.currency)}
                      </span>
                    </>
                  }
                />
              </Link>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <span className="text-muted-foreground">{label}</span>
      <span className="tabular-nums text-foreground">{value}</span>
    </div>
  );
}

function OrderDetails({ order }: { order: AccountOrder }) {
  const money = (amount: number) => formatPrice(amount, order.currency);
  const physical = order.items.some((item) => item.kind === "physical");
  const address = order.shippingAddress;
  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <StageBadge order={order} physical={physical} />
        <PlanBadge plan={order.plan} />
        {order.fulfilledAt && physical && (
          <span className="text-muted-foreground">
            Sent {day(order.fulfilledAt)}
          </span>
        )}
        {order.cancelledAt && (
          <span className="text-muted-foreground">
            Cancelled {day(order.cancelledAt)}
          </span>
        )}
        {/* Its invoice (PRD 147, part C3), to view and print. */}
        {order.invoiceUrl && (
          <Button asChild size="sm" variant="secondary" className="ml-auto">
            <a href={order.invoiceUrl} target="_blank" rel="noreferrer">
              <FileText />
              Invoice
            </a>
          </Button>
        )}
      </div>
      {order.plan && (
        <PlanDetails plan={order.plan} currency={order.currency} />
      )}
      {(order.trackingNumber || order.trackingUrl) && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-(--fr-input) px-3 py-2.5">
          <span className="text-foreground">
            {order.trackingNumber
              ? `Tracking number ${order.trackingNumber}`
              : "Your parcel is on its way"}
          </span>
          {order.trackingUrl && (
            <Button asChild size="sm" variant="secondary">
              <a href={order.trackingUrl} target="_blank" rel="noreferrer">
                Track it
                <ExternalLink />
              </a>
            </Button>
          )}
        </div>
      )}
      {order.downloads.length > 0 && (
        <div className="grid gap-2">
          <span className="font-[550] text-foreground">Downloads</span>
          {order.downloads.map((file) => (
            <div
              key={file.url}
              className="flex flex-wrap items-center justify-between gap-2"
            >
              <span className="min-w-0 truncate text-foreground">
                {file.title}
              </span>
              <Button asChild size="sm" variant="secondary">
                <a href={file.url} rel="noreferrer" download>
                  <Download />
                  Download
                </a>
              </Button>
            </div>
          ))}
          <span className="text-(--fr-text-muted)">
            These links work for 7 days; this page always has fresh ones.
          </span>
        </div>
      )}
      <AccountOrderLicenses orderId={order.id} />
      <ul className="grid gap-3 border-(--fr-card-border) border-t pt-4">
        {order.items.map((item, index) => (
          <li
            // Lines have no id of their own here; their order is fixed.
            // biome-ignore lint/suspicious/noArrayIndexKey: fixed order
            key={index}
            className="flex min-w-0 items-center gap-3"
          >
            <Thumb src={item.image} />
            <span className="grid min-w-0 flex-1">
              <span className="truncate font-[550] text-foreground">
                {/* A course bought alone (PRD 99, part C1) or a page sold
                    once (PRD 94, part C) links to it while the order opens
                    it. */}
                {item.href ? (
                  <a href={item.href} className="underline underline-offset-2">
                    {item.title}
                  </a>
                ) : (
                  item.title
                )}
              </span>
              <span className="truncate text-(--fr-text-muted)">
                {item.kind === "course"
                  ? item.revoked
                    ? "Course · Taken back"
                    : "Course"
                  : item.kind === "page"
                    ? item.revoked
                      ? "Page · Taken back"
                      : "Page, yours to read"
                    : [
                        item.variantTitle,
                        item.kind === "ticket"
                          ? `${item.quantity} ticket${item.quantity === 1 ? "" : "s"}`
                          : `Qty ${item.quantity}`,
                        item.kind === "ticket" && item.revoked
                          ? "Refunded"
                          : null,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                {/* An order bump (PRD 126, part A1). */}
                {item.bump ? " · Added at checkout" : ""}
              </span>
              {item.includes?.length ? (
                <ul
                  className="mt-1 grid gap-0.5 text-(--fr-text-muted)"
                  aria-label={`What ${item.title} includes`}
                >
                  {item.includes.map((part, at) => (
                    // biome-ignore lint/suspicious/noArrayIndexKey: fixed order
                    <li key={at} className="min-w-0">
                      {part.quantity > 1 ? `${part.quantity} × ` : ""}
                      {part.href && !part.revoked ? (
                        <a
                          href={part.href}
                          className="text-foreground underline underline-offset-2"
                        >
                          {part.title}
                        </a>
                      ) : (
                        part.title
                      )}
                      {part.variantTitle ? `, ${part.variantTitle}` : ""}
                      {part.kind === "course" ? " · Course" : ""}
                      {part.kind === "digital" ? " · Download" : ""}
                      {part.kind === "plan" && !part.revoked
                        ? part.endsAt
                          ? ` · Until ${day(part.endsAt)}`
                          : " · On your workspace"
                        : ""}
                      {part.revoked ? " · Taken back" : ""}
                    </li>
                  ))}
                </ul>
              ) : null}
              {/* An event's tickets (PRD 147, part B1): each one's page. */}
              {item.tickets?.length ? (
                <ul
                  className="mt-1 grid gap-0.5 text-(--fr-text-muted)"
                  aria-label={`Tickets for ${item.title}`}
                >
                  {item.tickets.map((ticket, at) => (
                    // biome-ignore lint/suspicious/noArrayIndexKey: fixed order
                    <li key={at} className="min-w-0">
                      {ticket.passedOn ? (
                        `${ticket.tier} ticket · Passed to someone else`
                      ) : ticket.href ? (
                        <a
                          href={ticket.href}
                          className="text-foreground underline underline-offset-2"
                        >
                          {ticket.name}'s ticket
                        </a>
                      ) : (
                        `${ticket.name}'s ticket`
                      )}
                      {ticket.status === "void" ? " · Void" : ""}
                      {ticket.status === "held" ? " · Waiting for payment" : ""}
                    </li>
                  ))}
                </ul>
              ) : null}
            </span>
            <span className="tabular-nums text-foreground">
              {money(item.total)}
            </span>
          </li>
        ))}
      </ul>
      <div className="grid gap-1.5 border-(--fr-card-border) border-t pt-4">
        {order.firstPeriod && (
          <Row
            label={firstPeriodTitle(order.firstPeriod.plan)}
            value={money(order.firstPeriod.amount)}
          />
        )}
        <Row label="Subtotal" value={money(order.subtotal)} />
        {order.shipping > 0 && (
          <Row label="Shipping" value={money(order.shipping)} />
        )}
        {order.discount > 0 && (
          <Row label="Discount" value={`−${money(order.discount)}`} />
        )}
        {order.tax > 0 && (
          <Row
            label={order.pricesIncludeTax ? "Tax included" : "Tax"}
            value={money(order.tax)}
          />
        )}
        <Row
          label={order.plan ? "Paid so far" : "Total"}
          value={money(order.total)}
        />
        {order.amountRefunded > 0 && (
          <Row label="Refunded" value={`−${money(order.amountRefunded)}`} />
        )}
      </div>
      {address && (
        <div className="grid gap-0.5 border-(--fr-card-border) border-t pt-4">
          <span className="text-muted-foreground">Delivering to</span>
          <address className="whitespace-pre-line text-foreground not-italic">
            {[
              address.name,
              address.line1,
              address.line2,
              [address.city, address.state].filter(Boolean).join(", "),
              address.postalCode,
            ]
              .filter(Boolean)
              .join("\n")}
          </address>
        </div>
      )}
    </div>
  );
}

function OrderPage({ id }: { id: string }) {
  const query = useQuery(accountOrderOptions(id));
  const order = query.data;
  return (
    <Card>
      <CardHeader
        icon={<Receipt />}
        title={order ? `Order #${order.number}` : "Order"}
        description={
          order
            ? `Placed ${day(order.createdAt)}${order.email ? `, receipt to ${order.email}` : ""}.`
            : undefined
        }
        action={
          <Button asChild size="sm" variant="ghost">
            <Link to="/account" search={{ tab: "orders" }}>
              <ArrowLeft />
              All orders
            </Link>
          </Button>
        }
      />
      <CardContent className="pt-3">
        {query.isError ? (
          <QueryError error={query.error} retry={() => query.refetch()} />
        ) : !order ? (
          <Skeleton className="h-40" />
        ) : (
          <OrderDetails order={order} />
        )}
      </CardContent>
    </Card>
  );
}

/** Where a package is, in the buyer's words. */
function creditStatus(credit: AccountBookingCredit) {
  if (credit.state === "paying") return "Waiting for the payment";
  if (credit.state === "refunded") return "Refunded";
  if (credit.state === "expired")
    return credit.expiresAt ? `Ran out ${day(credit.expiresAt)}` : "Ran out";
  if (credit.state === "used") return "All sessions booked";
  return `${bookingCreditsLeftWords(credit.left)}${credit.expiresAt ? `, until ${day(credit.expiresAt)}` : ""}`;
}

/** The buyer's packages of sessions, with what's left and where to book. */
function BookingPackages() {
  const query = useQuery(accountBookingCreditsOptions);
  const credits = query.data?.credits ?? [];
  if (!credits.length) return null;
  return (
    <Card>
      <CardHeader
        icon={<Package />}
        title="Packages"
        description="Sessions you've paid for. Book each one when it suits you."
      />
      <CardContent className="pt-3">
        <div className="rounded-lg border border-(--fr-card-border)">
          {credits.map((credit) => (
            <ListRow
              key={credit.id}
              className="[&:not(:last-child)]:border-b"
              title={credit.title}
              description={`${bookingPackageWords(credit.sessions, credit.minutes)} · ${credit.typeTitle} · Bought ${day(credit.boughtAt)}`}
              trailing={
                <>
                  <Badge
                    variant={
                      credit.state === "active"
                        ? "success"
                        : credit.state === "paying"
                          ? "warning"
                          : "neutral"
                    }
                  >
                    {creditStatus(credit)}
                  </Badge>
                  {credit.bookHref && (
                    <Button asChild size="sm" variant="outline">
                      <a href={credit.bookHref}>
                        <CalendarPlus />
                        Book a session
                      </a>
                    </Button>
                  )}
                </>
              }
            />
          ))}
        </div>
      </CardContent>
    </Card>
  );
}

export function OrdersTab({ order }: { order?: string }) {
  return order ? (
    <OrderPage id={order} />
  ) : (
    <div className="grid gap-4">
      <BookingPackages />
      <OrderList />
    </div>
  );
}
