/*
 * An order's page (Admin → Store → Orders → an order, PRD 93, part C): what
 * was bought, by whom, where it goes, the payment, and its timeline, with
 * what an admin can do next: mark it fulfilled (with tracking, and an email
 * to the buyer), cancel it (refunding the rest and putting stock back),
 * refund all or part (confirmed with the amount, and shown as pending until
 * Stripe confirms), send a guest's download links again, and add notes.
 * A bundle's line lists what it granted; a partial refund can take back
 * the grants picked (part D1). Its invoice opens from here, and an admin
 * corrects the buyer's business details on it (PRD 147, part C3). Viewers
 * read it all and change nothing; the server checks again either way.
 */
import {
  type AdminOrder,
  type AdminOrderGrant,
  doorPaymentLabels,
  firstPeriodTitle,
  formatPrice,
  type OrderEventKind,
  orderChangeSchema,
  orderLimits,
  orderPlanProgress,
  orderRefundReasonLabels,
  orderRefundReasons,
} from "@repo/contracts";
import {
  Alert,
  Badge,
  Button,
  CheckboxField,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  Field,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  SettingsCard,
  Textarea,
  toast,
} from "@repo/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link, useParams } from "@tanstack/react-router";
import {
  ArrowLeft,
  Ban,
  ExternalLink,
  Mail,
  PackageCheck,
  RotateCcw,
} from "lucide-react";
import { type ReactNode, useId, useState } from "react";
import { Loading, QueryError } from "../../../components/query-state";
import { post } from "../../../lib/api";
import { ApiError } from "../../../lib/auth-client";
import { queryClient } from "../../../lib/query-client";
import { formatDay } from "../../answers/format";
import { OrderLicenses } from "../../licenses/order-keys";
import { adminOrderOptions, refreshOrders } from "../order-queries";
import { OrderInvoice } from "./order-invoice";
import { orderTime, PaymentBadge, PlanBadge, StageBadge } from "./orders";
import { Cover } from "./products";
import { MoneyInput, useReadOnly } from "./shared";

type Change = { order: AdminOrder; message: string };

/** An admin's change: the page shows the answer, the lists read again. */
function useOrderChange(order: AdminOrder, path: string) {
  return useMutation({
    mutationFn: (body: unknown) =>
      post(
        `/api/admin/store/orders/${encodeURIComponent(order.id)}/${path}`,
        orderChangeSchema,
        body,
      ),
    onSuccess: (change: Change) => {
      queryClient.setQueryData(
        adminOrderOptions(order.id).queryKey,
        change.order,
      );
      refreshOrders();
    },
  });
}

const money = (order: AdminOrder, amount: number) =>
  formatPrice(amount, order.currency);

/** "2 × Tote, Sand": a grant as the admin reads it. */
const grantName = (grant: AdminOrderGrant) =>
  `${grant.quantity > 1 ? `${grant.quantity} × ` : ""}${grant.title}${
    grant.variantTitle ? `, ${grant.variantTitle}` : ""
  }`;

/** What taking a grant back does, in the refund dialog. */
function grantEffect(grant: AdminOrderGrant) {
  if (grant.kind === "course")
    return "Their access to the course ends, unless they have it another way (a plan, another purchase, or free).";
  if (grant.kind === "page")
    return "The page locks for them again, unless they have it another way.";
  if (grant.kind === "digital") return "Its download links stop working.";
  if (grant.kind === "plan")
    return "The plan ends now: prepaid months stop, or the subscription it started is cancelled at Stripe at once.";
  if (grant.kind === "ticket")
    return "Its tickets are void: their QR codes stop working at the door, and their places go back on sale.";
  return "Noted as taken back. Stock stays as it is, as for any refunded item: cancelling the order puts it back.";
}

function FulfilDialog({
  order,
  open,
  onOpenChange,
}: {
  order: AdminOrder;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const ids = { number: useId(), url: useId() };
  const [trackingNumber, setTrackingNumber] = useState("");
  const [trackingUrl, setTrackingUrl] = useState("");
  const [notify, setNotify] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const fulfil = useOrderChange(order, "fulfil");
  const physical = order.items.some((item) => item.kind === "physical");
  const close = (next: boolean) => {
    if (!next) {
      setTrackingNumber("");
      setTrackingUrl("");
      setNotify(true);
      setError(null);
    }
    onOpenChange(next);
  };
  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent>
        <form
          className="grid gap-4"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            const url = trackingUrl.trim();
            if (url && !/^https?:\/\/\S+$/i.test(url))
              return setError("Use a web address (https://…)");
            fulfil.mutate(
              { trackingNumber, trackingUrl: url, notify },
              {
                onSuccess: (change) => {
                  toast.success(change.message);
                  close(false);
                },
                onError: (failure) =>
                  failure instanceof ApiError && failure.status === 400
                    ? setError(failure.message)
                    : toast.error(failure.message),
              },
            );
          }}
        >
          <div className="grid gap-1">
            <DialogTitle>Mark order #{order.number} fulfilled</DialogTitle>
            <DialogDescription>
              {physical
                ? "Once it's packed and sent. Add the tracking so the buyer can follow it."
                : "Once the buyer has what they bought."}
            </DialogDescription>
          </div>
          {physical && (
            <>
              <Field label="Tracking number" htmlFor={ids.number} optional>
                <Input
                  id={ids.number}
                  autoFocus
                  maxLength={orderLimits.trackingNumber}
                  value={trackingNumber}
                  spellCheck={false}
                  onChange={(event) => setTrackingNumber(event.target.value)}
                />
              </Field>
              <Field
                label="Tracking link"
                htmlFor={ids.url}
                optional
                error={error}
              >
                <Input
                  id={ids.url}
                  type="url"
                  inputMode="url"
                  placeholder="https://"
                  maxLength={orderLimits.trackingUrl}
                  value={trackingUrl}
                  aria-invalid={!!error || undefined}
                  onChange={(event) => {
                    setTrackingUrl(event.target.value);
                    setError(null);
                  }}
                />
              </Field>
            </>
          )}
          <CheckboxField
            checked={notify && !!order.customer.email}
            disabled={!order.customer.email}
            onCheckedChange={(value) => setNotify(value === true)}
            label="Email the buyer that it's on its way"
            description={
              order.customer.email
                ? `To ${order.customer.email}, with the tracking.`
                : "There's no email on this order."
            }
          />
          <DialogFooter>
            <Button
              type="button"
              variant="secondary"
              onClick={() => close(false)}
            >
              Cancel
            </Button>
            <Button type="submit" loading={fulfil.isPending}>
              Mark fulfilled
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function CancelDialog({
  order,
  open,
  onOpenChange,
}: {
  order: AdminOrder;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const reasonId = useId();
  const [reason, setReason] = useState("");
  const canRefund = order.refundable > 0 && !!order.payment.paymentIntent;
  const [refund, setRefund] = useState(true);
  const [restock, setRestock] = useState(true);
  const cancel = useOrderChange(order, "cancel");
  const refunding = canRefund && refund;
  const close = (next: boolean) => {
    if (!next) {
      setReason("");
      setRefund(true);
      setRestock(true);
    }
    onOpenChange(next);
  };
  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent>
        <form
          className="grid gap-4"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            cancel.mutate(
              { reason, refund: refunding, restock },
              {
                onSuccess: (change) => {
                  toast.success(change.message);
                  close(false);
                },
                onError: (failure) => toast.error(failure.message),
              },
            );
          }}
        >
          <div className="grid gap-1">
            <DialogTitle>Cancel order #{order.number}?</DialogTitle>
            <DialogDescription>
              It stays in the list as cancelled, and the buyer sees it in their
              account. This can't be undone.
              {paymentsToCome(order) > 0
                ? ` It also cancels ${toCome(paymentsToCome(order))} on its payment plan.`
                : ""}
            </DialogDescription>
          </div>
          <Field label="Why" htmlFor={reasonId} optional>
            <Input
              id={reasonId}
              autoFocus
              maxLength={orderLimits.reason}
              placeholder="Out of stock"
              value={reason}
              onChange={(event) => setReason(event.target.value)}
            />
          </Field>
          {canRefund && (
            <CheckboxField
              checked={refund}
              onCheckedChange={(value) => setRefund(value === true)}
              label={`Refund the ${money(order, order.refundable)} left`}
              description="Through Stripe, to the card or account they paid with. The order shows it once Stripe confirms."
            />
          )}
          <CheckboxField
            checked={restock}
            onCheckedChange={(value) => setRestock(value === true)}
            label="Put the items back in stock"
            description="Only products that count their stock."
          />
          <DialogFooter>
            <Button
              type="button"
              variant="secondary"
              onClick={() => close(false)}
            >
              Keep order
            </Button>
            <Button type="submit" variant="danger" loading={cancel.isPending}>
              {refunding
                ? `Cancel and refund ${money(order, order.refundable)}`
                : "Cancel order"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function RefundDialog({
  order,
  open,
  onOpenChange,
}: {
  order: AdminOrder;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const ids = { amount: useId(), note: useId() };
  const [amount, setAmount] = useState<number | null>(order.refundable);
  const [reason, setReason] = useState<(typeof orderRefundReasons)[number]>(
    "requested_by_customer",
  );
  const [note, setNote] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // The second step: the amount, stated, before anything is sent.
  const [confirming, setConfirming] = useState(false);
  // This refund's own id: sent again (a retry after Stripe didn't answer),
  // it's the same refund to Stripe, never a second one.
  const [key, setKey] = useState(() => crypto.randomUUID());
  // A bundle's grants to take back with a partial refund (part D1).
  const [revoke, setRevoke] = useState<string[]>([]);
  const refund = useOrderChange(order, "refund");
  const close = (next: boolean) => {
    if (!next) {
      setAmount(order.refundable);
      setReason("requested_by_customer");
      setNote("");
      setError(null);
      setConfirming(false);
      setKey(crypto.randomUUID());
      setRevoke([]);
    }
    onOpenChange(next);
  };
  const whole = amount === order.refundable;
  const grants = order.items.flatMap((item) =>
    (item.grants ?? []).filter((grant) => !grant.revokedAt),
  );
  // A full refund takes back every grant once Stripe confirms it.
  const taking = whole ? [] : revoke;
  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent>
        {confirming && amount !== null ? (
          <div className="grid gap-4">
            <div className="grid gap-1">
              <DialogTitle>
                Refund {money(order, amount)} to{" "}
                {order.customer.name ?? order.customer.email ?? "the buyer"}?
              </DialogTitle>
              <DialogDescription>
                Stripe sends {money(order, amount)} back to the card or account
                they paid with
                {whole
                  ? ", which is everything left on the order"
                  : `, leaving ${money(order, order.refundable - amount)} on the order`}
                . It can't be undone. The buyer gets an email once Stripe
                confirms.
                {whole && grants.length > 0
                  ? " Everything the order granted is taken back then."
                  : ""}
                {taking.length > 0
                  ? ` It takes back ${taking.length === 1 ? "1 thing" : `${taking.length} things`} the order granted.`
                  : ""}
                {/* A payment plan (PRD 126) ends with a refund of all it
                    has paid, or one that takes back what it bought. */}
                {paymentsToCome(order) > 0
                  ? whole || taking.length > 0
                    ? ` It also cancels ${toCome(paymentsToCome(order))}, so no more is taken; it comes off the newest payments first.`
                    : ` It comes off the newest payments first. The plan carries on, and ${toCome(paymentsToCome(order))} ${paymentsToCome(order) === 1 ? "is" : "are"} taken as planned.`
                  : ""}
              </DialogDescription>
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="secondary"
                onClick={() => setConfirming(false)}
              >
                Back
              </Button>
              <Button
                type="button"
                variant="danger"
                loading={refund.isPending}
                onClick={() =>
                  refund.mutate(
                    {
                      amount,
                      reason,
                      note,
                      key,
                      ...(taking.length ? { revoke: taking } : {}),
                    },
                    {
                      onSuccess: (change) => {
                        toast.success(change.message);
                        close(false);
                      },
                      onError: (failure) => {
                        setConfirming(false);
                        if (
                          failure instanceof ApiError &&
                          failure.status === 400
                        )
                          setError(failure.message);
                        else toast.error(failure.message);
                      },
                    },
                  )
                }
              >
                Refund {money(order, amount)}
              </Button>
            </DialogFooter>
          </div>
        ) : (
          <form
            className="grid gap-4"
            noValidate
            onSubmit={(event) => {
              event.preventDefault();
              if (problem) return setError(problem);
              if (!amount || amount < 1)
                return setError("Enter an amount to refund");
              if (amount > order.refundable)
                return setError(
                  `You can refund at most ${money(order, order.refundable)}`,
                );
              setConfirming(true);
            }}
          >
            <div className="grid gap-1">
              <DialogTitle>Refund order #{order.number}</DialogTitle>
              <DialogDescription>
                {money(order, order.refundable)} of {money(order, order.total)}{" "}
                can still be refunded
                {order.refundPending > 0
                  ? `: ${money(order, order.refundPending)} is already on its way back`
                  : ""}
                .
              </DialogDescription>
            </div>
            <Field
              label="Amount"
              htmlFor={ids.amount}
              error={error}
              labelAction={
                !whole && (
                  <Button
                    type="button"
                    variant="link"
                    size="sm"
                    className="h-auto p-0"
                    onClick={() => {
                      setAmount(order.refundable);
                      setError(null);
                    }}
                  >
                    Everything left
                  </Button>
                )
              }
            >
              <MoneyInput
                id={ids.amount}
                autoFocus
                currency={order.currency}
                value={amount}
                aria-invalid={!!error || undefined}
                onValidity={setProblem}
                onChange={(next) => {
                  setAmount(next);
                  setError(null);
                }}
              />
            </Field>
            <Field label="Reason">
              <Select
                value={reason}
                onValueChange={(value) =>
                  setReason(value as (typeof orderRefundReasons)[number])
                }
              >
                <SelectTrigger aria-label="Reason">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {orderRefundReasons.map((each) => (
                    <SelectItem key={each} value={each}>
                      {orderRefundReasonLabels[each]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field label="Note" htmlFor={ids.note} optional>
              <Input
                id={ids.note}
                maxLength={orderLimits.reason}
                placeholder="Arrived damaged"
                value={note}
                onChange={(event) => setNote(event.target.value)}
              />
            </Field>
            {grants.length > 0 && (
              <fieldset className="grid gap-2.5">
                <legend className="mb-2 font-[550] text-foreground">
                  Take back what the order granted
                </legend>
                {whole ? (
                  <p className="text-muted-foreground">
                    A full refund takes back everything the order granted (its
                    courses and its bundles' items) once Stripe confirms it:
                    courses close and downloads stop. Stock stays as it is, as
                    for the order's other items.
                  </p>
                ) : (
                  <>
                    <p className="text-muted-foreground">
                      A partial refund keeps them unless you tick them here.
                    </p>
                    {grants.map((grant) => (
                      <CheckboxField
                        key={grant.id}
                        checked={revoke.includes(grant.id)}
                        onCheckedChange={(value) =>
                          setRevoke((now) =>
                            value === true
                              ? [...now, grant.id]
                              : now.filter((id) => id !== grant.id),
                          )
                        }
                        label={grantName(grant)}
                        description={grantEffect(grant)}
                      />
                    ))}
                  </>
                )}
              </fieldset>
            )}
            <DialogFooter>
              <Button
                type="button"
                variant="secondary"
                onClick={() => close(false)}
              >
                Cancel
              </Button>
              <Button type="submit">Review refund</Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

function Row({ label, children }: { label: ReactNode; children: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <span className="text-muted-foreground">{label}</span>
      <span className="min-w-0 text-right text-foreground tabular-nums">
        {children}
      </span>
    </div>
  );
}

function Items({ order }: { order: AdminOrder }) {
  return (
    <SettingsCard title="Items">
      <ul className="grid gap-3">
        {order.items.map((item) => (
          <li key={item.id} className="flex min-w-0 items-center gap-3">
            <Cover src={item.image} className="size-10" />
            <span className="grid min-w-0 flex-1">
              <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                {item.productId ? (
                  <Link
                    to="/admin/store/products/$productId"
                    params={{ productId: item.productId }}
                    className="truncate font-[550] text-foreground hover:underline"
                  >
                    {item.title}
                  </Link>
                ) : (
                  <span className="truncate font-[550] text-foreground">
                    {item.title}
                  </span>
                )}
                {item.download && <Badge variant="outline">Download</Badge>}
                {/* An order bump (PRD 126, part A1). */}
                {item.bump && (
                  <Badge variant="outline">Added at checkout</Badge>
                )}
              </span>
              <span className="truncate text-(--fr-text-muted)">
                {[item.variantTitle, item.sku && `SKU ${item.sku}`]
                  .filter(Boolean)
                  .join(" · ") ||
                  (item.kind === "digital"
                    ? "Digital"
                    : item.kind === "bundle"
                      ? "Bundle"
                      : item.kind === "course"
                        ? "Course"
                        : item.kind === "page"
                          ? "Page, sold once"
                          : item.kind === "ticket"
                            ? "Ticket"
                            : "Physical")}
              </span>
              {item.grants?.length ? (
                <ul
                  className="mt-1 grid gap-0.5"
                  aria-label={`What ${item.title} granted`}
                >
                  {item.grants.map((grant) => (
                    <li
                      key={grant.id}
                      className="flex min-w-0 flex-wrap items-center gap-x-2 text-(--fr-text-muted)"
                    >
                      <span
                        className={
                          grant.revokedAt ? "truncate line-through" : "truncate"
                        }
                      >
                        {grantName(grant)}
                      </span>
                      <span>
                        {grant.kind === "course"
                          ? "Course"
                          : grant.kind === "page"
                            ? "Page"
                            : grant.kind === "digital"
                              ? "Download"
                              : grant.kind === "plan"
                                ? grant.endsAt && !grant.revokedAt
                                  ? `Plan, until ${formatDay(grant.endsAt)}`
                                  : "Plan"
                                : grant.kind === "ticket"
                                  ? "Tickets"
                                  : "Ships"}
                      </span>
                      {grant.revokedAt && (
                        <Badge variant="outline">Taken back</Badge>
                      )}
                    </li>
                  ))}
                </ul>
              ) : null}
            </span>
            <span className="shrink-0 text-right tabular-nums">
              <span className="block text-foreground">
                {money(order, item.total)}
              </span>
              <span className="block text-(--fr-text-muted)">
                {item.quantity} × {money(order, item.unitPrice)}
              </span>
            </span>
          </li>
        ))}
      </ul>
      <div className="grid gap-1.5 border-(--fr-card-border) border-t pt-3">
        {order.firstPeriod && (
          <Row label={firstPeriodTitle(order.firstPeriod.plan)}>
            {money(order, order.firstPeriod.amount)}
          </Row>
        )}
        <Row label="Subtotal">{money(order, order.subtotal)}</Row>
        {order.shipping > 0 && (
          <Row label={order.shippingRate ?? "Shipping"}>
            {money(order, order.shipping)}
          </Row>
        )}
        {order.discount > 0 && (
          <Row
            label={
              order.promotionCodes.length
                ? `Discount (${order.promotionCodes.join(", ")})`
                : "Discount"
            }
          >
            −{money(order, order.discount)}
          </Row>
        )}
        {order.tax > 0 && (
          <Row label={order.pricesIncludeTax ? "Tax included" : "Tax"}>
            {money(order, order.tax)}
          </Row>
        )}
        <Row
          label={
            <span className="text-foreground">
              {order.plan ? "Paid so far" : "Total"}
            </span>
          }
        >
          <span className="font-[550]">{money(order, order.total)}</span>
        </Row>
        {order.amountRefunded > 0 && (
          <Row label="Refunded">−{money(order, order.amountRefunded)}</Row>
        )}
        {order.refundPending > 0 && (
          <Row label="Refund pending">−{money(order, order.refundPending)}</Row>
        )}
        {order.amountDisputed > 0 && (
          <Row label="Lost to a dispute">
            {money(order, order.amountDisputed)}
          </Row>
        )}
      </div>
    </SettingsCard>
  );
}

const eventDot: Record<OrderEventKind, string> = {
  placed: "bg-muted-foreground",
  paid: "bg-success",
  refund_requested: "bg-(--fr-warning)",
  refunded: "bg-(--fr-warning)",
  fulfilled: "bg-success",
  cancelled: "bg-destructive",
  note: "bg-tint",
  email: "bg-muted-foreground",
  revoked: "bg-(--fr-warning)",
  plan: "bg-tint",
};

/** The payments a running plan has still to take (PRD 126), or 0. */
const paymentsToCome = (order: AdminOrder) =>
  order.plan && (order.plan.state === "paying" || order.plan.state === "paused")
    ? order.plan.payments - order.plan.paid
    : 0;
const toCome = (count: number) =>
  count === 1
    ? "the payment still to come"
    : `the ${count} payments still to come`;

function Timeline({
  order,
  readOnly,
}: {
  order: AdminOrder;
  readOnly: boolean;
}) {
  const noteId = useId();
  const [note, setNote] = useState("");
  const add = useOrderChange(order, "notes");
  return (
    <SettingsCard title="Timeline">
      <ol className="grid gap-3">
        {order.timeline.map((event) => (
          <li key={event.id} className="grid grid-cols-[12px_1fr] gap-2.5">
            <span
              aria-hidden
              className={`mt-1.5 size-2 rounded-full ${eventDot[event.kind]}`}
            />
            <span className="grid min-w-0 gap-0.5">
              <span
                className={
                  event.kind === "note"
                    ? "whitespace-pre-wrap break-words text-foreground"
                    : "break-words text-foreground"
                }
              >
                {event.message}
              </span>
              <span className="text-(--fr-text-muted)">
                {orderTime(event.createdAt)}
                {event.actor ? ` · ${event.actor.name}` : ""}
              </span>
            </span>
          </li>
        ))}
      </ol>
      {!readOnly && (
        <form
          className="grid gap-2 border-(--fr-card-border) border-t pt-3"
          onSubmit={(event) => {
            event.preventDefault();
            if (!note.trim()) return;
            add.mutate(
              { note },
              {
                onSuccess: () => setNote(""),
                onError: (failure) => toast.error(failure.message),
              },
            );
          }}
        >
          <label htmlFor={noteId} className="sr-only">
            Add a note
          </label>
          <Textarea
            id={noteId}
            rows={2}
            maxLength={orderLimits.note}
            placeholder="Add a note for the team. The buyer never sees it."
            value={note}
            onChange={(event) => setNote(event.target.value)}
          />
          <div className="flex justify-end">
            <Button
              type="submit"
              size="sm"
              variant="secondary"
              disabled={!note.trim()}
              loading={add.isPending}
            >
              Add note
            </Button>
          </div>
        </form>
      )}
    </SettingsCard>
  );
}

/** Fresh download links, emailed: for a guest whose links have expired. */
function ResendDownloads({ order }: { order: AdminOrder }) {
  const send = useOrderChange(order, "downloads");
  return (
    <div className="grid justify-items-start gap-1.5 border-(--fr-card-border) border-t pt-3">
      <span className="text-(--fr-text-muted)">
        {order.customer.userId
          ? "Their account always has fresh download links."
          : "Download links last 7 days, and a guest has no account to get fresh ones from."}
      </span>
      <Button
        size="sm"
        variant="secondary"
        loading={send.isPending}
        onClick={() =>
          send.mutate(
            {},
            {
              onSuccess: (change) => toast.success(change.message),
              onError: (failure) => toast.error(failure.message),
            },
          )
        }
      >
        <Mail />
        Send download links
      </Button>
    </div>
  );
}

function Customer({
  order,
  readOnly,
}: {
  order: AdminOrder;
  readOnly: boolean;
}) {
  const { customer, shippingAddress: address } = order;
  return (
    <SettingsCard title="Customer">
      <div className="grid gap-0.5">
        <span className="font-[550] text-foreground">
          {customer.name ?? "No name"}
        </span>
        {customer.email && (
          <a
            href={`mailto:${customer.email}`}
            className="truncate text-muted-foreground hover:underline"
          >
            {customer.email}
          </a>
        )}
        {customer.phone && (
          <span className="text-muted-foreground">{customer.phone}</span>
        )}
        <span className="text-(--fr-text-muted)">
          {customer.orders === 1
            ? "Their first order"
            : `${customer.orders} paid orders`}
          {customer.userId ? " · has an account" : " · checked out as a guest"}
        </span>
      </div>
      {address && (
        <div className="grid gap-0.5 border-(--fr-card-border) border-t pt-3">
          <span className="text-label">Ships to</span>
          <address className="whitespace-pre-line text-foreground not-italic">
            {[
              address.name,
              address.line1,
              address.line2,
              [address.city, address.state].filter(Boolean).join(", "),
              address.postalCode,
              address.country,
            ]
              .filter(Boolean)
              .join("\n")}
          </address>
        </div>
      )}
      {order.note && (
        <div className="grid gap-0.5 border-(--fr-card-border) border-t pt-3">
          <span className="text-label">Their note</span>
          <span className="whitespace-pre-wrap break-words text-foreground">
            {order.note}
          </span>
        </div>
      )}
      {order.actions.resendDownloads && !readOnly && (
        <ResendDownloads order={order} />
      )}
    </SettingsCard>
  );
}

/**
 * A payment plan (PRD 126): where it is, and each payment so far, paid or
 * failed, with Stripe's page for it.
 */
function Plan({ order }: { order: AdminOrder }) {
  const plan = order.plan;
  if (!plan) return null;
  return (
    <SettingsCard title="Payment plan">
      <div className="grid gap-1.5">
        <Row label="State">
          <PlanBadge state={plan.state} />
        </Row>
        <Row label="Payments">
          {orderPlanProgress(plan)}, {money(order, plan.amount)} each
        </Row>
        {plan.instalments.length > 0 && (
          <ol className="mt-1 grid gap-1 border-(--fr-card-border) border-t pt-2">
            {plan.instalments.map((payment, index) => (
              <li
                key={payment.invoiceId}
                className="flex items-center justify-between gap-2"
              >
                <span className="text-muted-foreground">
                  {index + 1}.{" "}
                  {payment.status === "paid"
                    ? `Paid ${orderTime(payment.paidAt ?? "")}`
                    : `Failed ${orderTime(payment.failedAt ?? "")}`}
                </span>
                <span className="flex items-center gap-1.5">
                  {payment.status === "failed" && (
                    <Badge variant="warning">Failed</Badge>
                  )}
                  <span className="tabular-nums">
                    {money(order, payment.amount)}
                  </span>
                  {payment.stripeUrl && (
                    <a
                      href={payment.stripeUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="text-tint"
                      aria-label={`Payment ${index + 1} in Stripe`}
                    >
                      <ExternalLink className="size-3" aria-hidden />
                    </a>
                  )}
                </span>
              </li>
            ))}
          </ol>
        )}
      </div>
    </SettingsCard>
  );
}

function Payment({ order }: { order: AdminOrder }) {
  return (
    <SettingsCard title="Payment">
      <div className="grid gap-1.5">
        {order.paidAt && <Row label="Paid">{orderTime(order.paidAt)}</Row>}
        <Row label="Taken">{money(order, order.total)}</Row>
        {order.payment.door && (
          <Row label="At the door">
            {doorPaymentLabels[order.payment.door]}, outside Stripe: refund it
            by hand
          </Row>
        )}
        {order.amountRefunded > 0 && (
          <Row label="Refunded">{money(order, order.amountRefunded)}</Row>
        )}
        {/* Paid through an abandoned checkout's resume link (PRD 151). */}
        {order.recovered && (
          <Row label="Recovered">
            From abandoned checkout #{order.recovered.fromOrder.number}, emailed{" "}
            {orderTime(order.recovered.sentAt)}
            {order.recovered.code ? `, with ${order.recovered.code}` : ""}
          </Row>
        )}
        {order.refundPending > 0 && (
          <Row label="Refund pending">{money(order, order.refundPending)}</Row>
        )}
        {order.payment.stripeUrl && (
          <a
            href={order.payment.stripeUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 text-tint hover:underline"
          >
            Open in Stripe
            <ExternalLink className="size-3" aria-hidden />
          </a>
        )}
      </div>
    </SettingsCard>
  );
}

function Fulfilment({ order }: { order: AdminOrder }) {
  if (!order.fulfilledAt && !order.cancelledAt) return null;
  return (
    <SettingsCard title={order.cancelledAt ? "Cancelled" : "Fulfilled"}>
      <div className="grid gap-1.5">
        <Row label={order.cancelledAt ? "Cancelled" : "Marked"}>
          {orderTime(order.cancelledAt ?? order.fulfilledAt ?? "")}
        </Row>
        {order.trackingNumber && (
          <Row label="Tracking">{order.trackingNumber}</Row>
        )}
        {order.trackingUrl && (
          <a
            href={order.trackingUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 text-tint hover:underline"
          >
            Track the parcel
            <ExternalLink className="size-3" aria-hidden />
          </a>
        )}
      </div>
    </SettingsCard>
  );
}

export default function AdminStoreOrderPage() {
  const { orderId } = useParams({ from: "/admin/store/orders/$orderId" });
  const readOnly = useReadOnly();
  const query = useQuery(adminOrderOptions(orderId));
  const [dialog, setDialog] = useState<"fulfil" | "cancel" | "refund" | null>(
    null,
  );
  const order = query.data;
  const opener = (name: "fulfil" | "cancel" | "refund") => (open: boolean) =>
    setDialog(open ? name : null);
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="flex h-12.75 shrink-0 items-center gap-2 border-border border-b px-2.5">
        <Button asChild variant="ghost" size="icon" aria-label="All orders">
          <Link to="/admin/store/orders">
            <ArrowLeft />
          </Link>
        </Button>
        <h1 className="truncate font-[550] text-[12px] text-foreground">
          {order ? `Order #${order.number}` : "Order"}
        </h1>
        {order && (
          <span className="flex items-center gap-1 max-sm:hidden">
            <StageBadge stage={order.stage} />
            <PaymentBadge status={order.status} />
            <PlanBadge state={order.plan?.state ?? null} />
          </span>
        )}
        <span className="flex-1" />
        {order && !readOnly && (
          <span className="flex items-center gap-1.5">
            {order.actions.cancel && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setDialog("cancel")}
                aria-label="Cancel order"
              >
                <Ban />
                <span className="max-sm:hidden">Cancel</span>
              </Button>
            )}
            {order.actions.refund && (
              <Button
                size="sm"
                variant="secondary"
                onClick={() => setDialog("refund")}
                aria-label="Refund"
              >
                <RotateCcw />
                <span className="max-sm:hidden">Refund</span>
              </Button>
            )}
            {order.actions.fulfil && (
              <Button size="sm" onClick={() => setDialog("fulfil")}>
                <PackageCheck />
                Mark fulfilled
              </Button>
            )}
          </span>
        )}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto grid w-full max-w-240 gap-5 px-5 pt-6 pb-20">
          {query.isError ? (
            <QueryError error={query.error} retry={() => query.refetch()} />
          ) : !order ? (
            <Loading />
          ) : (
            <>
              <p className="text-(--fr-text-muted)">
                Placed {orderTime(order.createdAt)}
                {order.customer.email ? ` by ${order.customer.email}` : ""}
              </p>
              {order.oversold && (
                <Alert tone="danger" title="Oversold">
                  Paying took more stock than was left. Check you can send
                  everything before you fulfil it, or cancel and refund.
                </Alert>
              )}
              {order.refundPending > 0 && (
                <Alert tone="info" title="Refund pending">
                  Stripe is refunding {money(order, order.refundPending)}. The
                  order shows it as refunded once Stripe confirms, usually
                  within a minute; until then that money can't be refunded
                  again.
                </Alert>
              )}
              {order.plan?.state === "paused" && (
                <Alert tone="warning" title="Paused: a payment is due">
                  Payment {order.plan.paid + 1} of {order.plan.payments} failed
                  and Stripe has stopped retrying, so what the order bought is
                  closed. It opens again once the buyer pays it from the order
                  in their account.
                </Alert>
              )}
              {order.plan && order.plan.paid > order.plan.payments && (
                <Alert tone="danger" title="Paid more than the plan">
                  Stripe took {order.plan.paid} payments on a plan of{" "}
                  {order.plan.payments}, after it should have ended. Refund the
                  extra, and check the subscription is cancelled in Stripe.
                </Alert>
              )}
              {order.plan && order.plan.paidAfterStop > 0 && (
                <Alert tone="danger" title="Paid after the plan stopped">
                  {order.plan.paid} of {order.plan.payments} paid, but Stripe
                  had already stopped the plan, so what the order bought stays
                  closed. Refund{" "}
                  {order.plan.paidAfterStop === 1
                    ? "the payment"
                    : `the ${order.plan.paidAfterStop} payments`}{" "}
                  taken after the stop.
                </Alert>
              )}
              {order.status === "processing" && (
                <Alert tone="warning" title="The payment is still processing">
                  Stripe hasn't confirmed the money yet (a bank debit can take
                  days). Wait before sending anything.
                </Alert>
              )}
              <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
                <div className="grid min-w-0 gap-5">
                  <Items order={order} />
                  <OrderLicenses orderId={order.id} />
                  <Timeline order={order} readOnly={readOnly} />
                </div>
                <div className="grid min-w-0 gap-5">
                  <Customer order={order} readOnly={readOnly} />
                  <Fulfilment order={order} />
                  <Plan order={order} />
                  <Payment order={order} />
                  <OrderInvoice order={order} readOnly={readOnly} />
                </div>
              </div>
              <FulfilDialog
                order={order}
                open={dialog === "fulfil"}
                onOpenChange={opener("fulfil")}
              />
              <CancelDialog
                order={order}
                open={dialog === "cancel"}
                onOpenChange={opener("cancel")}
              />
              <RefundDialog
                key={order.refundable}
                order={order}
                open={dialog === "refund"}
                onOpenChange={opener("refund")}
              />
            </>
          )}
        </div>
      </div>
    </div>
  );
}
