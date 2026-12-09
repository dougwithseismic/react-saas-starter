/*
 * Share a draft of an email (PRD 146, part C), on the page's preview links:
 * anyone with the link sees the email as it is when they open it, drawn as
 * it would arrive, until the link expires or is revoked. Only the token's
 * sha256 is kept, so the token is sent once, when the link is made.
 */
import { randomBytes } from "node:crypto";
import {
  type EmailPreviewOpened,
  type PagePreviewLink,
  type PagePreviewLinkCreate,
  type PagePreviewLinkCreated,
  type PagePreviewLinkList,
  pagePreviewLinkCreateSchema,
  previewLinkLimits,
  previewTokenSchema,
} from "@repo/contracts";
import {
  and,
  count,
  type Database,
  desc,
  eq,
  gt,
  isNull,
  schema,
} from "@repo/db";
import { HTTPException } from "hono/http-exception";
import { previewTokenHash } from "../pages/preview-links.js";
import type { EmailDesigns } from "./designs.js";

const { pagePreviewLinks, user } = schema;
const day = 24 * 60 * 60_000;

/** Where an email's preview link opens. */
export const emailPreviewPath = (token: string) => `/preview/email/${token}`;

const closed = (status: 404 | 410, code: string, message: string) =>
  new HTTPException(status, { message, cause: { code } });

const listed = {
  id: pagePreviewLinks.id,
  createdAt: pagePreviewLinks.createdAt,
  expiresAt: pagePreviewLinks.expiresAt,
  createdById: pagePreviewLinks.createdBy,
  createdByName: user.name,
};

function linkOf(row: {
  id: string;
  createdAt: Date;
  expiresAt: Date;
  createdById: string | null;
  createdByName: string | null;
}): PagePreviewLink {
  return {
    id: row.id,
    createdAt: row.createdAt.toISOString(),
    expiresAt: row.expiresAt.toISOString(),
    createdBy:
      row.createdById && row.createdByName !== null
        ? { id: row.createdById, name: row.createdByName }
        : null,
  };
}

export function createEmailPreviewLinks(
  db: Database,
  designs: EmailDesigns,
  { now = () => new Date() }: { now?: () => Date } = {},
) {
  const live = (key: string) =>
    and(
      eq(pagePreviewLinks.email, key),
      isNull(pagePreviewLinks.revokedAt),
      gt(pagePreviewLinks.expiresAt, now()),
    );
  const missing = () =>
    closed(
      404,
      "PREVIEW_NOT_FOUND",
      "This preview link doesn't exist. Check it was copied whole, or ask for a new one.",
    );

  return {
    /** The email's live links, newest first. */
    async list(key: string): Promise<PagePreviewLinkList> {
      await designs.open(key);
      const rows = await db
        .select(listed)
        .from(pagePreviewLinks)
        .leftJoin(user, eq(user.id, pagePreviewLinks.createdBy))
        .where(live(key))
        .orderBy(desc(pagePreviewLinks.createdAt), pagePreviewLinks.id);
      return { links: rows.map(linkOf), limit: previewLinkLimits.livePerPage };
    },

    /** A new link to the email as it is; its token is never sent again. */
    async create(
      actorId: string,
      key: string,
      input: PagePreviewLinkCreate,
    ): Promise<PagePreviewLinkCreated> {
      await designs.open(key);
      const { expiresInDays } = pagePreviewLinkCreateSchema.parse(input);
      const [held] = await db
        .select({ n: count() })
        .from(pagePreviewLinks)
        .where(live(key));
      if ((held?.n ?? 0) >= previewLinkLimits.livePerPage)
        throw new HTTPException(409, {
          message: `This email has ${previewLinkLimits.livePerPage} live preview links. Revoke one to make another.`,
        });
      const token = randomBytes(previewLinkLimits.tokenBytes).toString(
        "base64url",
      );
      const at = now();
      const id = crypto.randomUUID();
      await db.insert(pagePreviewLinks).values({
        id,
        pageId: null,
        email: key,
        tokenHash: previewTokenHash(token),
        expiresAt: new Date(at.getTime() + expiresInDays * day),
        createdBy: actorId,
        createdAt: at,
      });
      const [made] = await db
        .select(listed)
        .from(pagePreviewLinks)
        .leftJoin(user, eq(user.id, pagePreviewLinks.createdBy))
        .where(eq(pagePreviewLinks.id, id));
      if (!made) throw new Error("The preview link was not made");
      return { link: linkOf(made), token, path: emailPreviewPath(token) };
    },

    /** Turns a link off for good. Revoking it again changes nothing. */
    async revoke(key: string, linkId: string) {
      const [row] = await db
        .select({ revokedAt: pagePreviewLinks.revokedAt })
        .from(pagePreviewLinks)
        .where(
          and(eq(pagePreviewLinks.email, key), eq(pagePreviewLinks.id, linkId)),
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
     * What a link opens: the email drawn as it is now. A token never made,
     * or one made for a page, is 404; a revoked or expired one, or one
     * whose maker is banned, is 410, as a page's is.
     */
    async open(token: string): Promise<EmailPreviewOpened> {
      if (!previewTokenSchema.safeParse(token).success) throw missing();
      const [found] = await db
        .select({
          link: pagePreviewLinks,
          makerBanned: user.banned,
          makerBanExpires: user.banExpires,
        })
        .from(pagePreviewLinks)
        .leftJoin(user, eq(user.id, pagePreviewLinks.createdBy))
        .where(eq(pagePreviewLinks.tokenHash, previewTokenHash(token)));
      const key = found?.link.email;
      if (!found || !key) throw missing();
      const { link } = found;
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
      let email: Awaited<ReturnType<EmailDesigns["open"]>>;
      try {
        email = await designs.open(key);
      } catch (error) {
        // The email was deleted since: the link has nothing to show.
        if (error instanceof HTTPException && error.status === 404)
          throw closed(
            410,
            "PREVIEW_REVOKED",
            "The email this link showed was deleted.",
          );
        throw error;
      }
      const drawn = await email.render({
        design: email.design,
        subject: email.subject,
        preheader: email.preheader,
      });
      return {
        name: email.name,
        subject: drawn.subject,
        preheader: email.preheader,
        html: drawn.html,
        expiresAt: link.expiresAt.toISOString(),
      };
    },
  };
}

export type EmailPreviewLinks = ReturnType<typeof createEmailPreviewLinks>;
