/*
 * Admin → Design (PRD 107): the design manifest built from the code, and the
 * site's pages from the database, each with its state and the blocks its
 * draft holds, read at request time. Part B adds one page's draft, with the
 * header's and footer's, for the live previews and the page map.
 */
import {
  componentInstanceBlock,
  type DesignDraft,
  type DesignPage,
  type DesignPageNode,
  type MediaManifest,
  type PageContent,
  type PublicPage,
  pagePath,
  type SitePage,
  sitePartSlugs,
  siteParts,
} from "@repo/contracts";
import { and, type Database, eq, inArray, schema, sql } from "@repo/db";
import { HTTPException } from "hono/http-exception";
import { bareSitePath, treeLinks } from "../automations/audit.js";
import type { Pages } from "../pages/service.js";
import type { DesignManifestSource } from "./manifest.js";

type StoredNode = {
  type?: { resolvedName?: unknown };
  custom?: { displayName?: unknown };
  props?: { component?: unknown; variant?: unknown };
  nodes?: unknown;
  linkedNodes?: unknown;
};

/**
 * A page's blocks, depth-first from ROOT, in the editor's Layers order: a
 * block's linked canvases (a Split test's arms) first, then its children.
 * A component instance (PRD 78) also says which component and variant it
 * shows, for the page map to name it.
 */
export function pageNodes(content: unknown): DesignPageNode[] {
  if (!content || typeof content !== "object") return [];
  const nodes = content as Record<string, StoredNode | undefined>;
  const out: DesignPageNode[] = [];
  const seen = new Set<string>();
  const stack: { id: string; parent: string | null; depth: number }[] = [
    { id: "ROOT", parent: null, depth: 0 },
  ];
  while (stack.length > 0) {
    const next = stack.pop();
    if (!next || seen.has(next.id)) continue;
    seen.add(next.id);
    const node = nodes[next.id];
    const block = node?.type?.resolvedName;
    if (!node || typeof block !== "string") continue;
    const label = node.custom?.displayName;
    const shown = block === componentInstanceBlock ? node.props : undefined;
    out.push({
      id: next.id,
      block,
      label: typeof label === "string" && label ? label : null,
      parent: next.parent,
      depth: next.depth,
      ...(typeof shown?.component === "string" && shown.component
        ? {
            component: {
              id: shown.component,
              variant:
                typeof shown.variant === "string" && shown.variant
                  ? shown.variant
                  : null,
            },
          }
        : {}),
    });
    const children = [
      ...(node.linkedNodes && typeof node.linkedNodes === "object"
        ? Object.values(node.linkedNodes)
        : []),
      ...(Array.isArray(node.nodes) ? node.nodes : []),
    ].filter((id): id is string => typeof id === "string");
    // Reversed onto the stack, so they come off in order.
    for (const id of children.reverse())
      stack.push({ id, parent: next.id, depth: next.depth + 1 });
  }
  return out;
}

const linkLimit = 200;

/**
 * The site addresses a page's draft links to (PRD 107, part C), for the
 * Map's "links to" edges: the links the site audit reads (`treeLinks`: its
 * shown blocks' `href`s at any depth, formatted text's and Markdown's
 * links), kept to this site's own paths, matched as the audit matches them
 * (`/Pricing/?a=1#b` is `/pricing`), each once.
 */
export function pageLinks(content: unknown): string[] {
  if (!content || typeof content !== "object") return [];
  const found = new Set<string>();
  try {
    for (const target of treeLinks(content as Record<string, unknown>))
      if (found.size < linkLimit && /^\/(?![/\\])/.test(target))
        found.add(bareSitePath(target));
  } catch {
    // A draft the editor could never have saved has no links to draw.
  }
  return [...found];
}

/** A draft as the previews draw it: its last save as its time, never indexed. */
function draftOf(row: typeof schema.pages.$inferSelect): PublicPage {
  return {
    slug: row.slug,
    title: row.title,
    description: row.description,
    content: row.content as PageContent,
    publishedAt: row.updatedAt.toISOString(),
    noindex: true,
  };
}

export function createDesign(
  db: Database,
  {
    pages,
    manifest,
    media,
    expand,
  }: {
    pages: Pages;
    manifest: DesignManifestSource;
    // The library images a draft shows (PRD 75), for srcset and alt text.
    media?: (site: SitePage) => Promise<MediaManifest>;
    // Component instances (PRD 78) as plain layers, as a preview link
    // shows them: the site renderer draws no instance of its own.
    expand?: <T>(value: T) => Promise<T>;
  },
) {
  return {
    manifest: () => manifest.get(),
    /**
     * One page's draft between the header's and footer's drafts, as a
     * preview link opens it (PRD 81, part B), for an admin and with no
     * link: what Admin → Design's previews and page map draw. The header
     * and footer come back alone. A page that doesn't exist is 404.
     */
    async draft(id: string): Promise<DesignDraft> {
      const [row] = await db
        .select()
        .from(schema.pages)
        .where(eq(schema.pages.id, id));
      if (!row) throw new HTTPException(404, { message: "No such page" });
      const page = draftOf(row);
      const parts = sitePartSlugs.includes(row.slug)
        ? []
        : await db
            .select()
            .from(schema.pages)
            .where(
              inArray(schema.pages.slug, [siteParts.header, siteParts.footer]),
            );
      const part = (slug: string) => {
        const found = parts.find((item) => item.slug === slug);
        return found ? draftOf(found) : null;
      };
      const drawn = {
        page,
        header: part(siteParts.header),
        footer: part(siteParts.footer),
      };
      const site = expand ? await expand(drawn) : drawn;
      const assets = media ? await media(site) : {};
      return {
        ...site,
        ...(Object.keys(assets).length ? { media: assets } : {}),
      };
    },
    /** Every site page (not overlays), with its state and its draft's blocks. */
    async pages(): Promise<DesignPage[]> {
      const { pages: summaries } = await pages.list();
      const ids = summaries.map((page) => page.id);
      if (ids.length === 0) return [];
      const [contents, running] = await Promise.all([
        db
          .select({ id: schema.pages.id, content: schema.pages.content })
          .from(schema.pages)
          .where(inArray(schema.pages.id, ids)),
        db
          .select({
            pageId: schema.experiments.pageId,
            count: sql<number>`count(*)::int`,
          })
          .from(schema.experiments)
          .where(
            and(
              inArray(schema.experiments.pageId, ids),
              inArray(schema.experiments.status, ["running", "paused"]),
            ),
          )
          .groupBy(schema.experiments.pageId),
      ]);
      const content = new Map(contents.map((row) => [row.id, row.content]));
      const experiments = new Map(
        running.map((row) => [row.pageId, Number(row.count)]),
      );
      return summaries
        .map((page) => ({
          id: page.id,
          slug: page.slug,
          title: page.title,
          path: pagePath(page.slug),
          part: sitePartSlugs.includes(page.slug),
          status: page.status,
          hasUnpublishedChanges: page.hasUnpublishedChanges,
          publishAt: page.schedule?.publishAt ?? null,
          unpublishAt: page.schedule?.unpublishAt ?? null,
          // Its own rule, else its folder's; a rule of null is Everyone.
          locked: page.access
            ? page.access.rule !== null
            : Boolean(page.accessFolder?.access.rule),
          password: page.passwordProtected || page.passwordFolder !== null,
          experiments: experiments.get(page.id) ?? 0,
          nodes: pageNodes(content.get(page.id)),
          links: pageLinks(content.get(page.id)),
        }))
        .sort((a, b) => a.path.localeCompare(b.path));
    },
  };
}
export type Design = ReturnType<typeof createDesign>;
