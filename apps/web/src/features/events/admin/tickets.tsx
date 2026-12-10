/*
 * The Tickets tab of an event in Admin → Events (PRD 147, part B1): the
 * kinds of ticket it sells instead of free registration, each with its
 * price (free, fixed or pay what you want), places, sales dates in the
 * event's zone, the least and most per order, and an access code that
 * hides it until typed. How many are sold and held shows beside each, never
 * who bought them (those are orders, in Admin → Store). One with tickets
 * can't be removed: its sales end instead. Saving an empty list stops
 * selling tickets.
 *
 * Part B2a: the options beside them (ticket-options.tsx), saved together.
 *
 * Part B2b: a tier can be for members only (of a space, a plan or a
 * course) and can need the host's yes. Requests waiting for that yes are
 * answered here, the waitlist shows who's in line, and a cancelled event's
 * paid orders can all be refunded at once.
 */
import {
  type AdminCommunityEvent,
  type AdminEventTickets,
  type AdminTicketTier,
  communityEventLimits,
  eventClock,
  eventShortDay,
  formatPrice,
  isPublicAudience,
  paidPlanIds,
  plans as planCatalogue,
  type TicketMemberKind,
  type TicketMembers,
  type TicketSettingsInput,
  type TicketTierInput,
  ticketLimits,
  ticketMemberKind,
  ticketMemberKindLabels,
  ticketMemberKinds,
  ticketTierStateLabels,
  zonedPickerMoment,
  zonedPickerValue,
} from "@repo/contracts";
import {
  Alert,
  Badge,
  Button,
  CheckboxField,
  ConfirmAction,
  Field,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  SettingsCard,
  Switch,
  Textarea,
  toast,
} from "@repo/ui";
import { useMutation, useQuery } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { useId, useState } from "react";
import { Loading, QueryError } from "../../../components/query-state";
import { ApiError } from "../../../lib/auth-client";
import { queryClient } from "../../../lib/query-client";
import { MoneyInput, useReadOnly } from "../../store/admin/shared";
import {
  adminTicketsOptions,
  decideRequest,
  refundEveryone,
  saveTickets,
} from "../queries";
import {
  type OptionsDraft,
  optionsDraftOf,
  optionsInputOf,
  TicketOptions,
} from "./ticket-options";

type TierDraft = {
  /** Saved tiers keep their id; a new one has a key of its own. */
  id?: string;
  key: string;
  name: string;
  description: string;
  price: number | null;
  capacity: string;
  salesStart: string;
  salesEnd: string;
  minPerOrder: string;
  maxPerOrder: string;
  accessCode: string;
  payWhatYouWant: boolean;
  /** Who can buy it (part B2b): null for anyone. */
  members: TicketMembers | null;
  /** It needs the host's yes (part B2b). */
  approval: boolean;
  /** From the server, for the counts and whether it can go. */
  saved?: AdminTicketTier;
};

const draftOf = (tier: AdminTicketTier, zone: string): TierDraft => ({
  id: tier.id,
  key: tier.id,
  name: tier.name,
  description: tier.description,
  price: tier.price,
  capacity: tier.capacity === null ? "" : String(tier.capacity),
  salesStart: tier.salesStart ? zonedPickerValue(tier.salesStart, zone) : "",
  salesEnd: tier.salesEnd ? zonedPickerValue(tier.salesEnd, zone) : "",
  minPerOrder: String(tier.minPerOrder),
  maxPerOrder: String(tier.maxPerOrder),
  accessCode: tier.accessCode ?? "",
  payWhatYouWant: tier.payWhatYouWant,
  members: tier.members,
  approval: tier.approval,
  saved: tier,
});

const blankTier = (first: boolean): TierDraft => ({
  key: crypto.randomUUID(),
  name: first ? "General admission" : "",
  description: "",
  price: 0,
  capacity: "",
  salesStart: "",
  salesEnd: "",
  minPerOrder: "1",
  maxPerOrder: "10",
  accessCode: "",
  payWhatYouWant: false,
  members: null,
  approval: false,
});

/** A whole number typed, or null for empty; undefined when it isn't one. */
function wholeOf(text: string) {
  if (!text.trim()) return null;
  const value = Number(text);
  return Number.isInteger(value) && value >= 0 ? value : undefined;
}

/** The tiers as the server takes them, or what's wrong first. */
function inputOf(
  tiers: TierDraft[],
  zone: string,
): { tiers: TicketTierInput[] } | { problem: string } {
  const out: TicketTierInput[] = [];
  for (const [index, tier] of tiers.entries()) {
    const label = tier.name.trim() || `Ticket ${index + 1}`;
    if (!tier.name.trim()) return { problem: `Name ticket ${index + 1}` };
    if (tier.price === null) return { problem: `Give ${label} a price` };
    const capacity = wholeOf(tier.capacity);
    if (capacity === undefined || capacity === 0)
      return { problem: `${label}'s places are a whole number, 1 at least` };
    const least = wholeOf(tier.minPerOrder);
    const most = wholeOf(tier.maxPerOrder);
    if (!least || !most || least > ticketLimits.perOrder)
      return {
        problem: `${label}: per order is a whole number from 1 to ${ticketLimits.perOrder}`,
      };
    if (most > ticketLimits.perOrder || most < least)
      return {
        problem: `${label}: the most per order is ${least} to ${ticketLimits.perOrder}`,
      };
    const start = tier.salesStart
      ? zonedPickerMoment(tier.salesStart, zone)
      : null;
    const end = tier.salesEnd ? zonedPickerMoment(tier.salesEnd, zone) : null;
    if (start && end && Date.parse(start) >= Date.parse(end))
      return { problem: `${label}: sales end after they start` };
    const members = tier.members;
    if (members && "space" in members && !members.space)
      return { problem: `${label}: choose whose members can buy it` };
    if (members && "course" in members && !members.course)
      return { problem: `${label}: choose which course's people can buy it` };
    if (members && "plans" in members && !members.plans.length)
      return { problem: `${label}: choose the plans that can buy it` };
    out.push({
      ...(tier.id ? { id: tier.id } : {}),
      name: tier.name.trim(),
      description: tier.description.trim(),
      price: tier.price,
      capacity,
      salesStart: start,
      salesEnd: end,
      minPerOrder: least,
      maxPerOrder: most,
      accessCode: tier.accessCode.trim() || null,
      payWhatYouWant: tier.payWhatYouWant,
      members,
      approval: tier.approval,
    });
  }
  const names = out.map((tier) => tier.name.toLowerCase());
  if (new Set(names).size !== names.length)
    return { problem: "Give each ticket its own name" };
  return { tiers: out };
}

/** A members' rule of a kind, with nothing chosen yet. */
const blankMembers = (kind: TicketMemberKind): TicketMembers =>
  kind === "space"
    ? { space: "" }
    : kind === "course"
      ? { course: "" }
      : { plans: [...paidPlanIds] };

/** Who can buy a tier (part B2b): anyone, or a space's, plan's or course's. */
function MembersField({
  id,
  members,
  choices,
  readOnly,
  onChange,
}: {
  id: string;
  members: TicketMembers | null;
  choices: AdminEventTickets["memberChoices"];
  readOnly: boolean;
  onChange: (members: TicketMembers | null) => void;
}) {
  const kind = members ? ticketMemberKind(members) : "anyone";
  const list =
    members && "space" in members
      ? { value: members.space, items: choices.spaces, of: "space" as const }
      : members && "course" in members
        ? {
            value: members.course,
            items: choices.courses,
            of: "course" as const,
          }
        : null;
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Field
        label="Who can buy it"
        htmlFor={`${id}-who`}
        hint={
          members
            ? "Shown to everyone; bought only by a signed-in member."
            : undefined
        }
      >
        <Select
          value={kind}
          disabled={readOnly}
          onValueChange={(next) =>
            onChange(
              next === "anyone" ? null : blankMembers(next as TicketMemberKind),
            )
          }
        >
          <SelectTrigger id={`${id}-who`}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="anyone">Anyone</SelectItem>
            {ticketMemberKinds.map((each) => (
              <SelectItem key={each} value={each}>
                {ticketMemberKindLabels[each]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
      {list && (
        <Field
          label={list.of === "space" ? "Space" : "Course"}
          htmlFor={`${id}-which`}
          hint={
            list.items.length
              ? undefined
              : list.of === "space"
                ? "There are no spaces yet: add one in Admin → Community."
                : "There are no courses yet: add one in Admin → Courses."
          }
        >
          <Select
            value={list.value}
            disabled={readOnly || !list.items.length}
            onValueChange={(value) =>
              onChange(
                list.of === "space" ? { space: value } : { course: value },
              )
            }
          >
            <SelectTrigger id={`${id}-which`}>
              <SelectValue
                placeholder={
                  list.of === "space" ? "Choose a space" : "Choose a course"
                }
              />
            </SelectTrigger>
            <SelectContent>
              {list.items.map((item) => (
                <SelectItem key={item.id} value={item.id}>
                  {item.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
      )}
      {members && "plans" in members && (
        <fieldset className="grid gap-2">
          <legend className="mb-1.5 text-foreground">Plans</legend>
          {paidPlanIds.map((plan) => (
            <CheckboxField
              key={plan}
              label={planCatalogue[plan].name}
              checked={members.plans.includes(plan)}
              disabled={readOnly}
              onCheckedChange={(checked) =>
                onChange({
                  plans:
                    checked === true
                      ? paidPlanIds.filter(
                          (each) =>
                            each === plan || members.plans.includes(each),
                        )
                      : members.plans.filter((each) => each !== plan),
                })
              }
            />
          ))}
        </fieldset>
      )}
    </div>
  );
}

/**
 * "3 sold, 1 in checkout, 2 waiting for your yes": the places taken, by
 * kind, leaving out the kinds with none.
 */
function takenWords(
  taken: Pick<AdminTicketTier, "sold" | "held" | "waiting" | "offered">,
  between: string,
) {
  return [
    `${taken.sold} sold`,
    taken.held ? `${taken.held} in checkout` : "",
    taken.waiting ? `${taken.waiting} waiting for your yes` : "",
    taken.offered ? `${taken.offered} offered to the waitlist` : "",
  ]
    .filter(Boolean)
    .join(between);
}

function TierCard({
  tier,
  index,
  count,
  currency,
  zone,
  choices,
  readOnly,
  onChange,
  onMove,
  onRemove,
}: {
  tier: TierDraft;
  index: number;
  count: number;
  currency: string;
  zone: string;
  choices: AdminEventTickets["memberChoices"];
  readOnly: boolean;
  onChange: (patch: Partial<TierDraft>) => void;
  onMove: (to: number) => void;
  onRemove: () => void;
}) {
  const id = useId();
  const [moneyProblem, setMoneyProblem] = useState<string | null>(null);
  const saved = tier.saved;
  const taken =
    (saved?.sold ?? 0) +
    (saved?.held ?? 0) +
    (saved?.waiting ?? 0) +
    (saved?.offered ?? 0);
  return (
    <li className="grid gap-4 rounded-[10px] border border-(--fr-card-border) p-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className="min-w-0 flex-1 truncate font-[550] text-foreground">
          {tier.name.trim() || `Ticket ${index + 1}`}
        </span>
        {saved && (
          <>
            <span className="text-(--fr-text-muted) tabular-nums">
              {takenWords(saved, " · ")}
              {saved.capacity !== null ? ` · ${saved.capacity} places` : ""}
            </span>
            <Badge variant={saved.state === "on_sale" ? "success" : "outline"}>
              {ticketTierStateLabels[saved.state]}
            </Badge>
          </>
        )}
        {!readOnly && (
          <span className="flex items-center">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={`Move ${tier.name || "ticket"} up`}
              disabled={index === 0}
              onClick={() => onMove(index - 1)}
            >
              <ArrowUp />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={`Move ${tier.name || "ticket"} down`}
              disabled={index === count - 1}
              onClick={() => onMove(index + 1)}
            >
              <ArrowDown />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={`Remove ${tier.name || "ticket"}`}
              title={
                taken
                  ? "It has tickets, so it stays: end its sales instead"
                  : undefined
              }
              disabled={taken > 0}
              onClick={onRemove}
            >
              <Trash2 />
            </Button>
          </span>
        )}
      </div>
      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_160px]">
        <Field label="Name" htmlFor={`${id}-name`}>
          <Input
            id={`${id}-name`}
            value={tier.name}
            maxLength={ticketLimits.name}
            placeholder="General admission"
            onChange={(change) => onChange({ name: change.target.value })}
          />
        </Field>
        <Field
          label={tier.payWhatYouWant ? "Smallest price" : "Price"}
          htmlFor={`${id}-price`}
          error={moneyProblem}
          hint={moneyProblem ? undefined : "0 is free."}
        >
          <MoneyInput
            id={`${id}-price`}
            currency={currency}
            value={tier.price}
            onChange={(price) => onChange({ price })}
            onValidity={setMoneyProblem}
          />
        </Field>
      </div>
      <Field label="Description" htmlFor={`${id}-text`} optional>
        <Textarea
          id={`${id}-text`}
          rows={2}
          value={tier.description}
          maxLength={ticketLimits.description}
          placeholder="What this ticket gets them"
          onChange={(change) => onChange({ description: change.target.value })}
        />
      </Field>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field
          label="Places"
          htmlFor={`${id}-places`}
          optional
          hint="Empty: only the event's places limit it."
        >
          <Input
            id={`${id}-places`}
            inputMode="numeric"
            value={tier.capacity}
            max={communityEventLimits.capacity}
            onChange={(change) =>
              onChange({ capacity: change.target.value.replace(/\D/g, "") })
            }
          />
        </Field>
        <Field label="Least per order" htmlFor={`${id}-least`}>
          <Input
            id={`${id}-least`}
            inputMode="numeric"
            value={tier.minPerOrder}
            onChange={(change) =>
              onChange({ minPerOrder: change.target.value.replace(/\D/g, "") })
            }
          />
        </Field>
        <Field label="Most per order" htmlFor={`${id}-most`}>
          <Input
            id={`${id}-most`}
            inputMode="numeric"
            value={tier.maxPerOrder}
            onChange={(change) =>
              onChange({ maxPerOrder: change.target.value.replace(/\D/g, "") })
            }
          />
        </Field>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field
          label="On sale from"
          htmlFor={`${id}-start`}
          optional
          hint={`In the event's zone (${zone}). Empty: from now.`}
        >
          <Input
            id={`${id}-start`}
            type="datetime-local"
            value={tier.salesStart}
            onChange={(change) => onChange({ salesStart: change.target.value })}
          />
        </Field>
        <Field
          label="On sale until"
          htmlFor={`${id}-end`}
          optional
          hint="Empty: until the event ends."
        >
          <Input
            id={`${id}-end`}
            type="datetime-local"
            value={tier.salesEnd}
            min={tier.salesStart || undefined}
            onChange={(change) => onChange({ salesEnd: change.target.value })}
          />
        </Field>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field
          label="Access code"
          htmlFor={`${id}-code`}
          optional
          hint="Hidden from the page until someone types it."
        >
          <Input
            id={`${id}-code`}
            value={tier.accessCode}
            maxLength={ticketLimits.code}
            className="uppercase"
            spellCheck={false}
            onChange={(change) => onChange({ accessCode: change.target.value })}
          />
        </Field>
        <div className="flex items-start gap-3 pt-6">
          <Switch
            id={`${id}-pwyw`}
            checked={tier.payWhatYouWant}
            onCheckedChange={(checked) => onChange({ payWhatYouWant: checked })}
          />
          <label htmlFor={`${id}-pwyw`} className="grid gap-0.5">
            <span className="text-foreground">Pay what you want</span>
            <span className="text-[11px] text-muted-foreground">
              Buyers choose what they pay, the price above at least.
            </span>
          </label>
        </div>
      </div>
      <MembersField
        id={id}
        members={tier.members}
        choices={choices}
        readOnly={readOnly}
        onChange={(members) => onChange({ members })}
      />
      <div className="flex items-start gap-3">
        <Switch
          id={`${id}-yes`}
          checked={tier.approval}
          disabled={readOnly}
          onCheckedChange={(checked) => onChange({ approval: checked })}
        />
        <label htmlFor={`${id}-yes`} className="grid gap-0.5">
          <span className="text-foreground">Needs your yes</span>
          <span className="text-[11px] text-muted-foreground">
            Each request waits for you to approve or decline it, for up to{" "}
            {ticketLimits.approvalDays} days. A paid one's card is only
            authorised, and charged when you say yes.
          </span>
        </label>
      </div>
    </li>
  );
}

/** Requests waiting for the host's yes (part B2b), oldest first. */
function Requests({
  event,
  data,
  readOnly,
}: {
  event: AdminCommunityEvent;
  data: AdminEventTickets;
  readOnly: boolean;
}) {
  const decide = useMutation({
    mutationFn: ({
      requestId,
      answer,
    }: {
      requestId: string;
      answer: "approve" | "decline";
    }) => decideRequest(event.id, requestId, answer),
    onSuccess: (done) => {
      void queryClient.invalidateQueries({
        queryKey: adminTicketsOptions(event.id).queryKey,
      });
      toast.success(
        done.result === "declined"
          ? "Declined: they've been emailed"
          : done.capturing
            ? "Approved: Stripe is taking the payment, then their tickets are emailed"
            : "Approved: their tickets are emailed",
      );
    },
    onError: (failure) => toast.error(failure.message),
  });
  const zone = event.timeZone;
  const day = (iso: string) =>
    `${eventShortDay(iso, zone)}, ${eventClock(iso, zone)}`;
  return (
    <SettingsCard
      title="Waiting for your yes"
      description={`Requests for tickets that need your yes. One you don't answer in ${ticketLimits.approvalDays} days lapses, and a paid one's card hold is released.`}
    >
      <ul className="grid gap-2">
        {data.requests.map((request) => (
          <li
            key={request.id}
            className="flex flex-wrap items-center gap-3 rounded-[10px] border border-(--fr-card-border) p-3"
          >
            <div className="grid min-w-0 flex-1 gap-0.5">
              <span className="truncate font-[550] text-foreground">
                {request.name}{" "}
                <span className="font-normal text-(--fr-text-muted)">
                  {request.email}
                </span>
              </span>
              <span className="text-(--fr-text-muted)">
                {request.tickets.length === 1
                  ? (request.tickets[0]?.tier ?? "1 ticket")
                  : `${request.tickets.length} tickets`}
                {request.total > 0
                  ? ` · ${formatPrice(request.total, data.currency)} authorised`
                  : " · free"}
                {request.charging
                  ? ` · Charging: waiting for Stripe since ${day(request.charging.since)}`
                  : ` · answer by ${day(request.until)}`}
              </span>
              {request.charging?.late && (
                <span className="text-(--fr-warning)">
                  Stripe hasn't confirmed this payment after 30 minutes, so the
                  tickets haven't gone out. Check the payment in Stripe, and
                  that your Stripe webhook endpoint sends
                  payment_intent.succeeded and payment_intent.canceled.
                </span>
              )}
            </div>
            {!readOnly && !request.charging && (
              <span className="flex gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  disabled={decide.isPending}
                  onClick={() =>
                    decide.mutate({ requestId: request.id, answer: "decline" })
                  }
                >
                  Decline
                </Button>
                <Button
                  type="button"
                  disabled={decide.isPending}
                  onClick={() =>
                    decide.mutate({ requestId: request.id, answer: "approve" })
                  }
                >
                  Approve
                </Button>
              </span>
            )}
          </li>
        ))}
      </ul>
    </SettingsCard>
  );
}

/** Who's on the waitlist (part B2b): first in line first. */
function Waitlist({
  event,
  data,
}: {
  event: AdminCommunityEvent;
  data: AdminEventTickets;
}) {
  const zone = event.timeZone;
  return (
    <SettingsCard
      title="Waitlist"
      description={`When the event's sold out, people join this line. A freed place (a cancelled or refunded ticket, a declined request, more places) is offered to the first in line by email and kept for them for ${ticketLimits.offerHours} hours, then goes to the next.`}
    >
      <ol className="grid gap-1.5">
        {data.waitlist.map((waiter, index) => (
          <li
            key={waiter.id}
            className="flex flex-wrap items-center gap-2 tabular-nums"
          >
            <span className="w-6 text-(--fr-text-muted)">{index + 1}.</span>
            <span className="min-w-0 flex-1 truncate text-foreground">
              {waiter.name}{" "}
              <span className="text-(--fr-text-muted)">{waiter.email}</span>
            </span>
            {waiter.status === "offered" && waiter.offerUntil ? (
              <Badge variant="success">
                Offered a place until {eventClock(waiter.offerUntil, zone)}
              </Badge>
            ) : (
              <Badge variant="outline">Waiting</Badge>
            )}
          </li>
        ))}
      </ol>
    </SettingsCard>
  );
}

/** A cancelled event's paid orders, refunded at once (part B2b). */
function RefundEveryone({
  event,
  data,
  readOnly,
}: {
  event: AdminCommunityEvent;
  data: AdminEventTickets;
  readOnly: boolean;
}) {
  const refund = useMutation({
    mutationFn: () => refundEveryone(event.id),
    onSuccess: (done) => {
      void queryClient.invalidateQueries({
        queryKey: adminTicketsOptions(event.id).queryKey,
      });
      if (done.failed)
        toast.error(
          `${done.refunded} refunded, ${done.failed} couldn't be: each is noted on its order in Admin → Store → Orders, to refund there`,
        );
      else
        toast.success(
          `Stripe is refunding ${done.refunded} order${done.refunded === 1 ? "" : "s"}, ${formatPrice(done.amount, done.currency)} in all. Each buyer is emailed once it's done.`,
        );
    },
    onError: (failure) => toast.error(failure.message),
  });
  const orders = `${data.refundable} order${data.refundable === 1 ? "" : "s"}`;
  return (
    <SettingsCard
      title="Refund everyone"
      description={`The event is cancelled and ${data.refundable} paid order${data.refundable === 1 ? " hasn't" : "s haven't"} been refunded. Refunding gives each buyer back everything they paid, booking fees included, voids their tickets and emails them.`}
    >
      {!readOnly && (
        <div className="flex flex-wrap items-center gap-2">
          <ConfirmAction
            title="Refund everyone?"
            description={`Stripe refunds ${orders} in full, booking fees included. A refund can't be taken back.`}
            confirmLabel={`Refund ${orders}`}
            disabled={refund.isPending}
            onConfirm={() => refund.mutate()}
          >
            {refund.isPending ? "Refunding…" : "Refund everyone"}
          </ConfirmAction>
        </div>
      )}
    </SettingsCard>
  );
}

function TicketsForm({
  event,
  data,
}: {
  event: AdminCommunityEvent;
  data: AdminEventTickets;
}) {
  const readOnly = useReadOnly();
  const zone = event.timeZone;
  const [tiers, setTiers] = useState<TierDraft[]>(() =>
    data.tiers.map((tier) => draftOf(tier, zone)),
  );
  const [options, setOptions] = useState<OptionsDraft>(() =>
    optionsDraftOf(data.settings),
  );
  const [base, setBase] = useState(data.updatedAt);
  const [error, setError] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const change = (next: TierDraft[]) => {
    setTiers(next);
    setDirty(true);
    setError(null);
  };
  const changeOptions = (patch: Partial<OptionsDraft>) => {
    setOptions((was) => ({ ...was, ...patch }));
    setDirty(true);
    setError(null);
  };
  const save = useMutation({
    mutationFn: (input: {
      tiers: TicketTierInput[];
      settings: TicketSettingsInput;
    }) => saveTickets(event.id, { ...input, baseUpdatedAt: base }),
    onSuccess: (saved) => {
      queryClient.setQueryData(adminTicketsOptions(event.id).queryKey, saved);
      setTiers(saved.tiers.map((tier) => draftOf(tier, zone)));
      setOptions(optionsDraftOf(saved.settings));
      setBase(saved.updatedAt);
      setDirty(false);
      toast.success(
        saved.tiers.length ? "Tickets saved" : "Tickets are off for this event",
      );
    },
    onError: (failure) =>
      setError(
        failure instanceof ApiError
          ? failure.message
          : "That didn't save. Try again.",
      ),
  });
  const submit = () => {
    const checked = inputOf(tiers, zone);
    if ("problem" in checked) return setError(checked.problem);
    const set = optionsInputOf(options);
    if ("problem" in set) return setError(set.problem);
    save.mutate({ tiers: checked.tiers, settings: set.settings });
  };
  const paid = tiers.some((tier) => (tier.price ?? 0) > 0);
  const samplePrice =
    tiers.find((tier) => (tier.price ?? 0) > 0)?.price ?? 2000;
  const capacityWords =
    data.capacity === null
      ? "The event has no limit on places"
      : `The event has ${data.capacity} places`;
  return (
    <div className="grid gap-4">
      {data.refundable > 0 && (
        <RefundEveryone event={event} data={data} readOnly={readOnly} />
      )}
      {data.requests.length > 0 && (
        <Requests event={event} data={data} readOnly={readOnly} />
      )}
      <SettingsCard
        title="Tickets"
        description="Sell tickets instead of free registration: one kind or several, each with its price, places and sales dates. Each person gets their ticket by email with a QR code for the door. Paid ones are paid by card through the store's Stripe checkout."
      >
        <div className="grid gap-4">
          {paid && data.checkout === "off" && (
            <Alert tone="warning" title="Stripe isn't connected">
              Only free tickets sell until it is. Connect it in Admin → Store →
              Settings.
            </Alert>
          )}
          <p className="text-(--fr-text-muted)">
            {capacityWords}
            {data.capacity !== null &&
              ` across every ticket and free registration (${data.registered} registered before tickets)`}
            . {takenWords(data, ", ")}.
          </p>
          {tiers.length ? (
            <ul className="grid gap-3">
              {tiers.map((tier, index) => (
                <TierCard
                  key={tier.key}
                  tier={tier}
                  index={index}
                  count={tiers.length}
                  currency={data.currency}
                  zone={zone}
                  choices={data.memberChoices}
                  readOnly={readOnly}
                  onChange={(patch) =>
                    change(
                      tiers.map((each) =>
                        each.key === tier.key ? { ...each, ...patch } : each,
                      ),
                    )
                  }
                  onMove={(to) => {
                    const next = [...tiers];
                    const [moved] = next.splice(index, 1);
                    if (moved) next.splice(to, 0, moved);
                    change(next);
                  }}
                  onRemove={() =>
                    change(tiers.filter((each) => each.key !== tier.key))
                  }
                />
              ))}
            </ul>
          ) : (
            <p className="rounded-[10px] border border-(--fr-card-border) border-dashed p-4 text-(--fr-text-muted)">
              No tickets: the event takes free registrations. Add a ticket to
              sell them instead.
            </p>
          )}
          {!readOnly && (
            <div>
              <Button
                type="button"
                variant="secondary"
                disabled={tiers.length >= ticketLimits.tiers}
                onClick={() => change([...tiers, blankTier(!tiers.length)])}
              >
                <Plus />
                Add a ticket
              </Button>
            </div>
          )}
          {tiers.some((tier) => tier.saved) && (
            <p className="text-[11px] text-muted-foreground">
              Who bought them is in Admin → Store → Orders, where a refund that
              takes tickets back voids them.
            </p>
          )}
        </div>
      </SettingsCard>
      {data.waitlist.length > 0 && <Waitlist event={event} data={data} />}
      {tiers.length > 0 && (
        <SettingsCard
          title="Ticket options"
          description="Discounts, a booking fee, questions for buyers, and what holders can do with their tickets."
        >
          <TicketOptions
            data={data}
            draft={options}
            samplePrice={samplePrice}
            readOnly={readOnly}
            onChange={changeOptions}
          />
        </SettingsCard>
      )}
      <div className="grid gap-2">
        {error && (
          <p role="alert" className="text-[12px] text-destructive">
            {error}
          </p>
        )}
        {!readOnly && (
          <div className="flex flex-wrap items-center justify-end gap-2">
            {dirty && (
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  setTiers(data.tiers.map((tier) => draftOf(tier, zone)));
                  setOptions(optionsDraftOf(data.settings));
                  setDirty(false);
                  setError(null);
                }}
              >
                Discard
              </Button>
            )}
            <Button
              type="button"
              disabled={!dirty || save.isPending}
              onClick={submit}
            >
              {save.isPending ? "Saving…" : "Save tickets"}
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}

export function EventTickets({ event }: { event: AdminCommunityEvent }) {
  const tickets = useQuery({
    ...adminTicketsOptions(event.id),
    enabled: isPublicAudience(event.audience),
  });
  if (!isPublicAudience(event.audience))
    return (
      <SettingsCard title="Tickets">
        <Alert tone="info" title="Tickets are for public events">
          Tickets sell on an event's own page, so the event has to be for anyone
          or unlisted. A space's events are for its members, free.
        </Alert>
      </SettingsCard>
    );
  if (tickets.isError)
    return <QueryError error={tickets.error} retry={() => tickets.refetch()} />;
  if (!tickets.data) return <Loading />;
  return <TicketsForm event={event} data={tickets.data} />;
}
