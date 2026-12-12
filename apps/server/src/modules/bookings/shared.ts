/*
 * Shared types, constants, SQL predicates, and low-level helpers for the
 * bookings service (PRD 153, parts A, B, B2; PRD 156, part D).
 */
import {
  type BookingCreditState,
  bookingLimits,
  defaultBookingWeekly,
  readBookingWeekly,
} from "@repo/contracts";
import {
  and,
  type Database,
  eq,
  gt,
  isNull,
  ne,
  or,
  schema,
  sql,
} from "@repo/db";
import { HTTPException } from "hono/http-exception";
import type { AnalyticsSink } from "../analytics/analytics.js";
import type { SendEmail } from "../auth/email.js";
import type {
  BillingHookContext,
  BillingTransaction,
} from "../billing/hooks.js";
import type { StoreCheckoutGateway } from "../billing/stripe.js";
import type { Profiles } from "../members/profiles.js";
import { refundPending } from "../store/timeline.js";
import {
  CalendarError,
  type CalendarParser,
  type CalendarReader,
} from "./calendar.js";

export const {
  bookingSettings: settingsTable,
  bookingCalendar: calendarTable,
  bookingTimeOff: timeOff,
  bookingTypes: types,
  bookingPackages: packagesTable,
  bookingCredits: credits,
  bookings,
  user: users,
  storeProducts: products,
  storeVariants: variants,
  storeOrders: orders,
  storeOrderItems: orderItems,
} = schema;

export type TypeRow = typeof types.$inferSelect;
export type PackageRow = typeof packagesTable.$inferSelect;
export type CreditRow = typeof credits.$inferSelect;
export type BookingRow = typeof bookings.$inferSelect;
export type OrderRow = typeof orders.$inferSelect;
export type Runner = Pick<Database, "select">;
export type Executor = Database | BillingTransaction;

export type BookingsLogger = {
  warn: (details: Record<string, unknown>, message: string) => void;
};

export type BookingsDeps = {
  /** The site's address, for links in emails. */
  origin: string;
  /** Signs bookings' links (BETTER_AUTH_SECRET). */
  secret: string;
  /** The site's name as saved, on Stripe's form and calendar files. */
  siteName?: () => Promise<string>;
  sendEmail?: SendEmail;
  emailReady?: boolean;
  /** The store's Stripe calls; unset (or null) while Stripe isn't set up. */
  gateway?: () => StoreCheckoutGateway | null | undefined;
  publishableKey?: string;
  /** True when using a hosted MoR provider (Paddle, Lemon Squeezy, Whop — PRD 180). */
  hostedCheckout?: boolean;
  logger?: BookingsLogger;
  now?: () => Date;
  /**
   * Reads the host's calendar address (calendar.ts, through the address
   * guard); tests pass a stub. Unset, no calendar can be added.
   */
  readCalendar?: CalendarReader;
  /**
   * Reads a calendar file's busy times: in a worker thread ended after 5
   * seconds (calendar.ts), unless a test passes its own.
   */
  parseCalendar?: CalendarParser;
  /**
   * Member profiles (PRD 101), for the host's name, photo and link on a
   * type's page (PRD 156, part D). Unset, the host is their account's name.
   */
  profiles?: Pick<Profiles, "cards">;
  /** Optional server analytics sink (PRD 162). */
  analytics?: AnalyticsSink;
};

/**
 * Bookings' side of the store's order writer: Stripe's webhook calls it
 * inside its transaction once a booking's order is paid (orders.ts, `pay`).
 */
export type BookingOrders = {
  issue(
    tx: BillingTransaction,
    order: OrderRow,
    context: BillingHookContext,
  ): Promise<void>;
};

/** Why a booking was cancelled, as stored. */
export type CancelReason = "booker" | "host" | "refunded" | "taken";
export const cancelWords: Record<CancelReason, string> = {
  booker: "You cancelled this booking.",
  host: "The host cancelled this booking.",
  refunded: "This booking was cancelled when its payment was refunded.",
  taken:
    "That time was taken while you were paying, so this booking didn't go through and your payment is coming back.",
};
export type MailKind = "confirmed" | "moved" | "cancelled";
/**
 * Why a booking's line was taken back and refunded, on its order's
 * timeline. A read-only account reads that timeline, so the booker's name
 * and reason stay off it: the reason is on the booking.
 */
export const refundWhy: Record<Exclude<CancelReason, "refunded">, string> = {
  booker: "the booking was cancelled from its page",
  host: "the booking was cancelled by the host",
  taken: "the time was taken before the payment went through",
};
export const sentence = (words: string) =>
  `${words.charAt(0).toUpperCase()}${words.slice(1)}`;
/**
 * A cancelled paid booking's refund: `asking` until its first ask has an
 * outcome (its cancellation's emails wait for that), `retrying` while
 * Stripe never answered, then `refunded`, or `manual` for the host.
 */
export type RefundState = "asking" | "retrying" | "refunded" | "manual";
export const refundInFlight = (state: string | null) =>
  state === "asking" || state === "retrying";
/**
 * Stripe never answered (a dropped connection or a timeout, after the
 * SDK's own retries), or turned the ask away as one too many (a 429, which
 * Stripe doesn't save against the key): the only failures worth asking
 * again with the same key, which recovers a refund whose answer was lost
 * without paying twice. Any other answer is replayed to the key for a day.
 */
export const askAgain = (error: unknown) => {
  const type = (error as { type?: unknown } | null)?.type;
  if (type === "StripeConnectionError" || type === "StripeRateLimitError") {
    return true;
  }
  if (error instanceof HTTPException) {
    return (
      error.status === 429 ||
      error.status === 502 ||
      error.status === 503 ||
      error.status === 504
    );
  }
  return error instanceof TypeError;
};

export const fail = (
  status: 400 | 403 | 404 | 409 | 410 | 503,
  message: string,
) => new HTTPException(status, { message });
export const settingsId = "default";
export const defaultZone = "Europe/London";
export const holdFor = bookingLimits.holdMinutes * 60_000;
export const sessionFor = 31 * 60_000;
export const hour = 60 * 60_000;
/** A refund Stripe didn't answer is asked for again this often, for a day
 * (the life of Stripe's idempotency key). */
export const refundRetry = 10 * 60_000;
export const refundRetryFor = 23 * hour;
/** Longer than an ask of Stripe can take (a 10-second timeout, three
 * tries): one asked more recently may still be out, on another server. */
export const refundAskTakes = 2 * 60_000;
export const goneMessage = "That booking type isn't open for bookings";
export const takenMessage =
  "That time has just gone. Choose another from the times shown.";
export const notBooking = "This link isn't a booking";
export const accountHref = "/account?tab=orders";

/** A form a bot filled in: its hidden field, or sent faster than a person. */
export const looksAutomated = (input: {
  nickname?: string;
  elapsedMs?: number;
}) => !!input.nickname || (input.elapsedMs ?? 10_000) < 1_500;

/**
 * A held booking whose order no longer keeps it: closed unpaid, or still
 * open past its 15 minutes. A paid (or settling) order's never is.
 */
export const orderLapsed = sql`exists (select 1 from ${orders} where ${orders.id} = ${bookings.orderId} and (${orders.status} in ('expired', 'failed', 'cancelled') or (${orders.status} = 'pending' and (${orders.reservedUntil} is null or ${orders.reservedUntil} <= now()))))`;
/** A booking that takes its slot: confirmed, or held by an open checkout. */
export const live = sql`(${bookings.status} = 'confirmed' or (${bookings.status} = 'held' and not ${orderLapsed}))`;

/** Postgres's unique-violation code on the live-start index. */
export function isTakenStart(error: unknown) {
  const found = error as {
    code?: string;
    constraint?: string;
    cause?: { code?: string; constraint?: string };
  };
  const pg = found?.cause ?? found;
  return pg?.code === "23505" && pg.constraint === "bookings_live_start_idx";
}

/** Why a read failed, for the log: never the address. */
export const readFailure = (error: unknown) =>
  error instanceof CalendarError
    ? error.detail
    : error instanceof Error
      ? error.name
      : "Error";

export const publicType = (row: TypeRow) => ({
  slug: row.slug,
  title: row.title,
  description: row.description,
  minutes: row.minutes,
  price: row.price,
});

/** Sessions a credit has left to book: bought and added, less used and
 * cancelled by a refund. */
export const leftOf = (
  row: Pick<CreditRow, "sessions" | "added" | "used" | "voided">,
) => Math.max(0, row.sessions + row.added - row.used - row.voided);
export const leftSql = sql<number>`(${credits.sessions} + ${credits.added} - ${credits.used} - ${credits.voided})`;
export const atSqlOf = (at: Date) => sql`${at.toISOString()}::timestamptz`;
/** A credit a session can be booked from now: paid, some left, not run
 * out. */
export const spendable = (at: Date) =>
  and(
    eq(credits.status, "active"),
    sql`${leftSql} > 0`,
    or(isNull(credits.expiresAt), gt(credits.expiresAt, at)),
  );

export const icsPath = (token: string) =>
  `/api/bookings/${encodeURIComponent(token)}/ics`;

export const firstName = (name: string) => name.split(" ")[0] || "there";

export type BookingSettingsValue = {
  timeZone: string;
  weekly: ReturnType<typeof readBookingWeekly>;
  notifyEmail: string;
};

export function createBookingsRuntime(db: Database, deps: BookingsDeps) {
  const origin = deps.origin.replace(/\/+$/, "");
  const now = deps.now ?? (() => new Date());
  const { secret, logger } = deps;
  const gateway = () => deps.gateway?.() ?? null;
  const checkoutOn = () =>
    !!gateway() && (!!deps.publishableKey || !!deps.hostedCheckout);
  const siteName = async () => (await deps.siteName?.()) || "Bookings";
  const orderUrl = (orderId: string) =>
    `${origin}/admin/store/orders/${encodeURIComponent(orderId)}`;

  async function readSettings(
    runner: Runner = db,
  ): Promise<BookingSettingsValue> {
    const [row] = await runner
      .select()
      .from(settingsTable)
      .where(eq(settingsTable.id, settingsId));
    return {
      timeZone: row?.timeZone ?? defaultZone,
      weekly: row ? readBookingWeekly(row.weekly) : defaultBookingWeekly,
      notifyEmail: row?.notifyEmail ?? "",
    };
  }

  /**
   * The settings row, locked for the transaction: every booking, move and
   * payment takes it first, so their checks of what's free never overlap.
   */
  async function lockSettings(tx: Executor): Promise<BookingSettingsValue> {
    await tx
      .insert(settingsTable)
      .values({ id: settingsId, weekly: defaultBookingWeekly })
      .onConflictDoNothing();
    const [row] = await tx
      .select()
      .from(settingsTable)
      .where(eq(settingsTable.id, settingsId))
      .for("update");
    return {
      timeZone: row?.timeZone ?? defaultZone,
      weekly: row ? readBookingWeekly(row.weekly) : defaultBookingWeekly,
      notifyEmail: row?.notifyEmail ?? "",
    };
  }

  /** Held bookings whose checkout lapsed or closed: their slots go back. */
  async function expireLapsed(tx: Executor, except?: string) {
    const at = now();
    return tx
      .update(bookings)
      .set({ status: "expired", updatedAt: at })
      .where(
        and(
          eq(bookings.status, "held"),
          orderLapsed,
          except ? ne(bookings.id, except) : undefined,
        ),
      )
      .returning({ id: bookings.id });
  }

  async function typeOf(runner: Runner, row: BookingRow) {
    if (!row.typeId) return null;
    const [found] = await runner
      .select()
      .from(types)
      .where(eq(types.id, row.typeId));
    return found ?? null;
  }

  async function creditOf(runner: Runner, id: string) {
    const [row] = await runner.select().from(credits).where(eq(credits.id, id));
    return row ?? null;
  }

  /** Until when the booker can cancel or move it here; null: not now. */
  function changeUntil(row: BookingRow, type: TypeRow | null) {
    if (row.status !== "confirmed") return null;
    const cutoff = (type?.cutoffHours ?? 24) * hour;
    const until = new Date(row.startsAt.getTime() - cutoff);
    return until > now() ? until : null;
  }

  /** What's left to refund of an order: what was paid, tax Stripe added
   * included, less refunds made or asked for. */
  async function owedOn(order: OrderRow) {
    const pending = await refundPending(db, order);
    return { pending, owed: order.total - order.amountRefunded - pending };
  }

  function creditState(row: CreditRow, at = now()): BookingCreditState {
    if (row.status === "refunded") return "refunded";
    if (row.status !== "active") return "paying";
    if (row.expiresAt && row.expiresAt <= at) return "expired";
    if (leftOf(row) === 0) return "used";
    return "active";
  }

  return {
    db,
    deps,
    origin,
    now,
    secret,
    logger,
    gateway,
    checkoutOn,
    siteName,
    orderUrl,
    readSettings,
    lockSettings,
    expireLapsed,
    typeOf,
    creditOf,
    changeUntil,
    owedOn,
    creditState,
  };
}

export type BookingsRuntime = ReturnType<typeof createBookingsRuntime>;
