/*
 * Admin → Design (PRD 107): the design manifest built from the code, and the
 * site's pages from the database, each with its state and the blocks its
 * draft holds, read at request time.
 */
import {
  type DesignPage,
  type DesignPageNode,
  pagePath,
  sitePartSlugs,
} from "@repo/contracts";
import { and, type Database, inArray, schema, sql } from "@repo/db";
import type { Pages } from "../pages/service.js";
import type { DesignManifestSource } from "./manifest.js";

type StoredNode = {
  type?: { resolvedName?: unknown };
  custom?: { displayName?: unknown };
  nodes?: unknown;
  linkedNodes?: unknown;
};

/** A page's blocks, depth-first from ROOT through children and linked nodes. */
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
    out.push({
      id: next.id,
      block,
      label: typeof label === "string" && label ? label : null,
      parent: next.parent,
      depth: next.depth,
    });
    const children = [
      ...(Array.isArray(node.nodes) ? node.nodes : []),
      ...(node.linkedNodes && typeof node.linkedNodes === "object"
        ? Object.values(node.linkedNodes)
        : []),
    ].filter((id): id is string => typeof id === "string");
    // Reversed onto the stack, so they come off in order.
    for (const id of children.reverse())
      stack.push({ id, parent: next.id, depth: next.depth + 1 });
  }
  return out;
}

export function createDesign(
  db: Database,
  { pages, manifest }: { pages: Pages; manifest: DesignManifestSource },
) {
  return {
    manifest: () => manifest.get(),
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
        }))
        .sort((a, b) => a.path.localeCompare(b.path));
    },
  };
}
export type Design = ReturnType<typeof createDesign>;
