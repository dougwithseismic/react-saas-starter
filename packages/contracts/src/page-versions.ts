import { z } from "zod";
import { mediaRestoredSchema } from "./media.js";
import { pageSchema } from "./pages.js";
import { movedItems, sameTree } from "./tree-diff.js";

/* Page versions (PRD 81, part A) ---------------------------------------- */

/** Versions kept per page; the weekly prune drops older ones. */
export const pageVersionLimits = { keep: 100 };

/**
 * A page as it was published: what a version keeps. The head code, share
 * image and switches are left out when unset, as on the page's live copy.
 */
export type VersionSnapshot = {
  title: string;
  description: string;
  content: Record<string, unknown>;
  headCode?: string;
  shareImage?: string;
  noindex?: boolean;
  inSiteSearch?: boolean;
};

/** The page settings a version compares, besides its blocks. */
export const versionFields = [
  "title",
  "description",
  "headCode",
  "shareImage",
  "noindex",
  "inSiteSearch",
] as const;
export type VersionField = (typeof versionFields)[number];
export const versionFieldLabels: Record<VersionField, string> = {
  title: "title",
  description: "description",
  headCode: "head code",
  shareImage: "share image",
  noindex: "search engine listing",
  inSiteSearch: "site search",
};
const fieldDefaults = {
  title: "",
  description: "",
  headCode: "",
  shareImage: "",
  noindex: false,
  inSiteSearch: true,
} satisfies Record<VersionField, string | boolean>;

/** A field's value with the default filled in, so a missing one compares. */
export function versionFieldValue(
  snapshot: Partial<VersionSnapshot>,
  field: VersionField,
): string | boolean {
  return snapshot[field] ?? fieldDefaults[field];
}

/** A version's head code, share image and switches, defaults filled in. */
export function versionSettings(snapshot: Partial<VersionSnapshot>) {
  return {
    headCode: snapshot.headCode ?? fieldDefaults.headCode,
    shareImage: snapshot.shareImage ?? fieldDefaults.shareImage,
    noindex: snapshot.noindex ?? fieldDefaults.noindex,
    inSiteSearch: snapshot.inSiteSearch ?? fieldDefaults.inSiteSearch,
  };
}

export type VersionBlockChange = "added" | "removed" | "changed" | "moved";
export type VersionDiff = {
  /**
   * Blocks that differ, by Craft node id. An added or removed container
   * stands for the blocks inside it, which are not listed again.
   */
  blocks: { id: string; change: VersionBlockChange }[];
  fields: VersionField[];
};

type CraftNode = {
  type?: unknown;
  props?: unknown;
  custom?: unknown;
  hidden?: unknown;
  nodes?: string[];
  linkedNodes?: Record<string, string>;
};
type Tree = {
  nodes: Record<string, CraftNode | undefined>;
  parent: Map<string, string>;
};

/** Nodes by id, with each one's parent read from the tree itself. */
function treeOf(content: Record<string, unknown> | undefined): Tree {
  const nodes = (content ?? {}) as Tree["nodes"];
  const parent = new Map<string, string>();
  for (const [id, node] of Object.entries(nodes))
    for (const child of [
      ...(node?.nodes ?? []),
      ...Object.values(node?.linkedNodes ?? {}),
    ])
      parent.set(child, id);
  return { nodes, parent };
}

/**
 * What changed from one published copy (or draft) to another. Blocks keep
 * their ids across saves, so they are matched by id: a block whose settings
 * differ changed; one under another parent, or out of order among the
 * siblings it kept, moved.
 */
export function pageVersionDiff(
  before: Partial<VersionSnapshot>,
  after: Partial<VersionSnapshot>,
): VersionDiff {
  const old = treeOf(before.content);
  const now = treeOf(after.content);
  const blocks = new Map<string, VersionBlockChange>();
  // Inside a block that is new (or gone) too: that container stands for it.
  const insideAnother = (id: string, tree: Tree, other: Tree) => {
    const parent = tree.parent.get(id);
    return parent !== undefined && !other.nodes[parent];
  };
  for (const [id, node] of Object.entries(now.nodes)) {
    if (!node) continue;
    const was = old.nodes[id];
    if (!was) {
      if (!insideAnother(id, now, old)) blocks.set(id, "added");
      continue;
    }
    if (
      !sameTree(was.type, node.type) ||
      !sameTree(was.props ?? {}, node.props ?? {}) ||
      !sameTree(was.custom ?? {}, node.custom ?? {}) ||
      Boolean(was.hidden) !== Boolean(node.hidden)
    )
      blocks.set(id, "changed");
    else if (old.parent.get(id) !== now.parent.get(id)) blocks.set(id, "moved");
    const had = new Set(was.nodes ?? []);
    const kept = (node.nodes ?? []).filter((child) => had.has(child));
    const still = new Set(kept);
    const reordered = movedItems(
      (was.nodes ?? []).filter((child) => still.has(child)),
      kept,
    );
    for (const child of reordered)
      if (!blocks.has(child)) blocks.set(child, "moved");
  }
  for (const [id, node] of Object.entries(old.nodes))
    if (node && !now.nodes[id] && !insideAnother(id, old, now))
      blocks.set(id, "removed");
  const fields = versionFields.filter(
    (field) =>
      versionFieldValue(before, field) !== versionFieldValue(after, field),
  );
  return {
    blocks: [...blocks].map(([id, change]) => ({ id, change })),
    fields,
  };
}

/** Nothing differs: no block and no setting. */
export const isEmptyDiff = (diff: VersionDiff) =>
  diff.blocks.length === 0 && diff.fields.length === 0;

/** A version's changes from the one before, as stored and listed. */
export const pageVersionChangesSchema = z.object({
  added: z.number().int(),
  changed: z.number().int(),
  removed: z.number().int(),
  moved: z.number().int(),
  fields: z.array(z.string()),
  // The page's first publish, or the live copy from before history began.
  first: z.literal(true).optional(),
  baseline: z.literal(true).optional(),
});
export type PageVersionChanges = z.infer<typeof pageVersionChangesSchema>;

export function versionChanges(diff: VersionDiff): PageVersionChanges {
  const count = (change: VersionBlockChange) =>
    diff.blocks.filter((block) => block.change === change).length;
  return {
    added: count("added"),
    changed: count("changed"),
    removed: count("removed"),
    moved: count("moved"),
    fields: diff.fields,
  };
}

const blocks = (count: number) => `${count} block${count === 1 ? "" : "s"}`;

/**
 * A version's changes in a line: "Changed 3 blocks, title". An email's
 * history (PRD 146, part C) names its own fields and events in `words`.
 */
export function versionSummary(
  changes: PageVersionChanges,
  words: {
    labels?: Partial<Record<string, string>>;
    first?: string;
    same?: string;
  } = {},
) {
  if (changes.baseline) return "Live before history began";
  if (changes.first) return words.first ?? "First publish";
  const parts = [
    changes.changed && `changed ${blocks(changes.changed)}`,
    changes.added && `added ${blocks(changes.added)}`,
    changes.removed && `removed ${blocks(changes.removed)}`,
    changes.moved && `moved ${blocks(changes.moved)}`,
  ].filter((part): part is string => Boolean(part));
  const fields = changes.fields.map(
    (field) =>
      words.labels?.[field] ??
      versionFieldLabels[field as VersionField] ??
      field,
  );
  if (!parts.length && !fields.length)
    return words.same ?? "Published again, no changes";
  // "Changed title, description" when no block changed.
  const line = parts.length
    ? [...parts, ...fields].join(", ")
    : `changed ${fields.join(", ")}`;
  return line.charAt(0).toUpperCase() + line.slice(1);
}

export const pageVersionSummarySchema = z.object({
  id: z.string(),
  number: z.number().int(),
  // The page's address when published.
  slug: z.string(),
  createdAt: z.string(),
  // Who published it; null when unknown or since deleted.
  publishedBy: z.object({ id: z.string(), name: z.string() }).nullable(),
  changes: pageVersionChangesSchema,
  summary: z.string(),
  // What visitors see now.
  live: z.boolean(),
});
export type PageVersionSummary = z.infer<typeof pageVersionSummarySchema>;

export const pageVersionListSchema = z.object({
  versions: z.array(pageVersionSummarySchema),
  keep: z.number().int(),
});
export type PageVersionList = z.infer<typeof pageVersionListSchema>;

/**
 * One version with its published copy. Content is kept as it was published,
 * so it is read as given rather than checked against today's limits. Which
 * version is live comes from the list.
 */
export const pageVersionSchema = pageVersionSummarySchema
  .omit({ live: true })
  .extend({
    title: z.string(),
    description: z.string(),
    content: z.record(z.string(), z.unknown()),
    headCode: z.string(),
    shareImage: z.string(),
    noindex: z.boolean(),
    inSiteSearch: z.boolean(),
    /**
     * How many library files in it were replaced everywhere after it was
     * published (PRD 131). The version shows them as they were; restoring
     * it keeps what replaced them.
     */
    replacedSince: z.number().int().nonnegative().optional(),
  });
export type PageVersion = z.infer<typeof pageVersionSchema>;

/**
 * Restores a version into the draft, never straight to live. With
 * `baseUpdatedAt`, refused with CONFLICT when the draft changed since.
 */
export const pageVersionRestoreSchema = z.object({
  baseUpdatedAt: z.string().datetime({ offset: true }).optional(),
});
export type PageVersionRestore = z.infer<typeof pageVersionRestoreSchema>;

/**
 * The page after one of its versions was restored into its draft, with
 * what became of the library files that version names (PRD 131): those
 * replaced everywhere since, those brought back from the bin, and the
 * addresses of any deleted since.
 */
export const restoredPageSchema = pageSchema.extend({
  media: mediaRestoredSchema.optional(),
});
export type RestoredPage = z.infer<typeof restoredPageSchema>;
