import {
  type AdminListQuery,
  type AdminOrganisation,
  type AdminSubscription,
  type AdminUser,
  entitledStatuses,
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
  ilike,
  inArray,
  isNotNull,
  or,
  schema,
  sql,
} from "@repo/db";
import { HTTPException } from "hono/http-exception";

const iso = (value: Date | null) => value?.toISOString() ?? null;
const day = 86_400_000;

// A search term matched anywhere in a column, with LIKE wildcards escaped.
const contains = (term: string) =>
  `%${term.replace(/[\\%_]/g, (match) => `\\${match}`)}%`;

export function createAdmin(db: Database) {
  const { user, member, organization, subscriptions, affiliates, pages } =
    schema;
  const offset = (query: AdminListQuery) => (query.page - 1) * query.pageSize;

  async function countOf(
    table: Parameters<ReturnType<Database["select"]>["from"]>[0],
    where?: ReturnType<typeof eq>,
  ) {
    const [row] = await db.select({ n: count() }).from(table).where(where);
    return row?.n ?? 0;
  }

  async function userDetail(id: string) {
    const [row] = await db.select().from(user).where(eq(user.id, id));
    if (!row)
      throw new HTTPException(404, { message: "That user doesn't exist" });
    const [memberships, [sessions]] = await Promise.all([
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
        .where(
          and(
            eq(schema.session.userId, id),
            gt(schema.session.expiresAt, new Date()),
          ),
        ),
    ]);
    const lastSeen = sessions?.lastSeenAt;
    return {
      id: row.id,
      name: row.name,
      email: row.email,
      emailVerified: row.emailVerified,
      role: userRoleSchema.catch("user").parse(row.role),
      createdAt: row.createdAt.toISOString(),
      organisations: memberships.length,
      memberships,
      activeSessions: sessions?.active ?? 0,
      lastSeenAt: lastSeen ? new Date(lastSeen).toISOString() : null,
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
        countOf(pages),
        countOf(pages, isNotNull(pages.published)),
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
        pages: pageCount,
        publishedPages,
      };
    },

    async users(query: AdminListQuery) {
      const where = query.q
        ? or(
            ilike(user.email, contains(query.q)),
            ilike(user.name, contains(query.q)),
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
    // last admin lock everyone out, so it is refused.
    async setRole(actorId: string, id: string, role: UserRole) {
      if (actorId === id)
        throw new HTTPException(409, {
          message: "Ask another admin to change your role",
        });
      const [row] = await db
        .update(user)
        .set({ role })
        .where(eq(user.id, id))
        .returning({ id: user.id });
      if (!row)
        throw new HTTPException(404, { message: "That user doesn't exist" });
      return userDetail(id);
    },

    async organisations(query: AdminListQuery) {
      const where = query.q
        ? or(
            ilike(organization.name, contains(query.q)),
            ilike(organization.slug, contains(query.q)),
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
            plan: row.plan as PlanId | null,
            createdAt: row.createdAt.toISOString(),
          }),
        ),
        total,
        page: query.page,
        pageSize: query.pageSize,
      };
    },

    async subscriptions(query: AdminListQuery) {
      const where = query.q
        ? or(
            ilike(organization.name, contains(query.q)),
            ilike(subscriptions.status, contains(query.q)),
            ilike(subscriptions.plan, contains(query.q)),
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
