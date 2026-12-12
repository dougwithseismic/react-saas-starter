/*
 * The app's events and the buyer's hooks (PRD 105). Each event is written
 * to the app_events outbox (in the same transaction as the change where
 * the module has one, straight after it commits otherwise), with a run for
 * every hook registered for it and, in the same transaction, whatever the
 * outbox's other consumers queue for it (outbound webhooks' deliveries,
 * part B2). A worker claims due runs with FOR UPDATE SKIP LOCKED and a
 * lease, runs each hook with a deadline, records every attempt and retries
 * on the webhooks' schedule. Guards run inline and can say no; a guard that
 * throws or takes too long refuses. Nothing here ever throws into the work
 * that raised the event.
 */
import { createHash, randomUUID } from "node:crypto";
import {
  type AppBlockSummary,
  type AppEventName,
  type AppEventPayload,
  analyticsEventDefinition,
  appBlockFields,
  appBlockName,
  appBlockOf,
  appBlockPagesListed,
  appBlocks,
  appEventNames,
  appEvents as catalogue,
  customEventProperties,
  type DevelopersOverview,
  type EmailKind,
  type Entitlements,
  entitlementsFor,
  eventProperties,
  type GuardName,
  type GuardRun,
  guardInfo,
  guardNames,
  type HookAttempt,
  type HookRun,
  type HookRunDetail,
  type HookRunQuery,
  type HookRunStatus,
  hookLimits,
  isWebhookEvent,
  type OutboxEvent,
  type OutboxEventDetail,
  type OutboxQuery,
  pagePath,
  parseAppEventPayload,
  signUpRefusedCode,
} from "@repo/contracts";
import {
  and,
  asc,
  count,
  type Database,
  desc,
  eq,
  gte,
  inArray,
  isNull,
  lte,
  ne,
  notLike,
  or,
  schema,
  sql,
} from "@repo/db";
import { APIError } from "better-auth/api";
import { HTTPException } from "hono/http-exception";
import pino from "pino";
import { CLIENT_IP_HEADER } from "../../lib/client-ip.js";
import { maskEmailsIn } from "../../lib/demo-privacy.js";
import type { Logger } from "../../lib/logger.js";
import type { EventStore } from "../analytics/store.js";
import type {
  BillingHookContext,
  BillingHooks,
  BillingTransaction,
  InvoicePaid,
} from "../billing/hooks.js";
import { type CreditsClient, createCredits } from "../credits/service.js";
import type { LicenseEventName } from "../licenses/service.js";
import {
  createNotifications,
  type Notifications,
} from "../notifications/service.js";
import {
  type App,
  emptyApp,
  type Guard,
  type GuardInput,
  type GuardResult,
  type HookContext,
  type HookEmailData,
  type RegisteredHook,
} from "./define.js";
import { createDeliveryLog } from "./delivery-log.js";
import { createAppJobs } from "./jobs.js";
import {
  type ApprovedAffiliate,
  type CancelledOrder,
  type CourseMoment,
  coursePayload,
  type FinishedExperiment,
  type FulfilledOrder,
  firstPaymentKey,
  type PaidOrder,
  payloads,
  type ReceivedEnquiry,
  type RefundedOrder,
  type SignedUpUser,
  type SiteStatusChanged,
  type SubmittedForm,
} from "./payloads.js";
import { attemptTask, type Outcome } from "./run.js";

const {
  appEvents: events,
  hookRuns: runs,
  hookAttempts: attempts,
  guardRuns,
} = schema;
type RunRow = typeof runs.$inferSelect;
type EventRow = typeof events.$inferSelect;
type Runner = Database | BillingTransaction;
type Person = { id: string; email: string; name: string };

/** One of a consumer's targets a replay would reach. */
export type ReplayTarget = { id: string; label: string; host: string | null };

/** An event as it's raised, as the outbox's consumers are handed it. */
export type RaisedEvent = {
  id: string;
  name: AppEventName;
  key: string | null;
  payload: unknown;
  occurredAt: Date;
  test: boolean;
};

/**
 * Something else that reads the outbox (PRD 105, part B2): outbound
 * webhooks. It queues its own work for each event in the event's own
 * transaction, so the event, its hooks' runs and its deliveries are saved
 * together or not at all, and sends it with its own worker.
 */
export type OutboxConsumer = {
  /** Queues its work for an event as it's raised; how much it queued. */
  enqueue(runner: Runner, event: RaisedEvent): Promise<number>;
  /**
   * The same for many events of one name raised together (a plan's keys
   * stopping), in a few statements. Without it, each is enqueued alone.
   */
  enqueueMany?(runner: Runner, events: RaisedEvent[]): Promise<number>;
  /**
   * Who a replay sends the event to again: only targets that got it the
   * first time and still hear it (an integration that's on, subscribed and
   * done with its first delivery), so a replay never sends anyone an event
   * for the first time. `label` names one for the confirmation and `host`
   * for the audit log; neither carries a whole address.
   */
  targets(runner: Runner, event: RaisedEvent): Promise<ReplayTarget[]>;
  /** Its earlier replays of an event, per target. */
  replays(
    runner: Runner,
    eventId: string,
  ): Promise<{ target: string; pending: boolean; total: number }[]>;
  /** Queues a replay of the event for each target; how many it queued. */
  replay(
    runner: Runner,
    event: RaisedEvent,
    targets: string[],
  ): Promise<number>;
  /** Sends what's due, in the background. */
  kick(): void;
};

const raisedFrom = (row: EventRow): RaisedEvent => ({
  id: row.id,
  name: row.name as AppEventName,
  key: row.key,
  payload: row.payload,
  occurredAt: row.occurredAt,
  test: row.test,
});

/** Runs going at once per process, each on its own. */
const batch = 10;
const pruneJob = "hooks.prune";
const day = 24 * 60 * 60_000;
const prefixed = (prefix: string) =>
  `${prefix}_${randomUUID().replaceAll("-", "")}`;
const iso = (value: Date | null) => value?.toISOString() ?? null;
const notFound = () =>
  new HTTPException(404, { message: "That hook run doesn't exist" });

export type AppEventsOptions = {
  /** The buyer's hooks and guards, from apps/server/src/app/index.ts. */
  app?: App;
  logger?: Logger;
  now?: () => Date;
  /**
   * Account email, for hooks' `email.send`, given the hook's signal and a key that's
   * the same on every attempt, so a retry doesn't send it twice.
   */
  email?: (
    template: EmailKind,
    to: string,
    data: HookEmailData,
    options?: { signal?: AbortSignal; idempotencyKey?: string },
  ) => Promise<void>;
  /**
   * Changes a stored payload as each run starts: form files' links are
   * signed here, as webhooks sign them when each is sent, so the stored
   * payload (which Admin → Developers shows) never holds a working link.
   */
  beforeRun?: (name: AppEventName, payload: unknown) => unknown;
  /** First-party analytics, for hooks' `track`. */
  events?: Pick<EventStore, "enqueue">;
  /** Billing's entitlements, for hooks' `entitlements`. */
  entitlements?: (organizationId: string) => Promise<Entitlements>;
  /** Unified notification center, for hooks' and jobs' `ctx.notify`. */
  notify?: Notifications["notify"];
  /** Credit wallet operations, for hooks' and jobs' `ctx.credits` (PRD 169). */
  credits?: CreditsClient;
  /** The visitor's country, from the header named in Site settings. */
  country?: (headers: Headers) => Promise<string | null>;
  /**
   * False to write events and their runs but run nothing: a command (the
   * site patch) leaves them to the server's worker.
   */
  worker?: boolean;
};

/**
 * The blocks from code with the pages holding each, then any block pages
 * hold that's no longer in code (PRD 105, part C2).
 */
function blockSummaries(
  rows: { id: string; title: string; slug: string; block: string }[],
): AppBlockSummary[] {
  const byBlock = new Map<string, AppBlockSummary["pages"]>();
  for (const row of rows) {
    const pages = byBlock.get(row.block) ?? [];
    byBlock.set(row.block, pages);
    pages.push({ id: row.id, title: row.title, path: pagePath(row.slug) });
  }
  const pagesOf = (name: string) => {
    const pages = byBlock.get(name) ?? [];
    return {
      pages: pages.slice(0, appBlockPagesListed),
      pageCount: pages.length,
    };
  };
  const gone = [...byBlock.keys()].filter((name) => !appBlockOf(name)).sort();
  return [
    ...appBlocks
      .map((block) => ({
        name: block.name,
        title: block.title,
        description: block.description,
        props: appBlockFields(block).map(({ key, label, kind }) => ({
          key,
          label,
          kind,
        })),
        inCode: true,
        ...pagesOf(block.name),
      }))
      .sort((a, b) => a.name.localeCompare(b.name)),
    ...gone.map((name) => ({
      name,
      title: name,
      description: "",
      props: [],
      inCode: false,
      ...pagesOf(name),
    })),
  ];
}

export function createAppEvents(db: Database, options: AppEventsOptions = {}) {
  const app = options.app ?? emptyApp;
  const logger = options.logger ?? pino({ enabled: false });
  const now = options.now ?? (() => new Date());
  // A claim outlasts the slowest hook's deadline by a minute, on the
  // database's clock, so no other worker takes a run that's still going.
  const leaseSeconds =
    Math.ceil(
      Math.max(
        hookLimits.defaultTimeoutMs,
        ...app.hooks.map((hook) => hook.timeoutMs),
      ) / 1000,
    ) + 60;
  const lease = sql.raw(`now() + interval '${leaseSeconds} seconds'`);
  const claimable = sql`(${runs.leaseUntil} is null or ${runs.leaseUntil} < now())`;
  const sendEmail =
    options.email ??
    (async () => {
      throw new Error(
        "Email isn't set up: add an email provider and EMAIL_FROM",
      );
    });
  const entitlements =
    options.entitlements ?? (async () => entitlementsFor("free"));
  const sendNotification: Notifications["notify"] =
    options.notify ?? createNotifications(db, { logger }).notify;
  const credits: CreditsClient =
    options.credits ??
    createCredits(db, { logger, notify: sendNotification }).client;

  function failed(what: string, error: unknown) {
    logger.warn(
      { what, errorName: error instanceof Error ? error.name : "Error" },
      "Hooks: something failed; the next run retries",
    );
  }

  /* Raising ------------------------------------------------------------ */

  // The outbox's other readers: outbound webhooks (createApp adds them).
  const consumers = new Set<OutboxConsumer>();

  /**
   * Writes the event, a run for each hook registered for it, and what each
   * other consumer queues for it (a test is for hooks only). `queued` is
   * all of it, so the caller knows whether to nudge anyone.
   */
  async function insert<N extends AppEventName>(
    runner: Runner,
    name: N,
    payload: AppEventPayload<N>,
    {
      key,
      test = false,
      claimToken = null,
    }: { key?: string; test?: boolean; claimToken?: string | null } = {},
  ) {
    if (!parseAppEventPayload(name, payload).success)
      logger.warn({ event: name }, "Hooks: a payload doesn't match its schema");
    const at = now();
    const id = prefixed("aev");
    // An event with a key happens once: a second one is dropped here.
    const [event] = await runner
      .insert(events)
      .values({ id, name, key: key ?? null, payload, test, occurredAt: at })
      .onConflictDoNothing({ target: events.key })
      .returning({ id: events.id });
    if (!event) return { eventId: null, runs: 0, rows: [], queued: 0 };
    const hooks = app.forEvent(name);
    const rows = hooks.length
      ? await runner
          .insert(runs)
          .values(
            hooks.map((hook) => ({
              id: prefixed("hkr"),
              eventId: id,
              eventName: name,
              hook: hook.name,
              test,
              nextAttemptAt: at,
              createdAt: at,
              // Claimed as it's written, for a caller that runs it itself.
              ...(claimToken ? { claimToken, leaseUntil: lease } : {}),
            })),
          )
          .returning()
      : [];
    let delivered = 0;
    if (!test) {
      const raised: RaisedEvent = {
        id,
        name,
        key: key ?? null,
        payload,
        occurredAt: at,
        test,
      };
      for (const consumer of consumers)
        delivered += await consumer.enqueue(runner, raised);
    }
    return {
      eventId: id,
      runs: rows.length,
      rows,
      queued: rows.length + delivered,
    };
  }

  /** Events (and hooks' runs) written in one statement, at most. */
  const batchRows = 500;

  /**
   * `insert` for many events of one name at once (a plan's keys stopping,
   * say): the events, their hooks' runs and each consumer's work in a few
   * statements, in chunks, rather than a round of them per event. An
   * event whose key has been used is dropped, as it is one at a time.
   */
  async function insertMany<N extends AppEventName>(
    runner: Runner,
    name: N,
    items: { payload: AppEventPayload<N>; key?: string }[],
  ) {
    const hooks = app.forEvent(name);
    let queued = 0;
    for (let start = 0; start < items.length; start += batchRows) {
      const at = now();
      const values = items.slice(start, start + batchRows).map((item) => {
        if (!parseAppEventPayload(name, item.payload).success)
          logger.warn(
            { event: name },
            "Hooks: a payload doesn't match its schema",
          );
        return {
          id: prefixed("aev"),
          name,
          key: item.key ?? null,
          payload: item.payload,
          test: false,
          occurredAt: at,
        };
      });
      const saved = new Set(
        (
          await runner
            .insert(events)
            .values(values)
            .onConflictDoNothing({ target: events.key })
            .returning({ id: events.id })
        ).map((row) => row.id),
      );
      const raised: RaisedEvent[] = values
        .filter((value) => saved.has(value.id))
        .map((value) => ({
          id: value.id,
          name,
          key: value.key,
          payload: value.payload,
          occurredAt: at,
          test: false,
        }));
      if (!raised.length) continue;
      const runRows = raised.flatMap((event) =>
        hooks.map((hook) => ({
          id: prefixed("hkr"),
          eventId: event.id,
          eventName: name,
          hook: hook.name,
          test: false,
          nextAttemptAt: at,
          createdAt: at,
        })),
      );
      for (let from = 0; from < runRows.length; from += batchRows) {
        const chunk = runRows.slice(from, from + batchRows);
        await runner.insert(runs).values(chunk);
        queued += chunk.length;
      }
      for (const consumer of consumers) {
        if (consumer.enqueueMany)
          queued += await consumer.enqueueMany(runner, raised);
        else
          for (const event of raised)
            queued += await consumer.enqueue(runner, event);
      }
    }
    return { queued };
  }

  /** Nudges the worker, and every consumer's, once an event is saved. */
  function nudge() {
    if (stopped) return;
    kick();
    for (const consumer of consumers) consumer.kick();
  }

  /** Raises an event after its change has committed. Never throws. */
  async function raise<N extends AppEventName>(
    name: N,
    payload: AppEventPayload<N>,
    key?: string,
  ) {
    try {
      // One transaction, so an event is never saved without its runs and
      // deliveries.
      const { eventId, queued } = await db.transaction((tx) =>
        insert(tx, name, payload, { key }),
      );
      if (queued) nudge();
      return eventId;
    } catch (error) {
      failed(name, error);
      return null;
    }
  }

  /**
   * Raises events inside the caller's transaction, in a savepoint so it
   * can never fail it: they're saved only if the change is. The worker is
   * nudged after the commit when the caller says when that is, a moment
   * later otherwise (and the server's 30-second nudge catches the rest).
   */
  async function within(
    tx: Runner,
    what: string,
    work: (savepoint: Runner) => Promise<number>,
    context?: BillingHookContext,
  ) {
    try {
      const queued = await tx.transaction(work);
      if (!queued) return;
      if (context) context.afterCommit(nudge);
      else setTimeout(nudge, 1_000).unref();
    } catch (error) {
      failed(what, error);
    }
  }

  /**
   * Whether webhooks marked an earlier invoice as this organisation's first
   * payment: an older server (before part B2, webhooks kept their own
   * events) writes that marker, and this code writes it too, beside its
   * own, for an older server mid-deploy. This invoice's own marker doesn't
   * count.
   */
  async function paidBefore(runner: Runner, paid: InvoicePaid) {
    const [marker] = await runner
      .select({ key: schema.webhookEvents.key })
      .from(schema.webhookEvents)
      .where(
        and(
          eq(schema.webhookEvents.key, firstPaymentKey(paid.organizationId)),
          sql`${schema.webhookEvents.payload} -> 'data' -> 'invoice' ->> 'id' is distinct from ${paid.invoiceId}`,
        ),
      );
    return Boolean(marker);
  }

  async function organizationName(runner: Runner, id: string) {
    const [row] = await runner
      .select({ name: schema.organization.name })
      .from(schema.organization)
      .where(eq(schema.organization.id, id));
    return row?.name ?? null;
  }

  /* The worker --------------------------------------------------------- */

  // Up to `batch` runs go at once per process, each on its own, so a slow
  // hook holds one place rather than the rest. One claim at a time; a nudge
  // while claiming claims again, and each run that ends makes room.
  let claiming: Promise<void> | null = null;
  let again = false;
  // A command that only raises events (`worker: false`) never runs any.
  let stopped = options.worker === false;
  const active = new Set<Promise<void>>();
  const retries = new Set<Promise<void>>();
  function kick() {
    if (stopped) return;
    if (claiming) {
      again = true;
      return;
    }
    claiming = (async () => {
      do {
        again = false;
        const room = batch - active.size;
        if (room <= 0) break;
        try {
          const { token, rows } = await claim(
            lte(runs.nextAttemptAt, now()),
            room,
          );
          for (const row of rows) {
            const run: Promise<void> = attempt(row, token, false)
              .then(
                () => {},
                (error) => failed("attempt", error),
              )
              .finally(() => {
                active.delete(run);
                kick();
              });
            active.add(run);
          }
          // Every place filled: more may be waiting.
          if (rows.length === room) again = true;
        } catch (error) {
          failed("work", error);
        }
      } while (again && !stopped);
    })().finally(() => {
      claiming = null;
      if (again) kick();
    });
  }

  /** Claims the runs due by `at`, skipping rows another worker holds. */
  async function claim(
    where: ReturnType<typeof and>,
    limit = batch,
  ): Promise<{ token: string; rows: RunRow[] }> {
    const token = randomUUID();
    const due = db
      .select({ id: runs.id })
      .from(runs)
      .where(and(eq(runs.status, "pending"), claimable, where))
      .orderBy(asc(runs.nextAttemptAt))
      .limit(limit)
      .for("update", { skipLocked: true });
    const rows = await db
      .update(runs)
      .set({ claimToken: token, leaseUntil: lease })
      .where(inArray(runs.id, due))
      .returning();
    return { token, rows };
  }

  function contextFor(
    hook: RegisteredHook,
    event: typeof events.$inferSelect,
    run: RunRow,
    attempt: number,
    signal: AbortSignal,
  ): HookContext {
    return {
      db,
      logger: logger.child({
        hook: hook.name,
        event: event.name,
        eventId: event.id,
        attempt,
        ...(run.replay ? { replay: run.id } : {}),
      }),
      email: {
        send: (template, to, data = {}) =>
          sendEmail(template, to, data, {
            signal,
            // A replay is meant to send again, so its key is its own.
            idempotencyKey: createHash("sha256")
              .update(
                `${event.id}\n${hook.name}\n${template}\n${to}${run.replay ? `\n${run.id}` : ""}`,
              )
              .digest("hex"),
          }),
      },
      track,
      notify: sendNotification,
      credits,
      entitlements,
      event: {
        id: event.id,
        name: event.name as AppEventName,
        occurredAt: event.occurredAt,
        attempt,
        test: event.test,
        replay: run.replay,
      },
      signal,
    };
  }

  /**
   * Runs one claimed run's hook and records the attempt. A scheduled
   * attempt counts towards the retry budget and moves the schedule on;
   * Retry now only records what happened (and a success ends the run).
   */
  async function attempt(row: RunRow, token: string, manual: boolean) {
    const held = and(eq(runs.id, row.id), eq(runs.claimToken, token));
    const release = { claimToken: null, leaseUntil: null };
    const [event] = await db
      .select()
      .from(events)
      .where(eq(events.id, row.eventId));
    if (!event) return null;
    const [{ tried = 0 } = {}] = await db
      .select({ tried: count() })
      .from(attempts)
      .where(eq(attempts.runId, row.id));
    const hook = app.find(row.eventName, row.hook);
    const result: Outcome = hook
      ? await attemptTask(
          (signal) =>
            hook.run(
              (options.beforeRun?.(event.name as AppEventName, event.payload) ??
                event.payload) as AppEventPayload<AppEventName>,
              contextFor(hook, event, row, tried + 1, signal),
            ),
          hook.timeoutMs,
        )
      : {
          outcome: "failed",
          durationMs: 0,
          error:
            "This server doesn't have this hook in apps/server/src/app/index.ts; it's tried again on the usual schedule",
          stack: null,
        };
    const done = now();
    // Written back only while the claim is still ours, so no one else has
    // added an attempt since `tried` was counted.
    const saved = await db.transaction(async (tx) => {
      const [current] = await tx
        .select({ attempts: runs.attempts, status: runs.status })
        .from(runs)
        .where(held)
        .for("update");
      if (!current) return null;
      await tx.insert(attempts).values({
        id: prefixed("hka"),
        runId: row.id,
        attempt: tried + 1,
        manual,
        outcome: result.outcome,
        durationMs: result.durationMs,
        error: result.error,
        stack: result.stack,
        createdAt: done,
      });
      const scheduled = manual ? current.attempts : current.attempts + 1;
      if (result.outcome === "succeeded") {
        await tx
          .update(runs)
          .set({
            status: "succeeded",
            attempts: scheduled,
            nextAttemptAt: null,
            lastError: null,
            finishedAt: done,
            ...release,
          })
          .where(held);
        return { scheduled, gaveUp: false };
      }
      if (manual) {
        await tx
          .update(runs)
          .set({ lastError: result.error, ...release })
          .where(held);
        return { scheduled, gaveUp: false };
      }
      // A test is tried once. A hook this server doesn't have waits like
      // any failure: in a rolling deploy, a newer server may have it.
      const gaveUp = row.test || scheduled >= hookLimits.attempts;
      const wait =
        hookLimits.retryDelaysMs[scheduled - 1] ??
        hookLimits.retryDelaysMs.at(-1) ??
        0;
      await tx
        .update(runs)
        .set({
          status: gaveUp ? "failed" : "pending",
          attempts: scheduled,
          nextAttemptAt: gaveUp ? null : new Date(done.getTime() + wait),
          lastError: result.error,
          finishedAt: gaveUp ? done : null,
          ...release,
        })
        .where(held);
      return { scheduled, gaveUp };
    });
    const tags = { hook: row.hook, event: row.eventName, runId: row.id };
    if (!saved)
      logger.warn(
        tags,
        "A hook outlived its claim; its result wasn't recorded",
      );
    else if (result.outcome !== "succeeded")
      logger.warn(
        { ...tags, attempt: saved.scheduled, outcome: result.outcome },
        saved.gaveUp
          ? "A hook failed and gave up; Admin → Developers can retry it"
          : manual
            ? "A hook failed on Retry now"
            : "A hook failed; it will be retried",
      );
    return result;
  }

  async function runAll(token: string, rows: RunRow[]) {
    await Promise.all(
      rows.map((row) =>
        attempt(row, token, false).catch((error) => failed("attempt", error)),
      ),
    );
  }

  /* Hooks' context ----------------------------------------------------- */

  function track(
    name: string,
    properties: Record<string, unknown> = {},
    userId: string | null = null,
  ) {
    const event = name.slice(0, 80);
    void options.events?.enqueue([
      {
        name: event,
        source: "server",
        visitorId: null,
        userId,
        sessionId: null,
        path: null,
        referrer: null,
        properties: analyticsEventDefinition(event)
          ? eventProperties(event, properties)
          : customEventProperties(properties),
        occurredAt: now(),
      },
    ]);
  }

  /* Guards ------------------------------------------------------------- */

  /**
   * Runs a guard with its 5-second deadline. A no, a throw or a timeout is
   * recorded for Admin → Developers; a throw or a timeout refuses with a
   * plain message, since a broken gate stays shut.
   */
  async function guard<G extends GuardName>(
    name: G,
    read: () => GuardInput[G] | Promise<GuardInput[G]>,
  ): Promise<GuardResult> {
    const run = app.guards[name] as Guard<G> | undefined;
    if (!run) return { allow: true };
    const log = logger.child({ guard: name });
    let verdict: GuardResult | undefined;
    let input: GuardInput[G] | undefined;
    // Reading the input (a country lookup) counts towards the deadline.
    const result = await attemptTask(async (signal) => {
      input = await read();
      const answer = await run(input, { db, logger: log, signal });
      if (answer?.allow === true) verdict = { allow: true };
      else if (
        answer?.allow === false &&
        typeof answer.message === "string" &&
        answer.message.trim()
      )
        verdict = {
          allow: false,
          message: answer.message.trim().slice(0, hookLimits.guardMessage),
        };
      else
        throw new Error(
          "It returned neither { allow: true } nor { allow: false, message }",
        );
    }, hookLimits.guardTimeoutMs);
    if (verdict?.allow) return verdict;
    const refusal = verdict ?? {
      allow: false as const,
      message: guardInfo[name].paused,
    };
    if (!verdict)
      log.error(
        { outcome: result.outcome, error: result.error },
        "A guard failed, so it refused",
      );
    // Recorded on its own connection: a refused sign-up rolls back.
    const { ip: _ip, ...kept } = (input ?? {}) as Record<string, unknown>;
    await db
      .insert(guardRuns)
      .values({
        id: prefixed("grd"),
        guard: name,
        outcome: verdict ? "refused" : "failed",
        message: refusal.message,
        error: result.error,
        stack: result.stack,
        input: input ? kept : null,
        durationMs: result.durationMs,
        createdAt: now(),
      })
      .catch((error) => failed("guard_runs", error));
    return refusal;
  }

  /* Admin → Developers ------------------------------------------------- */

  const isRunning = (row: RunRow) =>
    row.claimToken !== null &&
    row.leaseUntil !== null &&
    row.leaseUntil.getTime() > now().getTime();

  function runDto(row: RunRow): HookRun {
    return {
      id: row.id,
      eventId: row.eventId,
      event: row.eventName as AppEventName,
      hook: row.hook,
      status: row.status as HookRunStatus,
      test: row.test,
      replay: row.replay,
      running: isRunning(row),
      attemptCount: row.attempts,
      nextAttemptAt: row.status === "pending" ? iso(row.nextAttemptAt) : null,
      finishedAt: iso(row.finishedAt),
      createdAt: row.createdAt.toISOString(),
    };
  }

  function guardDto(
    row: typeof guardRuns.$inferSelect,
    full: boolean,
  ): GuardRun {
    return {
      id: row.id,
      guard: row.guard as GuardName,
      outcome: row.outcome as GuardRun["outcome"],
      // Viewers (PRD 114): a guard's message can name who it stopped.
      message: full || !row.message ? row.message : maskEmailsIn(row.message),
      error: full ? row.error : null,
      input: full ? (row.input as Record<string, unknown> | null) : null,
      durationMs: row.durationMs,
      createdAt: row.createdAt.toISOString(),
    };
  }

  /** Why Retry now can't run, or null when it can. */
  function retryRefusal(row: RunRow, manual: number) {
    if (row.status === "succeeded") return "This run already succeeded";
    if (!app.find(row.eventName, row.hook))
      return "This server doesn't have this hook in apps/server/src/app/index.ts, so it can't run it";
    if (manual >= hookLimits.manualRetries)
      return `This run has been retried ${hookLimits.manualRetries} times, the most it allows`;
    return null;
  }

  /** Saves a test event; there's always one, since it has no key. */
  async function insertTest<N extends AppEventName>(
    name: N,
    payload: AppEventPayload<N>,
    claimToken?: string,
  ) {
    const saved = await db.transaction((tx) =>
      insert(tx, name, payload, { test: true, claimToken }),
    );
    if (!saved.eventId) throw new Error("Saving a test event returned nothing");
    return { eventId: saved.eventId, rows: saved.rows };
  }

  /* The delivery log and replays (parts B and B2) ---------------------- */

  const log = createDeliveryLog(db, now);
  const gone = () =>
    new HTTPException(404, {
      message: "That event isn't in the outbox (it keeps 30 days)",
    });

  function attemptDto(
    each: typeof attempts.$inferSelect,
    full: boolean,
  ): HookAttempt {
    return {
      id: each.id,
      attempt: each.attempt,
      manual: each.manual,
      outcome: each.outcome as HookAttempt["outcome"],
      durationMs: each.durationMs,
      error: full ? each.error : null,
      stack: full ? each.stack : null,
      createdAt: each.createdAt.toISOString(),
    };
  }

  /** Events as the log lists them, with each consumer's tallies. */
  async function summarise(rows: EventRow[]): Promise<OutboxEvent[]> {
    const ids = rows.map((row) => row.id);
    const [tallies, theirs] = ids.length
      ? await Promise.all([
          db
            .select({
              eventId: runs.eventId,
              status: runs.status,
              replay: runs.replay,
              total: count(),
            })
            .from(runs)
            .where(inArray(runs.eventId, ids))
            .groupBy(runs.eventId, runs.status, runs.replay),
          log.tallies(ids),
        ])
      : [[], new Map()];
    return rows.map((row) => {
      const mine = tallies.filter((tally) => tally.eventId === row.id);
      const total = (status: HookRunStatus) =>
        mine
          .filter((tally) => tally.status === status)
          .reduce((sum, tally) => sum + tally.total, 0);
      const other = theirs.get(row.id);
      return {
        id: row.id,
        name: row.name as AppEventName,
        occurredAt: row.occurredAt.toISOString(),
        test: row.test,
        runs: {
          pending: total("pending"),
          succeeded: total("succeeded"),
          failed: total("failed"),
        },
        deliveries: other?.deliveries ?? {
          pending: 0,
          delivered: 0,
          failed: 0,
        },
        automations: other?.automations ?? 0,
        replays:
          mine
            .filter((tally) => tally.replay)
            .reduce((sum, tally) => sum + tally.total, 0) +
          (other?.replays ?? 0),
        once: row.key !== null,
      };
    });
  }

  /**
   * What replaying an event would do now: the hooks registered for it, the
   * targets each consumer would send it to again (those that got it the
   * first time and still hear it; none for a test, which only hooks hear),
   * and why it can't, when it can't. Never for a form answer that's been
   * deleted since, so deleted answers aren't sent anywhere again. Not while
   * an earlier replay is still waiting or retrying anywhere; each replay
   * reaches each target once, so the most any target has is how many times
   * the event was replayed, which can't pass the limit.
   */
  async function replayPlan(runner: Runner, event: EventRow) {
    const name = event.name as AppEventName;
    const hooks = app.forEvent(name).map((hook) => hook.name);
    const raised = raisedFrom(event);
    const reached = event.test
      ? []
      : await Promise.all(
          [...consumers].map(async (consumer) => ({
            consumer,
            targets: await consumer.targets(runner, raised),
          })),
        );
    const refuse = (status: 400 | 409, message: string) => ({
      hooks,
      reached,
      refusal: { status, message },
    });
    if (name === "form.submitted" && !event.test) {
      const submissionId = (event.payload as { submission?: { id?: unknown } })
        .submission?.id;
      const [kept] =
        typeof submissionId === "string"
          ? await runner
              .select({ id: schema.formSubmissions.id })
              .from(schema.formSubmissions)
              .where(eq(schema.formSubmissions.id, submissionId))
          : [];
      if (!kept)
        return refuse(
          409,
          "This form answer has been deleted, so it isn't sent anywhere again",
        );
    }
    if (!hooks.length && reached.every(({ targets }) => !targets.length))
      return refuse(
        400,
        isWebhookEvent(name) && !event.test
          ? `Nothing would get ${name} again: no hook is registered for it, and no integration that got it is still on and subscribed to it. Register a hook in apps/server/src/app/index.ts`
          : `No hook runs on ${name} yet: register one in apps/server/src/app/index.ts`,
      );
    const [earlier, theirs] = await Promise.all([
      runner
        .select({ hook: runs.hook, status: runs.status, total: count() })
        .from(runs)
        .where(and(eq(runs.eventId, event.id), eq(runs.replay, true)))
        .groupBy(runs.hook, runs.status),
      Promise.all(
        [...consumers].map((consumer) => consumer.replays(runner, event.id)),
      ),
    ]);
    if (
      earlier.some((each) => each.status === "pending") ||
      theirs.flat().some((each) => each.pending)
    )
      return refuse(
        409,
        "This event's last replay is still running or retrying; replay it again once that's done",
      );
    const perTarget = new Map<string, number>();
    const add = (target: string, total: number) =>
      perTarget.set(target, (perTarget.get(target) ?? 0) + total);
    for (const each of earlier) add(`hook\u0000${each.hook}`, each.total);
    theirs.forEach((list, index) => {
      for (const each of list) add(`${index}\u0000${each.target}`, each.total);
    });
    if (Math.max(0, ...perTarget.values()) >= hookLimits.replaysPerEvent)
      return refuse(
        409,
        `This event has been replayed ${hookLimits.replaysPerEvent} times, the most it can be`,
      );
    return { hooks, reached, refusal: null };
  }

  // Scheduled jobs (part B), with the same email, analytics and plans.
  const jobs = createAppJobs(db, {
    app,
    logger,
    now,
    sendEmail,
    track,
    notify: sendNotification,
    credits,
    entitlements,
  });

  const appEvents = {
    raise,
    /** Runs what's due now, in the background. */
    kick,
    /** The buyer's checked definition: hooks, guards, jobs and routes. */
    app,
    /** Scheduled jobs: the server ticks them; Admin → Developers lists them. */
    jobs,

    /**
     * Claims one batch of due runs and waits for them (tests; the server
     * uses `kick`). Failures wait and try again.
     */
    async work() {
      // Due by the schedule, which the app's clock wrote; the lease that
      // keeps two workers or replicas apart is on the database's clock.
      const { token, rows } = await claim(lte(runs.nextAttemptAt, now()));
      await runAll(token, rows);
      return { due: rows.length };
    },

    /**
     * Raises an event as a test and runs its hooks now, in the foreground
     * (`pnpm hooks:fire`), returning each run as it ended. The runs are
     * claimed as they're written, so a server's worker on the same
     * database can't take them first.
     */
    async fire<N extends AppEventName>(name: N, payload: AppEventPayload<N>) {
      const token = randomUUID();
      const { eventId, rows: claimed } = await insertTest(name, payload, token);
      await runAll(token, claimed);
      const ended = await Promise.all(
        claimed.map((row) => appEvents.run(row.id, true)),
      );
      return { eventId, runs: ended };
    },

    /** Waits for the worker, Retry now and jobs still going (tests). */
    async settled() {
      while (claiming || active.size || retries.size)
        await Promise.allSettled([claiming, ...active, ...retries]);
      await jobs.settled();
    },

    /**
     * Claims nothing more and waits for what's running, hooks and jobs, for
     * at most `limitMs` (shutdown), then a second for jobs told to stop. A
     * hook still going is claimed again once its lease runs out; a job
     * still going has its signal aborted and is failed, and its due time
     * isn't run again.
     */
    async drain(limitMs?: number) {
      stopped = true;
      jobs.stop();
      const settled = appEvents.settled();
      if (limitMs === undefined) return settled;
      const wait = (ms: number) => {
        let timer: NodeJS.Timeout | undefined;
        return {
          over: new Promise<"over">((resolve) => {
            timer = setTimeout(() => resolve("over"), ms);
          }),
          cancel: () => clearTimeout(timer),
        };
      };
      const limit = wait(limitMs);
      const ended = await Promise.race([settled, limit.over]);
      limit.cancel();
      if (ended !== "over") return;
      // Time's up: a job still going is told to stop, and gets a moment to
      // record how it ended. Its due time isn't run again.
      jobs.abort();
      const grace = wait(1_000);
      await Promise.race([jobs.settled(), grace.over]);
      grace.cancel();
    },

    /**
     * Once a day (claimed in job_runs, so one replica does it): finished
     * runs older than the retention go, with their attempts, then events
     * nothing points at (no run, no webhook delivery), and old guard
     * records. The "first payment" markers are never deleted: they are how
     * it stays first.
     */
    async prune(at = now()) {
      const today = new Date(at);
      today.setUTCHours(0, 0, 0, 0);
      const claimed = await db
        .insert(schema.jobRuns)
        .values({ name: pruneJob, lastRunAt: at })
        .onConflictDoUpdate({
          target: schema.jobRuns.name,
          set: { lastRunAt: at },
          setWhere: sql`${schema.jobRuns.lastRunAt} < ${today.toISOString()}`,
        })
        .returning({ name: schema.jobRuns.name });
      if (!claimed.length) return null;
      const cutoff = new Date(at.getTime() - hookLimits.retentionDays * day);
      const gone = await db
        .delete(runs)
        .where(and(ne(runs.status, "pending"), lte(runs.createdAt, cutoff)));
      const orphans = await db.delete(events).where(
        and(
          or(isNull(events.key), notLike(events.key, firstPaymentKey("%"))),
          lte(events.occurredAt, cutoff),
          sql`not exists (select 1 from ${runs} where ${runs.eventId} = ${events.id})`,
          // Webhook deliveries go on webhooks' own retention, then this.
          sql`not exists (select 1 from ${schema.webhookDeliveries} where ${schema.webhookDeliveries.appEventId} = ${events.id})`,
        ),
      );
      const guarded = await db
        .delete(guardRuns)
        .where(lte(guardRuns.createdAt, cutoff));
      return {
        runs: gone.rowCount ?? 0,
        events: orphans.rowCount ?? 0,
        guards: guarded.rowCount ?? 0,
        jobRuns: await jobs.prune(cutoff),
      };
    },

    /** Every event with the hooks registered for it, and the guards. */
    async overview(full: boolean): Promise<DevelopersOverview> {
      const since = new Date(
        now().getTime() - hookLimits.failureWindowDays * day,
      );
      const [last, failures, guardCounts, recent, blockPages] =
        await Promise.all([
          db
            .selectDistinctOn([runs.eventName, runs.hook], {
              event: runs.eventName,
              hook: runs.hook,
              id: runs.id,
              status: runs.status,
              createdAt: runs.createdAt,
              finishedAt: runs.finishedAt,
            })
            .from(runs)
            .orderBy(runs.eventName, runs.hook, desc(runs.createdAt)),
          db
            .select({ event: runs.eventName, hook: runs.hook, total: count() })
            .from(runs)
            .where(
              and(
                eq(runs.status, "failed"),
                eq(runs.test, false),
                gte(runs.finishedAt, since),
              ),
            )
            .groupBy(runs.eventName, runs.hook),
          db
            .select({
              guard: guardRuns.guard,
              outcome: guardRuns.outcome,
              total: count(),
            })
            .from(guardRuns)
            .where(gte(guardRuns.createdAt, since))
            .groupBy(guardRuns.guard, guardRuns.outcome),
          db
            .select()
            .from(guardRuns)
            .orderBy(desc(guardRuns.createdAt))
            .limit(20),
          // Each page holding a block from code (PRD 105, part C2), in its
          // draft or its published copy. Only pages whose JSON names the
          // layer are split into nodes, as components' usage does.
          db.execute<{
            id: string;
            title: string;
            slug: string;
            block: string;
          }>(
            sql`
            select distinct p.id, p.title, p.slug,
              n.value->'props'->>'block' as block
            from ${schema.pages} p cross join lateral (
              select value from jsonb_each(p.content)
              union all
              select value
              from jsonb_each(coalesce(p.published->'content', '{}'::jsonb))
            ) n
            where (p.content::text like ${`%"${appBlockName}"%`}
                or p.published::text like ${`%"${appBlockName}"%`})
              and n.value->'type'->>'resolvedName' = ${appBlockName}
              and jsonb_typeof(n.value->'props'->'block') = 'string'
            order by p.title, p.id`,
          ),
        ]);
      const id = (event: string, hook: string) => `${event}\u0000${hook}`;
      const lastRun = new Map(
        last.map((row) => [id(row.event, row.hook), row]),
      );
      const failed = new Map(
        failures.map((row) => [id(row.event, row.hook), row.total]),
      );
      const guardTotal = (guard: string, outcome: string) =>
        guardCounts.find(
          (row) => row.guard === guard && row.outcome === outcome,
        )?.total ?? 0;
      return {
        events: appEventNames.map((name) => ({
          name,
          label: catalogue[name].label,
          sentWhen: catalogue[name].sentWhen,
          webhook: isWebhookEvent(name),
          hooks: app.forEvent(name).map((hook) => {
            const row = lastRun.get(id(name, hook.name));
            return {
              event: name,
              name: hook.name,
              timeoutMs: hook.timeoutMs,
              lastRun: row
                ? {
                    id: row.id,
                    status: row.status as HookRunStatus,
                    at: (row.finishedAt ?? row.createdAt).toISOString(),
                  }
                : null,
              failures: failed.get(id(name, hook.name)) ?? 0,
            };
          }),
        })),
        guards: guardNames.map((name) => ({
          name,
          label: guardInfo[name].label,
          input: guardInfo[name].input,
          registered: Boolean(app.guards[name]),
          timeoutMs: hookLimits.guardTimeoutMs,
          refusals: guardTotal(name, "refused"),
          failures: guardTotal(name, "failed"),
          recent: recent
            .filter((row) => row.guard === name)
            .slice(0, 5)
            .map((row) => guardDto(row, full)),
        })),
        tools: app.tools
          .map((tool) => ({
            name: tool.name,
            title: tool.title,
            description: tool.description,
            audience: tool.audience,
            writes: !tool.annotations.readOnlyHint,
            timeoutMs: tool.timeoutMs,
          }))
          .sort((a, b) => a.name.localeCompare(b.name)),
        blocks: blockSummaries(blockPages.rows),
      };
    },

    /** The latest runs, newest first. */
    async runs(query: HookRunQuery = {}) {
      const rows = await db
        .select()
        .from(runs)
        .where(
          and(
            query.event ? eq(runs.eventName, query.event) : undefined,
            query.hook ? eq(runs.hook, query.hook) : undefined,
            query.status ? eq(runs.status, query.status) : undefined,
          ),
        )
        .orderBy(desc(runs.createdAt), desc(runs.id))
        .limit(hookLimits.recentRuns);
      return { runs: rows.map(runDto) };
    },

    /** One run with every attempt; viewers see no payload or errors. */
    async run(id: string, full: boolean): Promise<HookRunDetail> {
      const [row] = await db.select().from(runs).where(eq(runs.id, id));
      if (!row) throw notFound();
      const [[event], tries] = await Promise.all([
        db.select().from(events).where(eq(events.id, row.eventId)),
        db
          .select()
          .from(attempts)
          .where(eq(attempts.runId, id))
          .orderBy(asc(attempts.attempt)),
      ]);
      if (!event) throw notFound();
      const manual = tries.filter((each) => each.manual).length;
      return {
        ...runDto(row),
        payload: full ? (event.payload as Record<string, unknown>) : null,
        occurredAt: event.occurredAt.toISOString(),
        attempts: tries.map((each) => attemptDto(each, full)),
        canRetry: !isRunning(row) && !retryRefusal(row, manual),
        once: event.key !== null,
      };
    },

    /**
     * Retry now: claims the run and runs its hook again in the background,
     * whatever its schedule. A success ends the run; a failure leaves it as
     * it was. The run comes back marked running.
     */
    async retry(id: string) {
      const [row] = await db.select().from(runs).where(eq(runs.id, id));
      if (!row) throw notFound();
      const [{ manual = 0 } = {}] = await db
        .select({ manual: count() })
        .from(attempts)
        .where(and(eq(attempts.runId, id), eq(attempts.manual, true)));
      const refusal = retryRefusal(row, manual);
      if (refusal) throw new HTTPException(409, { message: refusal });
      const token = randomUUID();
      const [claimed] = await db
        .update(runs)
        .set({ claimToken: token, leaseUntil: lease })
        .where(and(eq(runs.id, id), ne(runs.status, "succeeded"), claimable))
        .returning();
      if (!claimed)
        throw new HTTPException(409, {
          message: "This run is going right now; try again in a moment",
        });
      const work: Promise<void> = attempt(claimed, token, true).then(
        () => {},
        (error) => failed("retry", error),
      );
      retries.add(work);
      void work.finally(() => retries.delete(work));
      return appEvents.run(id, true);
    },

    /**
     * Send a test event: the event's sample payload, raised as a test, so
     * each of its hooks runs once (no retries) in the background.
     */
    async sendTest(name: AppEventName) {
      if (!app.forEvent(name).length)
        throw new HTTPException(400, {
          message: `No hook runs on ${name} yet: register one in apps/server/src/app/index.ts`,
        });
      const { eventId, rows } = await insertTest(name, catalogue[name].sample);
      kick();
      return { eventId, runs: rows.map(runDto) };
    },

    /**
     * The delivery log, newest first: every event raised in the last 30
     * days, hooked or not, with how each consumer did with it: its hooks'
     * runs, its webhook deliveries and the automations that reacted to it.
     */
    async outbox(query: OutboxQuery = {}): Promise<{ events: OutboxEvent[] }> {
      const rows = await db
        .select()
        .from(events)
        .where(query.event ? eq(events.name, query.event) : undefined)
        .orderBy(desc(events.occurredAt), desc(events.id))
        .limit(hookLimits.recentRuns);
      return { events: await summarise(rows) };
    },

    /**
     * One event from the outbox with everything that consumed it, each with
     * every attempt, and what Replay would do now. Viewers see no payload,
     * errors or answers, and each address masked.
     */
    async event(eventId: string, full: boolean): Promise<OutboxEventDetail> {
      const [event] = await db
        .select()
        .from(events)
        .where(eq(events.id, eventId));
      if (!event) throw gone();
      const [[summary], hookRows, webhooks, automations, plan] =
        await Promise.all([
          summarise([event]),
          db
            .select()
            .from(runs)
            .where(eq(runs.eventId, eventId))
            .orderBy(asc(runs.createdAt), asc(runs.id)),
          log.deliveries(eventId, full),
          log.automations(eventId, full),
          replayPlan(db, event),
        ]);
      const tries = hookRows.length
        ? await db
            .select()
            .from(attempts)
            .where(
              inArray(
                attempts.runId,
                hookRows.map((row) => row.id),
              ),
            )
            .orderBy(asc(attempts.attempt))
        : [];
      if (!summary) throw gone();
      return {
        ...summary,
        payload: full ? (event.payload as Record<string, unknown>) : null,
        hooks: hookRows.map((row) => ({
          ...runDto(row),
          attempts: tries
            .filter((each) => each.runId === row.id)
            .map((each) => attemptDto(each, full)),
        })),
        webhooks,
        automations,
        replay: {
          hooks: plan.hooks,
          webhooks: plan.reached.flatMap(({ targets }) =>
            targets.map((target) => ({
              id: target.id,
              endpoint: target.label,
            })),
          ),
          // What the confirmation names is sent back with the replay, which
          // refuses if the plan has changed since.
          refusal: plan.refusal?.message ?? null,
        },
      };
    },

    /**
     * Replays an event from the outbox: a new run, marked as a replay, for
     * each hook registered for it now, and a new delivery for each
     * integration that got it the first time and still hears it (on,
     * subscribed, for a form's answer to that form, and done with its first
     * delivery), sent in the background like any other (a test event's
     * runs are tried once; integrations never hear a test). Its first runs
     * and deliveries stay as they were. Automations aren't run again.
     * `confirmed` is what the admin was shown: the hooks and the targets'
     * ids. It refuses (409) when the plan has changed since, so nothing
     * goes anywhere the admin didn't see. Not while an earlier replay of it
     * is still waiting or retrying, and at most `hookLimits.replaysPerEvent`
     * times, like Retry now. The event's row is locked while it's checked,
     * so two replays can't both pass. Returns who it reached, with each
     * integration's host only, for the audit log.
     */
    async replay(
      eventId: string,
      confirmed: { hooks: string[]; endpoints: string[] },
    ) {
      const { rows, deliveries, hooks, endpoints } = await db.transaction(
        async (tx) => {
          const [event] = await tx
            .select()
            .from(events)
            .where(eq(events.id, eventId))
            .for("update");
          if (!event) throw gone();
          const plan = await replayPlan(tx, event);
          if (plan.refusal)
            throw new HTTPException(plan.refusal.status, {
              message: plan.refusal.message,
            });
          const targets = plan.reached.flatMap(({ targets }) => targets);
          const same = (a: string[], b: string[]) =>
            a.length === b.length &&
            [...a].sort().every((each, i) => each === [...b].sort()[i]);
          if (
            !same(plan.hooks, confirmed.hooks) ||
            !same(
              targets.map((target) => target.id),
              confirmed.endpoints,
            )
          )
            throw new HTTPException(409, {
              message:
                "Who'd get this event has changed since you opened Replay; look at the list again and confirm",
            });
          const at = now();
          const rows = plan.hooks.length
            ? await tx
                .insert(runs)
                .values(
                  plan.hooks.map((hook) => ({
                    id: prefixed("hkr"),
                    eventId: event.id,
                    eventName: event.name,
                    hook,
                    test: event.test,
                    replay: true,
                    nextAttemptAt: at,
                    createdAt: at,
                  })),
                )
                .returning()
            : [];
          let deliveries = 0;
          for (const { consumer, targets } of plan.reached)
            if (targets.length)
              deliveries += await consumer.replay(
                tx,
                raisedFrom(event),
                targets.map((target) => target.id),
              );
          return {
            rows,
            deliveries,
            hooks: plan.hooks,
            endpoints: targets.map(({ id, host }) => ({ id, host })),
          };
        },
      );
      nudge();
      return {
        eventId,
        runs: rows.map(runDto),
        deliveries,
        reached: { hooks, endpoints, deliveries },
      };
    },

    /**
     * Adds a reader of the outbox: from now on it queues its own work for
     * each event raised, in the event's transaction (createApp adds
     * outbound webhooks).
     */
    addConsumer(consumer: OutboxConsumer) {
      consumers.add(consumer);
    },

    /** Raises an event as a test, for the worker to run (tests). */
    async raiseTest<N extends AppEventName>(
      name: N,
      payload: AppEventPayload<N>,
    ) {
      return (await insertTest(name, payload)).eventId;
    },

    /* Guards, at Better Auth's own hooks ------------------------------- */

    /** Better Auth's `user.create.before`: the beforeSignUp guard. */
    async beforeSignUp(
      user: { email: string; name: string },
      headers: Headers | undefined,
    ) {
      if (!app.guards.beforeSignUp) return;
      const verdict = await guard("beforeSignUp", async () => ({
        email: user.email,
        name: user.name,
        ip: headers?.get(CLIENT_IP_HEADER) ?? null,
        country:
          headers && options.country
            ? await options.country(headers).catch(() => null)
            : null,
      }));
      // 400, not 403: with email verification required, Better Auth answers
      // a 403 at sign-up as an existing account, hiding the message.
      if (!verdict.allow)
        throw new APIError("BAD_REQUEST", {
          code: signUpRefusedCode,
          message: verdict.message,
        });
    },

    /** The organisation plugin's `beforeCreateOrganization`. */
    async beforeOrganizationCreate(name: string, userId: string) {
      const verdict = await guard("beforeOrganizationCreate", () => ({
        name,
        userId,
      }));
      if (!verdict.allow)
        throw new APIError("FORBIDDEN", { message: verdict.message });
    },

    /* Listeners: one line where each thing happens --------------------- */

    userSignedUp: (user: SignedUpUser) =>
      raise("user.signed_up", payloads.signedUp(user)),
    emailVerified: (user: Person) =>
      raise("user.email_verified", payloads.emailVerified(user, now())),
    organizationCreated: ({
      organization,
      user,
    }: {
      organization: { id: string; name: string; slug: string; createdAt: Date };
      user: Person;
    }) =>
      raise(
        "organization.created",
        payloads.organizationCreated(organization, user),
      ),
    memberJoined: (joined: {
      invitation: { id: string };
      member: { id: string; role: string };
      user: Person;
      organization: { id: string; name: string };
    }) =>
      raise(
        "member.joined",
        payloads.memberJoined({
          ...joined,
          invitationId: joined.invitation.id,
        }),
      ),
    experimentFinished: (experiment: FinishedExperiment) =>
      raise("experiment.finished", payloads.experimentFinished(experiment)),
    enquiryReceived: (enquiry: ReceivedEnquiry) =>
      raise("enquiry.received", payloads.enquiryReceived(enquiry)),
    affiliateApproved: (affiliate: ApprovedAffiliate) =>
      raise("affiliate.approved", payloads.affiliateApproved(affiliate)),
    formSubmitted: (submitted: SubmittedForm) =>
      raise(
        "form.submitted",
        payloads.formSubmitted(submitted),
        `form.submitted:${submitted.submission.id}`,
      ),
    /** Pages' publish, inside its transaction. */
    pagePublished: (
      tx: Runner,
      page: {
        id: string;
        slug: string;
        title: string;
        publishedAt: Date | null;
      },
      actorId: string,
    ) =>
      within(tx, "page.published", async (savepoint) => {
        const payload = payloads.pagePublished(
          { ...page, publishedAt: page.publishedAt ?? now() },
          actorId,
        );
        return (await insert(savepoint, "page.published", payload)).queued;
      }),
    /** The site's status (PRD 92), after each change is saved. */
    siteStatusChanged: (changed: SiteStatusChanged) =>
      raise("site.status_changed", payloads.siteStatusChanged(changed)),
    /** The store's order writer, inside Stripe's webhook transaction. */
    orderPaid: (tx: Runner, paid: PaidOrder, context: BillingHookContext) =>
      within(
        tx,
        "order.paid",
        async (savepoint) =>
          (
            await insert(savepoint, "order.paid", payloads.orderPaid(paid), {
              key: `order.paid:${paid.order.id}`,
            })
          ).queued,
        context,
      ),
    orderRefunded: (
      tx: Runner,
      refunded: RefundedOrder,
      context: BillingHookContext,
    ) =>
      within(
        tx,
        "order.refunded",
        async (savepoint) =>
          (
            await insert(
              savepoint,
              "order.refunded",
              payloads.orderRefunded(refunded),
            )
          ).queued,
        context,
      ),
    /** Admin → Store → Orders (and paying for downloads), in their transaction. */
    orderFulfilled: (
      tx: Runner,
      fulfilled: FulfilledOrder,
      context?: BillingHookContext,
    ) =>
      within(
        tx,
        "order.fulfilled",
        async (savepoint) =>
          (
            await insert(
              savepoint,
              "order.fulfilled",
              payloads.orderFulfilled(fulfilled),
              { key: `order.fulfilled:${fulfilled.order.id}` },
            )
          ).runs,
        context,
      ),
    orderCancelled: (
      tx: Runner,
      cancelled: CancelledOrder,
      context?: BillingHookContext,
    ) =>
      within(
        tx,
        "order.cancelled",
        async (savepoint) =>
          (
            await insert(
              savepoint,
              "order.cancelled",
              payloads.orderCancelled(cancelled),
              { key: `order.cancelled:${cancelled.order.id}` },
            )
          ).runs,
        context,
      ),
    /**
     * License keys (PRD 150, part B), in the change's transaction: the
     * licenses module builds the payload, as it's the one that reads the
     * key. A key makes an event happen once (an activation, a refund).
     */
    license: <N extends LicenseEventName>(
      tx: Runner,
      name: N,
      payload: AppEventPayload<N>,
      options: { key?: string; context?: BillingHookContext } = {},
    ) =>
      within(
        tx,
        name,
        async (savepoint) =>
          (await insert(savepoint, name, payload, { key: options.key })).queued,
        options.context,
      ),
    /** Many license events of one name, saved in batches (`insertMany`). */
    licenses: <N extends LicenseEventName>(
      tx: Runner,
      name: N,
      items: { payload: AppEventPayload<N>; key?: string }[],
      options: { context?: BillingHookContext } = {},
    ) =>
      items.length
        ? within(
            tx,
            name,
            async (savepoint) =>
              (await insertMany(savepoint, name, items)).queued,
            options.context,
          )
        : Promise.resolve(),
    /** Courses' analytics moments, with the course and person read. */
    async courseMoment(
      moment: CourseMoment,
      userId: string,
      properties: Record<string, string>,
    ) {
      try {
        const [[course], [user]] = await Promise.all([
          db
            .select({
              id: schema.courses.id,
              slug: schema.courses.slug,
              title: schema.courses.title,
            })
            .from(schema.courses)
            .where(eq(schema.courses.id, properties.course ?? "")),
          db
            .select({
              id: schema.user.id,
              email: schema.user.email,
              name: schema.user.name,
            })
            .from(schema.user)
            .where(eq(schema.user.id, userId)),
        ]);
        if (!course || !user) return null;
        const { event, payload } = coursePayload(
          moment,
          course,
          user,
          properties,
        );
        return await raise(event, payload as AppEventPayload<typeof event>);
      } catch (error) {
        failed(moment, error);
        return null;
      }
    },

    /**
     * Billing's listeners, inside the Stripe webhook's transaction: they
     * happen once per Stripe event and only if it's saved.
     */
    hooks: {
      invoicePaid: [
        async (paid, tx, context) =>
          within(
            tx,
            "invoice.paid",
            async (savepoint) => {
              const name = await organizationName(
                savepoint,
                paid.organizationId,
              );
              const invoice = await insert(
                savepoint,
                "invoice.paid",
                payloads.invoicePaid(paid, name),
              );
              // The first invoice with money in it, once per organisation.
              const first =
                paid.amountPaid > 0 && !(await paidBefore(savepoint, paid))
                  ? await insert(
                      savepoint,
                      "payment.first",
                      payloads.paymentFirst(paid, name),
                      { key: firstPaymentKey(paid.organizationId) },
                    )
                  : { queued: 0 };
              return invoice.queued + first.queued;
            },
            context,
          ),
      ],
      invoicePaymentFailed: [
        async (failure, tx, context) =>
          within(
            tx,
            "payment.failed",
            async (savepoint) =>
              (
                await insert(
                  savepoint,
                  "payment.failed",
                  payloads.paymentFailed(failure),
                )
              ).queued,
            context,
          ),
      ],
      planChanged: [
        async (changed, tx, context) =>
          within(
            tx,
            "subscription",
            async (savepoint) => {
              const { event, payload } = payloads.planChanged(
                changed,
                await organizationName(savepoint, changed.organizationId),
              );
              return (await insert(savepoint, event, payload)).queued;
            },
            context,
          ),
      ],
    } satisfies BillingHooks,
  };
  return appEvents;
}
export type AppEvents = ReturnType<typeof createAppEvents>;
