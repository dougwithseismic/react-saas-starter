/*
 * Ticket options, part B2b (PRD 147), without a database: who a members'
 * tier is for (a space, plans or a course, and a stored rule that's broken
 * sells to nobody), a tier that needs the host's yes, the waitlist's form,
 * a cancel that asks to refund the tickets, and a waitlist place's link.
 */
import assert from "node:assert/strict";
import test from "node:test";
import {
  eventCancelInputSchema,
  readTicketMembers,
  ticketMemberKind,
  ticketMembersSchema,
  ticketTierInputSchema,
  ticketWaitlistInputSchema,
} from "@repo/contracts";
import {
  waitlistIdOf,
  waitlistToken,
} from "../../src/modules/events/ticket-links.js";

test("a members' tier: one space, some plans, or one course", () => {
  assert.equal(ticketMemberKind({ space: "s1" }), "space");
  assert.equal(ticketMemberKind({ plans: ["pro"] }), "plans");
  assert.equal(ticketMemberKind({ course: "c1" }), "course");
  assert.equal(ticketMembersSchema.safeParse({ plans: [] }).success, false);
  assert.equal(
    ticketMembersSchema.safeParse({ plans: ["pro", "pro"] }).success,
    false,
  );
  assert.equal(
    ticketMembersSchema.safeParse({ plans: ["free"] }).success,
    false,
    "a plan people pay for",
  );
  assert.equal(
    ticketMembersSchema.safeParse({ space: "s1", course: "c1" }).success,
    false,
  );
  // Stored: none is anyone's; a broken one is nobody's.
  assert.equal(readTicketMembers(null), null);
  assert.deepEqual(readTicketMembers({ course: "c1" }), { course: "c1" });
  assert.deepEqual(readTicketMembers({ who: "knows" }), { space: "" });
});

test("a tier is for anyone and needs no yes unless it says so", () => {
  const tier = ticketTierInputSchema.parse({ name: "Standard", price: 1000 });
  assert.equal(tier.members, null);
  assert.equal(tier.approval, false);
  const asked = ticketTierInputSchema.parse({
    name: "Guest list",
    price: 0,
    approval: true,
    members: { space: "s1" },
  });
  assert.equal(asked.approval, true);
  assert.deepEqual(asked.members, { space: "s1" });
});

test("the waitlist's form: a name and an address, kept lower-case", () => {
  const joined = ticketWaitlistInputSchema.parse({
    name: " Ana Reyes ",
    email: "Ana@Example.com",
  });
  assert.deepEqual(joined, { name: "Ana Reyes", email: "ana@example.com" });
  assert.equal(
    ticketWaitlistInputSchema.safeParse({ name: "", email: "a@b.co" }).success,
    false,
  );
  assert.equal(
    ticketWaitlistInputSchema.safeParse({ name: "Ana", email: "nope" }).success,
    false,
  );
});

test("cancelling an event refunds its tickets only when asked", () => {
  assert.equal(eventCancelInputSchema.parse({}).refundTickets, "false");
  assert.equal(
    eventCancelInputSchema.parse({ refundTickets: "true" }).refundTickets,
    "true",
  );
  assert.equal(
    eventCancelInputSchema.safeParse({ refundTickets: "yes" }).success,
    false,
  );
});

test("a waitlist place's link opens only its place", () => {
  const secret = "test-secret-with-at-least-thirty-two-characters";
  const token = waitlistToken(secret, "w1");
  assert.equal(waitlistIdOf(secret, token), "w1");
  assert.equal(
    waitlistIdOf("another-secret-of-thirty-two-characters!", token),
    null,
  );
  assert.equal(waitlistIdOf(secret, "w1"), null);
  // Not a ticket's link, nor one a ticket's opens.
  assert.equal(waitlistIdOf(secret, token.replace("w1", "w2")), null);
});
