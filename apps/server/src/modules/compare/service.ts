/*
 * Compare (PRD 110, part A): one side of a page, as the compare view draws
 * it in a frame. The draft between the header's and footer's drafts in the
 * draft styles (as a preview link opens it), or the live copy or a saved
 * version between the published header and footer in the published styles
 * (as visitors see them today). Read at request time; never cached.
 */
import {
  type ComparePageSide,
  type ComparePageSideData,
  type MediaManifest,
  type PageContent,
  type PublicPage,
  type SitePage,
  sitePartSlugs,
  siteParts,
  versionIdOf,
} from "@repo/contracts";
import { type Database, eq, inArray, schema } from "@repo/db";
import { HTTPException } from "hono/http-exception";
import type { PageVersions } from "../pages/versions.js";
import type { SiteStylesStore } from "../site-styles/service.js";

type PageRow = typeof schema.pages.$inferSelect;

/** A draft as a preview draws it: its last save as its time, never indexed. */
function draftOf(row: PageRow): PublicPage {
  return {
    slug: row.slug,
    title: row.title,
    description: row.description,
    content: row.content as PageContent,
    publishedAt: row.updatedAt.toISOString(),
    noindex: true,
  };
}

/** What visitors see of a page, or null while it isn't published. */
function liveOf(row: PageRow): PublicPage | null {
  if (!row.published || !row.publishedAt) return null;
  return {
    slug: row.slug,
    title: row.published.title,
    description: row.published.description,
    content: row.published.content as PageContent,
    publishedAt: row.publishedAt.toISOString(),
    noindex: true,
  };
}

export function createCompare(
  db: Database,
  {
    versions,
    styles,
    media,
  }: {
    versions: Pick<PageVersions, "get">;
    styles: Pick<SiteStylesStore, "state">;
    // The library images a side shows (PRD 75), for srcset and alt text.
    media?: (site: SitePage) => Promise<MediaManifest>;
  },
) {
  return {
    /**
     * One side of a page. A page that doesn't exist, a version of another
     * page and the live side of a page that isn't published are 404.
     */
    async pageSide(
      pageId: string,
      side: ComparePageSide,
    ): Promise<ComparePageSideData> {
      const [row] = await db
        .select()
        .from(schema.pages)
        .where(eq(schema.pages.id, pageId));
      if (!row)
        throw new HTTPException(404, { message: "That page doesn't exist" });
      const versionId = versionIdOf(side);
      const kind = versionId ? "version" : side === "draft" ? "draft" : "live";
      const [version, state, parts] = await Promise.all([
        versionId ? versions.get(pageId, versionId) : null,
        styles.state(),
        // The header and footer draw alone.
        sitePartSlugs.includes(row.slug)
          ? []
          : db
              .select()
              .from(schema.pages)
              .where(
                inArray(schema.pages.slug, [
                  siteParts.header,
                  siteParts.footer,
                ]),
              ),
      ]);
      const live = liveOf(row);
      const page: PublicPage | null =
        kind === "draft"
          ? draftOf(row)
          : version
            ? {
                slug: version.slug,
                title: version.title,
                description: version.description,
                content: version.content as PageContent,
                publishedAt: version.createdAt,
                noindex: true,
              }
            : live;
      if (!page)
        throw new HTTPException(404, {
          message: "This page isn't published, so nothing of it is live yet",
        });
      const part = (slug: string) => {
        const found = parts.find((item) => item.slug === slug);
        if (!found) return null;
        return kind === "draft" ? draftOf(found) : liveOf(found);
      };
      const header = part(siteParts.header);
      const footer = part(siteParts.footer);
      const assets = media ? await media({ page, header, footer }) : {};
      return {
        kind,
        page,
        header,
        footer,
        styles: kind === "draft" ? state.draft : state.published,
        ...(Object.keys(assets).length ? { media: assets } : {}),
        ...(version
          ? { version: { id: version.id, number: version.number } }
          : {}),
      };
    },
  };
}
export type Compare = ReturnType<typeof createCompare>;
