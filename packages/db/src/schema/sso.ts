import { sql } from "drizzle-orm";
import {
  boolean,
  index,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { user } from "./auth.js";
import { organization } from "./organizations.js";

// Single sign-on providers (PRD 64), owned by Better Auth's SSO plugin. One per
// organisation, set up by an owner. `oidc_config` is the plugin's JSON,
// client secret included: the secret never leaves the server (the settings
// route answers with the client ID, which isn't secret, and "secret set").
// `require_sso` is ours: when on and the domain is verified, every new
// session for that domain must come through the provider, except for the
// organisation's owners.
export const ssoProvider = pgTable(
  "sso_provider",
  {
    id: text("id").primaryKey(),
    issuer: text("issuer").notNull(),
    oidcConfig: text("oidc_config"),
    samlConfig: text("saml_config"),
    // Who set it up. Kept when they leave; the provider is the organisation's.
    userId: text("user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    providerId: text("provider_id").notNull().unique(),
    organizationId: text("organization_id").references(() => organization.id, {
      onDelete: "cascade",
    }),
    domain: text("domain").notNull(),
    domainVerified: boolean("domain_verified").default(false).notNull(),
    requireSso: boolean("require_sso").default(false).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    // One provider per organisation.
    uniqueIndex("sso_provider_org_idx").on(t.organizationId),
    index("sso_provider_domain_idx").on(t.domain),
    // A domain is verified by one organisation at most. Parent and child
    // domains (acme.com, eng.acme.com) are refused in the SSO settings.
    uniqueIndex("sso_provider_verified_domain_idx")
      .on(t.domain)
      .where(sql`${t.domainVerified}`),
  ],
);
