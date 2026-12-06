import assert from "node:assert/strict";
import test from "node:test";
import {
  cancellationReasonOf,
  countsAsMrr,
  monthlyAmount,
  revenueWindowSchema,
} from "@repo/contracts";
import { privacyFor } from "../../src/lib/demo-privacy.js";
import {
  type ChangeFacts,
  type History,
  historyOf,
  monthly,
  monthsBefore,
  movementsOf,
  mrrOf,
  netOf,
  orderSplit,
  type SubscriptionFacts,
  type Worth,
} from "../../src/modules/analytics/mrr.js";
import { listChanges } from "../../src/modules/analytics/revenue.js";

/*
 * Analytics → Revenue's maths (PRD 127): what a price is worth a month, a
 * subscription's history from its row and its recorded changes, movements
 * by customer and day, months, refunds netted, and what a read-only
 * account is shown. No database.
 */

const at = (value: string) => new Date(value);
const worth = (amount: number | null, extra: Partial<Worth> = {}): Worth => ({
  status: "active",
  plan: "pro",
  amount,
  interval: "month",
  intervalCount: 1,
  quantity: 1,
  currency: "gbp",
  ...extra,
});
const history = (
  organizationId: string,
  subscriptionId: string,
  points: Array<[string, Worth]>,
): History => ({
  organizationId,
  subscriptionId,
  points: points.map(([when, value]) => ({ at: at(when), worth: value })),
});
const kinds = (rows: ReturnType<typeof movementsOf>) =>
  rows.map((row) => `${row.day} ${row.kind} ${row.amount} → ${row.mrr}`);

test("a price is worth its amount a month: a yearly one a twelfth", () => {
  assert.equal(monthlyAmount({ amount: 1500, interval: "month" }), 1500);
  assert.equal(monthlyAmount({ amount: 15000, interval: "year" }), 1250);
  // Rounded to the minor unit, and times the seats.
  assert.equal(monthlyAmount({ amount: 19000, interval: "year" }), 1583);
  assert.equal(
    monthlyAmount({ amount: 8000, interval: "year", quantity: 4 }),
    2667,
  );
  assert.equal(
    monthlyAmount({ amount: 800, interval: "month", quantity: 3 }),
    2400,
  );
  // Every three months, every two years, weekly and daily prices.
  assert.equal(
    monthlyAmount({ amount: 3000, interval: "month", intervalCount: 3 }),
    1000,
  );
  assert.equal(
    monthlyAmount({ amount: 24000, interval: "year", intervalCount: 2 }),
    1000,
  );
  assert.equal(monthlyAmount({ amount: 300, interval: "week" }), 1300);
  assert.equal(monthlyAmount({ amount: 100, interval: "day" }), 3042);
  // No price on record, or a period nobody knows: nothing.
  assert.equal(monthlyAmount({ amount: null, interval: "month" }), 0);
  assert.equal(monthlyAmount({ amount: 1500, interval: null }), 0);
  assert.equal(monthlyAmount({ amount: 1500, interval: "decade" }), 0);
});

test("only active and past_due subscriptions count towards MRR", () => {
  for (const status of ["active", "past_due"])
    assert.equal(countsAsMrr(status), true, status);
  for (const status of [
    "trialing",
    "paused",
    "unpaid",
    "incomplete",
    "incomplete_expired",
    "canceled",
  ]) {
    assert.equal(countsAsMrr(status), false, status);
    assert.equal(mrrOf(worth(1500, { status })), 0, status);
  }
  assert.equal(mrrOf(worth(15000, { interval: "year" })), 1250);
  assert.equal(mrrOf(worth(1500, { status: "past_due" })), 1500);
});

test("the window is 6, 12 or 24 months, 12 when it isn't said", () => {
  assert.equal(revenueWindowSchema.parse("6"), 6);
  assert.equal(revenueWindowSchema.parse("24"), 24);
  assert.equal(revenueWindowSchema.parse(undefined), 12);
  assert.equal(revenueWindowSchema.parse("7"), 12);
  // Months run on UTC, and a year's turn is just another month.
  assert.deepEqual(monthsBefore(at("2027-01-31T23:59:59Z"), 3), [
    "2026-11",
    "2026-12",
    "2027-01",
  ]);
  assert.deepEqual(monthsBefore(at("2026-03-01T00:00:00Z"), 2), [
    "2026-02",
    "2026-03",
  ]);
});

const row = (
  extra: Partial<SubscriptionFacts> & { worth: Worth },
): SubscriptionFacts => ({
  id: "sub_1",
  organizationId: "org_1",
  createdAt: at("2026-08-10T09:00:00Z"),
  trialEnd: null,
  endedAt: null,
  stripeEventAt: at("2026-11-10T09:00:00Z"),
  ...extra,
});
const points = (list: ReturnType<typeof historyOf>) =>
  list.map(
    (point) =>
      `${point.at.toISOString().slice(0, 10)} ${point.worth.status} ${point.worth.amount}`,
  );

test("a subscription with no recorded change is drawn from its row", () => {
  // Live: at its price since it was first seen.
  assert.deepEqual(points(historyOf(row({ worth: worth(1500) }), [])), [
    "2026-08-10 active 1500",
  ]);
  // A trial is worth nothing until it ends.
  assert.deepEqual(
    points(
      historyOf(
        row({ worth: worth(1500), trialEnd: at("2026-08-24T09:00:00Z") }),
        [],
      ),
    ),
    ["2026-08-10 trialing 1500", "2026-08-24 active 1500"],
  );
  // Still in trial.
  assert.deepEqual(
    points(
      historyOf(
        row({
          worth: worth(1500, { status: "trialing" }),
          trialEnd: at("2026-12-24T09:00:00Z"),
        }),
        [],
      ),
    ),
    ["2026-08-10 trialing 1500"],
  );
  // Ended: paying until the day it ended.
  assert.deepEqual(
    points(
      historyOf(
        row({
          worth: worth(1500, { status: "canceled" }),
          endedAt: at("2026-10-10T09:00:00Z"),
        }),
        [],
      ),
    ),
    ["2026-08-10 active 1500", "2026-10-10 canceled 1500"],
  );
  // Cancelled inside its trial: it never paid.
  assert.deepEqual(
    points(
      historyOf(
        row({
          worth: worth(1500, { status: "canceled" }),
          trialEnd: at("2026-08-24T09:00:00Z"),
          endedAt: at("2026-08-20T09:00:00Z"),
        }),
        [],
      ),
    ),
    ["2026-08-10 trialing 1500", "2026-08-20 canceled 1500"],
  );
  // Never completed checkout.
  assert.deepEqual(
    points(
      historyOf(
        row({ worth: worth(1500, { status: "incomplete_expired" }) }),
        [],
      ),
    ),
    ["2026-08-10 incomplete_expired 1500"],
  );
  // Unpaid: paying until Stripe's last word, which made it so.
  assert.deepEqual(
    points(historyOf(row({ worth: worth(1500, { status: "unpaid" }) }), [])),
    ["2026-08-10 active 1500", "2026-11-10 unpaid 1500"],
  );
  // No row and no change: nothing to draw.
  assert.deepEqual(historyOf(null, []), []);
});

const change = (
  when: string,
  previous: Worth | null,
  after: Worth,
): ChangeFacts => ({
  subscriptionId: "sub_1",
  organizationId: "org_1",
  at: at(when),
  startedAt: at("2026-08-10T09:00:00Z"),
  previous,
  worth: after,
});

test("recorded changes are a subscription's history, with its row before the first", () => {
  // Heard of from its first event: the changes are all of it.
  assert.deepEqual(
    points(
      historyOf(row({ worth: worth(8000, { plan: "team" }) }), [
        change("2026-09-01T10:00:00Z", null, worth(1500)),
        change(
          "2026-10-05T10:00:00Z",
          worth(1500),
          worth(8000, { plan: "team" }),
        ),
      ]),
    ),
    ["2026-09-01 active 1500", "2026-10-05 active 8000"],
  );
  // Older than the record: at what it was worth before its first recorded
  // change, back to the day it was first seen, trial first.
  assert.deepEqual(
    points(
      historyOf(
        row({
          worth: worth(15000, { interval: "year" }),
          trialEnd: at("2026-08-24T09:00:00Z"),
        }),
        [
          change(
            "2026-11-06T10:00:00Z",
            worth(1500),
            worth(15000, { interval: "year" }),
          ),
        ],
      ),
    ),
    [
      "2026-08-10 trialing 1500",
      "2026-08-24 active 1500",
      "2026-11-06 active 15000",
    ],
  );
  // Its organisation deleted since: the change remembers when it started.
  assert.deepEqual(
    points(
      historyOf(null, [
        change(
          "2026-11-06T10:00:00Z",
          worth(1500),
          worth(1500, { status: "canceled" }),
        ),
      ]),
    ),
    ["2026-08-10 active 1500", "2026-11-06 canceled 1500"],
  );
});

test("a customer's movements: new, expansion, contraction, churn and reactivation", () => {
  const upgraded = worth(8000, { plan: "team" });
  const yearly = worth(15000, { interval: "year" });
  const rows = movementsOf(
    [
      history("org_a", "sub_a", [
        ["2026-09-03T10:00:00Z", worth(1500, { status: "trialing" })],
        ["2026-09-17T10:00:00Z", worth(1500)],
        // Upgrade, then down to yearly Pro (£150 a year is £12.50 a month).
        ["2026-10-02T10:00:00Z", upgraded],
        ["2026-10-20T10:00:00Z", yearly],
        ["2026-11-05T10:00:00Z", { ...yearly, status: "canceled" }],
      ]),
      // The same customer comes back on a new subscription.
      history("org_a", "sub_b", [["2026-11-25T10:00:00Z", worth(1500)]]),
      // Another currency never mixes in.
      history("org_b", "sub_c", [
        ["2026-09-01T10:00:00Z", worth(1900, { currency: "usd" })],
      ]),
    ],
    { currency: "GBP" },
  );
  assert.deepEqual(kinds(rows), [
    "2026-09-17 new 1500 → 1500",
    "2026-10-02 expansion 6500 → 8000",
    "2026-10-20 contraction 6750 → 1250",
    "2026-11-05 churn 1250 → 0",
    "2026-11-25 reactivation 1500 → 1500",
  ]);
  assert.deepEqual(
    rows.map((each) => each.plan),
    ["pro", "team", "team", "pro", "pro"],
  );
});

test("a day's changes to one customer count once, as their net", () => {
  // Upgrade, downgrade, cancel and come back, all in one month.
  const rows = movementsOf(
    [
      history("org_a", "sub_a", [
        ["2026-10-01T08:00:00Z", worth(1500)],
        // Up and straight back down the same day: nothing moved.
        ["2026-10-07T08:00:00Z", worth(8000, { plan: "team" })],
        ["2026-10-07T17:00:00Z", worth(1500)],
        ["2026-10-12T08:00:00Z", worth(8000, { plan: "team" })],
        ["2026-10-15T08:00:00Z", worth(1500)],
        ["2026-10-20T08:00:00Z", worth(1500, { status: "canceled" })],
      ]),
      // Cancelled one subscription and started another the same day: one
      // customer, still paying.
      history("org_b", "sub_b1", [
        ["2026-09-01T08:00:00Z", worth(1500)],
        ["2026-10-09T08:00:00Z", worth(1500, { status: "canceled" })],
      ]),
      history("org_b", "sub_b2", [
        ["2026-10-09T09:00:00Z", worth(8000, { plan: "team" })],
      ]),
      history("org_a", "sub_a2", [["2026-10-28T08:00:00Z", worth(1500)]]),
    ],
    { currency: "gbp" },
  );
  assert.deepEqual(kinds(rows), [
    "2026-09-01 new 1500 → 1500",
    "2026-10-01 new 1500 → 1500",
    "2026-10-09 expansion 6500 → 8000",
    "2026-10-12 expansion 6500 → 8000",
    "2026-10-15 contraction 6500 → 1500",
    "2026-10-20 churn 1500 → 0",
    "2026-10-28 reactivation 1500 → 1500",
  ]);
  const [september, october, november] = monthly(rows, [
    "2026-09",
    "2026-10",
    "2026-11",
  ]);
  assert.deepEqual(september, {
    month: "2026-09",
    new: 1500,
    reactivation: 0,
    expansion: 0,
    contraction: 0,
    churn: 0,
    net: 1500,
    mrr: 1500,
    customers: 1,
  });
  assert.deepEqual(october, {
    month: "2026-10",
    new: 1500,
    reactivation: 1500,
    expansion: 13000,
    contraction: 6500,
    churn: 1500,
    net: 8000,
    mrr: 9500,
    customers: 2,
  });
  // Nothing moved in November: MRR carries over.
  assert.equal(november?.mrr, 9500);
  assert.equal(november?.net, 0);
  // Each month closes on what it opened with plus its movements.
  assert.equal((october?.mrr ?? 0) - (october?.net ?? 0), september?.mrr);
});

test("months turn at midnight UTC, and what came before the window is carried in", () => {
  const rows = movementsOf(
    [
      history("org_a", "sub_a", [["2026-06-30T23:59:59Z", worth(1500)]]),
      history("org_b", "sub_b", [["2026-07-01T00:00:00Z", worth(1500)]]),
      history("org_c", "sub_c", [
        ["2026-01-15T12:00:00Z", worth(2000)],
        ["2026-07-31T23:59:59Z", worth(2000, { status: "canceled" })],
      ]),
      history("org_d", "sub_d", [["2026-08-01T00:00:00Z", worth(900)]]),
    ],
    { currency: "GBP" },
  );
  const [july, august] = monthly(rows, ["2026-07", "2026-08"]);
  // June's sign-up and January's customer are in what July opens with.
  assert.equal(july?.new, 1500);
  assert.equal(july?.churn, 2000);
  assert.equal(july?.mrr, 3000);
  assert.equal((july?.mrr ?? 0) - (july?.net ?? 0), 3500);
  assert.equal(july?.customers, 2);
  assert.equal(august?.new, 900);
  assert.equal(august?.mrr, 3900);
  // A window that ends before a movement leaves it out.
  assert.equal(monthly(rows, ["2026-06", "2026-07"])[1]?.mrr, 3000);
  assert.deepEqual(monthly([], ["2026-07"])[0], {
    month: "2026-07",
    new: 0,
    reactivation: 0,
    expansion: 0,
    contraction: 0,
    churn: 0,
    net: 0,
    mrr: 0,
    customers: 0,
  });
});

test("for one plan, a customer who changes plan churns from it and is new to the other", () => {
  const all = [
    history("org_a", "sub_a", [
      ["2026-09-01T08:00:00Z", worth(1500)],
      ["2026-10-01T08:00:00Z", worth(8000, { plan: "team" })],
      // A price that isn't in the plan config.
      ["2026-11-01T08:00:00Z", worth(5000, { plan: null })],
    ]),
  ];
  assert.deepEqual(kinds(movementsOf(all, { currency: "GBP", plan: "pro" })), [
    "2026-09-01 new 1500 → 1500",
    "2026-10-01 churn 1500 → 0",
  ]);
  assert.deepEqual(kinds(movementsOf(all, { currency: "GBP", plan: "team" })), [
    "2026-10-01 new 8000 → 8000",
    "2026-11-01 churn 8000 → 0",
  ]);
  assert.deepEqual(
    kinds(movementsOf(all, { currency: "GBP", plan: "other" })),
    ["2026-11-01 new 5000 → 5000"],
  );
  // For every plan together they're one customer who expanded and contracted.
  assert.deepEqual(kinds(movementsOf(all, { currency: "GBP" })), [
    "2026-09-01 new 1500 → 1500",
    "2026-10-01 expansion 6500 → 8000",
    "2026-11-01 contraction 3000 → 5000",
  ]);
});

test("seats move MRR, a trial and a paused subscription don't", () => {
  const seats = (quantity: number, extra: Partial<Worth> = {}) =>
    worth(800, { plan: "team", quantity, ...extra });
  const rows = movementsOf(
    [
      history("org_a", "sub_a", [
        ["2026-09-01T08:00:00Z", seats(2, { status: "trialing" })],
        ["2026-09-15T08:00:00Z", seats(2)],
        ["2026-09-20T08:00:00Z", seats(5)],
        ["2026-10-02T08:00:00Z", seats(3)],
        // A failed payment keeps counting while Stripe retries.
        ["2026-10-10T08:00:00Z", seats(3, { status: "past_due" })],
        ["2026-10-24T08:00:00Z", seats(3, { status: "unpaid" })],
      ]),
      history("org_b", "sub_b", [
        ["2026-09-01T08:00:00Z", worth(1500, { status: "paused" })],
      ]),
    ],
    { currency: "GBP" },
  );
  assert.deepEqual(kinds(rows), [
    "2026-09-15 new 1600 → 1600",
    "2026-09-20 expansion 2400 → 4000",
    "2026-10-02 contraction 1600 → 2400",
    "2026-10-24 churn 2400 → 0",
  ]);
});

test("an order's takings less refunds, split between its courses and the rest", () => {
  const order = {
    total: 12000,
    subtotal: 11000,
    shipping: 1000,
    amountRefunded: 0,
  };
  // No course in it.
  assert.deepEqual(orderSplit(order, null), { store: 12000, courses: 0 });
  assert.deepEqual(orderSplit({ ...order, amountRefunded: 2000 }, null), {
    store: 10000,
    courses: 0,
  });
  // A £60 course and a £50 mug: the course is 6/11 of what was paid less
  // shipping.
  const course = { sold: 6000, revoked: false };
  assert.deepEqual(orderSplit(order, course), { store: 6000, courses: 6000 });
  // A refund comes off the rest first: the mug and the shipping.
  assert.deepEqual(orderSplit({ ...order, amountRefunded: 5000 }, course), {
    store: 1000,
    courses: 6000,
  });
  // Past the rest, it comes off the course.
  assert.deepEqual(orderSplit({ ...order, amountRefunded: 8000 }, course), {
    store: 0,
    courses: 4000,
  });
  // The course taken back: the refund is the course's first.
  assert.deepEqual(
    orderSplit(
      { ...order, amountRefunded: 5000 },
      { ...course, revoked: true },
    ),
    { store: 6000, courses: 1000 },
  );
  // All of it back, and never more than was paid.
  assert.deepEqual(orderSplit({ ...order, amountRefunded: 12000 }, course), {
    store: 0,
    courses: 0,
  });
  assert.deepEqual(orderSplit({ ...order, amountRefunded: 99000 }, course), {
    store: 0,
    courses: 0,
  });
  // A course alone.
  assert.deepEqual(
    orderSplit(
      { total: 6000, subtotal: 6000, shipping: 0, amountRefunded: 1500 },
      course,
    ),
    { store: 0, courses: 4500 },
  );
});

test("a payment less what's come back of it", () => {
  assert.equal(netOf({ amount: 5000 }), 5000);
  assert.equal(netOf({ amount: 5000, refunded: 1200 }), 3800);
  // A lost chargeback comes off too.
  assert.equal(netOf({ amount: 5000, refunded: 1200, disputed: 800 }), 3000);
  // Stripe called it fully refunded.
  assert.equal(netOf({ amount: 5000, refunded: 0, fullyRefunded: true }), 0);
  assert.equal(netOf({ amount: 5000, refunded: 9000 }), 0);
  assert.equal(netOf({ amount: 5000, refunded: null, disputed: null }), 5000);
});

test("a cancellation's reason is the subscriber's own, or else Stripe's", () => {
  assert.equal(
    cancellationReasonOf("too_expensive", "cancellation_requested"),
    "too_expensive",
  );
  assert.equal(cancellationReasonOf(null, "payment_failed"), "payment_failed");
  assert.equal(
    cancellationReasonOf(null, "payment_disputed"),
    "payment_disputed",
  );
  assert.equal(cancellationReasonOf(null, "cancellation_requested"), "none");
  assert.equal(cancellationReasonOf(null, null), "none");
  // A reason Stripe adds later reads as none rather than breaking the view.
  assert.equal(cancellationReasonOf("moved_to_mars", null), "none");
});

test("the demo login is shown movements without any customer's name", () => {
  const movements = movementsOf(
    [
      history("org_real", "sub_1", [["2026-10-01T08:00:00Z", worth(1500)]]),
      history("sample_org", "sub_2", [["2026-10-02T08:00:00Z", worth(1500)]]),
      history("org_deleted", "sub_3", [["2026-10-03T08:00:00Z", worth(1500)]]),
    ],
    { currency: "GBP" },
  );
  const names = new Map([
    ["org_real", "Jane Doe's workspace"],
    ["sample_org", "Sample Studio"],
  ]);
  const admin = listChanges(
    movements,
    names,
    privacyFor({ id: "user_admin", role: "admin" }),
  );
  assert.deepEqual(
    admin.map((row) => row.organization),
    [
      { id: "org_real", name: "Jane Doe's workspace" },
      { id: "sample_org", name: "Sample Studio" },
      // Deleted since: no name for anyone.
      null,
    ],
  );
  const viewer = listChanges(
    movements,
    names,
    privacyFor({ id: "user_demo", role: "viewer" }),
  );
  // The amounts and days stay; a real customer's workspace is gone whole
  // (no id, no initials), and only the demo seed's own row is named.
  assert.deepEqual(viewer, [
    { ...admin[0], organization: null },
    admin[1],
    admin[2],
  ]);
  // A caller that doesn't say how it sees people gets no customer at all.
  assert.ok(
    listChanges(movements, names, null).every(
      (row) => row.organization === null,
    ),
  );
  const text = JSON.stringify(viewer);
  assert.equal(text.includes("Jane"), false);
  assert.equal(text.includes("org_real"), false);
  assert.equal(text.includes("J. D."), false);
});
