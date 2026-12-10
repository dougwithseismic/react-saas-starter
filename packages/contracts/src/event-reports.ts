/*
 * Event reports (PRD 147, part C3): an event's Report tab, and Admin →
 * Analytics → Events across them in the house 7/30/90-day windows. Counts
 * and money only: nobody's name or address is in a report, so the demo
 * viewer reads the same numbers an admin does.
 *
 * A ticket is sold once it's valid (paid for, or free and issued); a
 * refunded or cancelled one is void and isn't counted. Revenue is what
 * buyers paid for tickets and booking fees, less refunds: each order's
 * total less what's been refunded, shared over its valid tickets by what
 * each cost. A sale's source is its visit's UTM source, else the site that
 * referred it, else the buyer's first visit's, else "Direct"; door sales
 * are "At the door".
 */
import { z } from "zod";

/** A door sale's source in a report. */
export const doorSource = "At the door";
/** A sale with no UTM tag, referrer or first visit to go by. */
export const directSource = "Direct";
/** The group discount's row among the codes. */
export const groupDiscountLabel = "Group discount";

const money = z.number().int();
const counted = z.number().int().nonnegative();

/** A row of sales: tickets, the orders they came in, and revenue. */
export const eventSalesRowSchema = z.object({
  tickets: counted,
  orders: counted,
  revenue: money,
});

export const eventReportTierSchema = eventSalesRowSchema.extend({
  /** The tier's id, or its name for one since deleted. */
  id: z.string(),
  name: z.string(),
  checkedIn: counted,
});

export const eventReportDaySchema = z.object({
  /** `2026-12-10`: the event's own time zone, or UTC across events. */
  day: z.string(),
  tickets: counted,
  revenue: money,
});

export const eventReportDiscountSchema = z.object({
  /** The code as typed, or "Group discount". */
  code: z.string(),
  group: z.boolean(),
  tickets: counted,
  orders: counted,
  /** What it took off paid orders. */
  off: money,
});

export const eventReportSourceSchema = eventSalesRowSchema.extend({
  /** A UTM source, a referring site's host, "Direct" or "At the door". */
  source: z.string(),
  /** How it's known. */
  via: z.enum(["utm", "referrer", "first_visit", "direct", "door"]),
});

export const eventReportCampaignSchema = eventSalesRowSchema.extend({
  campaign: z.string(),
});

export const eventCheckInSchema = z.object({
  /** Valid tickets. */
  valid: counted,
  checkedIn: counted,
  /** Checked in over valid; null with none valid. */
  rate: z.number().nullable(),
  /** Valid tickets nobody let in, once the event has ended; null before. */
  noShows: counted.nullable(),
});

/** What both reports share: the totals and the breakdowns. */
const reportSections = {
  currency: z.string(),
  totals: eventSalesRowSchema.extend({
    /** Free tickets among those sold. */
    free: counted,
    /** What's gone back to buyers from these orders. */
    refunded: money,
    /** Tickets sold at the door and what they took. */
    door: eventSalesRowSchema,
  }),
  days: z.array(eventReportDaySchema),
  discounts: z.array(eventReportDiscountSchema),
  sources: z.array(eventReportSourceSchema),
  campaigns: z.array(eventReportCampaignSchema),
  checkIn: eventCheckInSchema,
};

export const eventReportSchema = z.object({
  event: z.object({
    id: z.string(),
    title: z.string(),
    startsAt: z.string(),
    endsAt: z.string(),
    timeZone: z.string(),
    ended: z.boolean(),
  }),
  ...reportSections,
  tiers: z.array(eventReportTierSchema),
});
export type EventReport = z.infer<typeof eventReportSchema>;

export const eventsReportRowSchema = eventSalesRowSchema.extend({
  id: z.string(),
  title: z.string(),
  startsAt: z.string(),
  ended: z.boolean(),
  /** Over the event's whole life, not the window. */
  checkIn: eventCheckInSchema,
});

/**
 * Admin → Analytics → Events: tickets sold in the window across every
 * event, the check-in of the events that ended in it, and a row per event
 * that sold in the window or took place in it.
 */
export const eventsReportSchema = z.object({
  /** The window: 7, 30 or 90 UTC days. */
  window: z.number().int(),
  ...reportSections,
  events: z.array(eventsReportRowSchema),
});
export type EventsReport = z.infer<typeof eventsReportSchema>;
