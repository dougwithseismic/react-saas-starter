/*
 * The maths behind Admin → Analytics → Revenue (PRD 127), with no database
 * in it: a subscription's history from what the webhook recorded, each
 * customer's MRR movements by day, the months of a window, and an order's
 * split between its courses and the rest.
 *
 * MRR is the plan price a month (a yearly price a twelfth) times the
 * quantity, for subscriptions that are active or past_due. Movements are a
 * customer's (an organisation's), netted over each UTC day: new,
 * reactivation, expansion, contraction and churn.
 */
import {
  countsAsMrr,
  type MrrMovement,
  monthlyAmount,
  mrrMovements,
} from "@repo/contracts";

/** What a subscription is worth: the fields MRR is counted from. */
export type Worth = {
  status: string;
  plan: string | null;
  amount: number | null;
  interval: string | null;
  intervalCount: number | null;
  quantity: number | null;
  currency: string | null;
};

/** A subscription's row as it stands now. */
export type SubscriptionFacts = {
  id: string;
  organizationId: string;
  createdAt: Date;
  trialEnd: Date | null;
  endedAt: Date | null;
  /** When Stripe last said anything of it. */
  stripeEventAt: Date;
  /** Set by a failed payment, cleared by a paid one. */
  paymentFailedAt: Date | null;
  currentPeriodEnd: Date | null;
  worth: Worth;
};

/**
 * One recorded change: the worth before (null on the first heard) and
 * after, and what the row said before the event overwrote it: when it
 * ended, when Stripe had last spoken of it, its failed payment and its
 * period's end (each null when the row had none, or on a change recorded
 * without them).
 */
export type ChangeFacts = {
  subscriptionId: string;
  organizationId: string;
  at: Date;
  /** When the subscription was first seen here. */
  startedAt: Date;
  previous: Worth | null;
  before?: {
    endedAt: Date | null;
    eventAt: Date | null;
    paymentFailedAt: Date | null;
    periodEnd: Date | null;
  };
  worth: Worth;
};

/** The worth from `at` until the next point. */
export type Point = { at: Date; worth: Worth };
export type History = {
  subscriptionId: string;
  organizationId: string;
  points: Point[];
};

/** The plan a price outside the plan config is counted under. */
export const otherPlan = "other";

/** A point's MRR in minor units: nothing unless its status counts. */
export function mrrOf(worth: Worth) {
  return countsAsMrr(worth.status)
    ? monthlyAmount({
        amount: worth.amount,
        interval: worth.interval,
        intervalCount: worth.intervalCount,
        quantity: worth.quantity,
      })
    : 0;
}

const earlier = (a: Date, b: Date) => (a.getTime() <= b.getTime() ? a : b);

/**
 * From `start` at a worth that counts, through its trial first when it had
 * one: a trial is worth nothing until it's paid for, and one that outlasted
 * `until` never was.
 */
function stretch(
  start: Date,
  paying: Worth,
  trialEnd: Date | null,
  until: Date,
): Point[] {
  if (!trialEnd || trialEnd <= start) return [{ at: start, worth: paying }];
  const trial = { ...paying, status: "trialing" };
  return trialEnd < until
    ? [
        { at: start, worth: trial },
        { at: trialEnd, worth: paying },
      ]
    : [{ at: start, worth: trial }];
}

/** What a row says of a subscription, enough to draw its past from. */
type Drawable = Pick<
  SubscriptionFacts,
  | "createdAt"
  | "trialEnd"
  | "endedAt"
  | "stripeEventAt"
  | "paymentFailedAt"
  | "currentPeriodEnd"
  | "worth"
>;

/**
 * A subscription's past drawn from its row alone, where no change was
 * recorded: it counts at the row's price from the day it was first seen
 * (after its trial), until it ended or stopped counting. A paused one is
 * a trial that ended with no card: it never paid. An unpaid one stopped at
 * its failed payment, or its period's end, or Stripe's last word, whichever
 * came first: any later event moves that last word on, so it's only the
 * latest it can have been.
 */
function drawn(subscription: Drawable): Point[] {
  const {
    worth,
    createdAt: start,
    trialEnd,
    stripeEventAt: last,
  } = subscription;
  switch (worth.status) {
    // Never paid for, or still in trial.
    case "incomplete":
    case "incomplete_expired":
    case "trialing":
    case "paused":
      return [{ at: start, worth }];
    case "active":
    case "past_due": {
      // A trial Stripe ended early ended with the last event.
      const paidFrom =
        trialEnd && trialEnd > start ? earlier(trialEnd, last) : null;
      return paidFrom && paidFrom > start
        ? [
            { at: start, worth: { ...worth, status: "trialing" } },
            { at: paidFrom, worth },
          ]
        : [{ at: start, worth }];
    }
    default: {
      // Canceled (or a status not known here): paying until it ended, or
      // until the last event, which is what made it so.
      const end =
        worth.status === "unpaid"
          ? [subscription.paymentFailedAt, subscription.currentPeriodEnd]
              .filter((at): at is Date => at !== null)
              .reduce(earlier, last)
          : (subscription.endedAt ?? last);
      if (end <= start) return [{ at: start, worth }];
      return [
        ...stretch(start, { ...worth, status: "active" }, trialEnd, end),
        { at: end, worth },
      ];
    }
  }
}

const worthKeys = [
  "status",
  "plan",
  "amount",
  "interval",
  "intervalCount",
  "quantity",
  "currency",
] as const satisfies ReadonlyArray<keyof Worth>;
const sameWorth = (a: Worth, b: Worth) =>
  worthKeys.every((key) => a[key] === b[key]);

/**
 * The worth before the first recorded change, with a price when it had
 * none on record and the change kept the plan: the event's own price, as a
 * renewal is the first to say what an older subscription pays. A change of
 * plan says nothing of the old plan's price, so that stays unknown.
 */
function withPrice(previous: Worth, after: Worth): Worth {
  if (previous.amount !== null || previous.plan !== after.plan) return previous;
  return {
    ...previous,
    amount: after.amount,
    interval: after.interval,
    intervalCount: after.intervalCount,
    quantity: previous.quantity ?? after.quantity,
    currency: after.currency,
  };
}

/**
 * A subscription's history: its recorded changes, and before the first of
 * them (or with none) what its row says. `changes` are one subscription's,
 * oldest first. A subscription whose organisation was deleted has no row.
 *
 * A subscription heard of before changes were kept has its earlier past
 * drawn the way a row with no change is, from the row as the first change
 * found it: paying from its start, and stopped where that row says it
 * stopped. So recording a first change never rewrites the months before
 * it. A row that says something else than its last recorded change (a
 * change the webhook couldn't keep) has the row's worth last, from
 * Stripe's last word.
 */
export function historyOf(
  subscription: SubscriptionFacts | null,
  changes: ChangeFacts[],
): Point[] {
  const first = changes[0];
  if (!first) return subscription ? drawn(subscription) : [];
  const points = changes.map((change) => ({
    at: change.at,
    worth: change.worth,
  }));
  const start = subscription?.createdAt ?? first.startedAt;
  if (first.previous && start < first.at)
    points.unshift(
      ...drawn({
        createdAt: start,
        trialEnd: subscription?.trialEnd ?? null,
        endedAt: first.before?.endedAt ?? null,
        stripeEventAt: first.before?.eventAt
          ? earlier(first.before.eventAt, first.at)
          : first.at,
        paymentFailedAt: first.before?.paymentFailedAt ?? null,
        currentPeriodEnd: first.before?.periodEnd ?? null,
        worth: withPrice(first.previous, first.worth),
      }).filter((point) => point.at < first.at),
    );
  const last = points.at(-1);
  if (subscription && last && !sameWorth(subscription.worth, last.worth))
    points.push({
      at:
        subscription.stripeEventAt > last.at
          ? subscription.stripeEventAt
          : last.at,
      worth: subscription.worth,
    });
  return points;
}

/**
 * Where a history counted towards MRR with no price on record, so counted
 * as nothing: whether it still does (`open`), and when the last such
 * stretch that's over ended (`until`). Months before then leave it out.
 * `inScope` narrows it to the stretches a report is about.
 */
export function unpricedIn(
  points: Point[],
  inScope: (worth: Worth) => boolean = () => true,
) {
  let open = false;
  let until: Date | null = null;
  points.forEach((point, index) => {
    if (
      !countsAsMrr(point.worth.status) ||
      point.worth.amount !== null ||
      !inScope(point.worth)
    )
      return;
    const next = points[index + 1];
    if (!next) open = true;
    else if (!until || next.at > until) until = next.at;
  });
  return { open, until: until as Date | null };
}

export type Movement = {
  /** The UTC day, `2026-12-06`. */
  day: string;
  organizationId: string;
  kind: MrrMovement;
  /** How much MRR moved, always positive. */
  amount: number;
  /** The customer's MRR after the day. */
  mrr: number;
  /** The plan joined, or the plan left. */
  plan: string | null;
};

const dayOf = (at: Date) => at.toISOString().slice(0, 10);
const sameCurrency = (worth: Worth, currency: string) =>
  (worth.currency ?? "").toUpperCase() === currency.toUpperCase();

/**
 * Every customer's MRR movements in one currency, oldest first, and for
 * one plan alone when `plan` is given (a customer who changes plan then
 * churns from the one and is new to the other). A day's changes to one
 * customer count once, as their net.
 */
export function movementsOf(
  histories: History[],
  { currency, plan = null }: { currency: string; plan?: string | null },
): Movement[] {
  const byOrganization = new Map<string, History[]>();
  for (const history of histories) {
    const list = byOrganization.get(history.organizationId);
    if (list) list.push(history);
    else byOrganization.set(history.organizationId, [history]);
  }
  const out: Movement[] = [];
  for (const [organizationId, list] of byOrganization) {
    const events = list
      .flatMap((history) =>
        history.points.map((point) => {
          const on = point.worth.plan ?? otherPlan;
          const counts =
            sameCurrency(point.worth, currency) && (!plan || plan === on);
          return {
            at: point.at,
            subscriptionId: history.subscriptionId,
            plan: on,
            mrr: counts ? mrrOf(point.worth) : 0,
          };
        }),
      )
      .sort((a, b) => a.at.getTime() - b.at.getTime());
    const worth = new Map<string, { plan: string; mrr: number }>();
    const totals = () => {
      const plans = new Map<string, number>();
      let total = 0;
      for (const each of worth.values()) {
        total += each.mrr;
        plans.set(each.plan, (plans.get(each.plan) ?? 0) + each.mrr);
      }
      return { total, plans };
    };
    let everPaid = false;
    for (let index = 0; index < events.length; ) {
      const day = dayOf((events[index] as (typeof events)[number]).at);
      const before = totals();
      for (
        let event = events[index];
        event && dayOf(event.at) === day;
        event = events[++index]
      )
        worth.set(event.subscriptionId, { plan: event.plan, mrr: event.mrr });
      const after = totals();
      if (after.total === before.total) continue;
      const rose = after.total > before.total;
      const kind: MrrMovement =
        before.total === 0
          ? everPaid
            ? "reactivation"
            : "new"
          : after.total === 0
            ? "churn"
            : rose
              ? "expansion"
              : "contraction";
      // The plan that moved most the way the customer did.
      let moved: string | null = null;
      let most = 0;
      for (const name of new Set([
        ...before.plans.keys(),
        ...after.plans.keys(),
      ])) {
        const delta =
          ((after.plans.get(name) ?? 0) - (before.plans.get(name) ?? 0)) *
          (rose ? 1 : -1);
        if (delta > most) {
          most = delta;
          moved = name;
        }
      }
      out.push({
        day,
        organizationId,
        kind,
        amount: Math.abs(after.total - before.total),
        mrr: after.total,
        plan: moved,
      });
      if (after.total > 0) everPaid = true;
    }
  }
  return out.sort(
    (a, b) =>
      a.day.localeCompare(b.day) ||
      a.organizationId.localeCompare(b.organizationId),
  );
}

/** What a movement does to MRR: up for the first three kinds, down for the rest. */
export const signed = (movement: Pick<Movement, "kind" | "amount">) =>
  movement.kind === "contraction" || movement.kind === "churn"
    ? -movement.amount
    : movement.amount;

/** The last `count` UTC months, oldest first, the one `now` is in last. */
export function monthsBefore(now: Date, count: number) {
  const months: string[] = [];
  for (let back = count - 1; back >= 0; back--)
    months.push(
      new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - back, 1))
        .toISOString()
        .slice(0, 7),
    );
  return months;
}

export type MonthTotals = Record<MrrMovement, number> & {
  month: string;
  /** MRR and paying customers as the month ended. */
  mrr: number;
  customers: number;
  net: number;
};

/**
 * Each month's movements added up, with MRR and paying customers as it
 * ended: everything before the first month is carried in, and a movement
 * after `now`'s month is left out.
 */
export function monthly(movements: Movement[], months: string[]) {
  const empty = () =>
    Object.fromEntries(mrrMovements.map((kind) => [kind, 0])) as Record<
      MrrMovement,
      number
    >;
  const rows = new Map(months.map((month) => [month, empty()]));
  const first = months[0] ?? "";
  const last = months.at(-1) ?? "";
  let mrr = 0;
  let customers = 0;
  const ends = new Map<string, { mrr: number; customers: number }>();
  let cursor = 0;
  const close = (through: string) => {
    for (
      let month = months[cursor];
      month !== undefined && month < through;
      month = months[++cursor]
    )
      ends.set(month, { mrr, customers });
  };
  for (const movement of movements) {
    const month = movement.day.slice(0, 7);
    if (month > last) break;
    close(month);
    mrr += signed(movement);
    if (movement.kind === "new" || movement.kind === "reactivation")
      customers += 1;
    if (movement.kind === "churn") customers -= 1;
    if (month < first) continue;
    const row = rows.get(month);
    if (row) row[movement.kind] += movement.amount;
  }
  close("9999-99");
  return months.map((month): MonthTotals => {
    const row = rows.get(month) ?? empty();
    return {
      month,
      ...row,
      net:
        row.new +
        row.reactivation +
        row.expansion -
        row.contraction -
        row.churn,
      mrr: ends.get(month)?.mrr ?? 0,
      customers: ends.get(month)?.customers ?? 0,
    };
  });
}

/**
 * A paid order's takings less what's come back, split between the courses
 * sold alone in it and the rest, as affiliates' commissions split it
 * (`courseSaleOf`): the courses' share of the lines, of what was paid less
 * shipping. What's come back comes off the rest first, then the courses;
 * once every course line was taken back, off the courses first. Also what
 * the courses were paid and what of that came back (`coursesPaid`,
 * `coursesRefunded`), which a course's own Analytics tab shares out.
 */
export function orderSplit(
  order: {
    total: number;
    subtotal: number;
    shipping: number;
    amountRefunded: number;
  },
  courses: { sold: number; revoked: boolean } | null,
) {
  const back = Math.min(order.total, Math.max(0, order.amountRefunded));
  const net = Math.max(0, order.total - back);
  if (!courses || courses.sold <= 0 || order.subtotal <= 0 || order.total <= 0)
    return { store: net, courses: 0, coursesPaid: 0, coursesRefunded: 0 };
  const share = Math.min(1, courses.sold / order.subtotal);
  const paid = Math.round(Math.max(0, order.total - order.shipping) * share);
  const coursesBack = courses.revoked
    ? Math.min(paid, back)
    : Math.min(paid, Math.max(0, back - (order.total - paid)));
  const kept = paid - coursesBack;
  return {
    store: net - kept,
    courses: kept,
    coursesPaid: paid,
    coursesRefunded: coursesBack,
  };
}

/** One payment less what's come back of it, never below nothing. */
export function netOf(payment: {
  amount: number;
  refunded?: number | null;
  fullyRefunded?: boolean | null;
  disputed?: number | null;
}) {
  const back =
    (payment.fullyRefunded ? payment.amount : (payment.refunded ?? 0)) +
    (payment.disputed ?? 0);
  return Math.max(0, payment.amount - Math.min(payment.amount, back));
}
