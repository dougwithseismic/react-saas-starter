/*
 * A course's revenue (PRD 135), the parts that are arithmetic: a course's
 * share of an order with other courses in it, which must add up to what
 * Admin → Analytics → Revenue gives the order's courses (`orderSplit`), and
 * whether a subscription renewed, a switch of billing period not counting.
 */
import assert from "node:assert/strict";
import test from "node:test";
import { orderSplit } from "../../src/modules/analytics/mrr.js";
import {
  courseSplit,
  type OrderCourses,
  type RenewalFacts,
  renewedOf,
} from "../../src/modules/courses/funnel.js";

type Totals = Parameters<typeof orderSplit>[0];
type Line = { id: string; sold: number; revoked?: boolean };

/** Each course's split of the order, as the funnel reads it from SQL. */
function split(order: Totals, lines: Line[]) {
  const sold = lines.reduce((sum, line) => sum + line.sold, 0);
  const revokedSold = lines
    .filter((line) => line.revoked)
    .reduce((sum, line) => sum + line.sold, 0);
  return lines.map((line) => {
    const courses: OrderCourses = {
      sold,
      revokedSold,
      mine: line.sold,
      mineRevoked: line.revoked === true,
      before: lines
        .filter(
          (other) =>
            (other.revoked === true) === (line.revoked === true) &&
            other.id < line.id,
        )
        .reduce((sum, other) => sum + other.sold, 0),
    };
    return { id: line.id, ...courseSplit(order, courses) };
  });
}

/** What Admin's Revenue keeps for the order's courses, all together. */
function admin(order: Totals, lines: Line[]) {
  return orderSplit(order, {
    sold: lines.reduce((sum, line) => sum + line.sold, 0),
    revoked: lines.every((line) => line.revoked),
  }).courses;
}

// One course alone in its order.
const base: OrderCourses = {
  sold: 4000,
  revokedSold: 0,
  mine: 4000,
  mineRevoked: false,
  before: 0,
};

const kept = (rows: ReturnType<typeof split>) =>
  rows.reduce((sum, row) => sum + row.paid - row.refunded, 0);

test("two courses in one order share a refund, and add up to Admin's", () => {
  const order = { total: 10000, subtotal: 10000, shipping: 0 };
  const lines = [
    { id: "a", sold: 5000 },
    { id: "b", sold: 5000 },
  ];
  // 60 back from the dashboard, no course taken back: 30 off each.
  const rows = split({ ...order, amountRefunded: 6000 }, lines);
  assert.deepEqual(rows, [
    { id: "a", paid: 5000, refunded: 3000 },
    { id: "b", paid: 5000, refunded: 3000 },
  ]);
  assert.equal(kept(rows), admin({ ...order, amountRefunded: 6000 }, lines));
  assert.equal(kept(rows), 4000);
});

test("with a mug and shipping, a refund comes off the rest of the order first", () => {
  const order = { total: 16500, subtotal: 16000, shipping: 500 };
  const lines = [
    { id: "a", sold: 5000 },
    { id: "b", sold: 5000 },
  ];
  // The mug and shipping are 65; 90 back leaves 25 off the courses.
  const rows = split({ ...order, amountRefunded: 9000 }, lines);
  assert.deepEqual(rows, [
    { id: "a", paid: 5000, refunded: 1250 },
    { id: "b", paid: 5000, refunded: 1250 },
  ]);
  assert.equal(kept(rows), admin({ ...order, amountRefunded: 9000 }, lines));
  // Less than the rest: none off the courses.
  const less = split({ ...order, amountRefunded: 6000 }, lines);
  assert.deepEqual(
    less.map((row) => row.refunded),
    [0, 0],
  );
});

test("a course taken back gives up its share before the others", () => {
  const order = { total: 16500, subtotal: 16000, shipping: 500 };
  const lines = [
    { id: "a", sold: 5000, revoked: true },
    { id: "b", sold: 5000 },
  ];
  // 70 back: 65 off the mug and shipping, then 5 off the course taken back.
  let rows = split({ ...order, amountRefunded: 7000 }, lines);
  assert.deepEqual(rows, [
    { id: "a", paid: 5000, refunded: 500 },
    { id: "b", paid: 5000, refunded: 0 },
  ]);
  assert.equal(kept(rows), admin({ ...order, amountRefunded: 7000 }, lines));
  // 125 back: all of it, then 10 off the other.
  rows = split({ ...order, amountRefunded: 12500 }, lines);
  assert.deepEqual(rows, [
    { id: "a", paid: 5000, refunded: 5000 },
    { id: "b", paid: 5000, refunded: 1000 },
  ]);
  assert.equal(kept(rows), admin({ ...order, amountRefunded: 12500 }, lines));
  // Every course taken back: off the courses first, as Admin does.
  const every = lines.map((line) => ({ ...line, revoked: true }));
  rows = split({ ...order, amountRefunded: 8000 }, every);
  assert.deepEqual(rows, [
    { id: "a", paid: 5000, refunded: 4000 },
    { id: "b", paid: 5000, refunded: 4000 },
  ]);
  assert.equal(kept(rows), admin({ ...order, amountRefunded: 8000 }, every));
});

test("a course's share is a slice of the whole, so the pennies add up", () => {
  const lines = [
    { id: "a", sold: 3333 },
    { id: "b", sold: 3333 },
    { id: "c", sold: 3334, revoked: true },
  ];
  // A discount and shipping make thirds that don't divide evenly.
  const order = { total: 9500, subtotal: 10000, shipping: 499 };
  for (const amountRefunded of [0, 1, 777, 4999, 9001, 9500]) {
    const rows = split({ ...order, amountRefunded }, lines);
    assert.equal(
      kept(rows),
      admin({ ...order, amountRefunded }, lines),
      `refunded ${amountRefunded}`,
    );
    const paid = rows.reduce((sum, row) => sum + row.paid, 0);
    assert.equal(
      paid,
      admin({ ...order, amountRefunded: 0 }, lines),
      `paid, refunded ${amountRefunded}`,
    );
    for (const row of rows) assert.ok(row.refunded <= row.paid);
  }
  // One course alone is what Admin gives it.
  const one = [{ id: "a", sold: 4000 }];
  const order2 = {
    total: 10500,
    subtotal: 10000,
    shipping: 500,
    amountRefunded: 7000,
  };
  assert.equal(kept(split(order2, one)), admin(order2, one));
  // Nothing sold, nothing paid: none.
  assert.deepEqual(courseSplit(order2, { ...base, mine: 0 }), {
    paid: 0,
    refunded: 0,
  });
});

const at = (iso: string) => new Date(iso);
const facts = (over: Partial<RenewalFacts>): RenewalFacts => ({
  firstAt: at("2026-09-01T10:00:00Z"),
  trialEnd: null,
  currentPeriodStart: at("2026-09-01T10:00:00Z"),
  paymentFailedAt: null,
  interval: "month",
  intervalCount: 1,
  switchedAt: null,
  switchedFrom: null,
  ...over,
});

test("a subscription renewed when a later period was paid", () => {
  // Still in its first period: not yet.
  assert.equal(renewedOf(facts({})), false);
  assert.equal(
    renewedOf(facts({ currentPeriodStart: at("2026-10-01T10:00:00Z") })),
    true,
  );
  // The renewal's payment failing: the period before is the one to look
  // at, which was the first.
  assert.equal(
    renewedOf(
      facts({
        currentPeriodStart: at("2026-10-01T10:00:00Z"),
        paymentFailedAt: at("2026-10-01T11:00:00Z"),
      }),
    ),
    false,
  );
  // After a trial, the first paid period starts when the trial ends.
  assert.equal(
    renewedOf(
      facts({
        trialEnd: at("2026-09-15T10:00:00Z"),
        currentPeriodStart: at("2026-09-15T10:00:00Z"),
      }),
    ),
    false,
  );
  assert.equal(renewedOf(facts({ firstAt: null })), false);
});

test("switching from monthly to yearly starts a period that isn't a renewal", () => {
  // Switched in its first month: the new yearly period isn't a renewal.
  const switched = facts({
    interval: "year",
    currentPeriodStart: at("2026-09-20T10:00:00Z"),
    switchedAt: at("2026-09-20T10:00:05Z"),
    switchedFrom: {
      periodEnd: at("2026-10-01T10:00:00Z"),
      interval: "month",
      intervalCount: 1,
    },
  });
  assert.equal(renewedOf(switched), false);
  // Renewed monthly before switching: it did.
  assert.equal(
    renewedOf({
      ...switched,
      currentPeriodStart: at("2026-11-20T10:00:00Z"),
      switchedAt: at("2026-11-20T10:00:05Z"),
      switchedFrom: {
        periodEnd: at("2026-12-01T10:00:00Z"),
        interval: "month",
        intervalCount: 1,
      },
    }),
    true,
  );
  // Renewed yearly after switching: it did.
  assert.equal(
    renewedOf({ ...switched, currentPeriodStart: at("2027-09-20T10:00:00Z") }),
    true,
  );
});
