/*
 * The server events' queue (PRD 103, parts A and C2). Each ad platform's
 * events wait in `meta_events` under its name and go in the background, one
 * run at a time, with backoff: a platform being down never slows a page or
 * a checkout. A token the platform refuses pauses that platform alone,
 * keeping every event, until the token changes, an admin says try again or
 * the pause runs out. A bad event is split out of its batch so the rest go.
 * The visitor's details go once an event is sent or given up on.
 */
import {
  and,
  asc,
  type Database,
  eq,
  inArray,
  lte,
  schema,
  sql,
} from "@repo/db";
import type { Logger } from "../../lib/logger.js";
import { sha256 } from "./person.js";

const { metaEvents: events, metaSettings: settingsTable } = schema;

/**
 * What kind of no a platform gave:
 * - `auth`: the token is wrong, expired or lacks a permission, or the id
 *   it's used with isn't one it can reach. Everything waits.
 * - `transient`: busy, rate limited or down; later may work.
 * - `event`: a bad parameter, which in a batch points at one event.
 * - `permanent`: anything else it won't take as it is.
 */
export type SendErrorKind = "auth" | "transient" | "event" | "permanent";

/** A platform's no (Pinterest's, TikTok's or Google's), and its kind. */
export class PlatformError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: number | string | null,
    readonly kind: SendErrorKind,
  ) {
    super(message);
    this.name = "PlatformError";
  }
}

/**
 * The kind of a no by its HTTP status alone, as Pinterest and Google give
 * it: the key or an id it can't reach, busy or down, a bad parameter (the
 * statuses given), or anything else.
 */
export function statusErrorKind(
  status: number,
  eventStatuses: readonly number[],
): SendErrorKind {
  if (status === 401 || status === 403 || status === 404) return "auth";
  if (status === 0 || status === 429 || status >= 500) return "transient";
  if (eventStatuses.includes(status)) return "event";
  return "permanent";
}

/** A platform's request, given up on after a while: unreachable is transient. */
export async function platformFetch(
  label: string,
  request: typeof fetch,
  timeoutMs: number,
  url: string,
  init: RequestInit,
) {
  try {
    return await request(url, {
      ...init,
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    throw new PlatformError(
      error instanceof Error && error.name === "TimeoutError"
        ? `${label} didn't answer in time`
        : `Couldn't reach ${label}`,
      0,
      null,
      "transient",
    );
  }
}

/** The kind of a platform's no (Meta's errors carry one too). */
export function kindOf(error: unknown): SendErrorKind {
  const kind =
    error instanceof Error && "kind" in error
      ? (error as { kind?: unknown }).kind
      : null;
  return kind === "auth" ||
    kind === "transient" ||
    kind === "event" ||
    kind === "permanent"
    ? kind
    : "transient";
}

/** A token by a short hash: what a pause belongs to, never the token. */
export const tokenTagOf = (token: string | null | undefined) =>
  token ? sha256(token).slice(0, 16) : null;

export type EventSender = {
  /**
   * Sends a batch. Rejects with the platform's no for the whole batch, or
   * resolves with each event's refusal in order (null: taken); nothing
   * means all were taken.
   */
  send(
    payloads: Record<string, unknown>[],
    testCode: string | null,
  ): Promise<(string | null)[] | undefined>;
  /** Events in one request. */
  batchSize: number;
  /** The platform refuses an event older than this. */
  maxAgeMs: number;
};

// Minutes to wait after each failed try; the last try gives up.
const backoffMinutes = [1, 5, 30, 120, 360];
const maxAttempts = backoffMinutes.length + 1;
// How long a refused token stops sending, unless it changes first.
const pauseMs = 6 * 60 * 60 * 1000;

type Claimed = typeof events.$inferSelect;

// Sent or given up on: the visitor's details aren't kept (Meta's and
// Pinterest's `user_data`, TikTok's `user`).
const scrubbed = (payload: Record<string, unknown>) => {
  const { user_data: _, user: __, ...kept } = payload;
  return kept;
};
// The same, in the database, for many rows at once.
const scrubbedColumn = sql`${events.payload} - 'user_data' - 'user'`;

export type EventQueue = ReturnType<typeof createEventQueue>;

export function createEventQueue(
  db: Database,
  {
    platform,
    label,
    sender,
    token,
    logger,
    now = () => new Date(),
  }: {
    platform: string;
    /** The platform's name in words: "Meta", "Pinterest", "TikTok". */
    label: string;
    /** Null leaves the queue off: nothing is claimed or sent. */
    sender: EventSender | null;
    token: string | null;
    logger?: Pick<Logger, "warn">;
    now?: () => Date;
  },
) {
  const tokenTag = tokenTagOf(token);
  const days = sender ? Math.round(sender.maxAgeMs / 86_400_000) : 0;

  /** The platform refused this token: until when, and what it said. */
  async function paused() {
    const [row] = await db
      .select({
        until: settingsTable.pausedUntil,
        reason: settingsTable.pauseReason,
        token: settingsTable.pausedToken,
      })
      .from(settingsTable)
      .where(eq(settingsTable.id, platform));
    if (!row?.until || row.until <= now() || row.token !== tokenTag)
      return null;
    return { until: row.until, reason: row.reason ?? "" };
  }

  /**
   * The platform refused the token: nothing more goes until it changes,
   * an admin says try again, or the pause runs out. The events wait.
   */
  async function pause(error: Error, rows: Claimed[]) {
    const values = {
      pausedUntil: new Date(now().getTime() + pauseMs),
      pauseReason: error.message.slice(0, 300),
      pausedToken: tokenTag,
    };
    await db
      .insert(settingsTable)
      .values({ id: platform, ...values })
      .onConflictDoUpdate({ target: settingsTable.id, set: values });
    // Not an attempt: they go as soon as the pause is over.
    if (rows.length)
      await db
        .update(events)
        .set({
          lastError: `Waiting: ${error.message}`.slice(0, 300),
          nextAttemptAt: now(),
        })
        .where(
          inArray(
            events.id,
            rows.map((row) => row.id),
          ),
        );
    logger?.warn(
      { platform, errorName: error.name },
      `${label} refused the events token; sending is paused and events are kept`,
    );
  }

  /** Taken by the platform: sent, in one write. */
  async function sent(rows: Claimed[]) {
    if (!rows.length) return;
    await db
      .update(events)
      .set({
        status: "sent",
        attempts: sql`${events.attempts} + 1`,
        sentAt: now(),
        lastError: null,
        payload: scrubbedColumn,
      })
      .where(
        inArray(
          events.id,
          rows.map((row) => row.id),
        ),
      );
  }

  async function settle(row: Claimed, outcome: Error) {
    const attempts = row.attempts + 1;
    // A bad event fails at once; anything else tries again with backoff.
    const giveUp = kindOf(outcome) === "event" || attempts >= maxAttempts;
    await db
      .update(events)
      .set({
        status: giveUp ? "failed" : "queued",
        attempts,
        lastError: outcome.message.slice(0, 300),
        nextAttemptAt: new Date(
          now().getTime() +
            (backoffMinutes[attempts - 1] ?? backoffMinutes.at(-1) ?? 360) *
              60_000,
        ),
        ...(giveUp ? { payload: scrubbed(row.payload) } : {}),
      })
      .where(eq(events.id, row.id));
  }

  /** Sends a batch; "paused" when the platform refused the token, so stop. */
  async function send(
    rows: Claimed[],
    testCode: string | null,
  ): Promise<"done" | "paused"> {
    if (!sender || !rows.length) return "done";
    try {
      const refusals = await sender.send(
        rows.map((row) => row.payload),
        testCode,
      );
      await sent(rows.filter((_, index) => !refusals?.[index]));
      for (const [index, row] of rows.entries()) {
        const refused = refusals?.[index];
        if (refused)
          await settle(
            row,
            new PlatformError(refused.slice(0, 300), 200, null, "event"),
          );
      }
      return "done";
    } catch (error) {
      const failure =
        error instanceof Error
          ? error
          : new Error(`${label} refused the events`);
      const kind = kindOf(failure);
      if (kind === "auth") {
        await pause(failure, rows);
        return "paused";
      }
      // A bad parameter points at one event, which refuses the whole
      // request: halve the batch until it's alone, and the rest go.
      if (kind === "event" && rows.length > 1) {
        const half = Math.ceil(rows.length / 2);
        if ((await send(rows.slice(0, half), testCode)) === "paused")
          return "paused";
        return send(rows.slice(half), testCode);
      }
      for (const row of rows) await settle(row, failure);
      return "done";
    }
  }

  async function deliver() {
    if (!sender) return;
    if (await paused()) return;
    const at = now();
    // Claimed for two minutes, so another run (or replica) skips them.
    const claimed = await db
      .update(events)
      .set({ nextAttemptAt: new Date(at.getTime() + 2 * 60_000) })
      .where(
        inArray(
          events.id,
          db
            .select({ id: events.id })
            .from(events)
            .where(
              and(
                eq(events.platform, platform),
                eq(events.status, "queued"),
                lte(events.nextAttemptAt, at),
              ),
            )
            .orderBy(asc(events.createdAt))
            .limit(sender.batchSize)
            .for("update", { skipLocked: true }),
        ),
      )
      .returning();
    const stale: string[] = [];
    const byCode = new Map<string, Claimed[]>();
    for (const row of claimed) {
      // Every platform's event_time is in seconds.
      const time = Number((row.payload as { event_time?: unknown }).event_time);
      if (
        !Number.isFinite(time) ||
        at.getTime() - time * 1000 > sender.maxAgeMs
      ) {
        stale.push(row.id);
        continue;
      }
      const key = row.testCode ?? "";
      const group = byCode.get(key);
      if (group) group.push(row);
      else byCode.set(key, [row]);
    }
    if (stale.length)
      await db
        .update(events)
        .set({
          status: "failed",
          lastError: `Older than ${days} days, which ${label} refuses`,
          payload: scrubbedColumn,
        })
        .where(inArray(events.id, stale));
    for (const [code, rows] of byCode)
      if ((await send(rows, code || null)) === "paused") return;
  }

  let running: Promise<void> | null = null;
  let again = false;

  /** Sends what's due, one run at a time; a call during a run runs again. */
  function kick() {
    if (!sender) return Promise.resolve();
    if (running) {
      again = true;
      return running;
    }
    running = (async () => {
      do {
        again = false;
        await deliver().catch((error: unknown) => {
          logger?.warn(
            {
              platform,
              errorName: error instanceof Error ? error.name : "Error",
            },
            `Sending ${label} events failed; the next run retries`,
          );
        });
      } while (again);
    })().finally(() => {
      running = null;
    });
    return running;
  }

  return {
    platform,
    on: sender !== null,
    paused,
    deliver,
    kick,
    /** Sends again now, after the platform refused the token (an admin's call). */
    async resume() {
      await db
        .update(settingsTable)
        .set({ pausedUntil: null, pauseReason: null, pausedToken: null })
        .where(eq(settingsTable.id, platform));
      void kick();
    },
  };
}
