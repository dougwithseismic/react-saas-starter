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
// or (with `organization_id`) of an organisation they own, or (PRD 143) an
// admin's support export of every conversation, or (PRD 134, part B) an
// admin's zip of everything the site owns. The server builds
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
    // account, organization, support or site (`dataExportKinds`).
    kind: text("kind").default("account").notNull(),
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
    // One export at a time, by kind: one being built per person, per
    // organisation, and one support export and one site export for the
    // whole site.
    uniqueIndex("data_exports_account_building")
      .on(t.userId)
      .where(
        sql`${t.kind} = 'account' and ${t.status} in ('pending', 'building')`,
      ),
    uniqueIndex("data_exports_organization_building")
      .on(t.organizationId)
      .where(
        sql`${t.kind} = 'organization' and ${t.status} in ('pending', 'building')`,
      ),
    uniqueIndex("data_exports_support_building")
      .on(t.kind)
      .where(
        sql`${t.kind} = 'support' and ${t.status} in ('pending', 'building')`,
      ),
    uniqueIndex("data_exports_site_building")
      .on(t.kind)
      .where(
        sql`${t.kind} = 'site' and ${t.status} in ('pending', 'building')`,
      ),
    index("data_exports_user_idx").on(t.userId, t.createdAt),
    index("data_exports_organization_idx").on(t.organizationId, t.createdAt),
    index("data_exports_expires_idx").on(t.expiresAt),
  ],
);
