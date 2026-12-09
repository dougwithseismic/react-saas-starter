/*
 * Tickets (PRD 147, part B1): an event's ticket tiers, set from its
 * Tickets tab in Admin → Events and sold from its page, a ticket per
 * attendee with its own page and QR code, and the store order a paid one
 * comes with. A ticketed event sells through the store: its product
 * (kind `ticket`) has a variant per tier, and a paid order goes through
 * the store's Stripe checkout, whose webhook makes its tickets valid.
 */
import { z } from "zod";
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

export const ticketStatuses = ["held", "valid", "void"] as const;
export type TicketStatus = (typeof ticketStatuses)[number];

/** An access code as it's typed and kept: trimmed and upper-cased. */
export const accessCode = (code: string) =>
  code.trim().toUpperCase().replace(/\s+/g, "");

const when = z.iso.datetime({ offset: true }).nullable();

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
  /** Valid tickets of this tier, and those in an open checkout. */
  sold: z.number().int(),
  held: z.number().int(),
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
  sold: z.number().int(),
  held: z.number().int(),
  tiers: z.array(adminTicketTierSchema),
  checkout: z.enum(ticketCheckoutModes),
  /** Its store product, once it has tiers (for Admin → Store → Orders). */
  productId: z.string().nullable(),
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
  /** Nothing left to buy in any tier. */
  soldOut: z.boolean(),
  /** The smallest and largest price on show, for "From £10". */
  from: z.number().int().nullable(),
  to: z.number().int().nullable(),
});
export type EventTickets = z.infer<typeof eventTicketsSchema>;

/* Checkout -------------------------------------------------------------- */

const attendeeSchema = z.strictObject({
  name: z.string().trim().max(ticketLimits.attendeeName).default(""),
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
  buyer: z.strictObject({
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
  }),
  /**
   * Who each ticket is for, in the lines' order (a line of 2 takes two);
   * a blank name or email is the buyer's.
   */
  attendees: z.array(attendeeSchema).max(ticketLimits.perOrder).default([]),
  /** The access code that revealed a hidden tier. */
  code: z.string().trim().max(ticketLimits.code).optional(),
  /** A field people never see (bots fill it in), and how long it took. */
  nickname: z.string().max(200).optional(),
  elapsedMs: z.number().int().min(0).max(86_400_000).optional(),
});
export type TicketCheckoutInput = z.input<typeof ticketCheckoutInputSchema>;

/**
 * Checkout's answer. `pay`: Stripe's embedded checkout to mount, with the
 * tickets held until `reservedUntil`. `free`: nothing to pay, so the
 * tickets are made and emailed now.
 */
export const ticketCheckoutSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("pay"),
    orderId: z.string(),
    clientSecret: z.string(),
    publishableKey: z.string(),
    reservedUntil: z.string(),
    total: z.number().int(),
    currency: z.string(),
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
});
export type PublicTicket = z.infer<typeof publicTicketSchema>;

/** A ticket on its order, in Account → Orders and the completion page. */
export const orderTicketSchema = z.object({
  name: z.string(),
  tier: z.string(),
  status: z.enum(ticketStatuses),
  /** Its page while it's good (or held); null once void. */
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
};
