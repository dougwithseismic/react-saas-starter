import { z } from "zod";
import {
  hookAttemptSchema,
  hookRunSchema,
  outboxEventSchema,
} from "./app-events.js";
import {
  automationRecipeSchema,
  automationRunStatuses,
} from "./automations.js";
import { webhookAttemptSchema, webhookDeliveryStatuses } from "./webhooks.js";

/**
 * The delivery log (PRD 105, part B2): one event from the outbox with
 * everything that consumed it. The buyer's hooks, the outbound webhooks in
 * Admin → Integrations and the automations that react to events all read
 * the same outbox, so one event shows each of them and every attempt.
 */

/** One hook's run of the event, with every attempt. */
export const outboxHookRunSchema = hookRunSchema.extend({
  attempts: z.array(hookAttemptSchema),
});
export type OutboxHookRun = z.infer<typeof outboxHookRunSchema>;

/** One webhook delivery of the event, with every attempt. */
export const outboxDeliverySchema = z.object({
  id: z.string(),
  endpointId: z.string(),
  /** The integration's description, or its address (masked for viewers). */
  endpoint: z.string(),
  status: z.enum(webhookDeliveryStatuses),
  /** Made by replaying the event. */
  replay: z.boolean(),
  /** A worker holds it right now. */
  running: z.boolean(),
  /** Scheduled attempts made; a redelivery doesn't count. */
  attemptCount: z.number().int(),
  nextAttemptAt: z.string().nullable(),
  deliveredAt: z.string().nullable(),
  createdAt: z.string(),
  /** Each try; the endpoint's answer and errors are for admins only. */
  attempts: z.array(webhookAttemptSchema),
});
export type OutboxDelivery = z.infer<typeof outboxDeliverySchema>;

/** An automation run that reacted to the event. */
export const outboxAutomationRunSchema = z.object({
  id: z.string(),
  recipe: automationRecipeSchema,
  status: z.enum(automationRunStatuses),
  summary: z.string(),
  createdAt: z.string(),
});
export type OutboxAutomationRun = z.infer<typeof outboxAutomationRunSchema>;

export const outboxEventDetailSchema = outboxEventSchema.extend({
  /** Admins only; null for viewers. */
  payload: z.record(z.string(), z.unknown()).nullable(),
  hooks: z.array(outboxHookRunSchema),
  webhooks: z.array(outboxDeliverySchema),
  automations: z.array(outboxAutomationRunSchema),
  /**
   * What Replay would do now: the hooks registered for the event and the
   * integrations that hear it (turned on, subscribed, and for a form's
   * answer, listening to that form), or why it can't run.
   */
  replay: z.object({
    hooks: z.array(z.string()),
    webhooks: z.array(z.object({ id: z.string(), endpoint: z.string() })),
    refusal: z.string().nullable(),
  }),
});
export type OutboxEventDetail = z.infer<typeof outboxEventDetailSchema>;
