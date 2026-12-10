import { z } from "zod";
import { appEvents } from "./app-events.js";

/**
 * Outbound webhooks (PRD 67): an admin adds an address in Admin →
 * Integrations (a Zapier or Make "Catch Hook", or their own server), picks
 * the events it wants, and each event is POSTed to it, signed with the
 * endpoint's secret. The payload shape is stable: see
 * docs/handbook/35-webhooks.md.
 *
 * The events offered are a subset of the app's events (PRD 105), in the
 * order Admin → Integrations lists them; each delivery's `data` is the
 * event's payload.
 */
export const webhookEventIds = [
  "user.signed_up",
  "payment.first",
  "experiment.finished",
  "enquiry.received",
  "affiliate.approved",
  "form.submitted",
  // License keys (PRD 150, part B).
  "license.activated",
  "license.deactivated",
  "license.revoked",
  "license.reinstated",
] as const satisfies readonly (keyof typeof appEvents)[];
export type WebhookEvent = (typeof webhookEventIds)[number];
export const isWebhookEvent = (name: string): name is WebhookEvent =>
  (webhookEventIds as readonly string[]).includes(name);
export const webhookEvents = Object.fromEntries(
  webhookEventIds.map((id) => [
    id,
    { label: appEvents[id].label, description: appEvents[id].description },
  ]),
) as Record<WebhookEvent, { label: string; description: string }>;
/** What the test button sends; endpoints can't subscribe to it. */
export const webhookTestEvent = "webhook.test";
export const webhookEventTypes = [...webhookEventIds, webhookTestEvent] as [
  WebhookEvent | typeof webhookTestEvent,
  ...(WebhookEvent | typeof webhookTestEvent)[],
];

export const webhookLimits = {
  /** Scheduled tries before a delivery gives up (about a day in all). */
  attempts: 8,
  /** How long an endpoint has to answer. */
  timeoutMs: 10_000,
  /** Characters of the endpoint's answer kept in the log. */
  responseSnippet: 500,
  /** Deliveries in a row that give up before the endpoint is turned off. */
  failedDeliveries: 5,
  /** Deliveries the log lists per endpoint. */
  recent: 50,
  /** Redeliveries one delivery allows. */
  redeliveries: 20,
  /** Seconds between tests or redeliveries to one endpoint. */
  manualCooldownSeconds: 5,
  /** Days a delivered or failed delivery stays in the log. */
  retentionDays: 30,
  endpoints: 20,
  url: 2_000,
  description: 200,
  /** Forms one endpoint can be limited to; none means every form. */
  forms: 50,
} as const;

/** The headers every delivery carries. */
export const webhookHeaders = {
  signature: "X-Webhook-Signature",
  id: "X-Webhook-Id",
  event: "X-Webhook-Event",
  /** `form.submitted` only: the submission, for de-duplicating. */
  submission: "X-Form-Submission-Id",
} as const;

/**
 * An http(s) address. The server only accepts https to a public address
 * (http to localhost only with WEBHOOKS_ALLOW_LOCAL in development).
 */
export const webhookUrlSchema = z
  .string()
  .trim()
  .max(webhookLimits.url)
  .refine((value) => /^https?:\/\/[^\s/]+(\/\S*)?$/i.test(value), {
    message: "Use the https:// address Zapier, Make or your server gave you",
  });

export const webhookEventListSchema = z
  .array(z.enum(webhookEventIds))
  .min(1, "Pick at least one event")
  .max(webhookEventIds.length)
  .transform((events) => [...new Set(events)]);

/** The forms a `form.submitted` endpoint hears; empty means every form. */
export const webhookFormListSchema = z
  .array(z.string().min(1).max(100))
  .max(webhookLimits.forms)
  .transform((ids) => [...new Set(ids)]);

export const webhookEndpointCreateSchema = z.object({
  url: webhookUrlSchema,
  description: z.string().trim().max(webhookLimits.description).default(""),
  events: webhookEventListSchema,
  formIds: webhookFormListSchema.default([]),
});
export type WebhookEndpointCreate = z.input<typeof webhookEndpointCreateSchema>;

export const webhookEndpointUpdateSchema = z
  .object({
    url: webhookUrlSchema.optional(),
    description: z.string().trim().max(webhookLimits.description).optional(),
    events: webhookEventListSchema.optional(),
    formIds: webhookFormListSchema.optional(),
    enabled: z.boolean().optional(),
  })
  .refine((value) => Object.values(value).some((v) => v !== undefined), {
    message: "Nothing to change",
  });
export type WebhookEndpointUpdate = z.input<typeof webhookEndpointUpdateSchema>;

export const webhookDeliveryStatuses = [
  "pending",
  "delivered",
  "failed",
] as const;
export type WebhookDeliveryStatus = (typeof webhookDeliveryStatuses)[number];

export const webhookEndpointSchema = z.object({
  id: z.string(),
  url: z.string(),
  description: z.string(),
  events: z.array(z.enum(webhookEventIds)),
  /** For `form.submitted`: the forms it hears; empty means every form. */
  formIds: z.array(z.string()),
  enabled: z.boolean(),
  /** Set when the server turned it off after deliveries kept failing. */
  disabledReason: z.string().nullable(),
  /** The secret's last characters, to tell secrets apart; never the secret. */
  secretHint: z.string(),
  lastDelivery: z
    .object({
      status: z.enum(webhookDeliveryStatuses),
      statusCode: z.number().int().nullable(),
      eventType: z.string(),
      at: z.string(),
    })
    .nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type WebhookEndpoint = z.infer<typeof webhookEndpointSchema>;

export const webhookEndpointListSchema = z.object({
  endpoints: z.array(webhookEndpointSchema),
});
export type WebhookEndpointList = z.infer<typeof webhookEndpointListSchema>;

/** Only when it's made and when it's rolled: the secret, shown once. */
export const webhookEndpointCreatedSchema = webhookEndpointSchema.extend({
  secret: z.string(),
});
export type WebhookEndpointCreated = z.infer<
  typeof webhookEndpointCreatedSchema
>;
export const webhookSecretSchema = z.object({ secret: z.string() });

export const webhookAttemptSchema = z.object({
  id: z.string(),
  attempt: z.number().int(),
  manual: z.boolean(),
  statusCode: z.number().int().nullable(),
  responseSnippet: z.string().nullable(),
  error: z.string().nullable(),
  durationMs: z.number().int(),
  createdAt: z.string(),
});
export type WebhookAttempt = z.infer<typeof webhookAttemptSchema>;

/** The body of every delivery: Stripe-style, stable across releases. */
export const webhookPayloadSchema = z.object({
  id: z.string(),
  type: z.string(),
  /** Unix seconds, like Stripe. */
  created: z.number().int(),
  data: z.record(z.string(), z.unknown()),
});
export type WebhookPayload = z.infer<typeof webhookPayloadSchema>;

export const webhookDeliverySchema = z.object({
  id: z.string(),
  endpointId: z.string(),
  eventId: z.string(),
  eventType: z.string(),
  status: z.enum(webhookDeliveryStatuses),
  /** Made by replaying the event from Admin → Developers (PRD 105). */
  replay: z.boolean(),
  attempts: z.array(webhookAttemptSchema),
  nextAttemptAt: z.string().nullable(),
  deliveredAt: z.string().nullable(),
  createdAt: z.string(),
  payload: webhookPayloadSchema,
});
export type WebhookDelivery = z.infer<typeof webhookDeliverySchema>;

export const webhookDeliveryListSchema = z.object({
  deliveries: z.array(webhookDeliverySchema),
});
export type WebhookDeliveryList = z.infer<typeof webhookDeliveryListSchema>;
