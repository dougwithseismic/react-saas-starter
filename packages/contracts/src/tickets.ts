/*
 * Tickets (PRD 147, part B1): an event's ticket tiers, set from its
 * Tickets tab in Admin → Events and sold from its page, a ticket per
 * attendee with its own page and QR code, and the store order a paid one
 * comes with. A ticketed event sells through the store: its product
 * (kind `ticket`) has a variant per tier, and a paid order goes through
 * the store's Stripe checkout, whose webhook makes its tickets valid.
 *
 * Part B2a: discount codes limited to an event (or some of its tiers) and
 * a group discount, a booking fee, the event's questions per order or per
 * ticket, tickets named later and fixed by their holder, passing a ticket
 * on, and cancelling one yourself before the event's cut-off.
 *
 * Part B2b: tiers for members only (of a space, a plan or a course),
 * tiers that need the host's yes (a paid one's card is only authorised
 * until then), a waitlist once it's sold out whose first in line is
 * offered a freed place for 24 hours, and refunding everyone when an
 * event is cancelled.
 */
import { z } from "zod";
import { checkoutVisitSchema } from "./analytics.js";
import { paidPlanIdSchema, paidPlanIds } from "./billing.js";
import { communityEventLimits } from "./community-events.js";
import { moneySchema, storeLimits } from "./store.js";

export const ticketLimits = {
  tiers: 20,
  name: 80,
  description: 500,
  /** Tickets in one order, every tier together. */
  perOrder: 50,
  code: 40,
  /** How long checkout keeps the tickets for its buyer. */
  holdMinutes: 15,
  attendeeName: 100,
  email: 254,
  questions: 10,
  question: 200,
  options: 20,
  option: 100,
  answer: 1000,
  /** A booking fee's percentage, at most. */
  feePercent: 50,
  /** Self-serve cancellation's cut-off, hours before the start, at most. */
  cancelHours: 24 * 90,
  /**
   * How long the host has to say yes to an approval ticket (part B2b):
   * Stripe releases a card's hold after 7 days.
   */
  approvalDays: 7,
  /** How long a freed place is kept for the first on the waitlist. */
  offerHours: 24,
} as const;

/** A tier's state on the event's page. */
export const ticketTierStates = [
  "on_sale",
  "sold_out",
  "not_yet",
  "ended",
] as const;
export type TicketTierState = (typeof ticketTierStates)[number];
export const ticketTierStateLabels: Record<TicketTierState, string> = {
  on_sale: "On sale",
  sold_out: "Sold out",
  not_yet: "Not on sale yet",
  ended: "Sales ended",
};

/**
 * `held` while its checkout is open, `pending` while it waits for the
 * host's yes (part B2b), then `valid`, or `void`.
 */
export const ticketStatuses = ["held", "pending", "valid", "void"] as const;
export type TicketStatus = (typeof ticketStatuses)[number];

/**
 * Who a members' tier is for (part B2b): the members of a space, people
 * on one of these plans, or those enrolled on a course. Null: anyone.
 */
export const ticketMembersSchema = z.union([
  z.strictObject({ space: z.string().min(1).max(200) }),
  z.strictObject({
    plans: z
      .array(paidPlanIdSchema)
      .min(1, "Choose at least one plan")
      .max(paidPlanIds.length)
      .refine(
        (ids) => new Set(ids).size === ids.length,
        "Choose each plan once",
      ),
  }),
  z.strictObject({ course: z.string().min(1).max(200) }),
]);
export type TicketMembers = z.infer<typeof ticketMembersSchema>;
export const ticketMemberKinds = ["space", "plans", "course"] as const;
export type TicketMemberKind = (typeof ticketMemberKinds)[number];
export const ticketMemberKindLabels: Record<TicketMemberKind, string> = {
  space: "Members of a space",
  plans: "People on a plan",
  course: "People on a course",
};
export const ticketMemberKind = (members: TicketMembers): TicketMemberKind =>
  "space" in members ? "space" : "plans" in members ? "plans" : "course";
/** A stored rule, or null when it's missing; a broken one is nobody's. */
export function readTicketMembers(value: unknown): TicketMembers | null {
  if (value === null || value === undefined) return null;
  const parsed = ticketMembersSchema.safeParse(value);
  return parsed.success ? parsed.data : { space: "" };
}

/** An access code as it's typed and kept: trimmed and upper-cased. */
export const accessCode = (code: string) =>
  code.trim().toUpperCase().replace(/\s+/g, "");

const when = z.iso.datetime({ offset: true }).nullable();

/* Options beside the tiers (part B2a) ----------------------------------- */

export const ticketQuestionKinds = ["text", "choice", "yes_no"] as const;
export type TicketQuestionKind = (typeof ticketQuestionKinds)[number];
export const ticketQuestionKindLabels: Record<TicketQuestionKind, string> = {
  text: "Short answer",
  choice: "One of a few",
  yes_no: "Yes or no",
};
/** Asked of each attendee, or once of the buyer. */
export const ticketQuestionPers = ["ticket", "order"] as const;
export type TicketQuestionPer = (typeof ticketQuestionPers)[number];
export const ticketQuestionPerLabels: Record<TicketQuestionPer, string> = {
  ticket: "Each attendee",
  order: "Once per order",
};
export const yesNoAnswers = ["Yes", "No"] as const;

export const ticketQuestionInputSchema = z
  .strictObject({
    /** Made by the editor; answers are kept by it. */
    id: z.string().trim().min(1).max(40),
    label: z
      .string()
      .trim()
      .min(1, "Write the question")
      .max(
        ticketLimits.question,
        `A question is ${ticketLimits.question} characters at most`,
      ),
    kind: z.enum(ticketQuestionKinds).default("text"),
    required: z.boolean().default(false),
    options: z
      .array(z.string().trim().min(1).max(ticketLimits.option))
      .max(ticketLimits.options)
      .default([]),
    per: z.enum(ticketQuestionPers).default("ticket"),
  })
  .transform((question) => ({
    ...question,
    options: question.kind === "choice" ? [...new Set(question.options)] : [],
  }))
  .refine(
    (question) => question.kind !== "choice" || question.options.length >= 2,
    { message: "Give it two answers to choose from", path: ["options"] },
  );

export const ticketQuestionSchema = z.object({
  id: z.string(),
  label: z.string(),
  kind: z.enum(ticketQuestionKinds),
  required: z.boolean(),
  options: z.array(z.string()),
  per: z.enum(ticketQuestionPers),
});
export type TicketQuestion = z.infer<typeof ticketQuestionSchema>;

/** A percentage with two decimal places at most, like 2.5. */
const percentSchema = z
  .number()
  .min(0, "A percentage can't be negative")
  .max(
    ticketLimits.feePercent,
    `A booking fee is ${ticketLimits.feePercent}% at most`,
  )
  .refine((value) => Math.abs(value * 100 - Math.round(value * 100)) < 1e-6, {
    message: "Use two decimal places at most",
  });

export const ticketSettingsInputSchema = z
  .strictObject({
    /** A percentage off every ticket from this many in one order. */
    groupDiscount: z
      .strictObject({
        minTickets: z
          .number()
          .int()
          .min(2, "A group is 2 tickets at least")
          .max(ticketLimits.perOrder),
        percentOff: z
          .number()
          .int()
          .min(1, "Take 1% off at least")
          .max(100, "A percentage is 100 at most"),
      })
      .nullable()
      .default(null),
    /**
     * What the buyer pays on each paid ticket, worked out on its price
     * before any discount; null: the site absorbs Stripe's fee.
     */
    bookingFee: z
      .strictObject({
        fixed: moneySchema.default(0),
        percent: percentSchema.default(0),
      })
      .refine((fee) => fee.fixed > 0 || fee.percent > 0, {
        message: "Set an amount, a percentage or both",
        path: ["fixed"],
      })
      .nullable()
      .default(null),
    /** Whether a ticket can be passed on to someone else. */
    transfers: z.boolean().default(true),
    /** Buyers cancel their own until this many hours before; null: never. */
    cancellation: z
      .strictObject({
        hoursBefore: z.number().int().min(0).max(ticketLimits.cancelHours),
      })
      .nullable()
      .default(null),
    questions: z
      .array(ticketQuestionInputSchema)
      .max(
        ticketLimits.questions,
        `Ask ${ticketLimits.questions} questions at most`,
      )
      .default([]),
  })
  .refine(
    (settings) =>
      new Set(settings.questions.map((question) => question.id)).size ===
      settings.questions.length,
    { message: "Each question needs its own id", path: ["questions"] },
  );
export type TicketSettingsInput = z.input<typeof ticketSettingsInputSchema>;

export const ticketFeeSchema = z.object({
  fixed: z.number().int(),
  percent: z.number(),
});
export type TicketFee = z.infer<typeof ticketFeeSchema>;
export const ticketGroupDiscountSchema = z.object({
  minTickets: z.number().int(),
  percentOff: z.number().int(),
});
export type TicketGroupDiscount = z.infer<typeof ticketGroupDiscountSchema>;

export const ticketSettingsSchema = z.object({
  groupDiscount: ticketGroupDiscountSchema.nullable(),
  bookingFee: ticketFeeSchema.nullable(),
  transfers: z.boolean(),
  cancellation: z.object({ hoursBefore: z.number().int() }).nullable(),
  questions: z.array(ticketQuestionSchema),
});
export type TicketSettings = z.infer<typeof ticketSettingsSchema>;

export const defaultTicketSettings: TicketSettings = {
  groupDiscount: null,
  bookingFee: null,
  transfers: true,
  cancellation: null,
  questions: [],
};

/** A discount code as a ticket checkout applies it. */
export type TicketCodeDiscount = {
  code: string;
  kind: "percent" | "amount";
  value: number;
  /** The tiers it's for; empty: every tier. */
  tierIds: string[];
  minimum: number | null;
};

/** A paid ticket's booking fee, on its price before any discount. */
export function ticketFeeOf(price: number, fee: TicketFee | null) {
  if (!fee || price <= 0) return 0;
  const basisPoints = Math.round(fee.percent * 100);
  return fee.fixed + Math.round((price * basisPoints) / 10_000);
}

/** Why a code takes nothing off these tickets. */
export type TicketCodeIssue = "not_these_tickets" | "minimum";

/**
 * What an order of tickets costs: the server's checkout and the event's
 * page both work it out with this. A code and the group discount don't
 * add up: the order gets whichever takes more off (the code on a tie).
 * Each ticket's share of the discount is kept, so cancelling one refunds
 * what it cost.
 */
export function priceTickets(input: {
  lines: { tierId: string; amount: number; quantity: number }[];
  fee: TicketFee | null;
  group: TicketGroupDiscount | null;
  code: TicketCodeDiscount | null;
}) {
  const units = input.lines.flatMap((line) =>
    Array.from({ length: line.quantity }, () => ({
      tierId: line.tierId,
      amount: line.amount,
    })),
  );
  const subtotal = units.reduce((sum, unit) => sum + unit.amount, 0);
  const feeOf = (amount: number) => ticketFeeOf(amount, input.fee);
  const { group, code } = input;
  // The group discount counts the tickets paid for: free ones don't make
  // an order a group.
  const paid = units.filter((unit) => unit.amount > 0).length;
  const groupOff =
    group && paid >= group.minTickets
      ? units.map((unit) => Math.round((unit.amount * group.percentOff) / 100))
      : null;
  let codeOff: number[] | null = null;
  let codeIssue: TicketCodeIssue | null = null;
  if (code) {
    const eligible = units.map(
      (unit) =>
        unit.amount > 0 &&
        (!code.tierIds.length || code.tierIds.includes(unit.tierId)),
    );
    const base = units.reduce(
      (sum, unit, index) => sum + (eligible[index] ? unit.amount : 0),
      0,
    );
    if (!base) codeIssue = "not_these_tickets";
    else if (code.minimum !== null && base < code.minimum)
      codeIssue = "minimum";
    else if (code.kind === "percent")
      codeOff = units.map((unit, index) =>
        eligible[index] ? Math.round((unit.amount * code.value) / 100) : 0,
      );
    else {
      // An amount off, shared over the tickets it's for by their price;
      // the pennies left go one each to the first.
      const off = Math.min(code.value, base);
      const shares = units.map((unit, index) =>
        eligible[index] ? Math.floor((off * unit.amount) / base) : 0,
      );
      let left = off - shares.reduce((sum, share) => sum + share, 0);
      for (let index = 0; left > 0 && index < units.length; index++)
        if (
          eligible[index] &&
          (shares[index] ?? 0) < (units[index]?.amount ?? 0)
        ) {
          shares[index] = (shares[index] ?? 0) + 1;
          left -= 1;
        }
      codeOff = shares;
    }
  }
  const sum = (list: number[] | null) =>
    list ? list.reduce((total, each) => total + each, 0) : 0;
  const applied: "code" | "group" | null =
    codeOff && sum(codeOff) > 0 && sum(codeOff) >= sum(groupOff)
      ? "code"
      : groupOff && sum(groupOff) > 0
        ? "group"
        : null;
  const off =
    applied === "code" ? codeOff : applied === "group" ? groupOff : null;
  const discount = sum(off);
  // A ticket a discount makes free carries no booking fee: there's nothing
  // to pay for. The rest pay it on their price before the discount.
  const priced = units.map((unit, index) => {
    const unitOff = off?.[index] ?? 0;
    return {
      tierId: unit.tierId,
      amount: unit.amount,
      off: unitOff,
      fee: unit.amount - unitOff > 0 ? feeOf(unit.amount) : 0,
    };
  });
  const fees = priced.reduce((total, unit) => total + unit.fee, 0);
  return {
    subtotal,
    fees,
    discount,
    applied,
    codeIssue,
    total: subtotal - discount + fees,
    units: priced,
  };
}
export type TicketPricing = ReturnType<typeof priceTickets>;

/**
 * What Stripe is asked to charge for an order of tickets: each line's
 * unit price with its booking fee, and the order's discount as one
 * coupon. A line's fee is left off when none of its tickets pays it; one
 * where only some do (a penny's rounding) charges it on each and takes
 * the ones waived off with the discount, so the total is the order's.
 */
export function ticketCharges(
  lines: { amount: number; quantity: number }[],
  pricing: Pick<TicketPricing, "units" | "discount" | "total">,
  fee: TicketFee | null,
) {
  let at = 0;
  let waived = 0;
  const charged = lines.map((line) => {
    const units = pricing.units.slice(at, at + line.quantity);
    at += line.quantity;
    const full = ticketFeeOf(line.amount, fee);
    const unitFee = units.some((unit) => unit.fee > 0) ? full : 0;
    for (const unit of units) waived += unitFee - unit.fee;
    return {
      unitAmount: line.amount + unitFee,
      fee: unitFee,
      quantity: line.quantity,
    };
  });
  const subtotal = charged.reduce(
    (total, line) => total + line.unitAmount * line.quantity,
    0,
  );
  return { lines: charged, subtotal, discount: pricing.discount + waived };
}

/**
 * Answers kept for these questions (the order's or each ticket's), and the
 * first one that's missing or not one of its choices.
 */
export function ticketAnswers(
  questions: TicketQuestion[],
  given: Record<string, string>,
  per: TicketQuestionPer,
  { requireAnswers = true }: { requireAnswers?: boolean } = {},
) {
  const answers: Record<string, string> = {};
  for (const question of questions) {
    if (question.per !== per) continue;
    const value = (given[question.id] ?? "")
      .trim()
      .slice(0, ticketLimits.answer);
    if (!value) {
      if (question.required && requireAnswers)
        return { answers, issue: `Answer “${question.label}”` };
      continue;
    }
    const choices =
      question.kind === "choice"
        ? question.options
        : question.kind === "yes_no"
          ? [...yesNoAnswers]
          : null;
    if (choices && !choices.includes(value))
      return { answers, issue: `Choose an answer for “${question.label}”` };
    answers[question.id] = value;
  }
  return { answers, issue: null as string | null };
}

/* Admin → Events → Tickets ---------------------------------------------- */

/** A tier as Admin → Events saves it. */
export const ticketTierInputSchema = z
  .strictObject({
    /** Its variant, once saved; omitted for a new tier. */
    id: z.string().min(1).optional(),
    name: z
      .string()
      .trim()
      .min(1, "Name the ticket")
      .max(
        ticketLimits.name,
        `A ticket's name is ${ticketLimits.name} characters at most`,
      ),
    description: z.string().trim().max(ticketLimits.description).default(""),
    /** Minor units; 0 is free. Pay what you want: the smallest price. */
    price: moneySchema,
    capacity: z
      .number()
      .int()
      .min(1, "A ticket's places are 1 at least")
      .max(communityEventLimits.capacity)
      .nullable()
      .default(null),
    salesStart: when.default(null),
    salesEnd: when.default(null),
    minPerOrder: z.number().int().min(1).max(ticketLimits.perOrder).default(1),
    maxPerOrder: z.number().int().min(1).max(ticketLimits.perOrder).default(10),
    /** Set: the tier is hidden until this code is typed. */
    accessCode: z
      .string()
      .trim()
      .max(ticketLimits.code)
      .transform((code) => (code ? accessCode(code) : null))
      .nullable()
      .default(null),
    payWhatYouWant: z.boolean().default(false),
    /** For members only (part B2b); null: anyone. */
    members: ticketMembersSchema.nullable().default(null),
    /** Needs the host's yes (part B2b): a card is only authorised. */
    approval: z.boolean().default(false),
  })
  .refine((tier) => tier.minPerOrder <= tier.maxPerOrder, {
    message: "The most per order can't be fewer than the least",
    path: ["maxPerOrder"],
  })
  .refine(
    (tier) =>
      !tier.salesStart ||
      !tier.salesEnd ||
      Date.parse(tier.salesStart) < Date.parse(tier.salesEnd),
    { message: "Sales end after they start", path: ["salesEnd"] },
  );
export type TicketTierInput = z.input<typeof ticketTierInputSchema>;

export const eventTicketsInputSchema = z.strictObject({
  /** In order; an empty list stops selling tickets. */
  tiers: z
    .array(ticketTierInputSchema)
    .max(
      ticketLimits.tiers,
      `An event has ${ticketLimits.tiers} tickets at most`,
    ),
  /** The options beside the tiers (part B2a); left out, they stay. */
  settings: ticketSettingsInputSchema.optional(),
  /** What the editor last read, so two admins can't overwrite each other. */
  baseUpdatedAt: z.string().nullable(),
});
export type EventTicketsInput = z.input<typeof eventTicketsInputSchema>;

/** A tier as Admin → Events shows it: never who bought it. */
export const adminTicketTierSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string(),
  price: z.number().int(),
  capacity: z.number().int().nullable(),
  salesStart: z.string().nullable(),
  salesEnd: z.string().nullable(),
  minPerOrder: z.number().int(),
  maxPerOrder: z.number().int(),
  accessCode: z.string().nullable(),
  payWhatYouWant: z.boolean(),
  members: ticketMembersSchema.nullable(),
  approval: z.boolean(),
  /** Valid tickets of this tier, and those in an open checkout. */
  sold: z.number().int(),
  held: z.number().int(),
  /** Its tickets waiting for the host's yes, and places kept for waitlist offers. */
  waiting: z.number().int(),
  offered: z.number().int(),
  state: z.enum(ticketTierStates),
});
export type AdminTicketTier = z.infer<typeof adminTicketTierSchema>;

/**
 * Whether paid tickets can be sold: `on` (the store's Stripe checkout is
 * set up) or `off` (not yet: only free tiers sell).
 */
export const ticketCheckoutModes = ["on", "off"] as const;
export type TicketCheckoutMode = (typeof ticketCheckoutModes)[number];

export const adminEventTicketsSchema = z.object({
  eventId: z.string(),
  /** The store's currency: every price is in it. */
  currency: z.string(),
  /** The event's own capacity, which caps every tier together. */
  capacity: z.number().int().nullable(),
  /** Free registrations already made, which take places too. */
  registered: z.number().int(),
  /**
   * Valid tickets; those in an open checkout; those waiting for the
   * host's yes; places kept for waitlist offers. Each takes a place.
   */
  sold: z.number().int(),
  held: z.number().int(),
  waiting: z.number().int(),
  offered: z.number().int(),
  tiers: z.array(adminTicketTierSchema),
  checkout: z.enum(ticketCheckoutModes),
  /** Its store product, once it has tiers (for Admin → Store → Orders). */
  productId: z.string().nullable(),
  settings: ticketSettingsSchema,
  /** The discount codes limited to this event, made in Store → Discounts. */
  codes: z.array(
    z.object({
      id: z.string(),
      code: z.string(),
      kind: z.enum(["percent", "amount"]),
      value: z.number().int(),
      /** The tiers it's for, by name; empty: every tier. */
      tiers: z.array(z.string()),
      used: z.number().int(),
      maxRedemptions: z.number().int().nullable(),
      expiresAt: z.string().nullable(),
      active: z.boolean(),
    }),
  ),
  /** What a members' tier can be for: the spaces and courses, by name. */
  memberChoices: z.object({
    spaces: z.array(z.object({ id: z.string(), name: z.string() })),
    courses: z.array(z.object({ id: z.string(), name: z.string() })),
  }),
  /** Requests waiting for the host's yes (part B2b), oldest first. */
  requests: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      email: z.string(),
      tickets: z.array(z.object({ name: z.string(), tier: z.string() })),
      /** What's authorised on the card; 0 for free tickets. */
      total: z.number().int(),
      /** Released, and the buyer told, if there's no answer by then. */
      until: z.string(),
      at: z.string(),
      /**
       * Approved and being charged: since when, and whether Stripe's
       * confirmation is late (half an hour), when its webhook endpoint
       * is probably missing payment_intent.succeeded and .canceled.
       */
      charging: z.object({ since: z.string(), late: z.boolean() }).nullable(),
    }),
  ),
  /** Who's waiting for a place, and who's been offered one. */
  waitlist: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      email: z.string(),
      status: z.enum(["waiting", "offered"]),
      offerUntil: z.string().nullable(),
      at: z.string(),
    }),
  ),
  /** A cancelled event with tickets still paid for: Refund everyone. */
  refundable: z.number().int(),
  updatedAt: z.string().nullable(),
});
export type AdminEventTickets = z.infer<typeof adminEventTicketsSchema>;

/* What a visitor reads -------------------------------------------------- */

export const publicTicketTierSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string(),
  price: z.number().int(),
  payWhatYouWant: z.boolean(),
  minPerOrder: z.number().int(),
  maxPerOrder: z.number().int(),
  /** Places left of this tier (and the event); null for no limit. */
  remaining: z.number().int().nullable(),
  state: z.enum(ticketTierStates),
  opensAt: z.string().nullable(),
  closesAt: z.string().nullable(),
  /** Revealed by an access code. */
  hidden: z.boolean(),
  /**
   * For members only (part B2b): who, in words, and whether the visitor
   * is one (false when signed out).
   */
  members: z.object({ label: z.string(), you: z.boolean() }).nullable(),
  /** Needs the host's yes: a card is only authorised until then. */
  approval: z.boolean(),
});
export type PublicTicketTier = z.infer<typeof publicTicketTierSchema>;

/** An event's tickets, on its page; null on an event without tiers. */
export const eventTicketsSchema = z.object({
  currency: z.string(),
  /** The tiers on show: hidden ones only once their code is typed. */
  tiers: z.array(publicTicketTierSchema),
  checkout: z.enum(ticketCheckoutModes),
  /** Some tiers are hidden behind an access code. */
  hiddenTiers: z.boolean(),
  /** A code can be typed: hidden tiers, or discount codes for the event. */
  takesCodes: z.boolean(),
  /** Nothing left to buy in any tier. */
  soldOut: z.boolean(),
  /** The smallest and largest price on show, for "From £10". */
  from: z.number().int().nullable(),
  to: z.number().int().nullable(),
  /** What the buyer pays on each paid ticket, shown before checkout. */
  fee: ticketFeeSchema.nullable(),
  groupDiscount: ticketGroupDiscountSchema.nullable(),
  /** Asked at checkout, of the buyer once or of each attendee. */
  questions: z.array(ticketQuestionSchema),
  /** The code typed, when it's a discount on this event's tickets. */
  discount: z
    .object({
      code: z.string(),
      kind: z.enum(["percent", "amount"]),
      value: z.number().int(),
      tierIds: z.array(z.string()),
      minimum: z.number().int().nullable(),
    })
    .nullable(),
  /** Why the code typed does nothing, in words; null when it does. */
  codeIssue: z.string().nullable(),
  transfers: z.boolean(),
  cancellation: z.object({ hoursBefore: z.number().int() }).nullable(),
  /** Sold out with a waitlist to join (part B2b). */
  waitlist: z.boolean(),
  /**
   * A waitlist link's place in line (its `offer`): `offered`, a place on
   * this tier kept for them until `until` (one ticket); `waiting` for one
   * to free; `over` (bought, lapsed, left, or the event's over). What it
   * means in `words`. Null without a link.
   */
  offer: z
    .object({
      state: z.enum(["offered", "waiting", "over"]),
      tierId: z.string().nullable(),
      name: z.string(),
      email: z.string(),
      until: z.string().nullable(),
      words: z.string(),
    })
    .nullable(),
});
export type EventTickets = z.infer<typeof eventTicketsSchema>;

/* Checkout -------------------------------------------------------------- */

const answersSchema = z
  .record(z.string().max(40), z.string().max(ticketLimits.answer))
  .refine((answers) => Object.keys(answers).length <= ticketLimits.questions)
  .default({});

const attendeeSchema = z.strictObject({
  name: z.string().trim().max(ticketLimits.attendeeName).default(""),
  /** Their answers to the questions asked of each attendee. */
  answers: answersSchema,
  email: z
    .union([
      z.literal(""),
      z
        .email("Enter an email address like you@example.com")
        .trim()
        .toLowerCase()
        .max(ticketLimits.email),
    ])
    .default(""),
});

/** Who's buying, or joining a waitlist: a name and an email. */
const buyerSchema = z.strictObject({
  name: z
    .string()
    .trim()
    .min(1, "Enter your name")
    .max(ticketLimits.attendeeName),
  email: z
    .email("Enter an email address like you@example.com")
    .trim()
    .toLowerCase()
    .max(ticketLimits.email),
});

/** A field people never see (bots fill it in), and how long it took. */
const botTrap = {
  nickname: z.string().max(200).optional(),
  elapsedMs: z.number().int().min(0).max(86_400_000).optional(),
};

export const ticketCheckoutInputSchema = z.strictObject({
  lines: z
    .array(
      z.strictObject({
        tierId: z.string().min(1),
        quantity: z.number().int().min(1).max(ticketLimits.perOrder),
        /** Pay what you want: the price of each, at least the tier's. */
        amount: z.number().int().min(0).max(storeLimits.price).optional(),
      }),
    )
    .min(1, "Choose a ticket")
    .max(ticketLimits.tiers),
  buyer: buyerSchema,
  /**
   * Who each ticket is for, in the lines' order (a line of 2 takes two);
   * a blank name or email is the buyer's.
   */
  attendees: z.array(attendeeSchema).max(ticketLimits.perOrder).default([]),
  /** The buyer's answers to the questions asked once per order. */
  answers: answersSchema,
  /** The code typed: one that reveals a hidden tier, a discount, or both. */
  code: z.string().trim().max(ticketLimits.code).optional(),
  /** A waitlist offer's link (part B2b): the place it keeps. */
  offer: z.string().max(400).optional(),
  /** The page and visit it started in, for where sales came from (part C3). */
  pageUrl: z.string().max(2000).optional(),
  visit: checkoutVisitSchema.optional(),
  ...botTrap,
});
export type TicketCheckoutInput = z.input<typeof ticketCheckoutInputSchema>;

/**
 * Checkout's answer. `pay`: Stripe's embedded checkout to mount, with the
 * tickets held until `reservedUntil` (`approval`: the card is only
 * authorised, and charged once the host says yes). `free`: nothing to
 * pay, so the tickets are made and emailed now. `requested`: free tickets
 * that wait for the host's yes.
 */
export const ticketCheckoutSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("pay"),
    orderId: z.string(),
    clientSecret: z.string(),
    publishableKey: z.string(),
    checkoutUrl: z.string().optional(),
    reservedUntil: z.string(),
    total: z.number().int(),
    currency: z.string(),
    approval: z.boolean(),
  }),
  z.object({
    kind: z.literal("requested"),
    count: z.number().int(),
    until: z.string(),
  }),
  z.object({
    kind: z.literal("free"),
    tickets: z.array(
      z.object({ name: z.string(), tier: z.string(), href: z.string() }),
    ),
  }),
]);
export type TicketCheckout = z.infer<typeof ticketCheckoutSchema>;

/* The ticket ------------------------------------------------------------ */

export const ticketsPath = "/tickets";
/** A ticket's page: its signed link, no account needed. */
export const ticketPath = (token: string) =>
  `${ticketsPath}/${encodeURIComponent(token)}`;

/** A ticket as its page shows it, to whoever holds its link. */
export const publicTicketSchema = z.object({
  id: z.string(),
  /** What the door reads out; the QR code holds the ticket's page. */
  code: z.string(),
  status: z.enum(ticketStatuses),
  /** Why it's void, in words; null while it's good. */
  voidReason: z.string().nullable(),
  name: z.string(),
  email: z.string(),
  tier: z.string(),
  price: z.number().int(),
  currency: z.string(),
  event: z.object({
    title: z.string(),
    slug: z.string(),
    href: z.string(),
    startsAt: z.string(),
    endsAt: z.string(),
    timeZone: z.string(),
    status: z.string(),
    place: z.string(),
    /** The venue's name and address, for an event with one. */
    venue: z
      .object({
        name: z.string(),
        address: z.string(),
        mapUrl: z.string(),
      })
      .nullable(),
    doorsOpenAt: z.string().nullable(),
    refundPolicy: z.string(),
    calendar: z.object({
      ics: z.string(),
      google: z.string(),
      outlook: z.string(),
    }),
  }),
  /** The online link, from 15 minutes before until it ends. */
  join: z.string().nullable(),
  /** The QR code's image (an SVG), for the door to scan. */
  qr: z.string(),
  /** The ticket's own address, to keep. */
  href: z.string(),
  /** The booking fee it carried (part B2a). */
  fee: z.number().int(),
  /** Its answers to the event's questions, as asked. */
  answers: z.array(
    z.object({ id: z.string(), label: z.string(), value: z.string() }),
  ),
  /** The questions its holder can answer again: those of each attendee. */
  questions: z.array(ticketQuestionSchema),
  /** Until the event starts, a good ticket's name and answers can change. */
  editable: z.boolean(),
  /** It can be passed on to someone else now. */
  transferable: z.boolean(),
  /**
   * Its holder can cancel it until `until`, getting `refund` back (the
   * booking fee isn't); null when the event's policy doesn't allow it now.
   */
  cancellation: z
    .object({ until: z.string(), refund: z.number().int() })
    .nullable(),
  /** The event's cut-off, for its words when it can't be cancelled. */
  cancelHours: z.number().int().nullable(),
  /** Waiting for the host's yes (part B2b): released if none by then. */
  approvalUntil: z.string().nullable(),
});
export type PublicTicket = z.infer<typeof publicTicketSchema>;

/** The cancellation cut-off in words: "2 days before it starts". */
export function ticketCutoffWords(hoursBefore: number) {
  if (hoursBefore <= 0) return "until it starts";
  if (hoursBefore % 24 === 0) {
    const days = hoursBefore / 24;
    return `until ${days === 1 ? "a day" : `${days} days`} before it starts`;
  }
  return `until ${hoursBefore === 1 ? "an hour" : `${hoursBefore} hours`} before it starts`;
}

/** A booking fee in words: "£1.50 + 2.5%". */
export function ticketFeeWords(
  fee: TicketFee,
  money: (amount: number) => string,
) {
  return [
    fee.fixed > 0 ? money(fee.fixed) : "",
    fee.percent > 0 ? `${fee.percent}%` : "",
  ]
    .filter(Boolean)
    .join(" + ");
}

/** A ticket's holder fixes its name and answers (part B2a). */
export const ticketEditInputSchema = z.strictObject({
  name: z
    .string()
    .trim()
    .min(1, "Enter the attendee's name")
    .max(ticketLimits.attendeeName),
  answers: answersSchema,
});
export type TicketEditInput = z.input<typeof ticketEditInputSchema>;

/** Passing a ticket on: who it's for now. */
export const ticketTransferInputSchema = z.strictObject({
  name: z
    .string()
    .trim()
    .min(1, "Enter their name")
    .max(ticketLimits.attendeeName),
  email: z
    .email("Enter an email address like you@example.com")
    .trim()
    .toLowerCase()
    .max(ticketLimits.email),
});
export type TicketTransferInput = z.input<typeof ticketTransferInputSchema>;
export const ticketTransferSchema = z.object({ sentTo: z.string() });
export type TicketTransfer = z.infer<typeof ticketTransferSchema>;

/** A cancelled ticket: what's coming back, in the store's currency. */
export const ticketCancelSchema = z.object({
  refund: z.number().int(),
  currency: z.string(),
});
export type TicketCancel = z.infer<typeof ticketCancelSchema>;

/** What an old link says once its ticket was passed on. */
export const ticketPassedOnMessage =
  "This ticket was passed on to someone else, so this link doesn't open it any more.";

/** A ticket on its order, in Account → Orders and the completion page. */
export const orderTicketSchema = z.object({
  /** Who it's for; empty once it's passed on. */
  name: z.string(),
  tier: z.string(),
  status: z.enum(ticketStatuses),
  /** Passed on to someone else (part B2a): no longer the buyer's to open. */
  passedOn: z.boolean(),
  /** Its page while it's good (or held) and the buyer's; null otherwise. */
  href: z.string().nullable(),
});
export type OrderTicket = z.infer<typeof orderTicketSchema>;

/** What a void ticket says about why. */
export const ticketVoidWords: Record<string, string> = {
  refunded: "This ticket was refunded.",
  sold_out:
    "The event sold out before this payment went through, so it was refunded in full.",
  expired: "Checkout closed before this ticket was paid for.",
  cancelled: "This ticket was cancelled.",
  declined:
    "The host couldn't offer a place this time. Nothing was taken from the card.",
  unanswered:
    "The host didn't reply in time, so the request lapsed. Nothing was taken from the card.",
  event_cancelled: "The event was cancelled.",
};

/* The waitlist (part B2b) ------------------------------------------------ */

/** Joining a sold-out event's waitlist. */
export const ticketWaitlistInputSchema = buyerSchema.extend(botTrap);
export type TicketWaitlistInput = z.input<typeof ticketWaitlistInputSchema>;
export const ticketWaitlistSchema = z.object({
  result: z.enum(["joined", "already"]),
});
export type TicketWaitlist = z.infer<typeof ticketWaitlistSchema>;

/** An approval request's answer, in Admin → Events. */
export const ticketDecisionSchema = z.object({
  result: z.enum(["approved", "declined"]),
  /** Approved and paid: Stripe takes the payment, then the tickets go. */
  capturing: z.boolean(),
});
export type TicketDecision = z.infer<typeof ticketDecisionSchema>;

/** Refund everyone, on a cancelled event: what was asked of Stripe. */
export const ticketRefundAllSchema = z.object({
  /** Orders Stripe was asked to refund, and those it couldn't be. */
  refunded: z.number().int(),
  failed: z.number().int(),
  currency: z.string(),
  /** What Stripe was asked for, every order together. */
  amount: z.number().int(),
});
export type TicketRefundAll = z.infer<typeof ticketRefundAllSchema>;
