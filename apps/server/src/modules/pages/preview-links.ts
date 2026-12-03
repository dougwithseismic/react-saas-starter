/*
 * Preview links (PRD 81, part B): a page's draft for anyone who has the
 * link, until it expires or is revoked. The token is random and only its
 * sha256 is stored, so it's sent once, when the link is made. Opening one
 * reads the draft as it is then, between the header's and footer's drafts,
 * whatever password the page asks for: the admin chose to share it.
 */
import { createHash, randomBytes } from "node:crypto";
import {
  type ComparePageSide,
  compareSharePath,
  isPreviewablePage,
  type PageContent,
  type PagePreview,
  type PagePreviewLink,
  type PagePreviewLinkCreate,
  type PagePreviewLinkCreated,
  type PagePreviewLinkList,
  type PublicPage,
  pagePreviewLinkCreateSchema,
  previewLinkLimits,
  previewPath,
  previewTokenSchema,
  siteParts,
} from "@repo/contracts";
import {
  and,
  count,
  type Database,
  desc,
  eq,
  gt,
  inArray,
  isNull,
  lt,
  schema,
  sql,
} from "@repo/db";
import { HTTPException } from "hono/http-exception";

const { pages, pagePreviewLinks, sitePreviewLinks, user } = schema;
const day = 24 * 60 * 60_000;

/** The sha256 a token is stored as. */
export const previewTokenHash = (token: string) =>
  createHash("sha256").update(token).digest("hex");

const listed = {
  id: pagePreviewLinks.id,
  createdAt: pagePreviewLinks.createdAt,
  expiresAt: pagePreviewLinks.expiresAt,
  createdById: pagePreviewLinks.createdBy,
  createdByName: user.name,
  compareBefore: pagePreviewLinks.compareBefore,
  compareAfter: pagePreviewLinks.compareAfter,
};

function linkOf(row: {
  id: string;
  createdAt: Date;
  expiresAt: Date;
  createdById: string | null;
  createdByName: string | null;
  compareBefore: string | null;
  compareAfter: string | null;
}): PagePreviewLink {
  return {
    id: row.id,
    createdAt: row.createdAt.toISOString(),
    expiresAt: row.expiresAt.toISOString(),
    createdBy:
      row.createdById && row.createdByName !== null
        ? { id: row.createdById, name: row.createdByName }
        : null,
    ...(row.compareBefore && row.compareAfter
      ? { compare: { before: row.compareBefore, after: row.compareAfter } }
      : {}),
  };
}

/**
 * The two sides a compare share link (PRD 110, part B) shows. The compare
 * routes check both exist before the link is made.
 */
export type ComparePair = { before: ComparePageSide; after: ComparePageSide };

/**
 * A draft as the preview shows it: never indexed, its last save as its
 * time. Compare (PRD 110) draws a draft the same way.
 */
export function draftOf(row: typeof pages.$inferSelect): PublicPage {
  return {
    slug: row.slug,
    title: row.title,
    description: row.description,
    content: row.content as PageContent,
    publishedAt: row.updatedAt.toISOString(),
    ...(row.shareImage ? { shareImage: row.shareImage } : {}),
    noindex: true,
  };
}

/** Why a link doesn't open: a code the preview screen tells apart. */
const closed = (status: 404 | 410, code: string, message: string) =>
  new HTTPException(status, { message, cause: { code } });

export function createPreviewLinks(
  db: Database,
  { now = () => new Date() }: { now?: () => Date } = {},
) {
  async function findPage(pageId: string) {
    const [page] = await db
      .select({ id: pages.id, slug: pages.slug })
      .from(pages)
      .where(eq(pages.id, pageId));
    if (!page)
      throw new HTTPException(404, { message: "That page doesn't exist" });
    return page;
  }
  const live = (pageId: string) =>
    and(
      eq(pagePreviewLinks.pageId, pageId),
      isNull(pagePreviewLinks.revokedAt),
      gt(pagePreviewLinks.expiresAt, now()),
    );
  const missing = () =>
    closed(
      404,
      "PREVIEW_NOT_FOUND",
      "This preview link doesn't exist. Check it was copied whole, or ask for a new one.",
    );
  /**
   * The link a token opens and its page, while it opens: a token never
   * made is 404; a revoked one, or one whose maker is banned, and an
   * expired one are 410.
   */
  async function opening(token: string) {
    if (!previewTokenSchema.safeParse(token).success) throw missing();
    const [found] = await db
      .select({
        link: pagePreviewLinks,
        page: pages,
        makerBanned: user.banned,
        makerBanExpires: user.banExpires,
      })
      .from(pagePreviewLinks)
      .innerJoin(pages, eq(pages.id, pagePreviewLinks.pageId))
      .leftJoin(user, eq(user.id, pagePreviewLinks.createdBy))
      .where(eq(pagePreviewLinks.tokenHash, previewTokenHash(token)));
    if (!found) throw missing();
    const { link, page } = found;
    // A banned admin's links stop with them, while the ban lasts.
    const makerBanned =
      !!found.makerBanned &&
      (!found.makerBanExpires ||
        found.makerBanExpires.getTime() > now().getTime());
    if (link.revokedAt || makerBanned)
      throw closed(
        410,
        "PREVIEW_REVOKED",
        "This preview link was turned off. Ask whoever shared it for a new one.",
      );
    if (link.expiresAt.getTime() <= now().getTime())
      throw closed(
        410,
        "PREVIEW_EXPIRED",
        "This preview link has expired. Ask whoever shared it for a new one.",
      );
    return { link, page };
  }

  return {
    /** The page's live links, newest first. */
    async list(pageId: string): Promise<PagePreviewLinkList> {
      await findPage(pageId);
      const rows = await db
        .select(listed)
        .from(pagePreviewLinks)
        .leftJoin(user, eq(user.id, pagePreviewLinks.createdBy))
        .where(live(pageId))
        .orderBy(desc(pagePreviewLinks.createdAt), pagePreviewLinks.id);
      return {
        links: rows.map(linkOf),
        limit: previewLinkLimits.livePerPage,
      };
    },
    /**
     * A new link to the page's draft, or with `compare` to two sides of it
     * (PRD 110, part B); its token is never sent again. A compare link may
     * name the header or footer, which compare draws alone.
     */
    async create(
      actorId: string,
      pageId: string,
      input: PagePreviewLinkCreate,
      compare?: ComparePair,
    ): Promise<PagePreviewLinkCreated> {
      const page = await findPage(pageId);
      if (!compare && !isPreviewablePage(page.slug))
        throw new HTTPException(400, {
          message:
            "The header and footer show in every page's preview, and an overlay opens on its pages. Share a page instead.",
        });
      const { expiresInDays } = pagePreviewLinkCreateSchema.parse(input);
      const [held] = await db
        .select({ n: count() })
        .from(pagePreviewLinks)
        .where(live(pageId));
      if ((held?.n ?? 0) >= previewLinkLimits.livePerPage)
        throw new HTTPException(409, {
          message: `This page has ${previewLinkLimits.livePerPage} live preview links. Revoke one to make another.`,
        });
      const token = randomBytes(previewLinkLimits.tokenBytes).toString(
        "base64url",
      );
      const at = now();
      const [row] = await db
        .insert(pagePreviewLinks)
        .values({
          id: crypto.randomUUID(),
          pageId,
          tokenHash: previewTokenHash(token),
          compareBefore: compare?.before ?? null,
          compareAfter: compare?.after ?? null,
          expiresAt: new Date(at.getTime() + expiresInDays * day),
          createdBy: actorId,
          createdAt: at,
        })
        .returning({ id: pagePreviewLinks.id });
      if (!row) throw new Error("The preview link was not made");
      const [made] = await db
        .select(listed)
        .from(pagePreviewLinks)
        .leftJoin(user, eq(user.id, pagePreviewLinks.createdBy))
        .where(eq(pagePreviewLinks.id, row.id));
      if (!made) throw new Error("The preview link was not made");
      return {
        link: linkOf(made),
        token,
        path: compare ? compareSharePath(token) : previewPath(token),
      };
    },
    /** Turns a link off for good. Revoking it again changes nothing. */
    async revoke(pageId: string, linkId: string) {
      const [row] = await db
        .select({ revokedAt: pagePreviewLinks.revokedAt })
        .from(pagePreviewLinks)
        .where(
          and(
            eq(pagePreviewLinks.pageId, pageId),
            eq(pagePreviewLinks.id, linkId),
          ),
        );
      if (!row)
        throw new HTTPException(404, {
          message: "That preview link doesn't exist",
        });
      if (row.revokedAt) return;
      await db
        .update(pagePreviewLinks)
        .set({ revokedAt: now() })
        .where(eq(pagePreviewLinks.id, linkId));
    },
    /**
     * What a link opens: the page's draft with the header's and footer's.
     * A token never made, or one made for a compare, is 404; a revoked or
     * expired one is 410.
     */
    async open(token: string): Promise<PagePreview> {
      const { link, page } = await opening(token);
      // A compare link shows only its two sides, never the draft alone.
      if (link.compareBefore || link.compareAfter) throw missing();
      const parts = await db
        .select()
        .from(pages)
        .where(inArray(pages.slug, [siteParts.header, siteParts.footer]));
      const part = (slug: string) => {
        const row = parts.find((item) => item.slug === slug);
        return row ? draftOf(row) : null;
      };
      return {
        page: draftOf(page),
        header: part(siteParts.header),
        footer: part(siteParts.footer),
        expiresAt: link.expiresAt.toISOString(),
      };
    },
    /**
     * What a compare share link (PRD 110, part B) opens: the page and the
     * two sides it names, read from the link, never from the request. A
     * token never made, or one made for the draft alone, is 404; a revoked
     * or expired one is 410, as for a draft's link.
     */
    async openCompare(token: string): Promise<
      ComparePair & {
        pageId: string;
        // The page's address now, for sealing members-only content.
        slug: string;
        title: string;
        expiresAt: string;
      }
    > {
      const { link, page } = await opening(token);
      if (!link.compareBefore || !link.compareAfter) throw missing();
      return {
        pageId: page.id,
        slug: page.slug,
        title: page.title,
        before: link.compareBefore,
        after: link.compareAfter,
        expiresAt: link.expiresAt.toISOString(),
      };
    },
  };
}
export type PreviewLinks = ReturnType<typeof createPreviewLinks>;

/**
 * Deletes links that stopped opening (expired or revoked) over
 * `previewLinkLimits.keepClosedDays` ago: nobody can see them, and a stale
 * one answers 404 instead of 410 after. Run hourly; returns how many went.
 */
export async function prunePreviewLinks(db: Database, at = new Date()) {
  const before = new Date(
    at.getTime() - previewLinkLimits.keepClosedDays * day,
  );
  const gone = await db
    .delete(pagePreviewLinks)
    .where(
      lt(
        // When it stopped: revoked or expired, whichever came first.
        sql`least(${pagePreviewLinks.revokedAt}, ${pagePreviewLinks.expiresAt})`,
        before,
      ),
    )
    .returning({ id: pagePreviewLinks.id });
  // Whole-site preview links (PRD 92) are kept as long.
  const site = await db
    .delete(sitePreviewLinks)
    .where(
      lt(
        sql`least(${sitePreviewLinks.revokedAt}, ${sitePreviewLinks.expiresAt})`,
        before,
      ),
    )
    .returning({ id: sitePreviewLinks.id });
  return gone.length + site.length;
}
