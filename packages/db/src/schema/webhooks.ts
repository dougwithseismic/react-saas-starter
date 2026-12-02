import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { user } from "./auth.js";
import { appEvents } from "./hooks.js";

const at = (name: string) => timestamp(name, { withTimezone: true });

// Outbound webhooks (PRD 67): addresses an admin adds in Admin → Integrations,
// each with the events it wants and the secret its deliveries are signed
// with. The secret is shown once and never returned again.
export const webhookEndpoints = pgTable("webhook_endpoints", {
  id: text("id").primaryKey(),
  url: text("url").notNull(),
  description: text("description").default("").notNull(),
  events: text("events").array().default([]).notNull(),
  // For form.submitted: the forms it hears (PRD 74); empty means every form.
  formIds: text("form_ids").array().default([]).notNull(),
  secret: text("secret").notNull(),
  enabled: boolean("enabled").default(true).notNull(),
  // Why the server turned it off (deliveries kept failing), or null.
  disabledReason: text("disabled_reason"),
  // Deliveries in a row that gave up; a success resets it.
  failedDeliveries: integer("failed_deliveries").default(0).notNull(),
  // The last test or redelivery (database clock), for a short cooldown.
  manualAt: at("manual_at"),
  createdBy: text("created_by").references(() => user.id, {
    onDelete: "set null",
  }),
  createdAt: at("created_at").defaultNow().notNull(),
  updatedAt: at("updated_at").defaultNow().notNull(),
});

// Before PRD 105 part B2, every event sent, with the payload exactly as
// delivered. Now events are in app_events, the outbox, and this keeps only
// tests and form samples from Admin → Integrations (sent in the request),
// deliveries an older server queued, and the "first payment" markers. The
// key, when set, makes an event happen once (an organisation's first
// payment).
export const webhookEvents = pgTable("webhook_events", {
  id: text("id").primaryKey(),
  type: text("type").notNull(),
  key: text("key").unique(),
  payload: jsonb("payload").notNull(),
  createdAt: at("created_at").defaultNow().notNull(),
});

// One event to one endpoint: queued in the same transaction as the event,
// sent by the worker, retried with backoff until it's delivered or gives up.
// Its event is in the outbox (app_events, PRD 105 part B2) or, for a test,
// a form's sample or a delivery an older server queued, in webhook_events:
// one of the two is set, never both.
export const webhookDeliveries = pgTable(
  "webhook_deliveries",
  {
    id: text("id").primaryKey(),
    endpointId: text("endpoint_id")
      .notNull()
      .references(() => webhookEndpoints.id, { onDelete: "cascade" }),
    eventId: text("event_id").references(() => webhookEvents.id, {
      onDelete: "cascade",
    }),
    appEventId: text("app_event_id").references(() => appEvents.id, {
      onDelete: "cascade",
    }),
    // Made by replaying the event from Admin → Developers: one more
    // delivery of the same event to the same endpoint, beside the first.
    replay: boolean("replay").default(false).notNull(),
    // pending, delivered or failed (gave up after the last attempt).
    status: text("status").default("pending").notNull(),
    // Scheduled attempts made; a manual redelivery doesn't count.
    attempts: integer("attempts").default(0).notNull(),
    nextAttemptAt: at("next_attempt_at").defaultNow(),
    lastStatusCode: integer("last_status_code"),
    lastError: text("last_error"),
    deliveredAt: at("delivered_at"),
    // The worker holding it: a random token and a lease on the database's
    // clock. Only the holder of the token may write the result back.
    claimToken: text("claim_token"),
    leaseUntil: at("lease_until"),
    createdAt: at("created_at").defaultNow().notNull(),
  },
  (t) => [
    unique("webhook_deliveries_endpoint_event_unique").on(
      t.endpointId,
      t.eventId,
    ),
    check(
      "webhook_deliveries_one_event",
      sql`num_nonnulls(${t.eventId}, ${t.appEventId}) = 1`,
    ),
    // One delivery per endpoint per outbox event as raised; replays add more.
    uniqueIndex("webhook_deliveries_endpoint_app_event_once")
      .on(t.endpointId, t.appEventId)
      .where(sql`not ${t.replay}`),
    // Every delivery of an outbox event: the delivery log, the cascade from
    // app_events and the outbox's prune.
    index("webhook_deliveries_app_event_idx").on(t.appEventId),
    index("webhook_deliveries_due_idx").on(t.status, t.nextAttemptAt),
    index("webhook_deliveries_endpoint_idx").on(t.endpointId, t.createdAt),
  ],
);

// Each try at a delivery, for the log: what the endpoint answered (the body
// cut short), or why it couldn't be reached, and how long it took.
export const webhookAttempts = pgTable(
  "webhook_attempts",
  {
    id: text("id").primaryKey(),
    deliveryId: text("delivery_id")
      .notNull()
      .references(() => webhookDeliveries.id, { onDelete: "cascade" }),
    attempt: integer("attempt").notNull(),
    manual: boolean("manual").default(false).notNull(),
    statusCode: integer("status_code"),
    responseSnippet: text("response_snippet"),
    error: text("error"),
    durationMs: integer("duration_ms").notNull(),
    createdAt: at("created_at").defaultNow().notNull(),
  },
  (t) => [
    unique("webhook_attempts_delivery_attempt_unique").on(
      t.deliveryId,
      t.attempt,
    ),
  ],
);
