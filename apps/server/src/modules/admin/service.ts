import {
  type AdminListQuery,
  type AdminOrganisation,
  type AdminSubscription,
  type AdminUser,
  agentProposalLimits,
  entitledStatuses,
  isContentEditor,
  type PlanId,
  type UserRole,
  userRoleSchema,
} from "@repo/contracts";
import {
  and,
  count,
  type Database,
  desc,
  eq,
  gt,
  gte,
  ilike,
  inArray,
  isNotNull,
  not,
  or,
  schema,
  sql,
} from "@repo/db";
import { HTTPException } from "hono/http-exception";
import { fullView, type Privacy, sampleRow } from "../../lib/demo-privacy.js";
import { heldNow, reportedNow } from "../comments/service.js";
import { overlayPages } from "../overlays/site.js";

const iso = (value: Date | null) => value?.toISOString() ?? null;
const day = 86_400_000;

// A search term matched anywhere in a column, with LIKE wildcards escaped.
const contains = (term: string) =>
  `%${term.replace(/[\\%_]/g, (match) => `\\${match}`)}%`;

export function createAdmin(db: Database) {
  const {
    user,
    member,
    organization,
    subscriptions,
    affiliates,
    pages,
    agentToolProposals,
  } = schema;
  const offset = (query: AdminListQuery) => (query.page - 1) * query.pageSize;

  async function countOf(
    table: Parameters<ReturnType<Database["select"]>["from"]>[0],
    where?: ReturnType<typeof eq>,
  ) {
    const [row] = await db.select({ n: count() }).from(table).where(where);
    return row?.n ?? 0;
  }

  // `reveal` is false for read-only accounts, which don't see the address
  // and browser each session signed in from, and see a real person masked
  // (PRD 114).
  async function userDetail(
    id: string,
    {
      reveal = true,
      privacy = fullView,
    }: { reveal?: boolean; privacy?: Privacy } = {},
  ) {
    const [row] = await db.select().from(user).where(eq(user.id, id));
    if (!row)
      throw new HTTPException(404, { message: "That user doesn't exist" });
    const live = and(
      eq(schema.session.userId, id),
      gt(schema.session.expiresAt, new Date()),
    );
    const [memberships, [sessions], sessionRows, [passkeys]] =
      await Promise.all([
        db
          .select({
            organisationId: organization.id,
            name: organization.name,
            slug: organization.slug,
            role: member.role,
          })
          .from(member)
          .innerJoin(organization, eq(member.organizationId, organization.id))
          .where(eq(member.userId, id))
          .orderBy(organization.name),
        db
          .select({
            active: count(),
            lastSeenAt: sql<Date | null>`max(${schema.session.updatedAt})`,
          })
          .from(schema.session)
          .where(live),
        // Never the token: revoking goes through revokeSession by id.
        db
          .select({
            id: schema.session.id,
            createdAt: schema.session.createdAt,
            updatedAt: schema.session.updatedAt,
            expiresAt: schema.session.expiresAt,
            ipAddress: schema.session.ipAddress,
            userAgent: schema.session.userAgent,
            impersonatedBy: schema.session.impersonatedBy,
          })
          .from(schema.session)
          .where(live)
          .orderBy(desc(schema.session.updatedAt), schema.session.id)
          .limit(50),
        db
          .select({ n: count() })
          .from(schema.passkey)
          .where(eq(schema.passkey.userId, id)),
      ]);
    const lastSeen = sessions?.lastSeenAt;
    return {
      id: row.id,
      name: privacy.name(row.name, row.id),
      email: privacy.email(row.email, row.id),
      emailVerified: row.emailVerified,
      role: userRoleSchema.catch("user").parse(row.role),
      canPublish: row.canPublish,
      banned: row.banned,
      banReason: row.banned ? privacy.text(row.banReason, row.id) : null,
      banExpires: row.banned ? iso(row.banExpires) : null,
      twoFactorEnabled: row.twoFactorEnabled,
      passkeys: passkeys?.n ?? 0,
      createdAt: row.createdAt.toISOString(),
      organisations: memberships.length,
      memberships: memberships.map((membership) => ({
        ...membership,
        name: privacy.name(membership.name, membership.organisationId),
        // A slug is made from the name ("jordans-team").
        slug: privacy.email(membership.slug, membership.organisationId),
      })),
      activeSessions: sessions?.active ?? 0,
      lastSeenAt: lastSeen ? new Date(lastSeen).toISOString() : null,
      sessions: sessionRows.map((session) => ({
        id: session.id,
        createdAt: session.createdAt.toISOString(),
        updatedAt: session.updatedAt.toISOString(),
        expiresAt: session.expiresAt.toISOString(),
        ipAddress: reveal ? session.ipAddress || null : null,
        userAgent: reveal ? session.userAgent || null : null,
        impersonatedBy: session.impersonatedBy,
      })),
    };
  }

  return {
    async overview() {
      const [
        users,
        admins,
        newUsers30d,
        organisations,
        activeSubscriptions,
        pastDueSubscriptions,
        affiliateCount,
        pendingApplications,
        pendingProposals,
        pendingPageEdits,
        waitingComments,
        supportOpen,
        pageCount,
        publishedPages,
      ] = await Promise.all([
        countOf(user),
        countOf(user, eq(user.role, "admin")),
        countOf(user, gt(user.createdAt, new Date(Date.now() - 30 * day))),
        countOf(organization),
        countOf(
          subscriptions,
          inArray(subscriptions.status, ["active", "trialing"]),
        ),
        countOf(subscriptions, eq(subscriptions.status, "past_due")),
        countOf(affiliates, eq(affiliates.status, "approved")),
        countOf(affiliates, eq(affiliates.status, "applied")),
        countOf(
          agentToolProposals,
          and(
            eq(agentToolProposals.status, "pending"),
            gte(
              agentToolProposals.createdAt,
              new Date(Date.now() - agentProposalLimits.days * day),
            ),
          ),
        ),
        // Agents' page edits wait in the editor (PRD 58).
        countOf(schema.pageEdits, eq(schema.pageEdits.status, "pending")),
        // Comments held for approval or reported (PRD 101, part B).
        countOf(schema.comments, or(heldNow, reportedNow)),
        // Support conversations waiting on the team (PRD 140), blocked
        // contacts' left out as the inbox leaves them.
        countOf(
          schema.supportConversations,
          and(
            eq(schema.supportConversations.status, "open"),
            sql`not exists (select 1 from ${schema.supportContacts} where ${schema.supportContacts.id} = ${schema.supportConversations.contactId} and ${schema.supportContacts.blockedAt} is not null)`,
          ),
        ),
        // Overlays (PRD 79, part C) have their own list.
        countOf(pages, not(overlayPages)),
        countOf(pages, and(isNotNull(pages.published), not(overlayPages))),
      ]);
      return {
        users,
        admins,
        newUsers30d,
        organisations,
        activeSubscriptions,
        pastDueSubscriptions,
        affiliates: affiliateCount,
        pendingApplications,
        pendingProposals: pendingProposals + pendingPageEdits,
        waitingComments,
        supportOpen,
        pages: pageCount,
        publishedPages,
      };
    },

    async users(query: AdminListQuery, privacy: Privacy = fullView) {
      const where = query.q
        ? and(
            or(
              ilike(user.email, contains(query.q)),
              ilike(user.name, contains(query.q)),
            ),
            privacy.limitsSearch(query.q) ? sampleRow(user.id) : undefined,
          )
        : undefined;
      const organisations = sql<number>`(select count(*)::int from "member" where "member"."user_id" = "user"."id")`;
      const [rows, total] = await Promise.all([
        db
          .select({
            id: user.id,
            name: user.name,
            email: user.email,
            emailVerified: user.emailVerified,
            role: user.role,
            canPublish: user.canPublish,
            banned: user.banned,
            createdAt: user.createdAt,
            organisations,
          })
          .from(user)
          .where(where)
          .orderBy(desc(user.createdAt), user.id)
          .limit(query.pageSize)
          .offset(offset(query)),
        countOf(user, where as ReturnType<typeof eq>),
      ]);
      return {
        users: rows.map(
          (row): AdminUser => ({
            ...row,
            name: privacy.name(row.name, row.id),
            email: privacy.email(row.email, row.id),
            role: userRoleSchema.catch("user").parse(row.role),
            createdAt: row.createdAt.toISOString(),
          }),
        ),
        total,
        page: query.page,
        pageSize: query.pageSize,
      };
    },

    user: userDetail,

    // Admins change other people's roles. Changing your own would let the
    // last admin lock everyone out, so it is refused. `canPublish` is a
    // content editor's (PRD 83, part B): left out it stays as it was, and
    // any other role turns it off, so it starts off again next time.
    async setRole(
      actorId: string,
      id: string,
      role: UserRole,
      canPublish?: boolean,
    ) {
      if (actorId === id)
        throw new HTTPException(409, {
          message: "Ask another admin to change your role",
        });
      const publish = isContentEditor(role) ? canPublish : false;
      const [row] = await db
        .update(user)
        .set({
          role,
          ...(publish === undefined ? {} : { canPublish: publish }),
        })
        .where(eq(user.id, id))
        .returning({ id: user.id });
      if (!row)
        throw new HTTPException(404, { message: "That user doesn't exist" });
      return userDetail(id);
    },

    /**
     * The token of one of a user's sessions, so Better Auth can revoke it
     * without the token ever reaching the browser. Null when the session
     * isn't that user's.
     */
    async sessionToken(userId: string, sessionId: string) {
      const [row] = await db
        .select({ token: schema.session.token })
        .from(schema.session)
        .where(
          and(
            eq(schema.session.id, sessionId),
            eq(schema.session.userId, userId),
          ),
        );
      return row?.token ?? null;
    },

    async organisations(query: AdminListQuery, privacy: Privacy = fullView) {
      const where = query.q
        ? and(
            or(
              ilike(organization.name, contains(query.q)),
              ilike(organization.slug, contains(query.q)),
            ),
            privacy.limitsSearch(query.q)
              ? sampleRow(organization.id)
              : undefined,
          )
        : undefined;
      // The subscription that grants a plan, else the most recent one.
      const entitled = sql.join(
        entitledStatuses.map((status) => sql`${status}`),
        sql`, `,
      );
      const latest = (column: "plan" | "status") =>
        sql<
          string | null
        >`(select "s".${sql.identifier(column)} from "subscriptions" "s" where "s"."organization_id" = "organization"."id" order by ("s"."status" in (${entitled})) desc, "s"."created_at" desc limit 1)`;
      const [rows, total] = await Promise.all([
        db
          .select({
            id: organization.id,
            name: organization.name,
            slug: organization.slug,
            createdAt: organization.createdAt,
            members: sql<number>`(select count(*)::int from "member" where "member"."organization_id" = "organization"."id")`,
            plan: latest("plan"),
            subscriptionStatus: latest("status"),
          })
          .from(organization)
          .where(where)
          .orderBy(desc(organization.createdAt), organization.id)
          .limit(query.pageSize)
          .offset(offset(query)),
        countOf(organization, where as ReturnType<typeof eq>),
      ]);
      return {
        organisations: rows.map(
          (row): AdminOrganisation => ({
            ...row,
            name: privacy.name(row.name, row.id),
            slug: privacy.email(row.slug, row.id),
            plan: row.plan as PlanId | null,
            createdAt: row.createdAt.toISOString(),
          }),
        ),
        total,
        page: query.page,
        pageSize: query.pageSize,
      };
    },

    async subscriptions(query: AdminListQuery, privacy: Privacy = fullView) {
      const where = query.q
        ? and(
            or(
              ilike(organization.name, contains(query.q)),
              ilike(subscriptions.status, contains(query.q)),
              ilike(subscriptions.plan, contains(query.q)),
            ),
            privacy.limitsSearch(query.q)
              ? sampleRow(organization.id)
              : undefined,
          )
        : undefined;
      const [rows, [totalRow]] = await Promise.all([
        db
          .select({
            id: subscriptions.id,
            organisationId: subscriptions.organizationId,
            organisationName: organization.name,
            plan: subscriptions.plan,
            status: subscriptions.status,
            cancelAtPeriodEnd: subscriptions.cancelAtPeriodEnd,
            currentPeriodEnd: subscriptions.currentPeriodEnd,
            paymentFailedAt: subscriptions.paymentFailedAt,
            createdAt: subscriptions.createdAt,
          })
          .from(subscriptions)
          .innerJoin(
            organization,
            eq(subscriptions.organizationId, organization.id),
          )
          .where(where)
          .orderBy(desc(subscriptions.createdAt), subscriptions.id)
          .limit(query.pageSize)
          .offset(offset(query)),
        db
          .select({ n: count() })
          .from(subscriptions)
          .innerJoin(
            organization,
            eq(subscriptions.organizationId, organization.id),
          )
          .where(where),
      ]);
      return {
        subscriptions: rows.map(
          (row): AdminSubscription => ({
            ...row,
            organisationName: privacy.name(
              row.organisationName,
              row.organisationId,
            ),
            plan: row.plan as PlanId | null,
            currentPeriodEnd: iso(row.currentPeriodEnd),
            paymentFailedAt: iso(row.paymentFailedAt),
            createdAt: row.createdAt.toISOString(),
          }),
        ),
        total: totalRow?.n ?? 0,
        page: query.page,
        pageSize: query.pageSize,
      };
    },
  };
}
export type Admin = ReturnType<typeof createAdmin>;
