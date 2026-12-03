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
  type LinkTerm,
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
import { draftOf } from "../pages/preview-links.js";
import type { PageVersions } from "../pages/versions.js";
import type { SiteStylesStore } from "../site-styles/service.js";

type PageRow = typeof schema.pages.$inferSelect;
type Copy = { title: string; description: string; content: unknown };

/** A published copy of a page: what's live, or a saved version. */
function copyOf(slug: string, copy: Copy, at: Date | string): PublicPage {
  return {
    slug,
    title: copy.title,
    description: copy.description,
    content: copy.content as PageContent,
    publishedAt: typeof at === "string" ? at : at.toISOString(),
    noindex: true,
  };
}

/** What visitors see of a page, or null while it isn't published. */
function liveOf(row: PageRow): PublicPage | null {
  return row.published && row.publishedAt
    ? copyOf(row.slug, row.published, row.publishedAt)
    : null;
}

export function createCompare(
  db: Database,
  {
    versions,
    styles,
    media,
    terms,
    expand,
  }: {
    versions: Pick<PageVersions, "get">;
    styles: Pick<SiteStylesStore, "state">;
    // The library images a side shows (PRD 75), for srcset and alt text.
    media?: (site: SitePage) => Promise<MediaManifest>;
    // The glossary terms its page mentions or links (PRD 96).
    terms?: (content: PageContent) => Promise<LinkTerm[]>;
    // Component instances (PRD 78) as plain layers: the draft with the
    // components' drafts (as a preview link shows it), the live copy or a
    // version with what's published. The site renderer draws no instance.
    expand?: <T>(value: T, drafts: boolean) => Promise<T>;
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
      const versionId = versionIdOf(side);
      const kind = versionId ? "version" : side === "draft" ? "draft" : "live";
      const [[row], version, state, parts] = await Promise.all([
        db.select().from(schema.pages).where(eq(schema.pages.id, pageId)),
        versionId ? versions.get(pageId, versionId) : null,
        styles.state(),
        db
          .select()
          .from(schema.pages)
          .where(
            inArray(schema.pages.slug, [siteParts.header, siteParts.footer]),
          ),
      ]);
      if (!row)
        throw new HTTPException(404, { message: "That page doesn't exist" });
      const page =
        kind === "draft"
          ? draftOf(row)
          : version
            ? copyOf(version.slug, version, version.createdAt)
            : liveOf(row);
      if (!page)
        throw new HTTPException(404, {
          message: "This page isn't published, so nothing of it is live yet",
        });
      // The header and footer draw alone.
      const part = (slug: string) => {
        const found = sitePartSlugs.includes(row.slug)
          ? undefined
          : parts.find((item) => item.slug === slug);
        if (!found) return null;
        return kind === "draft" ? draftOf(found) : liveOf(found);
      };
      const drawn = {
        page,
        header: part(siteParts.header),
        footer: part(siteParts.footer),
      };
      const site = expand ? await expand(drawn, kind === "draft") : drawn;
      const [assets, mentioned] = await Promise.all([
        media ? media(site) : {},
        terms ? terms(site.page.content) : undefined,
      ]);
      return {
        kind,
        ...site,
        styles: kind === "draft" ? state.draft : state.published,
        ...(Object.keys(assets).length ? { media: assets } : {}),
        ...(mentioned?.length ? { terms: mentioned } : {}),
      };
    },
  };
}
export type Compare = ReturnType<typeof createCompare>;
