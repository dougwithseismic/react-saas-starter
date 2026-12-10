/*
 * The door (PRD 147, part C1): a page for the staff letting people in. It
 * scans a ticket's QR code with the phone's camera, finds a ticket by its
 * holder's name or its door code, admits each ticket once, and sells
 * tickets at the door, paid in cash or on the venue's card reader. It
 * opens for an admin at `/door/<event id>`, and for anyone with the
 * event's door staff link, which carries a signature instead.
 *
 * The page keeps the event's tickets, so it goes on admitting people while
 * the connection drops: each scan is kept on the phone with its own key
 * and sent when it's back, and the server admits a ticket once whatever
 * order the scans arrive in. A ticket's QR code is matched by a hash of
 * its link's token, never the token, which opens the ticket's own page.
 */
import { z } from "zod";
import { eventStatuses } from "./community-events.js";
import { ticketLimits } from "./tickets.js";

/** The door page, for an admin (an event's id) or a door staff link. */
export const doorPath = (id: string) => `/door/${encodeURIComponent(id)}`;

/** Whether a door address is a staff link: an id with its signature. */
export const isDoorLink = (id: string) => id.includes(".");

export const doorLimits = {
  /** Scans sent at once by a page that kept them offline. */
  scans: 200,
  /** The name door staff give, kept on what they did. */
  staffName: 60,
  /**
   * How far back a scan's own time may be: older, it's taken as now (a
   * phone whose clock is wrong).
   */
  scanHours: 48,
} as const;

export const doorPayments = ["cash", "card"] as const;
export type DoorPayment = (typeof doorPayments)[number];
export const isDoorPayment = (value: unknown): value is DoorPayment =>
  doorPayments.includes(value as DoorPayment);
export const doorPaymentLabels: Record<DoorPayment, string> = {
  cash: "Cash",
  card: "Card",
};

/** Who has the door page open: an admin, door staff, or the demo login. */
export const doorAccesses = ["admin", "staff", "viewer"] as const;
export type DoorAccess = (typeof doorAccesses)[number];

/** A ticket as the door page keeps it. */
export const doorTicketSchema = z.object({
  id: z.string(),
  name: z.string(),
  tier: z.string(),
  /** Its door code, printed on it and read out. */
  code: z.string(),
  /**
   * SHA-256 of its link's token, in hex: a scanned QR code's token is
   * hashed the same way on the phone and looked up by it. Empty for the
   * demo login, which can't admit anyone.
   */
  qr: z.string(),
  /** A void one (refunded, cancelled) is shown as such if it's scanned. */
  status: z.enum(["valid", "void"]),
  checkedInAt: z.string().nullable(),
  /** Who let them in: an admin's name or the name door staff gave. */
  checkedInBy: z.string().nullable(),
  /**
   * The key of the scan that let them in: an undo names it, so it takes
   * back that check-in and never a later one.
   */
  checkInKey: z.string().nullable().default(null),
});
export type DoorTicket = z.infer<typeof doorTicketSchema>;

/** Valid tickets, and how many of them are in. */
export const doorCountsSchema = z.object({
  admitted: z.number().int(),
  total: z.number().int(),
});
export type DoorCounts = z.infer<typeof doorCountsSchema>;

/** A tier as the door sells it. */
export const doorTierSchema = z.object({
  id: z.string(),
  name: z.string(),
  /** Minor units: the least, for pay what you want. */
  price: z.number().int(),
  payWhatYouWant: z.boolean(),
  /** Places left, the event's too; null for no limit. */
  left: z.number().int().nullable(),
});
export type DoorTier = z.infer<typeof doorTierSchema>;

export const doorStateQuerySchema = z.object({
  /** The last read's `at`: only what changed since comes back. */
  since: z.string().datetime({ offset: true }).optional(),
});

export const doorStateSchema = z.object({
  event: z.object({
    id: z.string(),
    title: z.string(),
    startsAt: z.string(),
    endsAt: z.string(),
    timeZone: z.string(),
    status: z.enum(eventStatuses),
  }),
  access: z.enum(doorAccesses),
  /** Whether tickets can be sold here now: it sells them, and isn't over. */
  sells: z.boolean(),
  currency: z.string(),
  tiers: z.array(doorTierSchema),
  counts: doorCountsSchema,
  /** Every ticket (`full`), or those changed since `since`. */
  tickets: z.array(doorTicketSchema),
  full: z.boolean(),
  /** What to send as `since` next time. */
  at: z.string(),
});
export type DoorState = z.infer<typeof doorStateSchema>;

const staffNameSchema = z
  .string()
  .trim()
  .max(doorLimits.staffName)
  .optional()
  .transform((value) => value || undefined);

/** One scan, as the page kept it: an admit, or one taken back. */
export const doorScanSchema = z
  .object({
    /** Made on the phone, so a scan sent again is the same scan. */
    key: z.string().min(8).max(64),
    ticketId: z.string().min(1).max(100),
    kind: z.enum(["admit", "undo"]),
    /** When it was scanned, by the phone's clock. */
    at: z.string().datetime({ offset: true }),
    /**
     * An undo's check-in: the key of the scan that let them in. Someone let
     * in again since (by another phone, or this one) stays in.
     */
    of: z.string().min(8).max(64).optional(),
  })
  .refine((scan) => scan.kind === "admit" || !!scan.of, {
    message: "Say which check-in to take back",
    path: ["of"],
  });
export type DoorScan = z.infer<typeof doorScanSchema>;

export const doorScansInputSchema = z.object({
  scans: z.array(doorScanSchema).min(1).max(doorLimits.scans),
  /** Door staff's name, kept on who let them in. */
  by: staffNameSchema,
});
export type DoorScansInput = z.input<typeof doorScansInputSchema>;

export const doorScanResults = [
  /** In now (or by this same scan before). */
  "admitted",
  /** Already in, by another scan: when, and by whom. */
  "already",
  "undone",
  /** Refunded or cancelled. */
  "void",
  /** Not a ticket for this event, or not one that's been paid for. */
  "unknown",
] as const;
export type DoorScanResult = (typeof doorScanResults)[number];

export const doorScansSchema = z.object({
  results: z.array(
    z.object({
      key: z.string(),
      ticketId: z.string(),
      result: z.enum(doorScanResults),
      checkedInAt: z.string().nullable(),
      checkedInBy: z.string().nullable(),
      /** The check-in's own key, for an undo to name. */
      checkInKey: z.string().nullable().default(null),
    }),
  ),
  counts: doorCountsSchema,
});
export type DoorScans = z.infer<typeof doorScansSchema>;

/** A sale at the door: one tier, paid there. */
export const doorSaleInputSchema = z.object({
  /** The order's id, made on the phone: the sale sent again is the same one. */
  id: z.uuid(),
  tierId: z.string().min(1).max(100),
  quantity: z.number().int().min(1).max(ticketLimits.perOrder),
  /** Pay what you want: each ticket's price, minor units. */
  amount: z.number().int().min(0).max(100_000_000).optional(),
  name: z.string().trim().min(1).max(ticketLimits.attendeeName),
  /** Their tickets are emailed here; empty sends none. */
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
  payment: z.enum(doorPayments),
  /** Let them in now, as they're at the door. */
  admit: z.boolean().default(true),
  by: staffNameSchema,
});
export type DoorSaleInput = z.input<typeof doorSaleInputSchema>;

export const doorSaleSchema = z.object({
  orderId: z.string(),
  number: z.number().int(),
  total: z.number().int(),
  currency: z.string(),
  tickets: z.array(doorTicketSchema),
  counts: doorCountsSchema,
});
export type DoorSale = z.infer<typeof doorSaleSchema>;

/** Admin → Events: the event's door staff link, if it has one. */
export const doorLinkSchema = z.object({
  /** The staff link's page, relative to the site; null while there's none. */
  href: z.string().nullable(),
  /** The admins' own door page. */
  adminHref: z.string(),
});
export type DoorLink = z.infer<typeof doorLinkSchema>;
