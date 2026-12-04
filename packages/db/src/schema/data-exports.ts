import { sql } from "drizzle-orm";
import {
  customType,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { user } from "./auth.js";
import { organization } from "./organizations.js";

const at = (name: string) => timestamp(name, { withTimezone: true });
const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType: () => "bytea",
});

// Export your data (PRD 71): one zip a person asked for, of their own data
// or (with `organization_id`) of an organisation they own. The server builds
// it off the request path and deletes the row once `expires_at` passes, so a
// file lasts a day. Deleting the person or the organisation deletes it too.
export const dataExports = pgTable(
  "data_exports",
  {
    id: text("id").primaryKey(),
    // Who asked; for an account export, whose data it is.
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    // The organisation exported, or null for the person's own data.
    organizationId: text("organization_id").references(() => organization.id, {
      onDelete: "cascade",
    }),
    // pending, building, ready or failed (`dataExportStatuses`).
    status: text("status").default("pending").notNull(),
    // The worker holding it while it's built; another takes over after the
    // lease, so a server that stops mid-build doesn't leave it stuck.
    claimToken: text("claim_token"),
    leaseUntil: at("lease_until"),
    file: bytea("file"),
    fileName: text("file_name"),
    bytes: integer("bytes"),
    error: text("error"),
    createdAt: at("created_at").defaultNow().notNull(),
    readyAt: at("ready_at"),
    expiresAt: at("expires_at").notNull(),
  },
  (t) => [
    // One export at a time: one being built per person, and per organisation.
    uniqueIndex("data_exports_account_building")
      .on(t.userId)
      .where(
        sql`${t.organizationId} is null and ${t.status} in ('pending', 'building')`,
      ),
    uniqueIndex("data_exports_organization_building")
      .on(t.organizationId)
      .where(
        sql`${t.organizationId} is not null and ${t.status} in ('pending', 'building')`,
      ),
    index("data_exports_user_idx").on(t.userId, t.createdAt),
    index("data_exports_organization_idx").on(t.organizationId, t.createdAt),
    index("data_exports_expires_idx").on(t.expiresAt),
  ],
);
