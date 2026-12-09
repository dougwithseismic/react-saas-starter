/*
 * Ticket options (PRD 147, part B2a), without a database: how an order of
 * tickets is priced (a code for some tiers, the group discount counting
 * paid tickets and the better of the two, the booking fee and none on a
 * ticket made free, an amount shared by price, what Stripe charges), the
 * answers kept and the first one missing, and ticket links that move on
 * when a ticket is passed on while the old style still opens.
 */
import assert from "node:assert/strict";
import test from "node:test";
import {
  priceTickets,
  type TicketQuestion,
  ticketAnswers,
  ticketCharges,
  ticketCutoffWords,
  ticketFeeOf,
  ticketSettingsInputSchema,
} from "@repo/contracts";
import {
  ticketIdOf,
  ticketLinkOf,
  ticketToken,
} from "../../src/modules/events/ticket-links.js";

const fee = { fixed: 100, percent: 2.5 };
const group = { minTickets: 3, percentOff: 10 };
const code = (more: Partial<Parameters<typeof priceTickets>[0]["code"]>) => ({
  code: "VIP20",
  kind: "percent" as const,
  value: 20,
  tierIds: [] as string[],
  minimum: null,
  ...more,
});

test("the booking fee: a fixed part and a percentage, none on a free ticket", () => {
  assert.equal(ticketFeeOf(2000, fee), 150);
  assert.equal(ticketFeeOf(5000, fee), 225);
  assert.equal(ticketFeeOf(1999, { fixed: 0, percent: 2.5 }), 50);
  assert.equal(ticketFeeOf(0, fee), 0);
  assert.equal(ticketFeeOf(2000, null), 0);
});

test("a code for some tiers takes off only theirs; the fee is on the price before it", () => {
  const priced = priceTickets({
    lines: [
      { tierId: "vip", amount: 5000, quantity: 1 },
      { tierId: "std", amount: 2000, quantity: 1 },
    ],
    fee,
    group,
    code: code({ tierIds: ["vip"] }),
  });
  assert.equal(priced.applied, "code");
  assert.equal(priced.discount, 1000);
  assert.equal(priced.fees, 375);
  assert.equal(priced.total, 7000 - 1000 + 375);
  assert.deepEqual(
    priced.units.map((unit) => [unit.tierId, unit.off, unit.fee]),
    [
      ["vip", 1000, 225],
      ["std", 0, 150],
    ],
  );
});

test("a code and the group discount don't add up: the better one applies, the code on a tie", () => {
  const lines = [{ tierId: "std", amount: 2000, quantity: 3 }];
  // 10% for the group beats 5% off.
  const group10 = priceTickets({
    lines,
    fee: null,
    group,
    code: code({ value: 5 }),
  });
  assert.deepEqual([group10.applied, group10.discount], ["group", 600]);
  // 20% off beats it.
  const code20 = priceTickets({ lines, fee: null, group, code: code({}) });
  assert.deepEqual([code20.applied, code20.discount], ["code", 1200]);
  // The same off: the code's.
  const tie = priceTickets({
    lines,
    fee: null,
    group,
    code: code({ value: 10 }),
  });
  assert.equal(tie.applied, "code");
  // Under the group's size, no group discount.
  const two = priceTickets({
    lines: [{ tierId: "std", amount: 2000, quantity: 2 }],
    fee: null,
    group,
    code: null,
  });
  assert.deepEqual([two.applied, two.discount], [null, 0]);
  // Free tickets don't make an order a group: two paid and a free one
  // aren't three.
  const withFree = priceTickets({
    lines: [
      { tierId: "std", amount: 2000, quantity: 2 },
      { tierId: "community", amount: 0, quantity: 4 },
    ],
    fee: null,
    group,
    code: null,
  });
  assert.deepEqual([withFree.applied, withFree.discount], [null, 0]);
});

test("a code says why it takes nothing off: not these tickets, or under its minimum", () => {
  const notThese = priceTickets({
    lines: [{ tierId: "std", amount: 2000, quantity: 1 }],
    fee: null,
    group: null,
    code: code({ tierIds: ["vip"] }),
  });
  assert.deepEqual(
    [notThese.codeIssue, notThese.discount],
    ["not_these_tickets", 0],
  );
  const free = priceTickets({
    lines: [{ tierId: "free", amount: 0, quantity: 2 }],
    fee: null,
    group: null,
    code: code({}),
  });
  assert.equal(free.codeIssue, "not_these_tickets");
  const under = priceTickets({
    lines: [{ tierId: "std", amount: 2000, quantity: 1 }],
    fee: null,
    group: null,
    code: code({ minimum: 3000 }),
  });
  assert.deepEqual([under.codeIssue, under.discount], ["minimum", 0]);
});

test("an amount off is shared by price, its pennies one each to the first", () => {
  const priced = priceTickets({
    lines: [{ tierId: "std", amount: 1000, quantity: 3 }],
    fee: null,
    group: null,
    code: code({ kind: "amount", value: 1000 }),
  });
  assert.deepEqual(
    priced.units.map((unit) => unit.off),
    [334, 333, 333],
  );
  assert.equal(priced.discount, 1000);
  // Never more than the tickets come to.
  const capped = priceTickets({
    lines: [{ tierId: "std", amount: 500, quantity: 1 }],
    fee: null,
    group: null,
    code: code({ kind: "amount", value: 2000 }),
  });
  assert.deepEqual([capped.discount, capped.total], [500, 0]);
});

test("a ticket a code makes free carries no booking fee; the rest pay theirs", () => {
  const comped = priceTickets({
    lines: [{ tierId: "std", amount: 2000, quantity: 2 }],
    fee,
    group: null,
    code: code({ value: 100 }),
  });
  assert.deepEqual([comped.fees, comped.total], [0, 0]);
  assert.ok(comped.units.every((unit) => unit.fee === 0));
  // The Standard made free pays none; the VIP pays its own.
  const partly = priceTickets({
    lines: [
      { tierId: "std", amount: 2000, quantity: 1 },
      { tierId: "vip", amount: 5000, quantity: 1 },
    ],
    fee,
    group: null,
    code: code({ value: 100, tierIds: ["std"] }),
  });
  assert.deepEqual(
    partly.units.map((unit) => [unit.tierId, unit.off, unit.fee]),
    [
      ["std", 2000, 0],
      ["vip", 0, 225],
    ],
  );
  assert.equal(partly.fees, 225);
  assert.equal(partly.total, 5000 + 225);
  // Stripe charges the VIP's line with its fee and the Standard's without.
  const charged = ticketCharges(
    [
      { amount: 2000, quantity: 1 },
      { amount: 5000, quantity: 1 },
    ],
    partly,
    fee,
  );
  assert.deepEqual(
    charged.lines.map((line) => [line.unitAmount, line.fee]),
    [
      [2000, 0],
      [5225, 225],
    ],
  );
  assert.equal(charged.subtotal - charged.discount, partly.total);
});

test("what Stripe charges comes to the order's total when a line's tickets differ", () => {
  // Two £0.01 tickets, 1p off: the first is made free, the second isn't,
  // so the line charges the fee on each and the waived one comes off.
  const pennies = priceTickets({
    lines: [{ tierId: "std", amount: 1, quantity: 2 }],
    fee: { fixed: 50, percent: 0 },
    group: null,
    code: code({ kind: "amount", value: 1 }),
  });
  assert.deepEqual(
    pennies.units.map((unit) => [unit.off, unit.fee]),
    [
      [1, 0],
      [0, 50],
    ],
  );
  const charged = ticketCharges([{ amount: 1, quantity: 2 }], pennies, {
    fixed: 50,
    percent: 0,
  });
  assert.deepEqual(charged.lines, [{ unitAmount: 51, fee: 50, quantity: 2 }]);
  assert.deepEqual([charged.subtotal, charged.discount], [102, 51]);
  assert.equal(charged.subtotal - charged.discount, pennies.total);
  assert.equal(pennies.total, 51);
});

const questions: TicketQuestion[] = [
  {
    id: "diet",
    label: "Dietary needs",
    kind: "choice",
    options: ["None", "Vegan"],
    required: true,
    per: "ticket",
  },
  {
    id: "shirt",
    label: "T-shirt",
    kind: "yes_no",
    options: [],
    required: false,
    per: "ticket",
  },
  {
    id: "company",
    label: "Company",
    kind: "text",
    options: [],
    required: true,
    per: "order",
  },
];

test("answers: kept for the questions asked, the first missing or wrong one said", () => {
  assert.deepEqual(
    ticketAnswers(
      questions,
      { diet: "Vegan", shirt: "Yes", stray: "x" },
      "ticket",
    ),
    { answers: { diet: "Vegan", shirt: "Yes" }, issue: null },
  );
  assert.equal(
    ticketAnswers(questions, {}, "ticket").issue,
    "Answer “Dietary needs”",
  );
  assert.equal(
    ticketAnswers(questions, { diet: "Pizza" }, "ticket").issue,
    "Choose an answer for “Dietary needs”",
  );
  assert.equal(
    ticketAnswers(questions, { diet: "None", shirt: "Maybe" }, "ticket").issue,
    "Choose an answer for “T-shirt”",
  );
  // The order's questions are asked apart.
  assert.equal(ticketAnswers(questions, {}, "order").issue, "Answer “Company”");
  // A ticket named later needn't answer yet.
  assert.equal(
    ticketAnswers(questions, {}, "ticket", { requireAnswers: false }).issue,
    null,
  );
  // Long answers are cut, blank ones dropped.
  const long = ticketAnswers(
    questions,
    { company: `  ${"a".repeat(2000)}  ` },
    "order",
  );
  assert.equal(long.answers.company?.length, 1000);
});

test("settings: a choice needs two answers, ids are unique, a fee needs a part", () => {
  const base = {
    questions: [{ id: "q1", label: "Pick", kind: "choice", options: ["One"] }],
  };
  assert.equal(ticketSettingsInputSchema.safeParse(base).success, false);
  assert.equal(
    ticketSettingsInputSchema.safeParse({
      questions: [
        { id: "q1", label: "A" },
        { id: "q1", label: "B" },
      ],
    }).success,
    false,
  );
  assert.equal(
    ticketSettingsInputSchema.safeParse({
      bookingFee: { fixed: 0, percent: 0 },
    }).success,
    false,
  );
  assert.equal(
    ticketSettingsInputSchema.safeParse({
      bookingFee: { fixed: 0, percent: 2.555 },
    }).success,
    false,
  );
  // Options are kept only for a choice.
  const parsed = ticketSettingsInputSchema.parse({
    questions: [{ id: "q1", label: "Name", kind: "text", options: ["x"] }],
  });
  assert.deepEqual(parsed.questions[0]?.options, []);
});

test("cut-off words", () => {
  assert.equal(ticketCutoffWords(0), "until it starts");
  assert.equal(ticketCutoffWords(24), "until a day before it starts");
  assert.equal(ticketCutoffWords(48), "until 2 days before it starts");
  assert.equal(ticketCutoffWords(1), "until an hour before it starts");
  assert.equal(ticketCutoffWords(36), "until 36 hours before it starts");
});

test("ticket links: the first keeps B1's form, a passed-on one carries its version", () => {
  const secret = "test-secret-with-at-least-thirty-two-characters";
  const first = ticketToken(secret, "t1");
  assert.equal(first.split(".").length, 2, "B1's links still open");
  assert.deepEqual(ticketLinkOf(secret, first), { id: "t1", version: 0 });
  assert.equal(ticketIdOf(secret, first), "t1");
  const moved = ticketToken(secret, "t1", 2);
  assert.equal(moved.split(".").length, 3);
  assert.deepEqual(ticketLinkOf(secret, moved), { id: "t1", version: 2 });
  // A version can't be changed without the signature.
  const [id, , sig] = moved.split(".");
  assert.equal(ticketLinkOf(secret, `${id}.3.${sig}`), null);
  assert.equal(
    ticketLinkOf("another-secret-of-thirty-two-characters!", moved),
    null,
  );
  assert.equal(ticketLinkOf(secret, "t1"), null);
});
