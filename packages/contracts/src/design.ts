import { z } from "zod";
import { mediaManifestSchema } from "./media.js";
import { publicPageSchema } from "./pages.js";

/*
 * The design workspace (PRD 107): the design manifest the server build
 * writes from the code, and the site's pages as Admin → Design draws them.
 * A record's id is stable across builds (`block:HomeHero`, `ui:Button`,
 * `route:/admin/pages`), so the workshop (PRD 108) can link to it.
 */

/**
 * What a record is. Feature components (PRD 108, part C1) are the app's own,
 * exported from `apps/web/src/features`.
 */
export const designKinds = ["route", "block", "ui", "feature"] as const;
export type DesignKind = (typeof designKinds)[number];

export const designKindLabels: Record<DesignKind, string> = {
  route: "App route",
  block: "Site block",
  ui: "UI kit",
  feature: "Feature",
};

/**
 * The kinds that are components in the code: the app's files import them
 * (`uses`) and routes render them.
 */
export const isDesignComponent = (kind: DesignKind) =>
  kind === "ui" || kind === "feature";

export const designPropSchema = z.object({
  name: z.string(),
  type: z.string(),
  optional: z.boolean(),
  /**
   * A union of string or number literals, whole (`type` is cut at 100
   * characters): what the workshop's props panel offers (PRD 108).
   */
  values: z.array(z.union([z.string(), z.number()])).optional(),
});
export type DesignProp = z.infer<typeof designPropSchema>;

export const designRecordSchema = z.object({
  /** `kind:name`, stable across builds. */
  id: z.string(),
  kind: z.enum(designKinds),
  /** What people call it: a block's label, a route's address. */
  name: z.string(),
  /** What code calls it: the stored block name, the export, the route's component. */
  code: z.string(),
  /** A block's catalogue group, a UI kit file, a route's area, a feature's folder. */
  group: z.string(),
  /** Repo-relative path and 1-based line. Never the file's contents. */
  file: z.string(),
  line: z.number().int(),
  /** Props declared in this codebase; `moreProps` counts the inherited rest. */
  props: z.array(designPropSchema),
  moreProps: z.number().int(),
  /** Site blocks: what the catalogue says, and whether it has an example. */
  about: z.string().optional(),
  example: z.boolean().optional(),
  /** Routes: the full address, the parent route's id and the component's file. */
  path: z.string().optional(),
  parent: z.string().optional(),
  module: z.string().optional(),
  /**
   * Ids this record renders: a route's UI kit components, and the feature
   * components its page imports. "Used by" is the reverse.
   */
  renders: z.array(z.string()),
  /** UI kit and feature components: how many of the app's files import it. */
  uses: z.number().int(),
  /**
   * Routes (PRD 107, part C): the routes their page links to by a literal
   * address (`<Link to="/admin/pages">`, `navigate({ to })`), for the Map's
   * "links to" edges. Manifests built before part C leave it out.
   */
  links: z.array(z.string()).optional(),
});
export type DesignRecord = z.infer<typeof designRecordSchema>;

export const designManifestSchema = z.object({
  version: z.literal(1),
  generatedAt: z.string(),
  records: z.array(designRecordSchema),
});
export type DesignManifest = z.infer<typeof designManifestSchema>;

/** One block on a site page, in the order it's drawn. */
export const designPageNodeSchema = z.object({
  id: z.string(),
  /** The stored block name; its record is `block:<block>`. */
  block: z.string(),
  /** The name the editor's layers show, when it was renamed. */
  label: z.string().nullable(),
  parent: z.string().nullable(),
  depth: z.number().int(),
  /** A component instance's (PRD 78): the component and variant it shows. */
  component: z
    .object({ id: z.string(), variant: z.string().nullable() })
    .optional(),
});
export type DesignPageNode = z.infer<typeof designPageNodeSchema>;

export const designPageSchema = z.object({
  id: z.string(),
  slug: z.string(),
  title: z.string(),
  path: z.string(),
  /** The site's header or footer, shared by every page. */
  part: z.boolean(),
  status: z.enum(["draft", "published"]),
  hasUnpublishedChanges: z.boolean(),
  publishAt: z.string().nullable(),
  unpublishAt: z.string().nullable(),
  /** Members-only, by its own rule or its folder's. */
  locked: z.boolean(),
  password: z.boolean(),
  /** Running or paused experiments on the page. */
  experiments: z.number().int(),
  /** The draft's blocks, depth-first. */
  nodes: z.array(designPageNodeSchema),
  /**
   * The site addresses its draft links to (PRD 107, part C), each once and
   * cut to the path (`/pricing`): its blocks' links and its menus' items,
   * for the Map's "links to" edges.
   */
  links: z.array(z.string()).optional(),
});
export type DesignPage = z.infer<typeof designPageSchema>;

export const designPagesResponseSchema = z.object({
  pages: z.array(designPageSchema),
});
export type DesignPagesResponse = z.infer<typeof designPagesResponseSchema>;

/**
 * A site page's draft as Admin → Design draws it live (PRD 107, part B): the
 * page's draft between the header's and footer's drafts, as a preview link
 * opens it, with the library images they show. The header and footer
 * themselves come back alone, with both parts null.
 */
export const designDraftSchema = z.object({
  page: publicPageSchema,
  header: publicPageSchema.nullable(),
  footer: publicPageSchema.nullable(),
  media: mediaManifestSchema.optional(),
});
export type DesignDraft = z.infer<typeof designDraftSchema>;

/** Matches a record by its name, code name, id, file or group. */
export function designRecordMatches(record: DesignRecord, query: string) {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return (
    record.name.toLowerCase().includes(q) ||
    record.code.toLowerCase().includes(q) ||
    record.id.toLowerCase().includes(q) ||
    record.group.toLowerCase().includes(q) ||
    record.file.toLowerCase().includes(q)
  );
}

/**
 * The workshop's code dock (PRD 108, part B): one source file, read-only,
 * from a route only a local development server has. Production has no
 * such route and never serves source code.
 */
export const designSourcePath = "/api/admin/design/source";
export const designSourceLimits = {
  /** Bytes of one file. */
  bytes: 512 * 1024,
  /** Characters of a requested path. */
  path: 300,
} as const;
export const designSourceSchema = z.object({
  /** Repo-relative path, as the design manifest records it. */
  file: z.string(),
  text: z.string(),
});
export type DesignSource = z.infer<typeof designSourceSchema>;

/**
 * The Map's developer extras (PRD 107, part C): which source files differ
 * from `main`, for coloured borders, and where the repo is, for Open in
 * editor. Like the code dock, only a local development server answers.
 */
export const designChangesPath = "/api/admin/design/changes";
export const designChangeSchema = z.object({
  /** Repo-relative, as the design manifest records files. */
  file: z.string(),
  /** "new": not on `main` at all; "changed": on it, but different. */
  status: z.enum(["changed", "new"]),
});
export type DesignChange = z.infer<typeof designChangeSchema>;
export const designChangesSchema = z.object({
  /** The repo's folder on this machine, for an editor link. */
  root: z.string(),
  /** The commit on `main` compared with, or null outside a git checkout. */
  base: z.string().nullable(),
  files: z.array(designChangeSchema),
});
export type DesignChanges = z.infer<typeof designChangesSchema>;

/**
 * Compare with main (PRD 110, part B): a component on the working branch
 * against the same component on `main`, drawn from a build of main that
 * `pnpm design:main` makes on this machine. Like the code dock, only a
 * local development server has these routes.
 */
export const designMainPath = "/api/admin/design/main";
/** Main's workshop frame, with the workshop frame's own query. */
export const designMainFramePath = `${designMainPath}/frame`;
/** Which commit of main is built, and when. */
export const designMainBuildSchema = z.object({
  ref: z.string(),
  sha: z.string(),
  builtAt: z.string(),
});
export type DesignMainBuild = z.infer<typeof designMainBuildSchema>;
