/*
 * Recommendations (PRD 100, part C2): other newsletters the creator
 * vouches for, in their order, at most a dozen. Readers reach each through
 * /api/newsletter/recommendations/<id>/go, which counts the click (link
 * scanners and previews left out) and sends them on to the address the
 * admin saved: an id is all a reader can send, so it never redirects
 * anywhere else.
 */
import {
  type AdminRecommendation,
  type PublicRecommendation,
  type RecommendationInput,
  recommendationHost,
  recommendationHref,
  recommendationInputSchema,
  recommendationLimits,
} from "@repo/contracts";
import { asc, type Database, eq, schema, sql } from "@repo/db";
import { HTTPException } from "hono/http-exception";

const { newsletterRecommendations: table } = schema;

type Row = typeof table.$inferSelect;

const admin = (row: Row): AdminRecommendation => ({
  id: row.id,
  name: row.name,
  url: row.url,
  description: row.description,
  image: row.image,
  position: row.position,
  clicks: row.clicks,
  createdAt: row.createdAt.toISOString(),
  updatedAt: row.updatedAt.toISOString(),
});

const notFound = () =>
  new HTTPException(404, { message: "That recommendation doesn't exist" });

export function createRecommendations(
  db: Database,
  { now = () => new Date() }: { now?: () => Date } = {},
) {
  const ordered = () =>
    db.select().from(table).orderBy(asc(table.position), asc(table.createdAt));
  const list = async () => ({
    recommendations: (await ordered()).map(admin),
    max: recommendationLimits.count,
  });

  return {
    list,

    /** What readers see: no address, no counts; each link through this site. */
    async publicList(): Promise<PublicRecommendation[]> {
      return (await ordered()).map((row) => ({
        id: row.id,
        name: row.name,
        description: row.description,
        image: row.image,
        host: recommendationHost(row.url),
        href: recommendationHref(row.id),
      }));
    },

    async create(input: RecommendationInput, actorId: string | null) {
      const value = recommendationInputSchema.parse(input);
      return db.transaction(async (tx) => {
        // One at a time, so two saves can't both take the last place.
        await tx.execute(
          sql`select pg_advisory_xact_lock(hashtext('newsletter_recommendations'))`,
        );
        const [count] = await tx
          .select({
            n: sql<number>`count(*)::int`,
            last: sql<number>`coalesce(max(${table.position}), -1)::int`,
          })
          .from(table);
        if ((count?.n ?? 0) >= recommendationLimits.count)
          throw new HTTPException(400, {
            message: `Keep it to ${recommendationLimits.count} recommendations: remove one first.`,
          });
        const at = now();
        const [row] = await tx
          .insert(table)
          .values({
            id: crypto.randomUUID(),
            ...value,
            position: (count?.last ?? -1) + 1,
            createdBy: actorId,
            createdAt: at,
            updatedAt: at,
          })
          .returning();
        if (!row) throw new Error("The recommendation wasn't saved");
        return admin(row);
      });
    },

    async update(id: string, input: RecommendationInput) {
      const value = recommendationInputSchema.parse(input);
      const [row] = await db
        .update(table)
        .set({ ...value, updatedAt: now() })
        .where(eq(table.id, id))
        .returning();
      if (!row) throw notFound();
      return admin(row);
    },

    async remove(id: string) {
      const gone = await db
        .delete(table)
        .where(eq(table.id, id))
        .returning({ id: table.id });
      if (!gone.length) throw notFound();
      return { ok: true as const };
    },

    /** Puts them in this order: every recommendation's id, once. */
    async reorder(ids: readonly string[]) {
      await db.transaction(async (tx) => {
        const rows = await tx
          .select({ id: table.id })
          .from(table)
          .for("update");
        const known = new Set(rows.map((row) => row.id));
        if (
          ids.length !== known.size ||
          new Set(ids).size !== ids.length ||
          ids.some((id) => !known.has(id))
        )
          throw new HTTPException(409, {
            message:
              "The list changed since you opened it. Reload and try again.",
            cause: { code: "CONFLICT" },
          });
        const at = now();
        for (const [position, id] of ids.entries())
          await tx
            .update(table)
            .set({ position, updatedAt: at })
            .where(eq(table.id, id));
      });
      return list();
    },

    /**
     * Where a reader's click goes, counted unless it's a machine's. Null
     * when the recommendation is gone.
     */
    async go(id: string, { count }: { count: boolean }) {
      const [row] = count
        ? await db
            .update(table)
            .set({ clicks: sql`${table.clicks} + 1` })
            .where(eq(table.id, id))
            .returning({ url: table.url })
        : await db
            .select({ url: table.url })
            .from(table)
            .where(eq(table.id, id));
      return row?.url ?? null;
    },
  };
}
export type Recommendations = ReturnType<typeof createRecommendations>;
