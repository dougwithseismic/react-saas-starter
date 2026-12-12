/*
 * Paid one-to-one sessions (PRD 153, part A): booking types (a 30-minute
 * intro call, an hour's review), the host's weekly hours and time off in
 * their own time zone, a booking page that shows the open slots in the
 * booker's, and a link to cancel or move a booking. Free bookings are
 * made at once; paid ones go through the store's Stripe checkout as an
 * unlisted product (kind `booking`), the slot held while it's paid for,
 * as a ticket's seat is. Two people never get one slot. Part B: busy
 * times from the host's private calendar address, and reminders before
 * each session, set per type. Part B2: packages of sessions of one type,
 * bought once through the same checkout and booked from the credits they
 * leave on the buyer's account, with no checkout.
 */
import { z } from "zod";
import { isTimeZone, timeZoneSchema } from "./overlay-rules.js";
import { moneySchema, storeSlugSchema } from "./store.js";

export const bookingLimits = {
  /** Booking types, all told. */
  types: 30,
  title: 100,
  description: 1000,
  /** A session's length in minutes. */
  minMinutes: 10,
  maxMinutes: 8 * 60,
  /** Time kept clear after a session, in minutes. */
  buffer: 4 * 60,
  /** How soon a session can start from now, in minutes. */
  notice: 30 * 24 * 60,
  /** How far ahead a session can be booked, in days. */
  horizon: 180,
  /** How close to the start the booker can cancel or move it, in hours. */
  cutoff: 14 * 24,
  meetingUrl: 500,
  /** Ranges of hours on one weekday. */
  ranges: 6,
  /** Stretches of time off kept. */
  timeOff: 200,
  note: 1000,
  name: 100,
  email: 254,
  reason: 500,
  /** How long checkout keeps a paid booking's slot for its booker. */
  holdMinutes: 15,
  /** Reminders a type sends before each session (part B). */
  reminders: 3,
  /** The soonest and the furthest a reminder goes before, in minutes. */
  reminderMin: 10,
  reminderMax: 7 * 24 * 60,
  /** The host's private calendar address (part B). */
  calendarUrl: 2000,
  /** Packages of sessions, all told (part B2). */
  packages: 30,
  /** Sessions in one package. */
  packageSessions: 100,
  /** How long a package's sessions can last, in days from the purchase. */
  packageExpiry: 3 * 365,
  /** Buyers a package's page lists. */
  packageBuyers: 500,
} as const;

/**
 * The reminders a host picks from for a type, in minutes before the
 * session: a week, two days, a day, two hours, an hour, half an hour and
 * a quarter of an hour. The server takes any whole number of minutes
 * between `reminderMin` and `reminderMax`.
 */
export const bookingReminderChoices = [
  7 * 24 * 60,
  2 * 24 * 60,
  24 * 60,
  2 * 60,
  60,
  30,
  15,
] as const;

export const bookingStatuses = [
  "held",
  "confirmed",
  "cancelled",
  "expired",
] as const;
export type BookingStatus = (typeof bookingStatuses)[number];

export const bookingTypeStatuses = ["active", "hidden"] as const;
export type BookingTypeStatus = (typeof bookingTypeStatuses)[number];

/** ISO weekdays, Monday first: the weekly hours' keys. */
export const bookingWeekdays = ["1", "2", "3", "4", "5", "6", "7"] as const;
export type BookingWeekday = (typeof bookingWeekdays)[number];
export const bookingWeekdayNames: Record<BookingWeekday, string> = {
  "1": "Monday",
  "2": "Tuesday",
  "3": "Wednesday",
  "4": "Thursday",
  "5": "Friday",
  "6": "Saturday",
  "7": "Sunday",
};

/* Paths ------------------------------------------------------------------ */

export const bookPath = "/book";
/** A booking type's page, where its slots are chosen. */
export const bookTypePath = (slug: string) =>
  `${bookPath}/${encodeURIComponent(slug)}`;
export const bookingsPath = "/bookings";
/** A booking's own page: its signed link, no account needed. */
export const bookingPath = (token: string) =>
  `${bookingsPath}/${encodeURIComponent(token)}`;

/* Hours and time off ------------------------------------------------------ */

const clockPattern = /^([01]\d|2[0-3]):[0-5]\d$|^24:00$/;
const clockSchema = z
  .string()
  .regex(clockPattern, "Use a time like 09:00 or 17:30");
/** "09:30" as minutes from midnight. */
export const clockMinutes = (value: string) => {
  const [hours, minutes] = value.split(":").map(Number);
  return (hours ?? 0) * 60 + (minutes ?? 0);
};

export const bookingRangeSchema = z
  .strictObject({ start: clockSchema, end: clockSchema })
  .refine((range) => clockMinutes(range.start) < clockMinutes(range.end), {
    message: "Each range ends after it starts",
  });
export type BookingRange = z.infer<typeof bookingRangeSchema>;

const dayRangesSchema = z
  .array(bookingRangeSchema)
  .max(bookingLimits.ranges)
  .refine(
    (ranges) => {
      const sorted = [...ranges].sort(
        (a, b) => clockMinutes(a.start) - clockMinutes(b.start),
      );
      return sorted.every(
        (range, index) =>
          index === 0 ||
          clockMinutes(range.start) >=
            clockMinutes(sorted[index - 1]?.end ?? "00:00"),
      );
    },
    { message: "A day's ranges can't overlap" },
  );

export const bookingWeeklySchema = z.strictObject({
  "1": dayRangesSchema,
  "2": dayRangesSchema,
  "3": dayRangesSchema,
  "4": dayRangesSchema,
  "5": dayRangesSchema,
  "6": dayRangesSchema,
  "7": dayRangesSchema,
});
export type BookingWeekly = z.infer<typeof bookingWeeklySchema>;

/** Weekdays nine to five, weekends off: a new site's hours. */
export const defaultBookingWeekly: BookingWeekly = {
  "1": [{ start: "09:00", end: "17:00" }],
  "2": [{ start: "09:00", end: "17:00" }],
  "3": [{ start: "09:00", end: "17:00" }],
  "4": [{ start: "09:00", end: "17:00" }],
  "5": [{ start: "09:00", end: "17:00" }],
  "6": [],
  "7": [],
};

/** Stored hours read safely: anything that isn't a valid week is the default. */
export function readBookingWeekly(value: unknown): BookingWeekly {
  const parsed = bookingWeeklySchema.safeParse(value);
  return parsed.success ? parsed.data : defaultBookingWeekly;
}

const dayPattern = /^\d{4}-\d{2}-\d{2}$/;
export const bookingDaySchema = z
  .string()
  .regex(dayPattern, "Use a date like 2027-01-31")
  .refine((value) => !Number.isNaN(Date.parse(`${value}T00:00:00Z`)), {
    message: "Use a real date",
  });

export const bookingTimeOffInputSchema = z
  .strictObject({
    startsOn: bookingDaySchema,
    endsOn: bookingDaySchema,
    note: z.string().trim().max(200).default(""),
  })
  .refine((input) => input.startsOn <= input.endsOn, {
    message: "Time off ends on or after the day it starts",
    path: ["endsOn"],
  });
export type BookingTimeOffInput = z.input<typeof bookingTimeOffInputSchema>;

export const bookingTimeOffSchema = z.object({
  id: z.string(),
  startsOn: z.string(),
  endsOn: z.string(),
  note: z.string(),
});
export type BookingTimeOff = z.infer<typeof bookingTimeOffSchema>;

export const bookingAvailabilityInputSchema = z.strictObject({
  timeZone: timeZoneSchema,
  weekly: bookingWeeklySchema,
  /** Who hears of each booking, moved or cancelled; blank: nobody. */
  notifyEmail: z
    .union([
      z.literal(""),
      z.email("Enter an email address like you@example.com").max(254),
    ])
    .default(""),
});
export type BookingAvailabilityInput = z.input<
  typeof bookingAvailabilityInputSchema
>;

export const bookingAvailabilitySchema = z.object({
  timeZone: z.string(),
  weekly: bookingWeeklySchema,
  notifyEmail: z.string(),
  timeOff: z.array(bookingTimeOffSchema),
});
export type BookingAvailability = z.infer<typeof bookingAvailabilitySchema>;

/* The host's calendar (part B) -------------------------------------------- */

/**
 * The host's private calendar address (an iCal feed: Google's "Secret
 * address in iCal format", Outlook's ICS link, iCloud's public calendar).
 * Its busy times are taken off the open times. The address is a secret:
 * it's never sent back, only its host.
 */
export const bookingCalendarInputSchema = z.strictObject({
  url: z
    .string()
    .trim()
    .min(1, "Paste your calendar's private address")
    .max(bookingLimits.calendarUrl)
    .refine(
      (value) =>
        /^(https?|webcal):\/\/[^\s/]+/i.test(value) && !!URL.parse(value),
      { message: "Use the full address, starting https:// or webcal://" },
    ),
});
export type BookingCalendarInput = z.input<typeof bookingCalendarInputSchema>;

/** A busy time from the host's calendar, as instants (ISO). */
export const bookingBusySchema = z.object({
  startsAt: z.string(),
  endsAt: z.string(),
});

export const bookingCalendarSchema = z.object({
  /** Whether a calendar's address is saved. */
  connected: z.boolean(),
  /** Its host only ("calendar.google.com/…"); the address itself is secret. */
  address: z.string().nullable(),
  /** When its busy times were last read; null: never yet. */
  syncedAt: z.string().nullable(),
  /** When it was last tried, read or not. */
  triedAt: z.string().nullable(),
  /** Why the last try failed, in words; null when it worked. */
  error: z.string().nullable(),
  /** Busy times kept from the last good read, still to come. */
  busy: z.number().int(),
  /**
   * Events the last good read left out because they couldn't be read (a
   * repeating rule that can't be followed, too many repeats before now):
   * their times don't come off the open times.
   */
  skipped: z.number().int(),
  /** The next few of them, soonest first. */
  next: z.array(bookingBusySchema),
  /** How often it's read, in minutes. */
  everyMinutes: z.number().int(),
});
export type BookingCalendar = z.infer<typeof bookingCalendarSchema>;

/** A calendar address as anyone but the server sees it: its host only. */
export function bookingCalendarAddress(raw: string) {
  const url = URL.parse(raw.replace(/^webcal:/i, "https:"));
  return url ? `${url.host}/…` : "…";
}

/* Booking types ----------------------------------------------------------- */

export const bookingTypeInputSchema = z.strictObject({
  title: z.string().trim().min(1, "Give it a title").max(bookingLimits.title),
  /** Its address under /book; blank makes one from the title. */
  slug: z.union([z.literal(""), storeSlugSchema]).default(""),
  description: z.string().trim().max(bookingLimits.description).default(""),
  minutes: z
    .number()
    .int()
    .min(bookingLimits.minMinutes, "A session lasts 10 minutes at least")
    .max(bookingLimits.maxMinutes, "A session lasts 8 hours at most"),
  /** In the store's currency's smallest unit; 0 is free. */
  price: moneySchema,
  /** Where the session happens: a video call's link, sent once booked. */
  meetingUrl: z
    .union([
      z.literal(""),
      z
        .url("Use a full link like https://meet.example.com/you")
        .max(bookingLimits.meetingUrl)
        .refine((value) => /^https:\/\//i.test(value), {
          message: "Use a link starting https://",
        }),
    ])
    .default(""),
  bufferMinutes: z.number().int().min(0).max(bookingLimits.buffer).default(0),
  noticeMinutes: z.number().int().min(0).max(bookingLimits.notice).default(240),
  horizonDays: z
    .number()
    .int()
    .min(1, "Open one day ahead at least")
    .max(bookingLimits.horizon)
    .default(30),
  cutoffHours: z.number().int().min(0).max(bookingLimits.cutoff).default(24),
  status: z.enum(bookingTypeStatuses).default("active"),
  /**
   * Reminders emailed to the booker before each session, in minutes
   * before its start (1440 is a day before); none sends none.
   */
  reminders: z
    .array(
      z
        .number()
        .int()
        .min(
          bookingLimits.reminderMin,
          "A reminder goes 10 minutes ahead at least",
        )
        .max(bookingLimits.reminderMax, "A reminder goes a week ahead at most"),
    )
    .max(bookingLimits.reminders, "Three reminders at most")
    .refine((list) => new Set(list).size === list.length, {
      message: "Each reminder goes at a different time",
    })
    .transform((list) => [...list].sort((a, b) => b - a))
    .default([]),
  /** Whether the host (the email in Hours) gets each reminder too. */
  remindHost: z.boolean().default(false),
});
export type BookingTypeInput = z.input<typeof bookingTypeInputSchema>;

export const adminBookingTypeSchema = z.object({
  id: z.string(),
  slug: z.string(),
  title: z.string(),
  description: z.string(),
  minutes: z.number().int(),
  price: z.number().int(),
  meetingUrl: z.string(),
  bufferMinutes: z.number().int(),
  noticeMinutes: z.number().int(),
  horizonDays: z.number().int(),
  cutoffHours: z.number().int(),
  status: z.enum(bookingTypeStatuses),
  position: z.number().int(),
  /** Reminders before each session, in minutes, furthest first. */
  reminders: z.array(z.number().int()),
  remindHost: z.boolean(),
  /** Live bookings still to come. */
  upcoming: z.number().int(),
  /** Its store product, once it's been paid (the store's order lines). */
  productId: z.string().nullable(),
});
export type AdminBookingType = z.infer<typeof adminBookingTypeSchema>;

export const adminBookingTypeListSchema = z.object({
  types: z.array(adminBookingTypeSchema),
  currency: z.string(),
  /** Whether paid types can be booked: Stripe's keys are set. */
  checkout: z.boolean(),
});
export type AdminBookingTypeList = z.infer<typeof adminBookingTypeListSchema>;

/* Packages of sessions (part B2) ------------------------------------------ */

export const bookingPackageStatuses = ["active", "hidden"] as const;
export type BookingPackageStatus = (typeof bookingPackageStatuses)[number];

/**
 * A package of sessions of one booking type, such as "5 × 60-minute
 * coaching", sold once through the store's checkout. Its buyer books each
 * session from what's left, with no checkout, until none is left or it
 * runs out.
 */
export const bookingPackageInputSchema = z.strictObject({
  title: z.string().trim().min(1, "Give it a name").max(bookingLimits.title),
  /** The booking type its sessions are of. */
  typeId: z.string().min(1, "Choose the session it's for").max(100),
  sessions: z
    .number()
    .int("Use a whole number of sessions")
    .min(1, "A package has 1 session at least")
    .max(
      bookingLimits.packageSessions,
      `A package has ${bookingLimits.packageSessions} sessions at most`,
    ),
  /** In the store's currency's smallest unit: a package is never free. */
  price: moneySchema.min(1, "Give it a price: a free session needs no package"),
  /** Days its sessions last from the purchase; null: they don't run out. */
  expiryDays: z
    .number()
    .int("Use a whole number of days")
    .min(1, "Its sessions last a day at least")
    .max(
      bookingLimits.packageExpiry,
      `Its sessions last ${bookingLimits.packageExpiry} days at most`,
    )
    .nullable()
    .default(null),
  status: z.enum(bookingPackageStatuses).default("active"),
});
export type BookingPackageInput = z.input<typeof bookingPackageInputSchema>;

export const adminBookingPackageSchema = z.object({
  id: z.string(),
  title: z.string(),
  typeId: z.string(),
  /** Its booking type's title and length, as they are now. */
  typeTitle: z.string(),
  minutes: z.number().int(),
  sessions: z.number().int(),
  price: z.number().int(),
  expiryDays: z.number().int().nullable(),
  status: z.enum(bookingPackageStatuses),
  position: z.number().int(),
  /** How many times it's been bought (and paid). */
  buyers: z.number().int(),
  /** Sessions its buyers still have to book, not run out or refunded. */
  creditsLeft: z.number().int(),
  /** Its store product (the store's order lines). */
  productId: z.string().nullable(),
});
export type AdminBookingPackage = z.infer<typeof adminBookingPackageSchema>;

export const adminBookingPackageListSchema = z.object({
  packages: z.array(adminBookingPackageSchema),
  currency: z.string(),
  /** Whether packages can be bought: Stripe's keys are set. */
  checkout: z.boolean(),
});
export type AdminBookingPackageList = z.infer<
  typeof adminBookingPackageListSchema
>;

/**
 * A bought package's sessions, as its buyer and the host read them:
 * `active` with some left, `used` with none left, `expired` once it ran
 * out, `refunded` once its order was (what was left is cancelled), and
 * `paying` while Stripe's webhook hasn't said it's paid.
 */
export const bookingCreditStates = [
  "paying",
  "active",
  "used",
  "expired",
  "refunded",
] as const;
export type BookingCreditState = (typeof bookingCreditStates)[number];

/** One buyer of a package, as Admin → Bookings → Packages lists them. */
export const adminBookingCreditSchema = z.object({
  id: z.string(),
  name: z.string(),
  email: z.string(),
  state: z.enum(bookingCreditStates),
  /** Sessions it was bought with. */
  sessions: z.number().int(),
  /** Booked with it (a cancellation in time gives one back). */
  used: z.number().int(),
  /** Added by an admin; below zero, taken off. */
  added: z.number().int(),
  /** Cancelled when its order was refunded. */
  voided: z.number().int(),
  left: z.number().int(),
  expiresAt: z.string().nullable(),
  boughtAt: z.string(),
  orderId: z.string(),
  orderNumber: z.number().int().nullable(),
});
export type AdminBookingCredit = z.infer<typeof adminBookingCreditSchema>;

export const adminBookingPackageBuyersSchema = z.object({
  package: adminBookingPackageSchema,
  buyers: z.array(adminBookingCreditSchema),
  currency: z.string(),
});
export type AdminBookingPackageBuyers = z.infer<
  typeof adminBookingPackageBuyersSchema
>;

/** An admin adds a session to a buyer's package, or takes one off. */
export const bookingCreditAdjustInputSchema = z.strictObject({
  change: z.union([z.literal(1), z.literal(-1)]),
});
export type BookingCreditAdjustInput = z.input<
  typeof bookingCreditAdjustInputSchema
>;

/** A package on /book, to buy. */
export const publicBookingPackageSchema = z.object({
  id: z.string(),
  title: z.string(),
  sessions: z.number().int(),
  price: z.number().int(),
  expiryDays: z.number().int().nullable(),
  type: z.object({
    slug: z.string(),
    title: z.string(),
    minutes: z.number().int(),
  }),
});
export type PublicBookingPackage = z.infer<typeof publicBookingPackageSchema>;

/**
 * Buying a package: Stripe's embedded checkout to mount. Its webhook adds
 * the sessions to the buyer's account; `href` is where they're read.
 */
export const bookingPackageCheckoutSchema = z.object({
  clientSecret: z.string(),
  publishableKey: z.string(),
  checkoutUrl: z.url().optional(),
  total: z.number().int(),
  currency: z.string(),
  href: z.string(),
});
export type BookingPackageCheckout = z.infer<
  typeof bookingPackageCheckoutSchema
>;

/** A signed-in booker's package with sessions left for a type's page. */
export const bookingPageCreditSchema = z.object({
  id: z.string(),
  title: z.string(),
  left: z.number().int(),
  expiresAt: z.string().nullable(),
});
export type BookingPageCredit = z.infer<typeof bookingPageCreditSchema>;

/** A package the signed-in buyer bought, on Account → Orders. */
export const accountBookingCreditSchema = z.object({
  id: z.string(),
  title: z.string(),
  /** Its session's title and length, as booked. */
  typeTitle: z.string(),
  minutes: z.number().int(),
  state: z.enum(bookingCreditStates),
  sessions: z.number().int(),
  used: z.number().int(),
  left: z.number().int(),
  expiresAt: z.string().nullable(),
  boughtAt: z.string(),
  /** Where to book one, while some are left and its session is open. */
  bookHref: z.string().nullable(),
  orderId: z.string(),
});
export type AccountBookingCredit = z.infer<typeof accountBookingCreditSchema>;

export const accountBookingCreditListSchema = z.object({
  credits: z.array(accountBookingCreditSchema),
});
export type AccountBookingCreditList = z.infer<
  typeof accountBookingCreditListSchema
>;

/** "5 × 1 hour": a package's sessions in words. */
export const bookingPackageWords = (sessions: number, minutes: number) =>
  `${sessions} × ${bookingLengthWords(minutes)}`;

/** "1 session left", "3 sessions left". */
export const bookingCreditsLeftWords = (left: number) =>
  `${left} session${left === 1 ? "" : "s"} left`;

/** "Lasts 90 days from purchase", or that it doesn't run out. */
export const bookingPackageExpiryWords = (days: number | null) =>
  days === null
    ? "Doesn't run out"
    : `Lasts ${days} day${days === 1 ? "" : "s"} from purchase`;

export const publicBookingTypeSchema = z.object({
  slug: z.string(),
  title: z.string(),
  description: z.string(),
  minutes: z.number().int(),
  price: z.number().int(),
});
export type PublicBookingType = z.infer<typeof publicBookingTypeSchema>;

/** /book: every active type, and the packages of them on sale (part B2). */
export const bookingTypeListSchema = z.object({
  types: z.array(publicBookingTypeSchema),
  packages: z.array(publicBookingPackageSchema),
  currency: z.string(),
});
export type BookingTypeList = z.infer<typeof bookingTypeListSchema>;

/** A type's page: its open slots, as instants, for the booker's zone. */
export const bookingPageSchema = z.object({
  type: publicBookingTypeSchema,
  currency: z.string(),
  /** The host's time zone, said beside the times. */
  hostTimeZone: z.string(),
  /** Each open slot's start (ISO), earliest first. */
  slots: z.array(z.string()),
  /** A paid type can be paid for now (Stripe is set up). */
  payable: z.boolean(),
  /**
   * The signed-in booker's packages of this type with sessions left (part
   * B2): booking with one skips the checkout.
   */
  credits: z.array(bookingPageCreditSchema),
});
export type BookingPage = z.infer<typeof bookingPageSchema>;

/* Booking ----------------------------------------------------------------- */

export const bookingCreateInputSchema = z.strictObject({
  startsAt: z.iso.datetime({ offset: true }),
  name: z.string().trim().min(1, "Enter your name").max(bookingLimits.name),
  email: z
    .email("Enter an email address like you@example.com")
    .trim()
    .max(bookingLimits.email),
  /** The booker's time zone, for their emails' times. */
  timeZone: z
    .string()
    .trim()
    .max(64)
    .refine(isTimeZone, "Choose a time zone from the list"),
  note: z.string().trim().max(bookingLimits.note).default(""),
  /**
   * One of the signed-in booker's packages of this type (part B2): the
   * session is taken from it, with no checkout.
   */
  creditId: z.string().min(1).max(100).optional(),
  /** A field people never see: a bot fills it in. */
  nickname: z.string().max(200).optional(),
  elapsedMs: z.number().int().min(0).max(86_400_000).optional(),
});
export type BookingCreateInput = z.input<typeof bookingCreateInputSchema>;

/**
 * Booking's answer. `booked`: free, confirmed and emailed now. `pay`:
 * Stripe's embedded checkout to mount, the slot held until
 * `reservedUntil`; the booking's page waits for Stripe's webhook.
 */
export const bookingCreatedSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("booked"), href: z.string() }),
  z.object({
    kind: z.literal("pay"),
    href: z.string(),
    clientSecret: z.string(),
    publishableKey: z.string(),
    checkoutUrl: z.url().optional(),
    reservedUntil: z.string(),
    total: z.number().int(),
    currency: z.string(),
  }),
]);
export type BookingCreated = z.infer<typeof bookingCreatedSchema>;

/** A booking as its page shows it, to whoever holds its link. */
export const publicBookingSchema = z.object({
  title: z.string(),
  minutes: z.number().int(),
  startsAt: z.string(),
  endsAt: z.string(),
  status: z.enum(bookingStatuses),
  /** Why it's cancelled, in words. */
  cancelReason: z.string().nullable(),
  name: z.string(),
  email: z.string(),
  timeZone: z.string(),
  hostTimeZone: z.string(),
  price: z.number().int(),
  currency: z.string(),
  /** The session's link, once it's confirmed. */
  meetingUrl: z.string().nullable(),
  /** Its calendar file, once it's confirmed. */
  calendar: z.string().nullable(),
  /** Until when it can be cancelled or moved here; null: not any more. */
  changeUntil: z.string().nullable(),
  /** A held booking's hold, while it's paid for. */
  reservedUntil: z.string().nullable(),
  /** A held booking whose checkout went through and waits for Stripe's
   * webhook to confirm the payment (its hold is no deadline any more). */
  confirming: z.boolean(),
  /** Its type's page, to book another. */
  typeHref: z.string().nullable(),
  /**
   * The package it was booked from (part B2): whether cancelling it gave
   * the session back (`back`), and whether cancelling it now would
   * (`returns`: the package is paid and hasn't run out).
   */
  credit: z
    .object({ title: z.string(), back: z.boolean(), returns: z.boolean() })
    .nullable(),
});
export type PublicBooking = z.infer<typeof publicBookingSchema>;

/** The slots a booking can move to: its type's, less its own. */
export const bookingMoveSlotsSchema = z.object({
  slots: z.array(z.string()),
  hostTimeZone: z.string(),
});
export type BookingMoveSlots = z.infer<typeof bookingMoveSlotsSchema>;

export const bookingMoveInputSchema = z.strictObject({
  startsAt: z.iso.datetime({ offset: true }),
});
export const bookingCancelInputSchema = z.strictObject({
  reason: z.string().trim().max(bookingLimits.reason).default(""),
});

/* Admin ------------------------------------------------------------------- */

export const bookingListWhen = ["upcoming", "past"] as const;
export const adminBookingListQuerySchema = z.object({
  when: z.enum(bookingListWhen).default("upcoming"),
});

export const adminBookingSchema = z.object({
  id: z.string(),
  title: z.string(),
  startsAt: z.string(),
  endsAt: z.string(),
  status: z.enum(bookingStatuses),
  cancelReason: z.string().nullable(),
  name: z.string(),
  email: z.string(),
  timeZone: z.string(),
  note: z.string(),
  price: z.number().int(),
  /** Its store order, when it was paid. */
  orderId: z.string().nullable(),
  orderNumber: z.number().int().nullable(),
  /**
   * The package credit that paid for it (part B2), its package's name, and
   * whether cancelling it gave the session back.
   */
  creditId: z.string().nullable(),
  packageTitle: z.string().nullable(),
  creditBack: z.boolean(),
  createdAt: z.string(),
});
export type AdminBooking = z.infer<typeof adminBookingSchema>;

export const adminBookingListSchema = z.object({
  bookings: z.array(adminBookingSchema),
  currency: z.string(),
  hostTimeZone: z.string(),
});
export type AdminBookingList = z.infer<typeof adminBookingListSchema>;

/* Slots ------------------------------------------------------------------- */

type Parts = {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
};
const partsFormats = new Map<string, Intl.DateTimeFormat>();
function partsIn(at: number, zone: string): Parts {
  let format = partsFormats.get(zone);
  if (!format) {
    format = new Intl.DateTimeFormat("en-GB", {
      timeZone: zone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
    partsFormats.set(zone, format);
  }
  const out: Record<string, number> = {};
  for (const part of format.formatToParts(new Date(at)))
    if (part.type !== "literal") out[part.type] = Number(part.value);
  return out as Parts;
}
/** The zone's offset from UTC at an instant, in ms. */
function offsetAt(at: number, zone: string) {
  const p = partsIn(at, zone);
  const wall = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return wall - Math.floor(at / 1000) * 1000;
}
/**
 * The instant a wall-clock time in a zone is (`day` "2027-03-28", minutes
 * from its midnight). A time the clocks skip reads as the hour after.
 */
export function zonedInstant(day: string, minutes: number, zone: string) {
  const [year, month, date] = day.split("-").map(Number) as [
    number,
    number,
    number,
  ];
  const wall = Date.UTC(year, month - 1, date) + minutes * 60_000;
  let at = wall - offsetAt(wall, zone);
  at = wall - offsetAt(at, zone);
  return at;
}
/** The day an instant falls on in a zone: "2027-03-28". */
export function zonedDay(at: string | Date | number, zone: string) {
  const p = partsIn(new Date(at).getTime(), zone);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${p.year}-${pad(p.month)}-${pad(p.day)}`;
}
/** The day after "2027-03-28". */
const nextDay = (day: string) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000)
    .toISOString()
    .slice(0, 10);
/** Its ISO weekday, Monday "1". */
const weekdayOf = (day: string) =>
  String(
    ((new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7) + 1,
  ) as BookingWeekday;

/** A live booking as slots see it: its time and the buffer it keeps. */
export type BookingBusy = {
  startsAt: string | Date;
  endsAt: string | Date;
  bufferMinutes: number;
};

/**
 * Whether a session at `start` to `end` (ms) is too close to a live
 * booking: they overlap, or the gap between them is less than the larger
 * of their buffers.
 */
export function bookingClashes(
  busy: readonly BookingBusy[],
  session: { start: number; end: number; bufferMinutes: number },
) {
  return busy.some((row) => {
    const start = new Date(row.startsAt).getTime();
    const end = new Date(row.endsAt).getTime();
    const gap = Math.max(row.bufferMinutes, session.bufferMinutes) * 60_000;
    return session.start < end + gap && start < session.end + gap;
  });
}

/**
 * Busy times as spans a session of `bufferMinutes` mustn't overlap (ms):
 * each widened on both sides by the larger of its buffer and the
 * session's, those that can't touch `from` to `to` left out, then sorted
 * and merged. Read once, then checked against any number of sessions with
 * `bookingSpansClash`, in the same terms as `bookingClashes`.
 */
export function bookingBusySpans(
  busy: readonly BookingBusy[],
  bufferMinutes: number,
  { from, to }: { from: number; to: number },
) {
  const spans: [number, number][] = [];
  for (const row of busy) {
    const gap = Math.max(row.bufferMinutes, bufferMinutes) * 60_000;
    const start = new Date(row.startsAt).getTime() - gap;
    const end = new Date(row.endsAt).getTime() + gap;
    if (end > from && start < to) spans.push([start, end]);
  }
  spans.sort((a, b) => a[0] - b[0]);
  const starts: number[] = [];
  const ends: number[] = [];
  for (const [start, end] of spans) {
    const last = ends.length - 1;
    if (last >= 0 && start <= (ends[last] as number))
      ends[last] = Math.max(ends[last] as number, end);
    else {
      starts.push(start);
      ends.push(end);
    }
  }
  return { starts, ends };
}

/** Whether a session at `start` to `end` (ms) overlaps one of the spans. */
export function bookingSpansClash(
  spans: { starts: readonly number[]; ends: readonly number[] },
  start: number,
  end: number,
) {
  // The first span that ends after the session starts: the spans are
  // apart and sorted, so their ends are too.
  let low = 0;
  let high = spans.ends.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if ((spans.ends[middle] as number) > start) high = middle;
    else low = middle + 1;
  }
  return low < spans.starts.length && (spans.starts[low] as number) < end;
}

/**
 * The open slots of a booking type, as instants (ISO), earliest first.
 * Each day in the host's zone from now (plus the notice) to the horizon,
 * each range of that weekday's hours, a start every 30 minutes (or every
 * session's length when it's shorter) that fits inside the range. A day
 * off is skipped, and a slot too close to a live booking (less than the
 * larger of the two buffers between them) isn't offered.
 */
export function bookingSlots(input: {
  type: {
    minutes: number;
    bufferMinutes: number;
    noticeMinutes: number;
    horizonDays: number;
  };
  timeZone: string;
  weekly: BookingWeekly;
  timeOff: readonly { startsOn: string; endsOn: string }[];
  busy: readonly BookingBusy[];
  now: Date;
}): string[] {
  const { type, timeZone, weekly, timeOff, now } = input;
  const length = type.minutes * 60_000;
  const step = Math.min(30, type.minutes) * 60_000;
  const earliest = now.getTime() + type.noticeMinutes * 60_000;
  const latest = now.getTime() + type.horizonDays * 86_400_000;
  // Read once: thousands of busy times from the host's calendar, checked
  // against every start, would otherwise be read again for each.
  const spans = bookingBusySpans(input.busy, type.bufferMinutes, {
    from: earliest,
    to: latest + length,
  });
  const off = (day: string) =>
    timeOff.some((row) => row.startsOn <= day && day <= row.endsOn);
  const out = new Set<number>();
  const lastDay = zonedDay(latest, timeZone);
  for (let day = zonedDay(now, timeZone); day <= lastDay; day = nextDay(day)) {
    if (off(day)) continue;
    for (const range of weekly[weekdayOf(day)] ?? []) {
      const from = zonedInstant(day, clockMinutes(range.start), timeZone);
      const to = zonedInstant(day, clockMinutes(range.end), timeZone);
      for (let start = from; start + length <= to; start += step) {
        if (start < earliest || start > latest) continue;
        if (!bookingSpansClash(spans, start, start + length)) out.add(start);
      }
    }
  }
  return [...out].sort((a, b) => a - b).map((at) => new Date(at).toISOString());
}

/* Words ------------------------------------------------------------------- */

const wordFormats = new Map<string, Intl.DateTimeFormat>();
function wordFormat(zone: string, options: Intl.DateTimeFormatOptions) {
  const key = `${zone}|${JSON.stringify(options)}`;
  let format = wordFormats.get(key);
  if (!format) {
    format = new Intl.DateTimeFormat("en-GB", { timeZone: zone, ...options });
    wordFormats.set(key, format);
  }
  return format;
}

/** "14:30" in a zone. */
export const bookingClock = (at: string | Date, zone: string) =>
  wordFormat(zone, {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date(at));

/** "Thursday 10 December" in a zone; with the year when asked. */
export const bookingDayWords = (
  at: string | Date,
  zone: string,
  year = false,
) =>
  // Built from its parts: some runtimes put a comma after the weekday.
  wordFormat(zone, {
    weekday: "long",
    day: "numeric",
    month: "long",
    ...(year ? { year: "numeric" } : {}),
  })
    .formatToParts(new Date(at))
    .filter((part) => part.type !== "literal")
    .map((part) => part.value)
    .join(" ");

/** "London", "New York": a zone as people say it. */
export const bookingZoneWords = (zone: string) =>
  zone === "UTC" ? "UTC" : (zone.split("/").pop() ?? zone).replace(/_/g, " ");

/**
 * When a session is, in a zone: "Thursday 10 December 2026, 14:30 to
 * 15:00 (London time)".
 */
export function bookingWhenWords(
  booking: { startsAt: string | Date; endsAt: string | Date },
  zone: string,
) {
  return `${bookingDayWords(booking.startsAt, zone, true)}, ${bookingClock(booking.startsAt, zone)} to ${bookingClock(booking.endsAt, zone)} (${bookingZoneWords(zone)} time)`;
}

/** "30 minutes", "1 hour", "1 hour 30 minutes". */
export function bookingLengthWords(minutes: number) {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  const h = hours ? `${hours} hour${hours === 1 ? "" : "s"}` : "";
  const m = rest ? `${rest} minute${rest === 1 ? "" : "s"}` : "";
  return [h, m].filter(Boolean).join(" ");
}

/**
 * How long before a session a reminder goes, in words: "1 week", "2
 * days", "1 day", "2 hours", "30 minutes", "1 hour 30 minutes".
 */
export function bookingReminderWords(minutes: number) {
  if (minutes > 0 && minutes % (7 * 24 * 60) === 0) {
    const weeks = minutes / (7 * 24 * 60);
    return `${weeks} week${weeks === 1 ? "" : "s"}`;
  }
  if (minutes > 0 && minutes % (24 * 60) === 0) {
    const days = minutes / (24 * 60);
    return `${days} day${days === 1 ? "" : "s"}`;
  }
  return bookingLengthWords(minutes);
}

/** Slots grouped by the day they fall on in a zone, for a picker. */
export function bookingSlotDays(slots: readonly string[], zone: string) {
  const days: { day: string; label: string; slots: string[] }[] = [];
  for (const slot of slots) {
    const day = zonedDay(slot, zone);
    const last = days[days.length - 1];
    if (last?.day === day) last.slots.push(slot);
    else days.push({ day, label: bookingDayWords(slot, zone), slots: [slot] });
  }
  return days;
}

/** A booking's title made into its address: "Intro call" → "intro-call". */
export function bookingSlug(title: string) {
  return (
    title
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60)
      .replace(/-+$/g, "") || "session"
  );
}

/* A type's page, designed in the editor (PRD 156, part D) ------------------ */

/**
 * The system page every type's page is drawn from, like the store's
 * product page. It has no address of its own: it shows at /book/<slug>
 * once it's published, and until then /book/<slug> is the app's own page.
 */
export const bookingPageSlugs = { type: "bookings/type" } as const;
/** Whether a page is the bookings' system page (or a design of it). */
export const isBookingPageSlug = (slug: string) =>
  slug === bookingPageSlugs.type ||
  slug.startsWith(`${bookingPageSlugs.type}/`);

/** The type an address shows: /book/<slug>, else null. */
export function bookingAddress(path: string): { slug: string } | null {
  const clean = path
    .replace(/[?#].*$/, "")
    .replace(/\/+$/, "")
    .toLowerCase();
  const match = /^\/book\/([a-z0-9]+(?:-[a-z0-9]+)*)$/.exec(clean);
  return match?.[1] ? { slug: match[1] } : null;
}

/**
 * How a type's sessions meet, from its meeting link's host: "Zoom",
 * "Google Meet", "Video call"; "" with no link. The link itself goes only
 * to bookers, by email.
 */
export function bookingMeetingWords(meetingUrl: string) {
  const host = URL.parse(meetingUrl)?.hostname.toLowerCase();
  if (!host) return "";
  const is = (domain: string) => host === domain || host.endsWith(`.${domain}`);
  if (is("zoom.us")) return "Zoom";
  if (host === "meet.google.com") return "Google Meet";
  if (is("teams.microsoft.com") || is("teams.live.com"))
    return "Microsoft Teams";
  if (is("whereby.com")) return "Whereby";
  return "Video call";
}

/**
 * The host as visitors see them: the account with the host's notify email
 * (Admin → Bookings → Hours), named as their member profile shows them,
 * with its photo and link only where that profile shows them to anyone.
 */
export const bookingHostSchema = z.object({
  name: z.string(),
  photo: z.string().nullable(),
  href: z.string().nullable(),
});
export type BookingHost = z.infer<typeof bookingHostSchema>;

/** On /book/<slug> drawn from the system page: the type it shows. */
export const siteBookingSchema = z.object({
  type: publicBookingTypeSchema,
  currency: z.string(),
  /** `bookingMeetingWords` of its meeting link. */
  meeting: z.string(),
  host: bookingHostSchema.nullable(),
  /** A hidden type, which only admins see, kept by no one. */
  preview: z.boolean().optional(),
});
export type SiteBooking = z.infer<typeof siteBookingSchema>;

/**
 * What the page editor previews the type's page with: every type, hidden
 * ones too, and the one shown (null: none, so the sample).
 */
export const bookingPagePreviewSchema = z.object({
  items: z.array(
    z.object({
      id: z.string(),
      slug: z.string(),
      title: z.string(),
      status: z.enum(bookingTypeStatuses),
    }),
  ),
  shown: siteBookingSchema.nullable(),
});
export type BookingPagePreview = z.infer<typeof bookingPagePreviewSchema>;

/** A type's page's title and description, as /book/<slug> has had them. */
export const bookingPageHead = (
  site: SiteBooking,
): { title: string; description: string; image?: string } => ({
  title: site.type.title,
  description: site.type.description || "Choose a time that suits you.",
});
