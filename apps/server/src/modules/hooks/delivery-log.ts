/*
 * The delivery log's reads (PRD 105, part B2): what the outbox's other
 * consumers did with each event. Outbound webhooks' deliveries point at
 * their event in app_events; an automation run lists the events it reacted
 * to. Reads only: each consumer writes its own rows.
 */
import type {
  AutomationRecipe,
  AutomationRunStatus,
  OutboxAutomationRun,
  OutboxDelivery,
  WebhookDeliveryStatus,
} from "@repo/contracts";
import {
  and,
  asc,
  count,
  type Database,
  eq,
  inArray,
  schema,
  sql,
} from "@repo/db";
import { maskEmailsIn } from "../../lib/demo-privacy.js";
import { endpointName } from "../webhooks/service.js";

const {
  webhookDeliveries: deliveries,
  webhookAttempts: attempts,
  webhookEndpoints: endpoints,
  automationRuns,
} = schema;

export type ConsumerTally = {
  deliveries: Record<WebhookDeliveryStatus, number>;
  /** Deliveries made by replaying the event. */
  replays: number;
  automations: number;
};

const iso = (value: Date | null) => value?.toISOString() ?? null;

export function createDeliveryLog(db: Database, now: () => Date) {
  return {
    /** Each event's deliveries by status, its replays and automation runs. */
    async tallies(eventIds: string[]) {
      const tallies = new Map<string, ConsumerTally>();
      if (!eventIds.length) return tallies;
      const tally = (id: string) => {
        let entry = tallies.get(id);
        if (!entry) {
          entry = {
            deliveries: { pending: 0, delivered: 0, failed: 0 },
            replays: 0,
            automations: 0,
          };
          tallies.set(id, entry);
        }
        return entry;
      };
      const [sent, reacted] = await Promise.all([
        db
          .select({
            eventId: deliveries.appEventId,
            status: deliveries.status,
            replay: deliveries.replay,
            total: count(),
          })
          .from(deliveries)
          .where(inArray(deliveries.appEventId, eventIds))
          .groupBy(deliveries.appEventId, deliveries.status, deliveries.replay),
        db
          .select({
            eventId: sql<string>`unnest(${automationRuns.eventIds})`,
            total: count(),
          })
          .from(automationRuns)
          .where(
            sql`${automationRuns.eventIds} && array[${sql.join(
              eventIds.map((id) => sql`${id}`),
              sql`, `,
            )}]::text[]`,
          )
          .groupBy(sql`1`),
      ]);
      for (const row of sent) {
        if (!row.eventId) continue;
        const entry = tally(row.eventId);
        const status = row.status as WebhookDeliveryStatus;
        entry.deliveries[status] = (entry.deliveries[status] ?? 0) + row.total;
        if (row.replay) entry.replays += row.total;
      }
      const wanted = new Set(eventIds);
      for (const row of reacted)
        if (wanted.has(row.eventId))
          tally(row.eventId).automations += row.total;
      return tallies;
    },

    /**
     * One event's webhook deliveries, each with every attempt, oldest
     * first. Each integration is named by its description or host, for
     * admins too (a path can carry its credential); viewers see no answers
     * or errors.
     */
    async deliveries(
      eventId: string,
      full: boolean,
    ): Promise<OutboxDelivery[]> {
      const rows = await db
        .select({
          delivery: deliveries,
          description: endpoints.description,
          url: endpoints.url,
        })
        .from(deliveries)
        .innerJoin(endpoints, eq(endpoints.id, deliveries.endpointId))
        .where(eq(deliveries.appEventId, eventId))
        .orderBy(asc(deliveries.createdAt), asc(deliveries.id));
      const tries = rows.length
        ? await db
            .select()
            .from(attempts)
            .where(
              inArray(
                attempts.deliveryId,
                rows.map((row) => row.delivery.id),
              ),
            )
            .orderBy(asc(attempts.attempt))
        : [];
      const at = now().getTime();
      return rows.map(({ delivery, description, url }) => ({
        id: delivery.id,
        endpointId: delivery.endpointId,
        endpoint: endpointName({ description, url }),
        status: delivery.status as WebhookDeliveryStatus,
        replay: delivery.replay,
        running:
          delivery.claimToken !== null &&
          delivery.leaseUntil !== null &&
          delivery.leaseUntil.getTime() > at,
        attemptCount: delivery.attempts,
        nextAttemptAt:
          delivery.status === "pending" ? iso(delivery.nextAttemptAt) : null,
        deliveredAt: iso(delivery.deliveredAt),
        createdAt: delivery.createdAt.toISOString(),
        attempts: tries
          .filter((each) => each.deliveryId === delivery.id)
          .map((each) => ({
            id: each.id,
            attempt: each.attempt,
            manual: each.manual,
            statusCode: each.statusCode,
            responseSnippet: full ? each.responseSnippet : null,
            error: full ? each.error : null,
            durationMs: each.durationMs,
            createdAt: each.createdAt.toISOString(),
          })),
      }));
    },

    /** The automation runs that reacted to one event, oldest first. */
    async automations(
      eventId: string,
      full = true,
    ): Promise<OutboxAutomationRun[]> {
      const rows = await db
        .select({
          id: automationRuns.id,
          recipe: automationRuns.recipe,
          status: automationRuns.status,
          summary: automationRuns.summary,
          createdAt: automationRuns.createdAt,
        })
        .from(automationRuns)
        .where(
          and(
            sql`${automationRuns.eventIds} @> array[${eventId}]::text[]`,
            sql`${automationRuns.status} <> 'running'`,
          ),
        )
        .orderBy(asc(automationRuns.createdAt), asc(automationRuns.id));
      return rows.map((row) => ({
        id: row.id,
        recipe: row.recipe as AutomationRecipe,
        status: row.status as AutomationRunStatus,
        // Viewers (PRD 114): a summary can name who it emailed.
        summary: full ? row.summary : maskEmailsIn(row.summary),
        createdAt: row.createdAt.toISOString(),
      }));
    },
  };
}
