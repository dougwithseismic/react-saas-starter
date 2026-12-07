import { randomUUID } from "node:crypto";
import {
  type AffiliateGroup,
  type AffiliateTerms,
  type CapsInput,
  type CommissionCaps,
  type CommissionRate,
  type CouponDiscount,
  type CreateGroup,
  capCurrency,
  capsOrNull,
  type GroupRef,
  type UpdateGroup,
} from "@repo/contracts";
import {
  and,
  count,
  type Database,
  desc,
  eq,
  inArray,
  notInArray,
  schema,
} from "@repo/db";
import { HTTPException } from "hono/http-exception";

export type GroupRow = typeof schema.affiliateGroups.$inferSelect;
type Writer = Pick<Database, "select" | "insert" | "update">;

// The default group's id, as migration 0009 seeds it.
export const defaultGroupId = "default";

export const groupNotFound = () =>
  new HTTPException(404, { message: "That group doesn't exist" });
const conflict = (message: string) => new HTTPException(409, { message });

// Affiliate groups: who earns what, how they join and where links land.
// Every affiliate is in one. Rates are kept as a history, like an
// affiliate's own rate, because commissions use the rate as it stood when
// the invoice was paid.
const sameDiscount = (a: CouponDiscount | null, b: CouponDiscount | null) =>
  a?.percentOff === b?.percentOff && a?.months === b?.months;
// Caps as an admin sets them, in the program's currency (PRD 138). Neither
// amount set is no caps.
const capsFrom = (input: CapsInput | null): CommissionCaps | null =>
  capsOrNull(input && { ...input, currency: capCurrency });
const sameCaps = (a: CommissionCaps | null, b: CommissionCaps | null) =>
  a?.currency === b?.currency &&
  a?.perCustomer === b?.perCustomer &&
  a?.perMonth === b?.perMonth;

export function createGroups(
  db: Database,
  options: { terms: AffiliateTerms; now: () => Date; appOrigin: string },
) {
  const { terms, now } = options;

  // The group people join without a link or an invite.
  async function defaultGroup() {
    const [row] = await db
      .select()
      .from(schema.affiliateGroups)
      .where(eq(schema.affiliateGroups.isDefault, true))
      .limit(1);
    if (!row) throw new Error("No default affiliate group");
    return row;
  }
  async function byId(id: string) {
    const [row] = await db
      .select()
      .from(schema.affiliateGroups)
      .where(eq(schema.affiliateGroups.id, id))
      .limit(1);
    return row ?? null;
  }
  // An affiliate's group. The foreign key means it exists.
  async function of(id: string) {
    const row = await byId(id);
    if (!row) throw new Error(`Missing affiliate group ${id}`);
    return row;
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
    if (!row) throw groupNotFound();
    if (row.archivedAt) throw conflict("That group is archived");
    return row;
  }
  // The groups behind a list of affiliates' group ids, in one query.
  async function resolve(ids: string[]) {
    const wanted = [...new Set(ids)];
    const rows = wanted.length
      ? await db
          .select()
          .from(schema.affiliateGroups)
          .where(inArray(schema.affiliateGroups.id, wanted))
      : [];
    const byKey = new Map(rows.map((row) => [row.id, row]));
    return (id: string) => {
      const row = byKey.get(id);
      if (!row) throw new Error(`Missing affiliate group ${id}`);
      return row;
    };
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
  // over the program's, and the group's caps, which their own rate leaves.
  const termsFor = (row: GroupRow, own?: CommissionRate | null) => ({
    ...terms,
    ...effective(row),
    ...(own ?? {}),
    caps: capsOrNull(row.caps),
  });
  const joinLink = (row: GroupRow) =>
    row.isDefault
      ? `${options.appOrigin}/affiliates`
      : `${options.appOrigin}/affiliates?group=${encodeURIComponent(row.slug)}`;

  // Affiliates in each group now, by a status that counts (not closed).
  async function memberCounts(groupId?: string) {
    const rows = await db
      .select({ groupId: schema.affiliates.groupId, total: count() })
      .from(schema.affiliates)
      .where(
        and(
          inArray(schema.affiliates.status, ["approved", "suspended"]),
          groupId ? eq(schema.affiliates.groupId, groupId) : undefined,
        ),
      )
      .groupBy(schema.affiliates.groupId);
    return new Map(rows.map((row) => [row.groupId, row.total]));
  }
  function dto(row: GroupRow, members: number): AffiliateGroup {
    return {
      ...ref(row),
      description: row.description,
      rate: row.rate,
      cookieDays: row.cookieDays,
      applications: row.applications,
      landingPath: row.landingPath,
      maxLinks: row.maxLinks,
      couponDiscount: row.couponDiscount,
      caps: capsOrNull(row.caps),
      isDefault: row.isDefault,
      archivedAt: row.archivedAt?.toISOString() ?? null,
      members,
      joinLink: joinLink(row),
      effective: effective(row),
    };
  }

  // A change to a group's rate or caps, recorded with both as they now
  // stand, so a commission reads them together as of its payment.
  async function recordRate(
    writer: Writer,
    groupId: string,
    change: { rate: CommissionRate | null; caps: CommissionCaps | null },
    adminId: string | null,
  ) {
    await writer.insert(schema.affiliateGroupRateChanges).values({
      id: randomUUID(),
      groupId,
      rate: change.rate,
      caps: change.caps,
      changedBy: adminId,
      changedAt: now(),
    });
  }
  const sameRate = (a: CommissionRate | null, b: CommissionRate | null) =>
    a?.commissionPercent === b?.commissionPercent &&
    a?.commissionMonths === b?.commissionMonths;

  return {
    defaultGroup,
    byId,
    of,
    bySlug,
    open,
    resolve,
    ref,
    termsFor,
    dto,
    // A group with its member count, for the admin.
    async get(id: string) {
      const row = await byId(id);
      if (!row) throw groupNotFound();
      return dto(row, (await memberCounts(id)).get(id) ?? 0);
    },
    async list() {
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
    // A group's rate and cap changes, newest first, with who made them.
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
        caps: capsOrNull(change.caps),
        changedAt: change.changedAt.toISOString(),
        changedBy: change.changedBy
          ? { id: change.changedBy, name: name ?? "" }
          : null,
      }));
    },
    async create(input: CreateGroup, adminId: string) {
      const id = randomUUID();
      const caps = capsFrom(input.caps ?? null);
      await db.transaction(async (tx) => {
        // Settings left out take the columns' defaults.
        const [row] = await tx
          .insert(schema.affiliateGroups)
          .values({ id, ...input, caps })
          .onConflictDoNothing({ target: schema.affiliateGroups.slug })
          .returning({ id: schema.affiliateGroups.id });
        if (!row) throw conflict("Another group already uses that slug");
        if (input.rate || caps)
          await recordRate(tx, id, { rate: input.rate ?? null, caps }, adminId);
      });
      return id;
    },
    // Changes a group's settings. A new rate or cap applies to invoices paid
    // from now on and is kept in the history.
    async update(id: string, input: UpdateGroup, adminId: string) {
      await db.transaction(async (tx) => {
        const [row] = await tx
          .select()
          .from(schema.affiliateGroups)
          .where(eq(schema.affiliateGroups.id, id))
          .for("update")
          .limit(1);
        if (!row) throw groupNotFound();
        const rate = input.rate === undefined ? row.rate : input.rate;
        const caps =
          input.caps === undefined
            ? capsOrNull(row.caps)
            : capsFrom(input.caps);
        await tx
          .update(schema.affiliateGroups)
          .set({
            name: input.name,
            description: input.description,
            rate: input.rate,
            caps: input.caps === undefined ? undefined : caps,
            cookieDays: input.cookieDays,
            applications: input.applications,
            landingPath: input.landingPath,
            maxLinks: input.maxLinks,
            couponDiscount: input.couponDiscount,
            // Stripe coupons can't change: the next code makes a new one,
            // and codes made before keep their discount.
            ...(input.couponDiscount !== undefined &&
            !sameDiscount(row.couponDiscount, input.couponDiscount)
              ? { stripeCouponId: null }
              : {}),
          })
          .where(eq(schema.affiliateGroups.id, id));
        if (!sameRate(row.rate, rate) || !sameCaps(capsOrNull(row.caps), caps))
          await recordRate(tx, id, { rate, caps }, adminId);
      });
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
        if (!row) throw groupNotFound();
        if (row.archivedAt) throw conflict("Restore the group first");
        if (row.isDefault) return;
        // Members of the old default stay where they are, so moving the
        // default changes nobody's rate; only new affiliates join here.
        await tx
          .update(schema.affiliateGroups)
          .set({ isDefault: false })
          .where(eq(schema.affiliateGroups.isDefault, true));
        await tx
          .update(schema.affiliateGroups)
          .set({ isDefault: true })
          .where(eq(schema.affiliateGroups.id, id));
      });
    },
    // Archives a group: nobody can join or be moved into it. Only an empty
    // group, and never the default, so nobody's rate changes underneath them.
    async archive(id: string, archived: boolean) {
      const row = await byId(id);
      if (!row) throw groupNotFound();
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
