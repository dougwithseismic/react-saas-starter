/*
 * Self-serve organisation outbound webhooks (PRD 164).
 *
 * Reuses the SSRF address guard (`resolveTarget`) and pinned signed HTTP
 * sender (`sendWebhook`, `signatureHeader`) from `modules/webhooks/` so
 * customer-supplied URLs can never reach private/loopback networks (unless
 * `allowLocal` is explicitly enabled in local dev/tests).
 */
import { randomBytes, randomUUID } from "node:crypto";
import {
  type OrgWebhookDelivery,
  type OrgWebhookDeliveryStatus,
  type OrgWebhookEndpoint,
  type OrgWebhookEndpointCreate,
  type OrgWebhookEndpointCreated,
  type OrgWebhookEndpointUpdate,
  type OrgWebhookEvent,
  type OrgWebhookSecret,
  orgWebhookDeliveryStatuses,
  orgWebhookEndpointCreateSchema,
  orgWebhookEndpointUpdateSchema,
  orgWebhookEvents,
  orgWebhookLimits,
  webhookHeaders,
} from "@repo/contracts";
import {
  and,
  asc,
  count,
  type Database,
  desc,
  eq,
  lte,
  schema,
} from "@repo/db";
import { HTTPException } from "hono/http-exception";
import type { Logger } from "../../lib/logger.js";
import type { BillingHooks } from "../billing/hooks.js";
import {
  type AddressPolicy,
  type Lookup,
  resolveTarget,
  WebhookAddressError,
} from "../webhooks/address.js";
import { sendWebhook, signatureHeader } from "../webhooks/send.js";

const { orgWebhookEndpoints: endpoints, orgWebhookDeliveries: deliveries } =
  schema;

type EndpointRow = typeof endpoints.$inferSelect;
type DeliveryRow = typeof deliveries.$inferSelect;

/** Exponential retry backoff delays after each failed attempt (5 retries). */
export const orgWebhookRetryDelaysMs: readonly number[] = [
  60_000, // 1 min
  5 * 60_000, // 5 min
  30 * 60_000, // 30 min
  2 * 60 * 60_000, // 2 hours
  6 * 60 * 60_000, // 6 hours
];

export type OrgWebhooksOptions = {
  allowLocal?: boolean;
  lookup?: Lookup;
  timeoutMs?: number;
  userAgent?: string;
  retryDelaysMs?: readonly number[];
  now?: () => Date;
  logger?: Pick<Logger, "warn" | "info">;
};

function generateSecret(): string {
  return `whsec_org_${randomBytes(24).toString("hex")}`;
}

function secretHintOf(secret: string): string {
  return `whsec_org_…${secret.slice(-4)}`;
}

function toEndpointDto(row: EndpointRow): OrgWebhookEndpoint {
  const events = row.events.filter((event): event is OrgWebhookEvent =>
    (orgWebhookEvents as readonly string[]).includes(event),
  );
  return {
    id: row.id,
    organizationId: row.organizationId,
    url: row.url,
    description: row.description,
    events,
    enabled: row.enabled,
    secretHint: secretHintOf(row.secret),
    createdBy: row.createdBy,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function toDeliveryDto(row: DeliveryRow): OrgWebhookDelivery {
  const status: OrgWebhookDeliveryStatus = (
    orgWebhookDeliveryStatuses as readonly string[]
  ).includes(row.status)
    ? (row.status as OrgWebhookDeliveryStatus)
    : "failed";
  const payload =
    row.payload &&
    typeof row.payload === "object" &&
    !Array.isArray(row.payload)
      ? (row.payload as Record<string, unknown>)
      : {};
  return {
    id: row.id,
    endpointId: row.endpointId,
    organizationId: row.organizationId,
    event: row.event,
    eventId: row.eventId,
    payload,
    status,
    attempts: row.attempts,
    responseStatus: row.responseStatus,
    responseBody: row.responseBody,
    error: row.error,
    nextAttemptAt: row.nextAttemptAt ? row.nextAttemptAt.toISOString() : null,
    deliveredAt: row.deliveredAt ? row.deliveredAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  };
}

export function createOrgWebhooks(
  db: Database,
  options: OrgWebhooksOptions = {},
) {
  const now = options.now ?? (() => new Date());
  const logger = options.logger ?? { warn() {}, info() {} };
  const policy: AddressPolicy = {
    allowLocal: options.allowLocal ?? false,
    lookup: options.lookup,
  };
  const timeoutMs = options.timeoutMs ?? orgWebhookLimits.timeoutMs;
  const userAgent = options.userAgent ?? "Starter-Org-Webhooks/1.0";
  const retryDelaysMs = options.retryDelaysMs ?? orgWebhookRetryDelaysMs;

  let kicking = false;

  async function checkAddress(url: string) {
    try {
      await resolveTarget(url, policy);
    } catch (error) {
      if (error instanceof WebhookAddressError) {
        logger.warn(
          { detail: error.detail },
          "Refused organisation webhook address",
        );
        throw new HTTPException(400, { message: error.message });
      }
      throw new HTTPException(400, {
        message: "We can't send to that address. Use a public https:// address",
      });
    }
  }

  async function listEndpoints(
    organizationId: string,
  ): Promise<OrgWebhookEndpoint[]> {
    const rows = await db
      .select()
      .from(endpoints)
      .where(eq(endpoints.organizationId, organizationId))
      .orderBy(desc(endpoints.createdAt));
    return rows.map(toEndpointDto);
  }

  async function createEndpoint(
    organizationId: string,
    createdBy: string | null,
    rawInput: OrgWebhookEndpointCreate,
  ): Promise<OrgWebhookEndpointCreated> {
    const parsed = orgWebhookEndpointCreateSchema.parse(rawInput);
    const [existing] = await db
      .select({ total: count() })
      .from(endpoints)
      .where(eq(endpoints.organizationId, organizationId));
    if ((existing?.total ?? 0) >= orgWebhookLimits.maxEndpoints)
      throw new HTTPException(409, {
        message: `An organisation can have at most ${orgWebhookLimits.maxEndpoints} webhook endpoints`,
      });
    await checkAddress(parsed.url);

    const current = now();
    const secret = generateSecret();
    const [inserted] = await db
      .insert(endpoints)
      .values({
        id: `owh_${randomUUID()}`,
        organizationId,
        url: parsed.url,
        description: parsed.description,
        secret,
        events: parsed.events,
        enabled: true,
        createdBy,
        createdAt: current,
        updatedAt: current,
      })
      .returning();
    if (!inserted)
      throw new HTTPException(500, {
        message: "Couldn't create webhook endpoint",
      });
    return { ...toEndpointDto(inserted), secret };
  }

  async function updateEndpoint(
    organizationId: string,
    endpointId: string,
    rawInput: OrgWebhookEndpointUpdate,
  ): Promise<OrgWebhookEndpoint> {
    const parsed = orgWebhookEndpointUpdateSchema.parse(rawInput);
    const [existing] = await db
      .select()
      .from(endpoints)
      .where(
        and(
          eq(endpoints.id, endpointId),
          eq(endpoints.organizationId, organizationId),
        ),
      )
      .limit(1);
    if (!existing)
      throw new HTTPException(404, { message: "Webhook endpoint not found" });

    if (parsed.url !== undefined && parsed.url !== existing.url)
      await checkAddress(parsed.url);

    const [updated] = await db
      .update(endpoints)
      .set({
        ...(parsed.url !== undefined ? { url: parsed.url } : {}),
        ...(parsed.description !== undefined
          ? { description: parsed.description }
          : {}),
        ...(parsed.events !== undefined ? { events: parsed.events } : {}),
        ...(parsed.enabled !== undefined ? { enabled: parsed.enabled } : {}),
        updatedAt: now(),
      })
      .where(
        and(
          eq(endpoints.id, endpointId),
          eq(endpoints.organizationId, organizationId),
        ),
      )
      .returning();
    if (!updated)
      throw new HTTPException(404, { message: "Webhook endpoint not found" });
    return toEndpointDto(updated);
  }

  async function deleteEndpoint(
    organizationId: string,
    endpointId: string,
  ): Promise<{ deleted: true }> {
    const deleted = await db
      .delete(endpoints)
      .where(
        and(
          eq(endpoints.id, endpointId),
          eq(endpoints.organizationId, organizationId),
        ),
      )
      .returning({ id: endpoints.id });
    if (!deleted.length)
      throw new HTTPException(404, { message: "Webhook endpoint not found" });
    return { deleted: true };
  }

  async function rotateSecret(
    organizationId: string,
    endpointId: string,
  ): Promise<OrgWebhookSecret> {
    const secret = generateSecret();
    const [updated] = await db
      .update(endpoints)
      .set({ secret, updatedAt: now() })
      .where(
        and(
          eq(endpoints.id, endpointId),
          eq(endpoints.organizationId, organizationId),
        ),
      )
      .returning({ id: endpoints.id });
    if (!updated)
      throw new HTTPException(404, { message: "Webhook endpoint not found" });
    return { secret, secretHint: secretHintOf(secret) };
  }

  async function deliverRow(
    delivery: DeliveryRow,
    endpoint: EndpointRow,
    { retryOnFailure }: { retryOnFailure: boolean },
  ): Promise<OrgWebhookDelivery> {
    const current = now();
    const timestamp = Math.floor(current.getTime() / 1000);
    const body = JSON.stringify(delivery.payload);
    const headers: Record<string, string> = {
      [webhookHeaders.signature]: signatureHeader(
        endpoint.secret,
        timestamp,
        body,
      ),
      [webhookHeaders.event]: delivery.event,
      [webhookHeaders.id]: delivery.eventId,
      "User-Agent": userAgent,
    };

    const result = await sendWebhook({
      url: endpoint.url,
      body,
      headers,
      policy,
      timeoutMs,
    });
    if (result.detail)
      logger.warn(
        {
          deliveryId: delivery.id,
          endpointId: endpoint.id,
          detail: result.detail,
        },
        "Organisation webhook delivery address refused",
      );

    const nextAttempts = delivery.attempts + 1;
    let status: OrgWebhookDeliveryStatus;
    let nextAttemptAt: Date | null = null;
    let deliveredAt: Date | null = delivery.deliveredAt;

    if (result.ok) {
      status = "delivered";
      deliveredAt = now();
    } else if (
      retryOnFailure &&
      nextAttempts < orgWebhookLimits.maxAttempts &&
      retryDelaysMs[nextAttempts - 1] !== undefined
    ) {
      status = "pending";
      const delay = retryDelaysMs[nextAttempts - 1] ?? 60_000;
      nextAttemptAt = new Date(now().getTime() + delay);
    } else {
      status = "failed";
    }

    const [updated] = await db
      .update(deliveries)
      .set({
        status,
        attempts: nextAttempts,
        responseStatus: result.statusCode,
        responseBody: result.responseSnippet,
        error: result.error,
        nextAttemptAt,
        deliveredAt,
      })
      .where(eq(deliveries.id, delivery.id))
      .returning();
    return toDeliveryDto(updated ?? delivery);
  }

  /**
   * Enqueues deliveries for all enabled endpoints of `organizationId` that
   * subscribe to `event`, then performs immediate best-effort delivery with
   * exponential retry scheduling on failure. Never throws into callers.
   */
  async function dispatch(
    organizationId: string,
    event: OrgWebhookEvent,
    data: Record<string, unknown>,
  ): Promise<OrgWebhookDelivery[]> {
    try {
      const matched = (
        await db
          .select()
          .from(endpoints)
          .where(
            and(
              eq(endpoints.organizationId, organizationId),
              eq(endpoints.enabled, true),
            ),
          )
      ).filter((endpoint) => endpoint.events.includes(event));
      if (!matched.length) return [];

      const current = now();
      const eventId = `oevt_${randomUUID()}`;
      const envelope: Record<string, unknown> = {
        id: eventId,
        type: event,
        created: Math.floor(current.getTime() / 1000),
        organizationId,
        data,
      };

      const inserted = await db
        .insert(deliveries)
        .values(
          matched.map((endpoint) => ({
            id: `odlv_${randomUUID()}`,
            endpointId: endpoint.id,
            organizationId,
            event,
            eventId,
            payload: envelope,
            status: "pending",
            attempts: 0,
            nextAttemptAt: current,
            createdAt: current,
          })),
        )
        .returning();

      const byId = new Map(matched.map((endpoint) => [endpoint.id, endpoint]));
      const results = await Promise.all(
        inserted.map(async (row) => {
          const endpoint = byId.get(row.endpointId);
          if (!endpoint) return toDeliveryDto(row);
          return deliverRow(row, endpoint, { retryOnFailure: true });
        }),
      );
      return results;
    } catch (error) {
      logger.warn(
        {
          organizationId,
          event,
          errorName: error instanceof Error ? error.name : "Error",
        },
        "Dispatching organisation webhook failed",
      );
      return [];
    }
  }

  /** Sends a single `test.ping` event immediately to the endpoint. */
  async function test(
    organizationId: string,
    endpointId: string,
  ): Promise<OrgWebhookDelivery> {
    const [endpoint] = await db
      .select()
      .from(endpoints)
      .where(
        and(
          eq(endpoints.id, endpointId),
          eq(endpoints.organizationId, organizationId),
        ),
      )
      .limit(1);
    if (!endpoint)
      throw new HTTPException(404, { message: "Webhook endpoint not found" });

    const current = now();
    const eventId = `oevt_${randomUUID()}`;
    const envelope: Record<string, unknown> = {
      id: eventId,
      type: "test.ping",
      created: Math.floor(current.getTime() / 1000),
      organizationId,
      data: {
        message: "Test ping from organisation webhooks",
        endpoint: {
          id: endpoint.id,
          url: endpoint.url,
          description: endpoint.description,
        },
      },
    };
    const [inserted] = await db
      .insert(deliveries)
      .values({
        id: `odlv_${randomUUID()}`,
        endpointId: endpoint.id,
        organizationId,
        event: "test.ping",
        eventId,
        payload: envelope,
        status: "pending",
        attempts: 0,
        nextAttemptAt: null,
        createdAt: current,
      })
      .returning();
    if (!inserted)
      throw new HTTPException(500, { message: "Couldn't queue test ping" });

    return deliverRow(inserted, endpoint, { retryOnFailure: false });
  }

  async function listDeliveries(
    organizationId: string,
    endpointId?: string,
  ): Promise<OrgWebhookDelivery[]> {
    if (endpointId) {
      const [endpoint] = await db
        .select({ id: endpoints.id })
        .from(endpoints)
        .where(
          and(
            eq(endpoints.id, endpointId),
            eq(endpoints.organizationId, organizationId),
          ),
        )
        .limit(1);
      if (!endpoint)
        throw new HTTPException(404, { message: "Webhook endpoint not found" });
    }
    const rows = await db
      .select()
      .from(deliveries)
      .where(
        endpointId
          ? and(
              eq(deliveries.organizationId, organizationId),
              eq(deliveries.endpointId, endpointId),
            )
          : eq(deliveries.organizationId, organizationId),
      )
      .orderBy(desc(deliveries.createdAt))
      .limit(orgWebhookLimits.recentDeliveries);
    return rows.map(toDeliveryDto);
  }

  async function retryDelivery(
    organizationId: string,
    deliveryId: string,
    endpointId?: string,
  ): Promise<OrgWebhookDelivery> {
    const [delivery] = await db
      .select()
      .from(deliveries)
      .where(
        endpointId
          ? and(
              eq(deliveries.id, deliveryId),
              eq(deliveries.organizationId, organizationId),
              eq(deliveries.endpointId, endpointId),
            )
          : and(
              eq(deliveries.id, deliveryId),
              eq(deliveries.organizationId, organizationId),
            ),
      )
      .limit(1);
    if (!delivery)
      throw new HTTPException(404, { message: "Webhook delivery not found" });

    const [endpoint] = await db
      .select()
      .from(endpoints)
      .where(eq(endpoints.id, delivery.endpointId))
      .limit(1);
    if (!endpoint)
      throw new HTTPException(404, { message: "Webhook endpoint not found" });

    return deliverRow(delivery, endpoint, { retryOnFailure: false });
  }

  /** Processes due pending retries across all organisations. */
  async function kick(): Promise<number> {
    if (kicking) return 0;
    kicking = true;
    try {
      const due = await db
        .select({ delivery: deliveries, endpoint: endpoints })
        .from(deliveries)
        .innerJoin(endpoints, eq(endpoints.id, deliveries.endpointId))
        .where(
          and(
            eq(deliveries.status, "pending"),
            lte(deliveries.nextAttemptAt, now()),
          ),
        )
        .orderBy(asc(deliveries.nextAttemptAt))
        .limit(25);
      let processed = 0;
      for (const { delivery, endpoint } of due) {
        if (!endpoint.enabled) {
          await db
            .update(deliveries)
            .set({
              status: "failed",
              error: "Endpoint is disabled",
              nextAttemptAt: null,
            })
            .where(eq(deliveries.id, delivery.id));
          processed += 1;
          continue;
        }
        await deliverRow(delivery, endpoint, { retryOnFailure: true });
        processed += 1;
      }
      return processed;
    } finally {
      kicking = false;
    }
  }

  /** Billing listener: dispatches `billing.plan_changed` after commit. */
  const hooks: BillingHooks = {
    planChanged: [
      async (event, _tx, ctx) => {
        ctx.afterCommit(() => {
          void dispatch(event.organizationId, "billing.plan_changed", {
            organizationId: event.organizationId,
            from: event.from,
            to: event.to,
          });
        });
      },
    ],
  };

  return {
    listEndpoints,
    createEndpoint,
    updateEndpoint,
    deleteEndpoint,
    rotateSecret,
    dispatch,
    test,
    listDeliveries,
    retryDelivery,
    kick,
    hooks,
  };
}

export type OrgWebhooks = ReturnType<typeof createOrgWebhooks>;
