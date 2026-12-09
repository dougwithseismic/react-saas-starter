import { z } from "zod";

/**
 * Admin alerts (PRD 48): the moments that need an admin, posted to Slack or
 * any HTTPS webhook. Each event comes from code that already runs; admins
 * turn events off in Admin → Alerts, and new ones start on.
 */
export const alertEvents = {
  "experiment.ready": {
    label: "A test is ready to call",
    description: "A variant is clearly ahead, so you can ship it.",
  },
  "experiment.stopped": {
    label: "A test reached its scheduled stop",
    description: "It paused itself at the end you set.",
  },
  "affiliate.applied": {
    label: "Someone applied to be an affiliate",
    description: "An application is waiting for your decision.",
  },
  "agent.proposed": {
    label: "An agent is waiting for approval",
    description: "An agent asked to change something; approve or decline it.",
  },
  "payment.failed": {
    label: "A customer's payment failed",
    description: "Stripe is retrying; the customer may need a nudge.",
  },
  "comment.held": {
    label: "A comment is waiting for approval",
    description:
      "A member's comment on a lesson or post was held: their first, a blocked word or a link.",
  },
  "speed.poor": {
    label: "A page got slow for visitors",
    description:
      "A page's load time (LCP) or layout shift (CLS) was Poor for a day.",
  },
  "link.broken": {
    label: "A short link is broken",
    description:
      "A link's destination answered 404 or 5xx, or its page isn't published, or the test variant it opens ended or is gone.",
  },
} as const;
export type AlertEvent = keyof typeof alertEvents;
export const alertEventIds = Object.keys(alertEvents) as [
  AlertEvent,
  ...AlertEvent[],
];

export const alertLimits = {
  /** Posts a delivery tries before it's marked failed. */
  attempts: 5,
  /** Deliveries Admin → Alerts lists. */
  recent: 20,
} as const;

export const alertDeliveryStatuses = ["pending", "sent", "failed"] as const;

export const alertDeliverySchema = z.object({
  id: z.string(),
  event: z.enum(alertEventIds),
  title: z.string(),
  url: z.string().nullable(),
  status: z.enum(alertDeliveryStatuses),
  attempts: z.number().int(),
  lastError: z.string().nullable(),
  createdAt: z.string(),
  sentAt: z.string().nullable(),
  nextAttemptAt: z.string(),
});
export type AlertDelivery = z.infer<typeof alertDeliverySchema>;

export const alertSettingsSchema = z.object({
  /** The webhook, masked: its host and last characters, never the secret path. */
  webhook: z
    .object({
      masked: z.string(),
      kind: z.enum(["slack", "webhook"]),
    })
    .nullable(),
  events: z.array(
    z.object({
      id: z.enum(alertEventIds),
      label: z.string(),
      description: z.string(),
      on: z.boolean(),
    }),
  ),
  deliveries: z.array(alertDeliverySchema),
  /** Deliveries that gave up, of all time. */
  failed: z.number().int(),
});
export type AlertSettings = z.infer<typeof alertSettingsSchema>;

/** An HTTPS address, or "" to stop sending. */
export const alertWebhookSchema = z
  .string()
  .trim()
  .max(500)
  .refine((value) => value === "" || /^https:\/\/[^\s/]+\/\S*$/.test(value), {
    message: "Use the https:// address Slack (or your service) gave you",
  });

export const alertSettingsUpdateSchema = z
  .object({
    webhookUrl: alertWebhookSchema.optional(),
    muted: z.array(z.enum(alertEventIds)).optional(),
  })
  .refine(
    (value) => value.webhookUrl !== undefined || value.muted !== undefined,
    { message: "Nothing to change" },
  );
export type AlertSettingsUpdate = z.infer<typeof alertSettingsUpdateSchema>;

export const alertTestSchema = z.object({
  ok: z.boolean(),
  error: z.string().nullable(),
});
export type AlertTest = z.infer<typeof alertTestSchema>;
