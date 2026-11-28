import { randomUUID } from "node:crypto";
import {
  type AffiliateGroup,
  type AffiliateTerms,
  type CommissionRate,
  type CreateGroup,
  type GroupRef,
  groupApplicationModeSchema,
  shortLinkPrefix,
  type UpdateGroup,
} from "@repo/contracts";
import {
  and,
  count,
  type Database,
  desc,
  eq,
  inArray,
  isNull,
  notInArray,
  or,
  schema,
  sql,
} from "@repo/db";
import { HTTPException } from "hono/http-exception";

export type GroupRow = typeof schema.affiliateGroups.$inferSelect;
type Writer = Pick<Database, "select" | "insert" | "update">;

// The default group's id. Migration 0009 creates it; `ensureDefault` puts it
// back if a test or a script cleared the table.
export const defaultGroupId = "default";
const defaultGroup = {
  id: defaultGroupId,
  slug: "default",
  name: "Everyone",
  description: "Affiliates who joined without a group link or an invite.",
  isDefault: true,
};

const notFound = () =>
  new HTTPException(404, { message: "That group doesn't exist" });
const conflict = (message: string) => new HTTPException(409, { message });

// A link a member may not point at: another short link, or the API.
export function unusableDestination(path: string) {
  return (
    path.startsWith(shortLinkPrefix) ||
    path === "/r" ||
    path === "/api" ||
    path.startsWith("/api/") ||
    path.startsWith("/api?")
  );
}
function checkLandingPath(path: string | undefined) {
  if (path !== undefined && unusableDestination(path))
    throw new HTTPException(400, {
      message: "Point it at a page, not a short link or the API",
    });
}

// Affiliate groups: who earns what, how they join and where links land.
// Rates are kept as a history, like an affiliate's own rate, because
// commissions use the rate as it stood when the invoice was paid.
export function createGroups(
  db: Database,
  options: { terms: AffiliateTerms; now: () => Date; appOrigin: string },
) {
  const { terms, now } = options;

  async function ensureDefault(writer: Writer = db) {
    const [current] = await writer
      .select()
      .from(schema.affiliateGroups)
      .where(eq(schema.affiliateGroups.isDefault, true))
      .limit(1);
    if (current) return current;
    await writer
      .insert(schema.affiliateGroups)
      .values(defaultGroup)
      .onConflictDoNothing();
    const [made] = await writer
      .select()
      .from(schema.affiliateGroups)
      .where(eq(schema.affiliateGroups.isDefault, true))
      .limit(1);
    if (made) return made;
    // A group called "default" exists but isn't the default: make it so.
    const [promoted] = await writer
      .update(schema.affiliateGroups)
      .set({ isDefault: true, archivedAt: null })
      .where(eq(schema.affiliateGroups.id, defaultGroupId))
      .returning();
    if (!promoted) throw new Error("No default affiliate group");
    return promoted;
  }

  async function byId(id: string) {
    const [row] = await db
      .select()
      .from(schema.affiliateGroups)
      .where(eq(schema.affiliateGroups.id, id))
      .limit(1);
    return row ?? null;
  }
  async function bySlug(slug: string) {
    const [row] = await db
      .select()
      .from(schema.affiliateGroups)
      .where(eq(schema.affiliateGroups.slug, slug.trim().toLowerCase()))
      .limit(1);
    return row ?? null;
  }
  // A group that can take members: it exists and isn't archived.
  async function open(id: string) {
    const row = await byId(id);
    if (!row) throw notFound();
    if (row.archivedAt) throw conflict("That group is archived");
    return row;
  }
  // The group of each given affiliate group id; null is the default.
  async function resolve(ids: (string | null)[]) {
    const fallback = await ensureDefault();
    const wanted = [
      ...new Set(ids.filter((id): id is string => id !== null)),
    ].filter((id) => id !== fallback.id);
    const rows = wanted.length
      ? await db
          .select()
          .from(schema.affiliateGroups)
          .where(inArray(schema.affiliateGroups.id, wanted))
      : [];
    const byKey = new Map(rows.map((row) => [row.id, row]));
    byKey.set(fallback.id, fallback);
    return (id: string | null) => (id && byKey.get(id)) || fallback;
  }

  const ref = (row: GroupRow): GroupRef => ({
    id: row.id,
    slug: row.slug,
    name: row.name,
  });
  const effective = (row: GroupRow) => ({
    commissionPercent: (row.rate ?? terms).commissionPercent,
    commissionMonths: (row.rate ?? terms).commissionMonths,
    cookieDays: row.cookieDays ?? terms.cookieDays,
  });
  // The terms a member of the group works to: the group's rate and cookie
  // over the program's.
  const termsFor = (row: GroupRow, own?: CommissionRate | null) => ({
    ...terms,
    ...effective(row),
    ...(own ?? {}),
  });
  const joinLink = (row: GroupRow) =>
    row.isDefault
      ? `${options.appOrigin}/affiliates`
      : `${options.appOrigin}/affiliates?group=${encodeURIComponent(row.slug)}`;

  async function memberCounts() {
    const fallback = await ensureDefault();
    const rows = await db
      .select({ groupId: schema.affiliates.groupId, total: count() })
      .from(schema.affiliates)
      .where(inArray(schema.affiliates.status, ["approved", "suspended"]))
      .groupBy(schema.affiliates.groupId);
    const counts = new Map<string, number>();
    for (const row of rows) {
      const id = row.groupId ?? fallback.id;
      counts.set(id, (counts.get(id) ?? 0) + row.total);
    }
    return counts;
  }
  function dto(row: GroupRow, members: number): AffiliateGroup {
    return {
      ...ref(row),
      description: row.description,
      rate: row.rate,
      cookieDays: row.cookieDays,
      applications: groupApplicationModeSchema.parse(row.applications),
      landingPath: row.landingPath,
      maxLinks: row.maxLinks,
      isDefault: row.isDefault,
      archivedAt: row.archivedAt?.toISOString() ?? null,
      members,
      joinLink: joinLink(row),
      effective: effective(row),
    };
  }

  async function recordRate(
    writer: Writer,
    groupId: string,
    rate: CommissionRate | null,
    adminId: string | null,
  ) {
    await writer.insert(schema.affiliateGroupRateChanges).values({
      id: randomUUID(),
      groupId,
      rate,
      changedBy: adminId,
      changedAt: now(),
    });
  }
  const sameRate = (a: CommissionRate | null, b: CommissionRate | null) =>
    a?.commissionPercent === b?.commissionPercent &&
    a?.commissionMonths === b?.commissionMonths;

  // The affiliates in a group now (null affiliates.group_id is the default).
  function memberFilter(group: GroupRow) {
    return group.isDefault
      ? or(
          eq(schema.affiliates.groupId, group.id),
          isNull(schema.affiliates.groupId),
        )
      : eq(schema.affiliates.groupId, group.id);
  }

  return {
    ensureDefault,
    byId,
    bySlug,
    open,
    resolve,
    ref,
    termsFor,
    effective,
    joinLink,
    memberFilter,
    dto,
    async get(id: string) {
      await ensureDefault();
      const row = await byId(id);
      if (!row) throw notFound();
      return dto(row, (await memberCounts()).get(row.id) ?? 0);
    },
    async list() {
      await ensureDefault();
      const [rows, counts] = await Promise.all([
        db
          .select()
          .from(schema.affiliateGroups)
          .orderBy(
            desc(schema.affiliateGroups.isDefault),
            schema.affiliateGroups.name,
          ),
        memberCounts(),
      ]);
      return rows
        .sort(
          (a, b) =>
            Number(Boolean(a.archivedAt)) - Number(Boolean(b.archivedAt)),
        )
        .map((row) => dto(row, counts.get(row.id) ?? 0));
    },
    // A group's rate changes, newest first, with who made them.
    async rateHistory(groupId: string) {
      const rows = await db
        .select({
          change: schema.affiliateGroupRateChanges,
          name: schema.user.name,
        })
        .from(schema.affiliateGroupRateChanges)
        .leftJoin(
          schema.user,
          eq(schema.user.id, schema.affiliateGroupRateChanges.changedBy),
        )
        .where(eq(schema.affiliateGroupRateChanges.groupId, groupId))
        .orderBy(desc(schema.affiliateGroupRateChanges.changedAt));
      return rows.map(({ change, name }) => ({
        id: change.id,
        rate: change.rate,
        changedAt: change.changedAt.toISOString(),
        changedBy: change.changedBy
          ? { id: change.changedBy, name: name ?? "" }
          : null,
      }));
    },
    async create(input: CreateGroup, adminId: string) {
      checkLandingPath(input.landingPath);
      await ensureDefault();
      const id = randomUUID();
      await db.transaction(async (tx) => {
        const [row] = await tx
          .insert(schema.affiliateGroups)
          .values({
            id,
            slug: input.slug,
            name: input.name,
            description: input.description ?? "",
            rate: input.rate ?? null,
            cookieDays: input.cookieDays ?? null,
            applications: input.applications ?? "review",
            landingPath: input.landingPath ?? "/",
            maxLinks: input.maxLinks ?? 10,
          })
          .onConflictDoNothing({ target: schema.affiliateGroups.slug })
          .returning({ id: schema.affiliateGroups.id });
        if (!row) throw conflict("Another group already uses that slug");
        if (input.rate) await recordRate(tx, id, input.rate, adminId);
      });
      return this.get(id);
    },
    // Changes a group's settings. A new rate applies to invoices paid from
    // now on and is kept in the history.
    async update(id: string, input: UpdateGroup, adminId: string) {
      checkLandingPath(input.landingPath);
      await db.transaction(async (tx) => {
        const [row] = await tx
          .select()
          .from(schema.affiliateGroups)
          .where(eq(schema.affiliateGroups.id, id))
          .for("update")
          .limit(1);
        if (!row) throw notFound();
        await tx
          .update(schema.affiliateGroups)
          .set({
            name: input.name,
            description: input.description,
            rate: input.rate,
            cookieDays: input.cookieDays,
            applications: input.applications,
            landingPath: input.landingPath,
            maxLinks: input.maxLinks,
          })
          .where(eq(schema.affiliateGroups.id, id));
        if (input.rate !== undefined && !sameRate(row.rate, input.rate))
          await recordRate(tx, id, input.rate, adminId);
      });
      return this.get(id);
    },
    // Makes a group the one people join without a link or an invite.
    async makeDefault(id: string) {
      await db.transaction(async (tx) => {
        const [row] = await tx
          .select()
          .from(schema.affiliateGroups)
          .where(eq(schema.affiliateGroups.id, id))
          .for("update")
          .limit(1);
        if (!row) throw notFound();
        if (row.archivedAt) throw conflict("Restore the group first");
        if (row.isDefault) return;
        const [previous] = await tx
          .select({ id: schema.affiliateGroups.id })
          .from(schema.affiliateGroups)
          .where(eq(schema.affiliateGroups.isDefault, true))
          .limit(1);
        // Affiliates on "no group" stay with the group they were in, so
        // moving the default doesn't change anyone's rate. Those without a
        // membership history get one from the start, since commissions read
        // "no membership" as the default group.
        if (previous) {
          await tx.execute(sql`
            insert into ${schema.affiliateGroupMemberships}
              (id, affiliate_id, group_id, changed_at)
            select gen_random_uuid()::text, a.id, ${previous.id}, to_timestamp(0)
            from ${schema.affiliates} a
            where (a.group_id = ${previous.id} or a.group_id is null)
              and not exists (
                select 1 from ${schema.affiliateGroupMemberships} m
                where m.affiliate_id = a.id
              )`);
          await tx
            .update(schema.affiliates)
            .set({ groupId: previous.id })
            .where(isNull(schema.affiliates.groupId));
          await tx
            .update(schema.affiliateGroups)
            .set({ isDefault: false })
            .where(eq(schema.affiliateGroups.id, previous.id));
        }
        await tx
          .update(schema.affiliateGroups)
          .set({ isDefault: true })
          .where(eq(schema.affiliateGroups.id, id));
      });
      return this.get(id);
    },
    // Archives a group: nobody can join or be moved into it. Only an empty
    // group, and never the default, so nobody's rate changes underneath them.
    async archive(id: string, archived: boolean) {
      const row = await byId(id);
      if (!row) throw notFound();
      if (archived) {
        if (row.isDefault)
          throw conflict("Make another group the default first");
        const [members] = await db
          .select({ total: count() })
          .from(schema.affiliates)
          .where(
            and(
              eq(schema.affiliates.groupId, id),
              notInArray(schema.affiliates.status, ["closed", "rejected"]),
            ),
          );
        if ((members?.total ?? 0) > 0)
          throw conflict("Move the group's affiliates to another group first");
      }
      await db
        .update(schema.affiliateGroups)
        .set({ archivedAt: archived ? now() : null })
        .where(eq(schema.affiliateGroups.id, id));
      return this.get(id);
    },
    // Puts an affiliate in a group from now on, keeping the history.
    async move(
      writer: Writer,
      affiliateId: string,
      groupId: string,
      adminId: string | null,
    ) {
      await writer
        .update(schema.affiliates)
        .set({ groupId })
        .where(eq(schema.affiliates.id, affiliateId));
      await writer.insert(schema.affiliateGroupMemberships).values({
        id: randomUUID(),
        affiliateId,
        groupId,
        changedBy: adminId,
        changedAt: now(),
      });
    },
  };
}
export type Groups = ReturnType<typeof createGroups>;
