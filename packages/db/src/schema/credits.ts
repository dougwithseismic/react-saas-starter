import { desc, sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { user } from "./auth.js";
import { organization } from "./organizations.js";

const at = (name: string) => timestamp(name, { withTimezone: true });

// Organisation credit wallet balance (PRD 169). Updated exclusively inside
// row-locked (`SELECT ... FOR UPDATE`) transactions so concurrent spends can
// never drive a balance below zero.
export const creditBalances = pgTable(
  "credit_balances",
  {
    organizationId: text("organization_id")
      .primaryKey()
      .references(() => organization.id, { onDelete: "cascade" }),
    balance: integer("balance").default(0).notNull(),
    lifetimeGranted: integer("lifetime_granted").default(0).notNull(),
    lifetimeSpent: integer("lifetime_spent").default(0).notNull(),
    lowBalanceThreshold: integer("low_balance_threshold").default(20).notNull(),
    lowBalanceAlertedAt: at("low_balance_alerted_at"),
    updatedAt: at("updated_at")
      .defaultNow()
      .notNull()
      .$onUpdate(() => new Date()),
  },
  (t) => [check("credit_balances_nonnegative", sql`${t.balance} >= 0`)],
);

// Append-only double-entry credit journal (PRD 169). Every grant, top-up,
// debit, refund, admin adjustment, or expiry writes one immutable row with
// optional per-organisation idempotency deduplication.
export const creditLedger = pgTable(
  "credit_ledger",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    // "grant" | "topup" | "debit" | "refund" | "adjustment" | "expire"
    kind: text("kind").notNull(),
    delta: integer("delta").notNull(),
    balanceAfter: integer("balance_after").notNull(),
    reason: text("reason").notNull(),
    idempotencyKey: text("idempotency_key"),
    actorUserId: text("actor_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    metadata: jsonb("metadata").$type<Record<string, unknown>>(),
    createdAt: at("created_at").defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("credit_ledger_org_idempotency_idx")
      .on(t.organizationId, t.idempotencyKey)
      .where(sql`${t.idempotencyKey} is not null`),
    index("credit_ledger_org_created_idx").on(
      t.organizationId,
      desc(t.createdAt),
    ),
  ],
);
