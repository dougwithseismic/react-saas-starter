import { randomUUID } from "node:crypto";
import {
  type AffiliateLink,
  type CreateLink,
  linkKeySchema,
  shortLinkPrefix,
  type TagStats,
} from "@repo/contracts";
import { and, count, type Database, desc, eq, isNull, schema } from "@repo/db";
import { HTTPException } from "hono/http-exception";
import { type Groups, unusableDestination } from "./groups.js";

const notFound = () =>
  new HTTPException(404, { message: "That link doesn't exist" });
const conflict = (message: string) => new HTTPException(409, { message });

// Crawlers and link previews follow short links too. They are sent on, but
// not counted as visits and given no cookie.
const bots =
  /bot|crawl|spider|slurp|facebookexternalhit|embedly|preview|whatsapp|telegram|discord|slack|skype|vkshare|pinterest|bitly|curl|wget|python-requests|go-http-client|okhttp/i;
export function isBot(userAgent: string | undefined) {
  return Boolean(userAgent && bots.test(userAgent));
}

function isUnique(error: unknown) {
  const cause =
    typeof error === "object" && error && "cause" in error
      ? error.cause
      : error;
  return (
    typeof cause === "object" &&
    cause !== null &&
    "code" in cause &&
    cause.code === "23505"
  );
}

// Short links: /r/<key> lands on a path on the site and counts under the key
// as the campaign tag, so a link's numbers are its tag's numbers. /r/<code>
// is every affiliate's main link, landing on their group's landing page.
export function createLinks(
  db: Database,
  options: { appOrigin: string; groups: Groups },
) {
  const url = (key: string) =>
    `${options.appOrigin}${shortLinkPrefix}${encodeURIComponent(key)}`;

  function dto(
    row: typeof schema.affiliateLinks.$inferSelect,
    tags: TagStats[],
  ): AffiliateLink {
    const stats = tags.find((tag) => tag.tag === row.key);
    return {
      id: row.id,
      key: row.key,
      url: url(row.key),
      destination: row.destination,
      createdAt: row.createdAt.toISOString(),
      visits: stats?.visits ?? 0,
      signups: stats?.signups ?? 0,
      customers: stats?.customers ?? 0,
      earnings: stats?.earnings ?? [],
    };
  }

  async function owned(affiliateId: string, linkId: string) {
    const [row] = await db
      .select()
      .from(schema.affiliateLinks)
      .where(
        and(
          eq(schema.affiliateLinks.id, linkId),
          eq(schema.affiliateLinks.affiliateId, affiliateId),
          isNull(schema.affiliateLinks.deletedAt),
        ),
      )
      .limit(1);
    if (!row) throw notFound();
    return row;
  }
  function checkDestination(destination: string) {
    if (unusableDestination(destination))
      throw new HTTPException(400, {
        message: "Point it at a page, not a short link or the API",
      });
  }

  return {
    url,
    // Whether a key is free: no link, live or deleted, and no affiliate code
    // uses it.
    async keyTaken(key: string) {
      const [link] = await db
        .select({ id: schema.affiliateLinks.id })
        .from(schema.affiliateLinks)
        .where(eq(schema.affiliateLinks.key, key))
        .limit(1);
      if (link) return true;
      const [code] = await db
        .select({ id: schema.affiliates.id })
        .from(schema.affiliates)
        .where(eq(schema.affiliates.code, key))
        .limit(1);
      return Boolean(code);
    },
    // An affiliate's live links, newest first, with each one's numbers.
    async list(affiliateId: string, tags: TagStats[]) {
      const rows = await db
        .select()
        .from(schema.affiliateLinks)
        .where(
          and(
            eq(schema.affiliateLinks.affiliateId, affiliateId),
            isNull(schema.affiliateLinks.deletedAt),
          ),
        )
        .orderBy(desc(schema.affiliateLinks.createdAt));
      return rows.map((row) => dto(row, tags));
    },
    // Makes a link. `max` is the group's limit for links an affiliate makes
    // themselves; null when an admin makes it.
    async create(
      affiliateId: string,
      input: CreateLink,
      by: { userId: string; max: number | null },
    ) {
      checkDestination(input.destination);
      if (by.max !== null) {
        const [made] = await db
          .select({ total: count() })
          .from(schema.affiliateLinks)
          .where(
            and(
              eq(schema.affiliateLinks.affiliateId, affiliateId),
              isNull(schema.affiliateLinks.deletedAt),
            ),
          );
        if ((made?.total ?? 0) >= by.max)
          throw conflict(
            by.max === 0
              ? "Your group doesn't make extra links. Use your main link."
              : `You can have ${by.max} link${by.max === 1 ? "" : "s"}. Delete one to make another.`,
          );
      }
      if (await this.keyTaken(input.key))
        throw conflict("That link name is taken. Try another.");
      const row = {
        id: randomUUID(),
        affiliateId,
        key: input.key,
        destination: input.destination,
        createdBy: by.userId,
      };
      try {
        await db.insert(schema.affiliateLinks).values(row);
      } catch (error) {
        if (isUnique(error))
          throw conflict("That link name is taken. Try another.");
        throw error;
      }
      return row.id;
    },
    async update(affiliateId: string, linkId: string, destination: string) {
      checkDestination(destination);
      await owned(affiliateId, linkId);
      await db
        .update(schema.affiliateLinks)
        .set({ destination })
        .where(eq(schema.affiliateLinks.id, linkId));
    },
    // Deletes a link: it stops working and its key stays used, so nobody
    // else's link answers to an address already shared.
    async remove(affiliateId: string, linkId: string, at: Date) {
      await owned(affiliateId, linkId);
      await db
        .update(schema.affiliateLinks)
        .set({ deletedAt: at })
        .where(eq(schema.affiliateLinks.id, linkId));
    },
    // Where /r/<key> goes and whom it counts for. A live link of an approved
    // affiliate goes to its destination under its key; an approved
    // affiliate's code goes to their group's landing page with no tag.
    // Anything else is null.
    async resolve(rawKey: string) {
      const parsed = linkKeySchema.safeParse(rawKey);
      if (!parsed.success) return null;
      const key = parsed.data;
      const [link] = await db
        .select({
          code: schema.affiliates.code,
          destination: schema.affiliateLinks.destination,
          groupId: schema.affiliates.groupId,
        })
        .from(schema.affiliateLinks)
        .innerJoin(
          schema.affiliates,
          eq(schema.affiliates.id, schema.affiliateLinks.affiliateId),
        )
        .where(
          and(
            eq(schema.affiliateLinks.key, key),
            isNull(schema.affiliateLinks.deletedAt),
            eq(schema.affiliates.status, "approved"),
          ),
        )
        .limit(1);
      if (link?.code)
        return {
          code: link.code,
          tag: key,
          destination: link.destination,
          groupId: link.groupId,
        };
      const [affiliate] = await db
        .select({
          code: schema.affiliates.code,
          groupId: schema.affiliates.groupId,
        })
        .from(schema.affiliates)
        .where(
          and(
            eq(schema.affiliates.code, key),
            eq(schema.affiliates.status, "approved"),
          ),
        )
        .limit(1);
      if (!affiliate?.code) return null;
      const group = (await options.groups.resolve([affiliate.groupId]))(
        affiliate.groupId,
      );
      return {
        code: affiliate.code,
        tag: null,
        destination: group.landingPath,
        groupId: affiliate.groupId,
      };
    },
  };
}
export type Links = ReturnType<typeof createLinks>;
