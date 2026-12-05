import {
  entitlementsFor,
  isEntitled,
  isOpen,
  type PaywallPayer,
  resolvePlan,
} from "@repo/contracts";
import {
  and,
  asc,
  type Database,
  desc,
  eq,
  inArray,
  isNull,
  or,
  schema,
  sql,
} from "@repo/db";
import type { BillingTransaction } from "./hooks.js";
import { runningGrants, withGrant } from "./plan-grants.js";

export type SubscriptionRow = typeof schema.subscriptions.$inferSelect;

// The organisation's owners, who get billing's emails.
export function organizationOwners(db: Database, organizationId: string) {
  return db
    .select({
      id: schema.user.id,
      email: schema.user.email,
      name: schema.user.name,
    })
    .from(schema.member)
    .innerJoin(schema.user, eq(schema.user.id, schema.member.userId))
    .where(
      and(
        eq(schema.member.organizationId, organizationId),
        sql`'owner' = any(string_to_array(${schema.member.role}, ','))`,
      ),
    );
}

// The organisation's subscriptions, newest first, with the one that decides
// its plan: the live one, or else the latest so the page can say what ended.
// `plan` is what it's on: the subscription's plan, raised by a prepaid term
// a store bundle granted (PRD 93, part D2), which is `grant`.
export async function organizationSubscriptions(
  db: Database | BillingTransaction,
  organizationId: string,
) {
  const [rows, grants] = await Promise.all([
    db
      .select()
      .from(schema.subscriptions)
      .where(eq(schema.subscriptions.organizationId, organizationId))
      .orderBy(desc(schema.subscriptions.createdAt)),
    runningGrants(db, [organizationId]),
  ]);
  const current = rows.find((row) => isEntitled(row.status)) ?? rows[0] ?? null;
  const grant = grants.get(organizationId) ?? null;
  return {
    rows,
    current,
    open: rows.find((row) => isOpen(row.status)),
    grant,
    plan: withGrant(resolvePlan(current), grant),
  };
}

/** The plan rules for an organisation, for gating features in other modules. */
export async function organizationEntitlements(
  db: Database,
  organizationId: string,
) {
  const { plan } = await organizationSubscriptions(db, organizationId);
  return entitlementsFor(plan);
}

/** Whether a member's role manages the organisation (and so pays for it). */
const managerRoles = (role: string) =>
  role.split(",").some((each) => each === "owner" || each === "admin");

/**
 * The workspaces a person owns or administers, their active one first,
 * each with whether it has an open subscription: where a gift (PRD 121)
 * can go.
 */
export async function managedWorkspaces(
  db: Database,
  userId: string,
  activeOrganizationId: string | null | undefined,
) {
  const rows = await db
    .select({
      id: schema.member.organizationId,
      role: schema.member.role,
      name: schema.organization.name,
    })
    .from(schema.member)
    .innerJoin(
      schema.organization,
      eq(schema.organization.id, schema.member.organizationId),
    )
    .where(eq(schema.member.userId, userId))
    .orderBy(asc(schema.member.createdAt));
  const manages = rows
    .filter((row) => managerRoles(row.role))
    .sort(
      (a, b) =>
        Number(b.id === activeOrganizationId) -
        Number(a.id === activeOrganizationId),
    );
  return Promise.all(
    manages.map(async (row) => ({
      id: row.id,
      name: row.name,
      subscribed: Boolean((await organizationSubscriptions(db, row.id)).open),
    })),
  );
}

/**
 * The workspace a person's plan checkout bills: one they manage with no
 * open subscription, their active one first. Else why not: they manage
 * none, or each they manage already pays (its billing page). Paywalls'
 * checkout and a store bundle's plan (PRD 93, part D2) both use it, and a
 * moved subscription (PRD 100, part C3) with `fits` to pass over more.
 */
export async function payingWorkspace(
  db: Database,
  userId: string,
  activeOrganizationId: string | null | undefined,
  options: {
    fits?: (
      organizationId: string,
      subscriptions: Awaited<ReturnType<typeof organizationSubscriptions>>,
    ) => Promise<boolean>;
  } = {},
): Promise<PaywallPayer> {
  const rows = await db
    .select({
      organizationId: schema.member.organizationId,
      role: schema.member.role,
      name: schema.organization.name,
    })
    .from(schema.member)
    .innerJoin(
      schema.organization,
      eq(schema.organization.id, schema.member.organizationId),
    )
    .where(eq(schema.member.userId, userId))
    .orderBy(asc(schema.member.createdAt));
  const manages = rows
    .filter((row) => managerRoles(row.role))
    .sort(
      (a, b) =>
        Number(b.organizationId === activeOrganizationId) -
        Number(a.organizationId === activeOrganizationId),
    );
  const workspaces = rows.length;
  const first = manages[0];
  if (!first)
    return {
      workspace: null,
      workspaces,
      reason: "no-workspace",
      billing: null,
    };
  for (const row of manages) {
    const subscriptions = await organizationSubscriptions(
      db,
      row.organizationId,
    );
    if (
      !subscriptions.open &&
      (!options.fits || (await options.fits(row.organizationId, subscriptions)))
    )
      return {
        workspace: { id: row.organizationId, name: row.name },
        workspaces,
        reason: null,
        billing: null,
      };
  }
  return {
    workspace: { id: first.organizationId, name: first.name },
    workspaces,
    reason: "already-subscribed",
    billing: `/organisation/billing?organisationId=${encodeURIComponent(first.organizationId)}`,
  };
}

/**
 * Whether a checkout's buyer has had a trial's chance already: the
 * organisation has had a subscription, or another organisation the buyer
 * owns or administers has. So a new workspace doesn't bring a new trial.
 * A deleted workspace takes its subscriptions with it. One a store bundle
 * started (PRD 93, part D2) doesn't count: it had no trial.
 */
export async function hadSubscription(
  db: Database,
  organizationId: string,
  userId: string,
) {
  const managed = db
    .select({ id: schema.member.organizationId })
    .from(schema.member)
    .where(
      and(
        eq(schema.member.userId, userId),
        sql`string_to_array(${schema.member.role}, ',') && array['owner', 'admin']`,
      ),
    );
  const [row] = await db
    .select({ id: schema.subscriptions.id })
    .from(schema.subscriptions)
    .where(
      and(
        or(
          eq(schema.subscriptions.organizationId, organizationId),
          inArray(schema.subscriptions.organizationId, managed),
        ),
        isNull(schema.subscriptions.storeOrderId),
      ),
    )
    .limit(1);
  return row !== undefined;
}
