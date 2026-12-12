/*
 * Admin → Store → Discounts (PRD 93, part B): the codes buyers type in
 * their cart. Each is a bare coupon in Stripe, with no promotion code, so
 * no Stripe form takes it (plan checkout included): a percentage or an
 * amount, with an optional smallest order, limit and end date. The server
 * checks a typed code against these before checkout hands Stripe the coupon. A code can be switched off and on, not edited: make
 * a new one instead, as Stripe does.
 *
 * PRD 147 part B2a: a code can be only for an event's tickets, or some of
 * them; it then works on that event's page, not in the cart.
 */
import {
  type Discount,
  type DiscountInput,
  type DiscountKind,
  type DiscountList,
  discountInputSchema,
  discountSchema,
  formatPrice,
} from "@repo/contracts";
import {
  Alert,
  Button,
  CheckboxField,
  createDataTableColumnHelper,
  DataTable,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  Field,
  Input,
  Segmented,
  SegmentedItem,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Switch,
  toast,
} from "@repo/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Plus, TicketPercent } from "lucide-react";
import { useId, useMemo, useState } from "react";
import { QueryError } from "../../../components/query-state";
import { post } from "../../../lib/api";
import { ApiError } from "../../../lib/auth-client";
import { queryClient } from "../../../lib/query-client";
import { ListToolbar } from "../../admin/list";
import { adminDiscountsOptions } from "../queries";
import {
  GroupField,
  MoneyInput,
  StoreTabs,
  useCurrency,
  useReadOnly,
  useValidity,
} from "./shared";

const refresh = () =>
  queryClient.invalidateQueries({ queryKey: adminDiscountsOptions.queryKey });

/** "10% off" or "£5.00 off". */
export function discountText(
  discount: Pick<Discount, "kind" | "value">,
  currency: string,
) {
  return discount.kind === "percent"
    ? `${discount.value}% off`
    : `${formatPrice(discount.value, currency)} off`;
}

const dateText = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
  });

/** What a code is for: the shop, or an event's tickets (some of them). */
function scopeText(discount: Discount) {
  if (!discount.event) return null;
  const tiers = discount.tiers.map((tier) => tier.name);
  return tiers.length
    ? `${tiers.join(", ")} tickets to ${discount.event.title}`
    : `Tickets to ${discount.event.title}`;
}

function conditions(discount: Discount, currency: string) {
  const parts = [
    discount.minimum !== null
      ? `${discount.event ? "Spending" : "Orders of"} ${formatPrice(discount.minimum, discount.currency ?? currency)} or more`
      : null,
    discount.maxRedemptions !== null
      ? `${discount.maxRedemptions} ${discount.maxRedemptions === 1 ? "use" : "uses"}`
      : null,
    discount.expiresAt
      ? `${new Date(discount.expiresAt) < new Date() ? "Ended" : "Ends"} ${dateText(discount.expiresAt)}`
      : null,
  ].filter(Boolean);
  return parts.length ? parts.join(" · ") : "Any order, no end";
}

type Draft = {
  code: string;
  kind: DiscountKind;
  percent: string;
  amount: number | null;
  minimum: number | null;
  maxRedemptions: string;
  /** yyyy-mm-dd, the last day it works; "" for no end. */
  ends: string;
  /** The event whose tickets it's only for; "" for the shop. */
  eventId: string;
  /** Some of its tickets; none ticked: all of them. */
  tierIds: string[];
};
const blank: Draft = {
  code: "",
  kind: "percent",
  percent: "10",
  amount: null,
  minimum: null,
  maxRedemptions: "",
  ends: "",
  eventId: "",
  tierIds: [],
};
const shop = "shop";

/** The draft as the API takes it; the end date runs to the end of that day. */
function inputOf(draft: Draft): DiscountInput {
  const ends = draft.ends ? new Date(`${draft.ends}T23:59:59`) : null;
  return {
    code: draft.code,
    kind: draft.kind,
    value:
      draft.kind === "percent"
        ? Number(draft.percent) || 0
        : (draft.amount ?? 0),
    minimum: draft.minimum,
    maxRedemptions: draft.maxRedemptions
      ? Number(draft.maxRedemptions) || 0
      : null,
    expiresAt:
      ends && !Number.isNaN(ends.getTime()) ? ends.toISOString() : null,
    eventId: draft.eventId || null,
    tierIds: draft.eventId ? draft.tierIds : [],
  };
}

function NewDiscountDialog({
  open,
  onClose,
  currency,
  events,
}: {
  open: boolean;
  onClose: () => void;
  currency: string;
  events: DiscountList["events"];
}) {
  const ids = {
    code: useId(),
    value: useId(),
    minimum: useId(),
    limit: useId(),
    ends: useId(),
    scope: useId(),
  };
  const [draft, setDraft] = useState<Draft>(blank);
  const [attempted, setAttempted] = useState(false);
  const [problem, setProblem] = useState<{
    field: string;
    message: string;
  } | null>(null);
  const [invalid, report] = useValidity();
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => {
    setDraft((current) => ({ ...current, [key]: value }));
    setProblem(null);
  };
  const parsed = discountInputSchema.safeParse(inputOf(draft));
  const chosenEvent = events.find((event) => event.id === draft.eventId);
  const today = new Date().toISOString().slice(0, 10);
  const pastEnd = draft.ends !== "" && draft.ends < today;
  const issue = (field: string) =>
    problem?.field === field
      ? problem.message
      : (invalid.get(field) ??
        (attempted && !parsed.success
          ? (parsed.error.issues.find((each) => each.path[0] === field)
              ?.message ?? null)
          : null));
  const save = useMutation({
    mutationFn: () =>
      post("/api/admin/store/discounts", discountSchema, inputOf(draft)),
    onSuccess: (made) => {
      void refresh();
      toast.success(`Made ${made.code}`);
      setDraft(blank);
      setAttempted(false);
      onClose();
    },
    onError: (error) => {
      if (error instanceof ApiError && error.status === 409)
        setProblem({ field: "code", message: error.message });
      else setProblem({ field: "form", message: error.message });
    },
  });
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="w-[min(560px,calc(100%-32px))]">
        <form
          noValidate
          className="grid max-h-[80dvh] gap-4 overflow-y-auto px-0.5"
          onSubmit={(event) => {
            event.preventDefault();
            setAttempted(true);
            if (parsed.success && invalid.size === 0 && !pastEnd) save.mutate();
          }}
        >
          <div className="grid gap-1 pr-8">
            <DialogTitle>New discount code</DialogTitle>
            <DialogDescription>
              Off the whole order, once per order. It's made in Stripe, so it
              can't be edited later: switch it off and make another.
            </DialogDescription>
          </div>
          {problem?.field === "form" && (
            <p role="alert" className="text-[12px] text-destructive">
              {problem.message}
            </p>
          )}
          <Field
            label="Code"
            htmlFor={ids.code}
            hint="What buyers type. Letters, digits, dashes and underscores."
            error={issue("code")}
          >
            <Input
              id={ids.code}
              autoFocus
              value={draft.code}
              maxLength={40}
              spellCheck={false}
              autoComplete="off"
              placeholder="SUMMER10"
              aria-invalid={!!issue("code") || undefined}
              onChange={(event) =>
                set("code", event.target.value.toUpperCase().replace(/\s/g, ""))
              }
            />
          </Field>
          {events.length > 0 && (
            <Field
              label="Works on"
              htmlFor={ids.scope}
              hint={
                chosenEvent
                  ? "Typed on the event's page when buying tickets. The cart doesn't take it."
                  : "Typed in the cart. Tickets to events take only their own codes."
              }
              error={issue("eventId") ?? issue("tierIds")}
            >
              <Select
                value={draft.eventId || shop}
                onValueChange={(value) =>
                  setDraft((current) => ({
                    ...current,
                    eventId: value === shop ? "" : value,
                    tierIds: [],
                  }))
                }
              >
                <SelectTrigger id={ids.scope}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={shop}>The shop's products</SelectItem>
                  {events.map((event) => (
                    <SelectItem key={event.id} value={event.id}>
                      Tickets to {event.title}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          )}
          {chosenEvent && chosenEvent.tiers.length > 1 && (
            <GroupField label="Which tickets">
              <div className="grid gap-2">
                {chosenEvent.tiers.map((tier) => (
                  <CheckboxField
                    key={tier.id}
                    label={tier.name}
                    checked={draft.tierIds.includes(tier.id)}
                    onCheckedChange={(checked) =>
                      set(
                        "tierIds",
                        checked === true
                          ? [...draft.tierIds, tier.id]
                          : draft.tierIds.filter((each) => each !== tier.id),
                      )
                    }
                  />
                ))}
                <p className="text-[11px] text-muted-foreground">
                  None ticked: every ticket to it.
                </p>
              </div>
            </GroupField>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            <GroupField label="Takes off">
              <Segmented
                type="single"
                aria-label="Takes off"
                value={draft.kind}
                onValueChange={(value) =>
                  value && set("kind", value as DiscountKind)
                }
              >
                <SegmentedItem value="percent">A percentage</SegmentedItem>
                <SegmentedItem value="amount">An amount</SegmentedItem>
              </Segmented>
            </GroupField>
            <Field
              label={draft.kind === "percent" ? "Percentage" : "Amount"}
              htmlFor={ids.value}
              error={issue("value")}
            >
              {draft.kind === "percent" ? (
                <Input
                  id={ids.value}
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={100}
                  step={1}
                  value={draft.percent}
                  aria-invalid={!!issue("value") || undefined}
                  onChange={(event) => set("percent", event.target.value)}
                />
              ) : (
                <MoneyInput
                  id={ids.value}
                  currency={currency}
                  value={draft.amount}
                  onChange={(amount) => set("amount", amount)}
                  onValidity={report("value")}
                />
              )}
            </Field>
            <Field
              label={chosenEvent ? "Smallest spend on them" : "Smallest order"}
              htmlFor={ids.minimum}
              optional
              error={issue("minimum")}
            >
              <MoneyInput
                id={ids.minimum}
                currency={currency}
                value={draft.minimum}
                onChange={(minimum) => set("minimum", minimum)}
                onValidity={report("minimum")}
              />
            </Field>
            <Field
              label="Uses"
              htmlFor={ids.limit}
              optional
              hint="Across all buyers."
              error={issue("maxRedemptions")}
            >
              <Input
                id={ids.limit}
                type="number"
                inputMode="numeric"
                min={1}
                step={1}
                placeholder="No limit"
                value={draft.maxRedemptions}
                onChange={(event) => set("maxRedemptions", event.target.value)}
              />
            </Field>
            <Field
              label="Last day"
              htmlFor={ids.ends}
              optional
              error={
                pastEnd && attempted
                  ? "Pick today or a day after"
                  : issue("expiresAt")
              }
            >
              <Input
                id={ids.ends}
                type="date"
                min={today}
                value={draft.ends}
                onChange={(event) => set("ends", event.target.value)}
              />
            </Field>
          </div>
          <DialogFooter>
            <Button variant="secondary" type="button" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" loading={save.isPending}>
              Make code
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function ActiveSwitch({
  discount,
  disabled,
}: {
  discount: Discount;
  disabled: boolean;
}) {
  const toggle = useMutation({
    mutationFn: (active: boolean) =>
      post(
        `/api/admin/store/discounts/${encodeURIComponent(discount.id)}`,
        discountSchema,
        { active },
        "PATCH",
      ),
    onSuccess: (saved) => {
      void refresh();
      toast.success(`${saved.code} is ${saved.active ? "on" : "off"}`);
    },
    onError: (error) => toast.error(error.message),
  });
  return (
    <Switch
      checked={toggle.isPending ? !discount.active : discount.active}
      disabled={disabled || toggle.isPending}
      aria-label={`${discount.code} is on`}
      onCheckedChange={(active) => toggle.mutate(active)}
    />
  );
}

function EmptyState({
  onNew,
  canMake,
}: {
  onNew: () => void;
  canMake: boolean;
}) {
  return (
    <div className="mx-auto grid max-w-[440px] justify-items-center gap-3 px-5 py-16 text-center">
      <span className="grid size-10 place-content-center rounded-full bg-(--fr-input)">
        <TicketPercent className="size-4 text-(--fr-component)" />
      </span>
      <h2 className="font-[550] text-[14px] text-foreground">
        Give buyers a code
      </h2>
      <p className="text-muted-foreground leading-[1.6]">
        A code takes a percentage or an amount off the items in an order. Buyers
        type it in their cart. Make one for a launch, a newsletter or a friend.
      </p>
      {canMake && (
        <Button onClick={onNew}>
          <Plus />
          New code
        </Button>
      )}
    </div>
  );
}

const discountCol = createDataTableColumnHelper<Discount>();

export default function AdminStoreDiscountsPage() {
  const readOnly = useReadOnly();
  const currency = useCurrency();
  const query = useQuery(adminDiscountsOptions);
  const [making, setMaking] = useState(false);
  const data = query.data;
  const canMake = !readOnly && !!data?.enabled;

  const columns = useMemo(
    () => [
      discountCol.accessor("code", {
        header: "Code",
        cell: (info) => (
          <span className="font-mono font-[550] text-foreground">
            {info.getValue()}
          </span>
        ),
      }),
      discountCol.accessor(
        (row) => discountText(row, row.currency ?? currency),
        {
          id: "takesOff",
          header: "Takes off",
          cell: ({ row }) => {
            const discount = row.original;
            return (
              <div>
                <span>
                  {discountText(discount, discount.currency ?? currency)}
                </span>
                {discount.event && (
                  <span className="block text-muted-foreground text-[11px]">
                    {scopeText(discount)}
                  </span>
                )}
              </div>
            );
          },
        },
      ),
      discountCol.accessor((row) => conditions(row, currency), {
        id: "when",
        header: "When",
        cell: (info) => (
          <span className="text-muted-foreground">{info.getValue()}</span>
        ),
      }),
      discountCol.accessor("used", {
        header: "Used",
        cell: (info) => (
          <span className="block text-right tabular-nums">
            {info.getValue()}
          </span>
        ),
      }),
      discountCol.display({
        id: "active",
        enableSorting: false,
        header: () => <span className="block text-right">On</span>,
        cell: ({ row }) => (
          <div className="flex justify-end">
            <ActiveSwitch
              discount={row.original}
              disabled={readOnly || !data?.enabled}
            />
          </div>
        ),
      }),
    ],
    [currency, readOnly, data?.enabled],
  );

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <ListToolbar
        title="Store"
        total={data?.discounts.length || undefined}
        titleOnPhones={false}
      >
        <StoreTabs current="/admin/store/discounts" />
        {canMake && (
          <Button onClick={() => setMaking(true)} aria-label="New code">
            <Plus />
            <span className="max-sm:hidden">New code</span>
          </Button>
        )}
      </ListToolbar>
      <div className="min-h-0 flex-1 overflow-auto p-5 max-sm:p-3">
        <div className="grid gap-4">
          {data && (
            <div className="grid gap-3 empty:hidden">
              {!data.enabled ? (
                <Alert tone="warning" title="Checkout is off">
                  Discount codes live in Stripe, so they need Stripe's keys. See{" "}
                  <Link to="/admin/setup" className="underline">
                    Setup
                  </Link>{" "}
                  for what to set.
                </Alert>
              ) : !data.promotionCodes ? (
                <Alert tone="warning" title="The cart doesn't take codes">
                  Codes work once you switch on Discount codes in{" "}
                  <Link to="/admin/store/settings" className="underline">
                    Settings
                  </Link>
                  .
                </Alert>
              ) : null}
            </div>
          )}
          {query.isError ? (
            <QueryError error={query.error} retry={() => query.refetch()} />
          ) : !query.isPending && (data?.discounts.length ?? 0) === 0 ? (
            <EmptyState onNew={() => setMaking(true)} canMake={canMake} />
          ) : (
            <DataTable
              data={data?.discounts ?? []}
              columns={columns}
              getRowId={(discount) => discount.id}
              ariaLabel="Discount codes"
              pageSize={10}
              hideFooterWhenSinglePage
              loading={query.isPending}
              searchPlaceholder="Search discount codes…"
              searchLabel="Search discount codes"
              globalFilterFn={(row, q) =>
                row.code.toLowerCase().includes(q) ||
                (row.event?.title ?? "").toLowerCase().includes(q)
              }
            />
          )}
        </div>
      </div>
      {canMake && (
        <NewDiscountDialog
          open={making}
          onClose={() => setMaking(false)}
          currency={currency}
          events={data?.events ?? []}
        />
      )}
    </div>
  );
}
