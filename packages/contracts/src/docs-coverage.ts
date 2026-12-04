// What the public docs cover and what's fallen behind (PRD 117). Each doc in
// `docs/public` declares, in its frontmatter, the registry keys it covers
// (one `covers-<kind>` line per kind, comma-separated) and the source files
// it describes (`sources`, globs). Coverage compares those declarations with
// the registries themselves, read from the code, so nobody keeps a list.
import { z } from "zod";
import { handbookSlugSchema } from "./handbook.js";

export const docsCoverageKinds = [
  "features",
  "screens",
  "settings",
  "tools",
  "api",
  "env",
] as const;
export type DocsCoverageKind = (typeof docsCoverageKinds)[number];

export const docsCoverageKindInfo: Record<
  DocsCoverageKind,
  { label: string; text: string }
> = {
  features: {
    label: "Features",
    text: "The feature catalogue's features, by key.",
  },
  screens: {
    label: "Screens",
    text: "The app's and the admin panel's screens, by address.",
  },
  settings: {
    label: "Settings",
    text: "The settings the product stores, by name.",
  },
  tools: { label: "Agent tools", text: "The agent tools, by name." },
  api: { label: "API areas", text: "The API's areas, by OpenAPI tag." },
  env: {
    label: "Server settings",
    text: "The server's environment variables, by name.",
  },
};

/** The frontmatter line a doc declares a kind's keys on. */
export const docsCoversField = (kind: DocsCoverageKind) => `covers-${kind}`;

/** A doc's declarations: the keys it covers, by kind, and its sources. */
export type DocDeclarations = {
  covers: Record<DocsCoverageKind, string[]>;
  sources: string[];
};

const listOf = (value: string | undefined) =>
  (value ?? "")
    .split(",")
    .map((each) => each.trim())
    .filter(Boolean);

/** A doc's declarations from its parsed frontmatter. */
export function docDeclarations(
  data: Record<string, string | undefined>,
): DocDeclarations {
  return {
    covers: Object.fromEntries(
      docsCoverageKinds.map((kind) => [
        kind,
        listOf(data[docsCoversField(kind)]),
      ]),
    ) as Record<DocsCoverageKind, string[]>,
    sources: listOf(data.sources),
  };
}

export const docsCoverageItemSchema = z.object({
  key: z.string(),
  label: z.string(),
  group: z.string().optional(),
});
export type DocsCoverageItem = z.infer<typeof docsCoverageItemSchema>;

export const docsCoverageKindSchema = z.object({
  kind: z.enum(docsCoverageKinds),
  covered: z.number().int().nonnegative(),
  total: z.number().int().nonnegative(),
  /** What no doc covers, in the registry's order. */
  uncovered: z.array(docsCoverageItemSchema),
  /**
   * The committed baseline's count (`pnpm docs:coverage --write-baseline`):
   * the check fails when `covered` drops below it.
   */
  baseline: z.number().int().nonnegative().nullable(),
});
export type DocsCoverageKindReport = z.infer<typeof docsCoverageKindSchema>;

/** A commit on main that changed a doc's sources after the doc itself. */
export const docsStaleChangeSchema = z.object({
  /** Short hash; null for changes on this branch, not yet on main. */
  commit: z.string().nullable(),
  date: z.string(),
  line: z.string(),
  files: z.array(z.string()),
  /** Files past those listed. */
  more: z.number().int().nonnegative(),
});
export type DocsStaleChange = z.infer<typeof docsStaleChangeSchema>;

export const docsStalePageSchema = z.object({
  slug: handbookSlugSchema,
  title: z.string(),
  /** The doc's own last change. */
  updatedAt: z.string(),
  /** What changed in its sources since, newest first. */
  changes: z.array(docsStaleChangeSchema),
});
export type DocsStalePage = z.infer<typeof docsStalePageSchema>;

/** A doc that declares a key its kind's registry doesn't have. */
export const docsCoverageProblemSchema = z.object({
  slug: handbookSlugSchema,
  title: z.string(),
  kind: z.enum([...docsCoverageKinds, "sources"]),
  keys: z.array(z.string()),
});
export type DocsCoverageProblem = z.infer<typeof docsCoverageProblemSchema>;

export const docsCoverageSchema = z.object({
  /** Docs in the original language; translations aren't counted. */
  pages: z.number().int().nonnegative(),
  /** When the docs as a whole last changed. */
  updatedAt: z.string().nullable(),
  /**
   * When staleness was read: the main commit the committed docs history was
   * written at, or now when it's read from git.
   */
  staleAsOf: z.string().nullable(),
  kinds: z.array(docsCoverageKindSchema),
  stale: z.array(docsStalePageSchema),
  problems: z.array(docsCoverageProblemSchema),
  /** Docs that declare nothing at all. */
  undeclared: z.array(
    z.object({ slug: handbookSlugSchema, title: z.string() }),
  ),
});
export type DocsCoverage = z.infer<typeof docsCoverageSchema>;

/** What the `docs_coverage` agent tool takes. */
export const docsCoverageToolInputSchema = z
  .object({
    kind: z
      .enum(docsCoverageKinds)
      .optional()
      .describe("Only this kind's uncovered items"),
    limit: z
      .number()
      .int()
      .min(1)
      .max(500)
      .optional()
      .describe("Uncovered items per kind, 50 by default"),
  })
  .strict();
