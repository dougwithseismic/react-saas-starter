/*
 * Outbound webhooks (PRD 67). They read the app's event outbox (PRD 105,
 * part B2): as each event is raised, its delivery rows are queued in the
 * event's own transaction, one per endpoint that's on and subscribed, and a
 * worker POSTs them, signed with each endpoint's secret, retrying with
 * backoff and logging every attempt. Tests and a form's sample are sent in
 * the request, once. Nothing here ever throws into the work that raised
 * the event.
 */
import { randomBytes, randomUUID } from "node:crypto";
import {
  hookLimits,
  isWebhookEvent,
  type WebhookAttempt,
  type WebhookDelivery,
  type WebhookDeliveryStatus,
  type WebhookEndpoint,
  type WebhookEndpointCreate,
  type WebhookEndpointCreated,
  type WebhookEndpointUpdate,
  type WebhookEvent,
  type WebhookPayload,
  webhookEndpointCreateSchema,
  webhookEndpointUpdateSchema,
  webhookHeaders,
  webhookLimits,
  webhookTestEvent,
} from "@repo/contracts";
import {
  and,
  asc,
  count,
  type Database,
  desc,
  eq,
  inArray,
  isNull,
  lte,
  or,
  schema,
  sql,
} from "@repo/db";
import { HTTPException } from "hono/http-exception";
import {
  fullView,
  hiddenInDemo,
  type Privacy,
} from "../../lib/demo-privacy.js";
import type { Logger } from "../../lib/logger.js";
import type { BillingTransaction } from "../billing/hooks.js";
import { payloads, type SubmittedForm } from "../hooks/payloads.js";
import type { OutboxConsumer, RaisedEvent } from "../hooks/service.js";
import { type Lookup, resolveTarget, WebhookAddressError } from "./address.js";
import { sendWebhook, signatureHeader } from "./send.js";

const {
  webhookEndpoints: endpoints,
  webhookEvents: events,
  webhookDeliveries: deliveries,
  webhookAttempts: attempts,
  appEvents: outboxEvents,
} = schema;

/**
 * The wait after each failed scheduled attempt: 1 min, 5 min, 30 min, 2 h,
 * 5 h, 8 h, 10 h. The eighth attempt, about 26 hours after the first, is
 * the last. Hooks retry on the same schedule, which lives in contracts.
 */
export const webhookBackoff: readonly number[] = hookLimits.retryDelaysMs;
/**
 * How long a claimed delivery is held (on the database's clock) before
 * another run may take it. An attempt is bounded by its 10-second deadline,
 * DNS included, so it always ends well inside the lease.
 */
const leaseSeconds = 120;
const lease = sql.raw(`now() + interval '${leaseSeconds} seconds'`);
const batch = 25;
/** Deliveries written in one insert when many events are raised at once. */
const deliveryBatch = 1000;
const pruneJob = "webhooks.prune";

type Runner = Database | BillingTransaction;
type EndpointRow = typeof endpoints.$inferSelect;
type DeliveryRow = typeof deliveries.$inferSelect;
/** A delivery's event as it's sent: the id receivers see, and the body. */
type Sent = { id: string; type: string; payload: WebhookPayload };

export type WebhooksOptions = {
  logger?: Pick<Logger, "warn" | "info">;
  now?: () => Date;
  /** http and loopback addresses too (WEBHOOKS_ALLOW_LOCAL, tests). */
  allowLocal?: boolean;
  /** DNS, replaceable in tests. */
  lookup?: Lookup;
  timeoutMs?: number;
  userAgent?: string;
  /** The wait between tests or redeliveries to one endpoint (0 in tests). */
  manualCooldownMs?: number;
  /**
   * Fills in what a payload carries only when sent (form files' signed
   * links), so the stored payload never holds it.
   */
  beforeSend?: (payload: WebhookPayload) => WebhookPayload;
};

/**
 * What a viewer sees of an endpoint's address: the host and the last four
 * characters of the path. A Zapier or Make hook path is itself a credential.
 */
export function maskWebhookUrl(raw: string) {
  const url = URL.parse(raw);
  if (!url) return "…";
  const path = url.pathname.length > 8 ? url.pathname.slice(-4) : "";
  return `${url.protocol}//${url.host}/…${path}`;
}

/** An address's host only: a webhook's path can carry its credential. */
export const endpointHost = (url: string) => URL.parse(url)?.host ?? null;

/**
 * An integration as the delivery log and Replay name it, for admins too:
 * its description, or its address's host, as the audit log names it.
 */
export const endpointName = (endpoint: { description: string; url: string }) =>
  endpoint.description || endpointHost(endpoint.url) || "Webhook";

/**
 * An outbox event as its deliveries send it. Receivers see the same `evt_`
 * id and the same bytes as before the outbox: the body's keys are in the
 * order the stored event's were (jsonb's: shorter keys first), and `data`
 * is the payload as stored.
 */
export function outboxDelivery(event: {
  id: string;
  name: string;
  payload: unknown;
  occurredAt: Date;
}): Sent {
  const id = event.id.replace(/^aev_/, "evt_");
  return {
    id,
    type: event.name,
    payload: {
      id,
      data: event.payload as WebhookPayload["data"],
      type: event.name,
      created: Math.floor(event.occurredAt.getTime() / 1000),
    },
  };
}

const quiet = { warn() {}, info() {} };
const iso = (value: Date | null) => value?.toISOString() ?? null;
const newSecret = () => `whsec_${randomBytes(24).toString("base64url")}`;
const prefixed = (prefix: string) =>
  `${prefix}_${randomUUID().replaceAll("-", "")}`;
const notFound = () =>
  new HTTPException(404, { message: "That webhook doesn't exist" });

/** Endpoints for every form, or for this one (PRD 74). */
const hearsForm = (formId: string) =>
  sql`(cardinality(${endpoints.formIds}) = 0 or ${endpoints.formIds} @> array[${formId}]::text[])`;
const hearsForms = sql`${endpoints.events} @> array['form.submitted']::text[]`;

/** A form's submission id, so a receiver can drop a repeat. */
function submissionHeader(payload: WebhookPayload): Record<string, string> {
  const submission = payload.data.submission as { id?: unknown } | undefined;
  return payload.type === "form.submitted" && typeof submission?.id === "string"
    ? { [webhookHeaders.submission]: submission.id }
    : {};
}

// The people and records each event carries, and the payloads built from
// them, are shared with the app's hooks (PRD 105).
export type {
  ApprovedAffiliate,
  FinishedExperiment,
  ReceivedEnquiry,
  SignedUpUser,
  SubmittedForm,
} from "../hooks/payloads.js";

export function createWebhooks(db: Database, options: WebhooksOptions = {}) {
  const logger = options.logger ?? quiet;
  const now = options.now ?? (() => new Date());
  const policy = { allowLocal: options.allowLocal, lookup: options.lookup };
  const userAgent = options.userAgent ?? "SaaS-Starter-Webhooks/1.0";
  const cooldownMs =
    options.manualCooldownMs ?? webhookLimits.manualCooldownSeconds * 1000;

  function failed(what: string, error: unknown) {
    logger.warn(
      { what, errorName: error instanceof Error ? error.name : "Error" },
      "Outbound webhooks: something failed; the next run retries",
    );
  }
  /** Why an address was refused: the server's log only, never the API. */
  function refused(endpointId: string | null, detail: string) {
    logger.info({ endpointId, detail }, "A webhook address was refused");
  }

  /** The endpoints on and subscribed to an event (a form's, to its form). */
  async function subscribed(runner: Runner, event: RaisedEvent) {
    const form =
      event.name === "form.submitted"
        ? (event.payload as { form?: { id?: unknown } }).form?.id
        : undefined;
    return runner
      .select({
        id: endpoints.id,
        description: endpoints.description,
        url: endpoints.url,
      })
      .from(endpoints)
      .where(
        and(
          eq(endpoints.enabled, true),
          sql`${endpoints.events} @> array[${event.name}]::text[]`,
          // A form's event goes to endpoints for every form or this one.
          typeof form === "string" ? hearsForm(form) : undefined,
        ),
      )
      .orderBy(asc(endpoints.createdAt), asc(endpoints.id));
  }

  /**
   * Webhooks as a reader of the outbox: each event's deliveries are queued
   * in the event's transaction, due at once; a replay queues one more per
   * endpoint that hears it now.
   */
  const outbox: OutboxConsumer = {
    async enqueue(runner, event) {
      if (!isWebhookEvent(event.name)) return 0;
      // An older server, mid-deploy, reads "first payment" from webhooks'
      // own events (so does the hooks' check): its marker is written too,
      // with no deliveries, so it's never sent twice.
      if (event.name === "payment.first" && event.key) {
        const sent = outboxDelivery(event);
        await runner
          .insert(events)
          .values({
            id: sent.id,
            type: sent.type,
            key: event.key,
            payload: sent.payload,
            createdAt: event.occurredAt,
          })
          .onConflictDoNothing({ target: events.key });
      }
      const targets = await subscribed(runner, event);
      if (!targets.length) return 0;
      await runner.insert(deliveries).values(
        targets.map((target) => ({
          id: prefixed("whd"),
          endpointId: target.id,
          appEventId: event.id,
          nextAttemptAt: event.occurredAt,
          createdAt: event.occurredAt,
        })),
      );
      return targets.length;
    },
    // Many events of one name (a plan's keys stopping): the endpoints that
    // hear the name read once, every delivery in a few inserts. A form's
    // events (which endpoints hear depends on the form) and first payments
    // go one at a time.
    async enqueueMany(runner, raised) {
      const [first] = raised;
      if (!first || !isWebhookEvent(first.name)) return 0;
      if (first.name === "form.submitted" || first.name === "payment.first") {
        let queued = 0;
        for (const event of raised)
          queued += await outbox.enqueue(runner, event);
        return queued;
      }
      const targets = await subscribed(runner, first);
      if (!targets.length) return 0;
      const rows = raised.flatMap((event) =>
        targets.map((target) => ({
          id: prefixed("whd"),
          endpointId: target.id,
          appEventId: event.id,
          nextAttemptAt: event.occurredAt,
          createdAt: event.occurredAt,
        })),
      );
      for (let start = 0; start < rows.length; start += deliveryBatch)
        await runner
          .insert(deliveries)
          .values(rows.slice(start, start + deliveryBatch));
      return rows.length;
    },
    // Only endpoints that got this event the first time (a delivery that
    // isn't a replay), still hear it, and are done with that delivery: a
    // replay never sends an event to an endpoint for the first time (one
    // added since, or an event from before the outbox, whose deliveries
    // aren't its), nor alongside a first delivery still retrying.
    async targets(runner, event) {
      if (!isWebhookEvent(event.name)) return [];
      const [rows, firsts] = await Promise.all([
        subscribed(runner, event),
        runner
          .select({
            endpointId: deliveries.endpointId,
            status: deliveries.status,
          })
          .from(deliveries)
          .where(
            and(
              eq(deliveries.appEventId, event.id),
              eq(deliveries.replay, false),
            ),
          ),
      ]);
      const done = new Map(
        firsts.map((first) => [first.endpointId, first.status !== "pending"]),
      );
      return rows
        .filter((row) => done.get(row.id) === true)
        .map((row) => ({
          id: row.id,
          label: endpointName(row),
          host: endpointHost(row.url),
        }));
    },
    async replays(runner, eventId) {
      const rows = await runner
        .select({
          endpointId: deliveries.endpointId,
          status: deliveries.status,
          total: count(),
        })
        .from(deliveries)
        .where(
          and(eq(deliveries.appEventId, eventId), eq(deliveries.replay, true)),
        )
        .groupBy(deliveries.endpointId, deliveries.status);
      return rows.map((row) => ({
        target: row.endpointId,
        pending: row.status === "pending",
        total: row.total,
      }));
    },
    async replay(runner, event, targets) {
      if (!targets.length) return 0;
      const at = now();
      await runner.insert(deliveries).values(
        targets.map((endpointId) => ({
          id: prefixed("whd"),
          endpointId,
          appEventId: event.id,
          replay: true,
          nextAttemptAt: at,
          createdAt: at,
        })),
      );
      return targets.length;
    },
    kick: () => kick(),
  };

  // One worker run at a time per process; a nudge during a run runs again.
  let running: Promise<void> | null = null;
  let again = false;
  function kick() {
    if (running) {
      again = true;
      return;
    }
    running = (async () => {
      do {
        again = false;
        try {
          await webhooks.deliver();
        } catch (error) {
          failed("deliver", error);
        }
      } while (again);
    })().finally(() => {
      running = null;
    });
  }

  /**
   * A test or a form's sample for one endpoint: its own event, outside the
   * outbox (no hook hears it), queued with no due time, since the request
   * sends it.
   */
  async function queueOne(
    runner: Runner,
    endpointId: string,
    type: WebhookEvent | typeof webhookTestEvent,
    data: Record<string, unknown>,
  ) {
    const created = now();
    const id = prefixed("evt");
    const payload: WebhookPayload = {
      id,
      type,
      created: Math.floor(created.getTime() / 1000),
      data,
    };
    await runner
      .insert(events)
      .values({ id, type, key: null, payload, createdAt: created });
    const deliveryId = prefixed("whd");
    await runner.insert(deliveries).values({
      id: deliveryId,
      endpointId,
      eventId: id,
      nextAttemptAt: null,
      createdAt: created,
    });
    return deliveryId;
  }

  async function lastDeliveries(ids: string[]) {
    const last = new Map<string, WebhookEndpoint["lastDelivery"]>();
    if (!ids.length) return last;
    const rows = await db
      .selectDistinctOn([deliveries.endpointId], {
        endpointId: deliveries.endpointId,
        status: deliveries.status,
        statusCode: deliveries.lastStatusCode,
        type: sql<string>`coalesce(${outboxEvents.name}, ${events.type})`,
        createdAt: deliveries.createdAt,
        deliveredAt: deliveries.deliveredAt,
      })
      .from(deliveries)
      .leftJoin(events, eq(events.id, deliveries.eventId))
      .leftJoin(outboxEvents, eq(outboxEvents.id, deliveries.appEventId))
      .where(inArray(deliveries.endpointId, ids))
      .orderBy(deliveries.endpointId, desc(deliveries.createdAt));
    for (const row of rows)
      last.set(row.endpointId, {
        status: row.status as WebhookDeliveryStatus,
        statusCode: row.statusCode,
        eventType: row.type,
        at: (row.deliveredAt ?? row.createdAt).toISOString(),
      });
    return last;
  }

  function endpointDto(
    row: EndpointRow,
    lastDelivery: WebhookEndpoint["lastDelivery"] = null,
    full = true,
  ): WebhookEndpoint {
    return {
      id: row.id,
      url: full ? row.url : maskWebhookUrl(row.url),
      description: row.description,
      events: row.events as WebhookEvent[],
      formIds: row.formIds,
      enabled: row.enabled,
      disabledReason: row.disabledReason,
      secretHint: `whsec_…${row.secret.slice(-4)}`,
      lastDelivery,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  async function findEndpoint(id: string) {
    const [row] = await db.select().from(endpoints).where(eq(endpoints.id, id));
    if (!row) throw notFound();
    return row;
  }

  async function checkAddress(url: string, endpointId: string | null = null) {
    try {
      await resolveTarget(url, policy);
    } catch (error) {
      if (error instanceof WebhookAddressError) {
        refused(endpointId, error.detail);
        throw new HTTPException(400, { message: error.message });
      }
      throw error;
    }
  }

  // Claims. A delivery is sent only by whoever holds its claim token, while
  // its lease (database clock) runs; the result is written back only with
  // the same token, so a worker that outlived its lease changes nothing.
  const claimable = sql`(${deliveries.leaseUntil} is null or ${deliveries.leaseUntil} < now())`;

  /** Claims the deliveries due by `at`, skipping rows another run holds. */
  async function claimDue(at: Date) {
    const token = randomUUID();
    const due = db
      .select({ id: deliveries.id })
      .from(deliveries)
      .where(
        and(
          eq(deliveries.status, "pending"),
          lte(deliveries.nextAttemptAt, at),
          claimable,
        ),
      )
      .orderBy(asc(deliveries.nextAttemptAt))
      .limit(batch)
      .for("update", { skipLocked: true });
    const rows = await db
      .update(deliveries)
      .set({ claimToken: token, leaseUntil: lease })
      .where(inArray(deliveries.id, due))
      .returning();
    return { token, rows };
  }

  /** Claims one delivery for a test or redelivery, or says who has it. */
  async function claimOne(id: string, endpointId: string) {
    const token = randomUUID();
    const [row] = await db
      .update(deliveries)
      .set({ claimToken: token, leaseUntil: lease })
      .where(
        and(
          eq(deliveries.id, id),
          eq(deliveries.endpointId, endpointId),
          claimable,
        ),
      )
      .returning();
    if (row) return { token, row };
    const [exists] = await db
      .select({ id: deliveries.id })
      .from(deliveries)
      .where(and(eq(deliveries.id, id), eq(deliveries.endpointId, endpointId)));
    if (!exists)
      throw new HTTPException(404, { message: "That delivery doesn't exist" });
    throw new HTTPException(409, {
      message: "That delivery is being sent right now; try again in a moment",
    });
  }

  /** A short wait between tests and redeliveries to one endpoint. */
  async function cooldown(endpointId: string) {
    const [row] = await db
      .update(endpoints)
      .set({ manualAt: sql`now()` })
      .where(
        and(
          eq(endpoints.id, endpointId),
          sql`(${endpoints.manualAt} is null or ${endpoints.manualAt} <= now() - ${cooldownMs} * interval '1 millisecond')`,
        ),
      )
      .returning({ id: endpoints.id });
    if (row) return;
    await findEndpoint(endpointId);
    throw new HTTPException(429, {
      message: "Wait a few seconds before sending to this webhook again",
    });
  }

  /** Queues one event for one endpoint and sends it in this request. */
  async function sendNow(
    id: string,
    type: WebhookEvent | typeof webhookTestEvent,
    data: Record<string, unknown>,
  ) {
    await cooldown(id);
    const deliveryId = await db.transaction((tx) =>
      queueOne(tx, id, type, data),
    );
    const claim = await claimOne(deliveryId, id);
    // Only tests and samples are sent this way: tried once, even while off.
    await attempt(claim.row, claim.token, false, true);
    return deliveryDto(deliveryId);
  }

  /** A legacy event as it's sent: stored whole, envelope and all. */
  const ownEvent = (row: typeof events.$inferSelect): Sent => ({
    id: row.id,
    type: row.type,
    payload: row.payload as WebhookPayload,
  });

  /**
   * A delivery's event: from the outbox, or (for one queued before
   * webhooks read it, or a test) from webhooks' own events.
   */
  async function eventOf(
    row: Pick<DeliveryRow, "eventId" | "appEventId">,
  ): Promise<Sent | null> {
    if (row.appEventId) {
      const [event] = await db
        .select()
        .from(outboxEvents)
        .where(eq(outboxEvents.id, row.appEventId));
      return event ? outboxDelivery(event) : null;
    }
    if (!row.eventId) return null;
    const [event] = await db
      .select()
      .from(events)
      .where(eq(events.id, row.eventId));
    return event ? ownEvent(event) : null;
  }

  async function deliveryDtos(rows: DeliveryRow[]): Promise<WebhookDelivery[]> {
    if (!rows.length) return [];
    const ids = rows.map((row) => row.id);
    const own = rows.flatMap((row) => (row.eventId ? [row.eventId] : []));
    const outboxIds = rows.flatMap((row) =>
      row.appEventId ? [row.appEventId] : [],
    );
    const [eventRows, outboxRows, attemptRows] = await Promise.all([
      own.length
        ? db.select().from(events).where(inArray(events.id, own))
        : Promise.resolve([]),
      outboxIds.length
        ? db
            .select()
            .from(outboxEvents)
            .where(inArray(outboxEvents.id, outboxIds))
        : Promise.resolve([]),
      db
        .select()
        .from(attempts)
        .where(inArray(attempts.deliveryId, ids))
        .orderBy(asc(attempts.attempt)),
    ]);
    const byEvent = new Map<string, Sent>();
    for (const row of eventRows) byEvent.set(row.id, ownEvent(row));
    for (const row of outboxRows) byEvent.set(row.id, outboxDelivery(row));
    const byDelivery = new Map<string, WebhookAttempt[]>();
    for (const row of attemptRows) {
      const list = byDelivery.get(row.deliveryId) ?? [];
      list.push({
        id: row.id,
        attempt: row.attempt,
        manual: row.manual,
        statusCode: row.statusCode,
        responseSnippet: row.responseSnippet,
        error: row.error,
        durationMs: row.durationMs,
        createdAt: row.createdAt.toISOString(),
      });
      byDelivery.set(row.deliveryId, list);
    }
    return rows.flatMap((row) => {
      const event = byEvent.get(row.appEventId ?? row.eventId ?? "");
      if (!event) return [];
      return [
        {
          id: row.id,
          endpointId: row.endpointId,
          // The id receivers see (X-Webhook-Id).
          eventId: event.id,
          eventType: event.type,
          status: row.status as WebhookDeliveryStatus,
          replay: row.replay,
          attempts: byDelivery.get(row.id) ?? [],
          nextAttemptAt:
            row.status === "pending" ? iso(row.nextAttemptAt) : null,
          deliveredAt: iso(row.deliveredAt),
          createdAt: row.createdAt.toISOString(),
          payload: event.payload,
        },
      ];
    });
  }

  async function deliveryDto(id: string) {
    const [row] = await db
      .select()
      .from(deliveries)
      .where(eq(deliveries.id, id));
    if (!row) throw notFound();
    const [dto] = await deliveryDtos([row]);
    if (!dto) throw notFound();
    return dto;
  }

  /**
   * Sends one delivery and logs the attempt. A scheduled attempt counts
   * towards the retry budget and moves the schedule on; a manual one (a
   * redelivery) only records what happened.
   */
  async function attempt(
    row: DeliveryRow,
    token: string,
    manual: boolean,
    oneOff = false,
  ) {
    const held = and(
      eq(deliveries.id, row.id),
      eq(deliveries.claimToken, token),
    );
    const release = { claimToken: null, leaseUntil: null };
    const [endpoint] = await db
      .select()
      .from(endpoints)
      .where(eq(endpoints.id, row.endpointId));
    const event = endpoint ? await eventOf(row) : null;
    if (!endpoint || !event) return;
    // A test, or a form's sample: sent even while the endpoint is off.
    const test = oneOff || event.type === webhookTestEvent;
    if (!manual && !test && !endpoint.enabled) {
      await db
        .update(deliveries)
        .set({
          status: "failed",
          nextAttemptAt: null,
          lastError: "The endpoint was turned off",
          ...release,
        })
        .where(held);
      return;
    }
    const payload = event.payload;
    const body = JSON.stringify(options.beforeSend?.(payload) ?? payload);
    const timestamp = Math.floor(now().getTime() / 1000);
    const result = await sendWebhook({
      url: endpoint.url,
      body,
      headers: {
        [webhookHeaders.signature]: signatureHeader(
          endpoint.secret,
          timestamp,
          body,
        ),
        [webhookHeaders.id]: event.id,
        [webhookHeaders.event]: event.type,
        ...submissionHeader(payload),
        "user-agent": userAgent,
      },
      policy,
      timeoutMs: options.timeoutMs,
    });
    if (result.detail) refused(endpoint.id, result.detail);
    const done = now();
    // Written back only while the claim is still ours: the row is locked,
    // so the attempt number and the scheduled count can't race.
    const saved = await db.transaction(async (tx) => {
      const [current] = await tx
        .select({ attempts: deliveries.attempts })
        .from(deliveries)
        .where(held)
        .for("update");
      if (!current) return null;
      const [{ tried = 0 } = {}] = await tx
        .select({ tried: count() })
        .from(attempts)
        .where(eq(attempts.deliveryId, row.id));
      await tx.insert(attempts).values({
        id: prefixed("wha"),
        deliveryId: row.id,
        attempt: tried + 1,
        manual,
        statusCode: result.statusCode,
        responseSnippet: result.responseSnippet,
        error: result.error,
        durationMs: result.durationMs,
        createdAt: done,
      });
      const scheduled = manual ? current.attempts : current.attempts + 1;
      if (result.ok) {
        await tx
          .update(deliveries)
          .set({
            status: "delivered",
            attempts: scheduled,
            deliveredAt: done,
            nextAttemptAt: null,
            lastStatusCode: result.statusCode,
            lastError: null,
            ...release,
          })
          .where(held);
        return { scheduled, gaveUp: false };
      }
      if (manual) {
        await tx
          .update(deliveries)
          .set({
            lastStatusCode: result.statusCode,
            lastError: result.error,
            ...release,
          })
          .where(held);
        return { scheduled, gaveUp: false };
      }
      const gaveUp = test || scheduled >= webhookLimits.attempts;
      const wait = webhookBackoff[scheduled - 1] ?? webhookBackoff.at(-1) ?? 0;
      await tx
        .update(deliveries)
        .set({
          status: gaveUp ? "failed" : "pending",
          attempts: scheduled,
          nextAttemptAt: gaveUp ? null : new Date(done.getTime() + wait),
          lastStatusCode: result.statusCode,
          lastError: result.error,
          ...release,
        })
        .where(held);
      return { scheduled, gaveUp };
    });
    if (!saved) {
      logger.warn(
        { endpointId: endpoint.id, deliveryId: row.id },
        "A webhook attempt outlived its claim; its result wasn't recorded",
      );
      return;
    }
    const { scheduled, gaveUp } = saved;
    if (!result.ok && !manual && !gaveUp)
      logger.info(
        { endpointId: endpoint.id, eventType: event.type, attempt: scheduled },
        "A webhook delivery failed; it will be retried",
      );
    // An endpoint that keeps failing is turned off; a success resets it.
    // Tests don't count either way.
    if (test) return;
    if (result.ok && endpoint.failedDeliveries > 0)
      await db
        .update(endpoints)
        .set({ failedDeliveries: 0 })
        .where(eq(endpoints.id, endpoint.id));
    else if (gaveUp) {
      const [counted] = await db
        .update(endpoints)
        .set({ failedDeliveries: sql`${endpoints.failedDeliveries} + 1` })
        .where(eq(endpoints.id, endpoint.id))
        .returning({ failedDeliveries: endpoints.failedDeliveries });
      if (
        counted &&
        counted.failedDeliveries >= webhookLimits.failedDeliveries
      ) {
        await db
          .update(endpoints)
          .set({
            enabled: false,
            disabledReason: `Turned off after ${counted.failedDeliveries} deliveries in a row failed`,
            updatedAt: done,
          })
          .where(
            and(eq(endpoints.id, endpoint.id), eq(endpoints.enabled, true)),
          );
        logger.warn(
          { endpointId: endpoint.id },
          "A webhook endpoint kept failing and was turned off",
        );
      }
    }
  }

  const webhooks = {
    /** Sends what's queued now, in the background. */
    kick,

    /** Sends every due delivery once; failures wait and try again. */
    async deliver() {
      // Due by the schedule, which the app's clock wrote; the lease that
      // keeps two runs or replicas apart is on the database's clock.
      const { token, rows } = await claimDue(now());
      let sent = 0;
      await Promise.all(
        rows.map(async (row) => {
          try {
            await attempt(row, token, false);
            sent += 1;
          } catch (error) {
            failed("attempt", error);
          }
        }),
      );
      return { due: rows.length, sent };
    },

    /**
     * Once a day (claimed in job_runs, so one replica does it): delivered
     * and failed deliveries older than the retention go, with their
     * attempts, then unkeyed events nothing points at. Keyed events (the
     * "first payment" markers) are never deleted.
     */
    async prune(at = now()) {
      const day = new Date(at);
      day.setUTCHours(0, 0, 0, 0);
      const claimed = await db
        .insert(schema.jobRuns)
        .values({ name: pruneJob, lastRunAt: at })
        .onConflictDoUpdate({
          target: schema.jobRuns.name,
          set: { lastRunAt: at },
          setWhere: sql`${schema.jobRuns.lastRunAt} < ${day.toISOString()}`,
        })
        .returning({ name: schema.jobRuns.name });
      if (!claimed.length) return null;
      const cutoff = new Date(
        at.getTime() - webhookLimits.retentionDays * 24 * 60 * 60_000,
      );
      const gone = await db
        .delete(deliveries)
        .where(
          and(
            inArray(deliveries.status, ["delivered", "failed"]),
            lte(deliveries.createdAt, cutoff),
          ),
        )
        .returning({ id: deliveries.id });
      const orphans = await db
        .delete(events)
        .where(
          and(
            isNull(events.key),
            lte(events.createdAt, cutoff),
            sql`not exists (select 1 from ${deliveries} where ${deliveries.eventId} = ${events.id})`,
          ),
        )
        .returning({ id: events.id });
      return { deliveries: gone.length, events: orphans.length };
    },

    /** Viewers get each address masked; only admins see it whole. */
    async list({ full = true }: { full?: boolean } = {}) {
      const rows = await db
        .select()
        .from(endpoints)
        .orderBy(asc(endpoints.createdAt), asc(endpoints.id));
      const last = await lastDeliveries(rows.map((row) => row.id));
      return {
        endpoints: rows.map((row) => endpointDto(row, last.get(row.id), full)),
      };
    },

    async create(
      raw: WebhookEndpointCreate,
      userId: string | null,
    ): Promise<WebhookEndpointCreated> {
      const input = webhookEndpointCreateSchema.parse(raw);
      const [{ total = 0 } = {}] = await db
        .select({ total: count() })
        .from(endpoints);
      if (total >= webhookLimits.endpoints)
        throw new HTTPException(409, {
          message: `You can have up to ${webhookLimits.endpoints} webhooks`,
        });
      await checkAddress(input.url);
      const at = now();
      const [row] = await db
        .insert(endpoints)
        .values({
          id: prefixed("we"),
          url: input.url,
          description: input.description,
          events: input.events,
          formIds: input.formIds,
          secret: newSecret(),
          createdBy: userId,
          createdAt: at,
          updatedAt: at,
        })
        .returning();
      if (!row) throw new Error("Creating a webhook returned nothing");
      return { ...endpointDto(row), secret: row.secret };
    },

    async update(id: string, raw: WebhookEndpointUpdate) {
      const input = webhookEndpointUpdateSchema.parse(raw);
      const current = await findEndpoint(id);
      if (input.url !== undefined && input.url !== current.url)
        await checkAddress(input.url, id);
      const [row] = await db
        .update(endpoints)
        .set({
          ...(input.url === undefined ? {} : { url: input.url }),
          ...(input.description === undefined
            ? {}
            : { description: input.description }),
          ...(input.events === undefined ? {} : { events: input.events }),
          ...(input.formIds === undefined ? {} : { formIds: input.formIds }),
          ...(input.enabled === undefined
            ? {}
            : input.enabled
              ? { enabled: true, disabledReason: null, failedDeliveries: 0 }
              : { enabled: false }),
          updatedAt: now(),
        })
        .where(eq(endpoints.id, id))
        .returning();
      if (!row) throw notFound();
      const last = await lastDeliveries([id]);
      return endpointDto(row, last.get(id));
    },

    async remove(id: string) {
      const [row] = await db
        .delete(endpoints)
        .where(eq(endpoints.id, id))
        .returning({ id: endpoints.id });
      if (!row) throw notFound();
    },

    /** A new secret, shown once; the old one stops working at once. */
    async rollSecret(id: string): Promise<WebhookEndpointCreated> {
      const [row] = await db
        .update(endpoints)
        .set({ secret: newSecret(), updatedAt: now() })
        .where(eq(endpoints.id, id))
        .returning();
      if (!row) throw notFound();
      const last = await lastDeliveries([id]);
      return { ...endpointDto(row, last.get(id)), secret: row.secret };
    },

    /** Sends a sample event to one endpoint now, once, and logs it. */
    async test(id: string) {
      const endpoint = await findEndpoint(id);
      return sendNow(id, webhookTestEvent, {
        message:
          "A test from Admin → Integrations. Check the X-Webhook-Signature header with this endpoint's secret.",
        endpoint: { id: endpoint.id, description: endpoint.description },
      });
    },

    /**
     * A form's sample `form.submitted` (PRD 74), marked `test: true`, so a
     * Zapier or Make trigger can learn the fields before anyone fills it in.
     */
    async sampleForm(id: string, submitted: SubmittedForm) {
      await findEndpoint(id);
      return sendNow(
        id,
        "form.submitted",
        payloads.formSubmitted(submitted, true),
      );
    },

    /**
     * A deleted form leaves the endpoints scoped to it. One that heard other
     * forms too drops it; one that heard only it is turned off with the
     * reason, since an empty list would mean every form.
     */
    async formRemoved(formId: string) {
      const scoped = sql`${endpoints.formIds} @> array[${formId}]::text[]`;
      await db.transaction(async (tx) => {
        await tx
          .update(endpoints)
          .set({
            formIds: sql`array_remove(${endpoints.formIds}, ${formId})`,
            updatedAt: now(),
          })
          .where(and(scoped, sql`cardinality(${endpoints.formIds}) > 1`));
        await tx
          .update(endpoints)
          .set({
            enabled: false,
            disabledReason: "Its form was deleted",
            updatedAt: now(),
          })
          .where(and(scoped, sql`cardinality(${endpoints.formIds}) = 1`));
      });
    },

    /** The endpoints that hear a form: its own, and any for every form. */
    async forForm(formId: string, { full = true }: { full?: boolean } = {}) {
      const rows = await db
        .select()
        .from(endpoints)
        .where(and(hearsForms, hearsForm(formId)))
        .orderBy(asc(endpoints.createdAt), asc(endpoints.id));
      const last = await lastDeliveries(rows.map((row) => row.id));
      return rows.map((row) => endpointDto(row, last.get(row.id), full));
    },

    /** Where one submission's `form.submitted` went, endpoint by endpoint. */
    async forSubmission(submissionId: string) {
      const key = `form.submitted:${submissionId}`;
      return db
        .select({
          id: deliveries.id,
          endpointId: deliveries.endpointId,
          status: deliveries.status,
          attempts: deliveries.attempts,
          lastStatusCode: deliveries.lastStatusCode,
          lastError: deliveries.lastError,
          deliveredAt: deliveries.deliveredAt,
          createdAt: deliveries.createdAt,
          url: endpoints.url,
          description: endpoints.description,
        })
        .from(deliveries)
        .leftJoin(events, eq(events.id, deliveries.eventId))
        .leftJoin(outboxEvents, eq(outboxEvents.id, deliveries.appEventId))
        .innerJoin(endpoints, eq(endpoints.id, deliveries.endpointId))
        .where(or(eq(events.key, key), eq(outboxEvents.key, key)))
        .orderBy(asc(deliveries.createdAt));
    },

    /**
     * The endpoint's latest deliveries, each with every attempt. A
     * read-only account sees each one's event, status, timing and response
     * codes; what it carried and what came back can name a real person, so
     * those read "Hidden in the demo" (PRD 114).
     */
    async deliveries(id: string, privacy: Privacy = fullView) {
      await findEndpoint(id);
      const rows = await db
        .select()
        .from(deliveries)
        .where(eq(deliveries.endpointId, id))
        .orderBy(desc(deliveries.createdAt), desc(deliveries.id))
        .limit(webhookLimits.recent);
      const found = await deliveryDtos(rows);
      return {
        // A delivery is the demo's only by its own id: a sample endpoint
        // can still be sent real events, and answer with real data.
        deliveries: found.map((delivery) =>
          privacy.shows(delivery.id)
            ? delivery
            : {
                ...delivery,
                attempts: delivery.attempts.map((attempt) => ({
                  ...attempt,
                  responseSnippet: attempt.responseSnippet && hiddenInDemo,
                  error: attempt.error && hiddenInDemo,
                })),
                payload: {
                  ...delivery.payload,
                  data: { hidden: hiddenInDemo },
                },
              },
        ),
      };
    },

    /** Sends one delivery again now, whatever its state, up to a limit. */
    async redeliver(endpointId: string, deliveryId: string) {
      const [row] = await db
        .select({ id: deliveries.id })
        .from(deliveries)
        .where(
          and(
            eq(deliveries.id, deliveryId),
            eq(deliveries.endpointId, endpointId),
          ),
        );
      if (!row)
        throw new HTTPException(404, {
          message: "That delivery doesn't exist",
        });
      const [{ manual = 0 } = {}] = await db
        .select({ manual: count() })
        .from(attempts)
        .where(
          and(eq(attempts.deliveryId, deliveryId), eq(attempts.manual, true)),
        );
      if (manual >= webhookLimits.redeliveries)
        throw new HTTPException(409, {
          message: `This delivery has been redelivered ${webhookLimits.redeliveries} times, the most it allows`,
        });
      await cooldown(endpointId);
      const claim = await claimOne(deliveryId, endpointId);
      await attempt(claim.row, claim.token, true);
      return deliveryDto(deliveryId);
    },

    /**
     * Webhooks as a reader of the app's event outbox (createApp adds it):
     * the events and their payloads are the app's, documented in
     * docs/handbook/35-webhooks.md.
     */
    outbox,
  };
  return webhooks;
}
export type Webhooks = ReturnType<typeof createWebhooks>;
