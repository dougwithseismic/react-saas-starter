import { z } from "zod";
import { embedIssue, embedLimits } from "./embeds.js";
import { layoutBlockNames, layoutIssues, layoutLimits } from "./layout.js";
import { mediaManifestSchema } from "./media.js";
import { imageAddressSchema, publicSiteSchema } from "./seo.js";
import {
  notFoundSlug,
  reservedPaths,
  siteBlockNames,
  sitePartBlockNames,
  sitePartSlugs,
} from "./site.js";
import { codeSchema, pageCodeSchema } from "./site-code.js";

// Building blocks the page editor offers. The server stores nothing else, and
// the public renderer resolves only these names.
export const basicBlockNames = [
  "Page",
  "Section",
  "Stack",
  "Heading",
  "Text",
  "Button",
  "Image",
  "Spacer",
  "Divider",
] as const;
// A section under test: SplitTest holds one SplitArm canvas per variant.
export const experimentBlockNames = ["SplitTest", "SplitArm"] as const;
export const pageComponentNames = [
  ...basicBlockNames,
  ...layoutBlockNames,
  ...siteBlockNames,
  ...experimentBlockNames,
] as const;
export type PageComponentName = (typeof pageComponentNames)[number];

/**
 * `markdown` props (the Article block's body) hold a whole post; `html` props
 * (an HTML embed's code) hold up to `embedLimits.html`.
 */
export const pageLimits = {
  nodes: 1500,
  string: 10_000,
  markdown: 60_000,
  title: 200,
  description: 300,
} as const;

// Links and images may point at the web, an address on this site, an email
// address or an anchor. Anything else (javascript:, data:) is refused, and so
// is "//" or "/\", which browsers read as another host, and any whitespace or
// control character: browsers drop tabs and newlines, so "/\t/evil.com"
// would open evil.com.
export function isSafeUrl(value: string) {
  if (/[\s\p{Cc}]/u.test(value)) return false;
  return value === "" || /^(https?:\/\/|mailto:|\/(?![/\\])|#)/i.test(value);
}
const urlProps = new Set(["href", "src"]);

type Issue = "long" | "unsafe";
/**
 * Every string in a block's props, at any depth (section blocks keep lists of
 * cards and links): too long, or a link or image address that isn't safe.
 */
function propIssues(value: unknown, key: string, depth = 0): Issue[] {
  // Deeper than any block nests its props: refuse rather than skip checks.
  if (depth > 8) return value === undefined || value === null ? [] : ["unsafe"];
  if (typeof value === "string") {
    const issues: Issue[] = [];
    const max =
      key === "markdown"
        ? pageLimits.markdown
        : key === "html"
          ? embedLimits.html
          : pageLimits.string;
    if (value.length > max) issues.push("long");
    if (urlProps.has(key) && !isSafeUrl(value)) issues.push("unsafe");
    return issues;
  }
  if (urlProps.has(key) && value !== undefined && value !== null)
    return ["unsafe"];
  if (Array.isArray(value))
    return value.flatMap((item) => propIssues(item, "", depth + 1));
  if (value && typeof value === "object")
    return Object.entries(value).flatMap(([k, v]) =>
      propIssues(v, k, depth + 1),
    );
  return [];
}

const nodeSchema = z.object({
  type: z.object({ resolvedName: z.enum(pageComponentNames) }),
  isCanvas: z.boolean().optional(),
  props: z.record(z.string(), z.unknown()),
  displayName: z.string().max(100).optional(),
  custom: z.record(z.string(), z.unknown()).optional(),
  hidden: z.boolean().optional(),
  nodes: z.array(z.string().max(100)).max(pageLimits.nodes),
  linkedNodes: z.record(z.string(), z.string()).optional(),
  parent: z.string().max(100).nullable().optional(),
});

/**
 * How deep the tree from ROOT goes, through children and linked nodes, or
 * "shared" when a node is listed twice (which also catches cycles).
 */
function depthOf(
  nodes: Record<
    string,
    { nodes: string[]; linkedNodes?: Record<string, string> }
  >,
) {
  let deepest = 0;
  const seen = new Set<string>();
  const stack: [string, number][] = [["ROOT", 0]];
  while (stack.length > 0) {
    const [id, depth] = stack.pop() as [string, number];
    if (seen.has(id)) return "shared";
    seen.add(id);
    deepest = Math.max(deepest, depth);
    const node = nodes[id];
    if (!node) continue;
    for (const child of [
      ...node.nodes,
      ...Object.values(node.linkedNodes ?? {}),
    ])
      stack.push([child, depth + 1]);
  }
  return deepest;
}

/** A page as Craft.js serializes it: nodes keyed by id, starting at ROOT. */
export const pageContentSchema = z
  .record(z.string().max(100), nodeSchema)
  .superRefine((nodes, ctx) => {
    const ids = Object.keys(nodes);
    if (ids.length > pageLimits.nodes)
      ctx.addIssue({
        code: "custom",
        message: `A page can hold up to ${pageLimits.nodes} elements`,
      });
    const root = nodes.ROOT;
    if (root?.type.resolvedName !== "Page")
      ctx.addIssue({ code: "custom", message: "The page has no root" });
    const depth = depthOf(nodes);
    if (depth === "shared")
      ctx.addIssue({
        code: "custom",
        message: "An element is listed under more than one parent",
      });
    else if (depth > layoutLimits.depth)
      ctx.addIssue({
        code: "custom",
        message: `Elements can be nested up to ${layoutLimits.depth} deep`,
      });
    for (const [id, node] of Object.entries(nodes)) {
      for (const child of [
        ...node.nodes,
        ...Object.values(node.linkedNodes ?? {}),
      ])
        if (!nodes[child])
          ctx.addIssue({
            code: "custom",
            message: `Element ${id} lists a child that does not exist`,
          });
      if (
        node.type.resolvedName === "Heading" &&
        node.props.level !== undefined &&
        ![1, 2, 3].includes(node.props.level as number)
      )
        ctx.addIssue({ code: "custom", message: "Headings are level 1 to 3" });
      const layout = layoutIssues(node.type.resolvedName, node.props);
      if (layout.length > 0)
        ctx.addIssue({
          code: "custom",
          message: `Element ${id} has an unsupported ${layout[0]}`,
        });
      const embed = embedIssue(node.type.resolvedName, node.props);
      if (embed) ctx.addIssue({ code: "custom", message: embed });
      const issues = new Set(propIssues(node.props, ""));
      if (issues.has("long"))
        ctx.addIssue({ code: "custom", message: "A text is too long" });
      if (issues.has("unsafe"))
        ctx.addIssue({
          code: "custom",
          message: "Links must start with https://, /, mailto: or #",
        });
    }
  });
export type PageContent = z.infer<typeof pageContentSchema>;

/** A new page: one section with a heading, a paragraph and a button. */
/**
 * A page's content without a header or footer block, which only the shared
 * site parts hold. A page saved with one would otherwise show two headers.
 */
export function withoutSitePartBlocks(content: PageContent): PageContent {
  const dropped = new Set(
    Object.entries(content)
      .filter(([, node]) => sitePartBlockNames.includes(node.type.resolvedName))
      .map(([id]) => id),
  );
  if (dropped.size === 0) return content;
  const out: PageContent = {};
  for (const [id, node] of Object.entries(content)) {
    if (dropped.has(id)) continue;
    out[id] = node.nodes.some((child) => dropped.has(child))
      ? { ...node, nodes: node.nodes.filter((child) => !dropped.has(child)) }
      : node;
  }
  return out;
}

export function starterPageContent(title: string): PageContent {
  const node = (
    resolvedName: PageComponentName,
    props: Record<string, unknown>,
    parent: string | null,
    nodes: string[] = [],
    isCanvas = false,
  ) => ({
    type: { resolvedName },
    isCanvas,
    props,
    displayName: resolvedName,
    custom: {},
    hidden: false,
    nodes,
    linkedNodes: {},
    parent,
  });
  return {
    ROOT: node("Page", {}, null, ["hero"], true),
    hero: node(
      "Section",
      {
        style: {
          desktop: {
            paddingTop: 132,
            paddingBottom: 132,
            paddingInline: "wrap",
            gap: 24,
            alignItems: "flex-start",
          },
          tablet: { paddingTop: 96, paddingBottom: 96 },
          phone: { paddingTop: 64, paddingBottom: 64 },
        },
      },
      "ROOT",
      ["heading", "intro", "cta"],
      true,
    ),
    heading: node("Text", { text: title, tag: "h1", preset: "h1" }, "hero"),
    intro: node(
      "Text",
      {
        text: "Say who this page is for and what they can do here.",
        tag: "p",
        preset: "lg",
        style: { desktop: { maxWidth: 640, color: "var(--muted)" } },
      },
      "hero",
    ),
    cta: node(
      "Button",
      { label: "Get started", href: "/sign-up", variant: "dark" },
      "hero",
    ),
  };
}

// One or more segments split by "/", like "pricing" or "features/billing".
const segment = "[a-z0-9]+(?:-[a-z0-9]+)*";
export const pageSlugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .transform((value) => value.replace(/^\/+|\/+$/g, ""))
  .pipe(
    z
      .string()
      .min(1, "Enter an address")
      .max(200)
      .regex(
        new RegExp(`^${segment}(?:/${segment}){0,3}$`),
        "Use lowercase letters, numbers and single hyphens, with / between parts",
      )
      .refine(
        (value) =>
          !(reservedPaths as readonly string[]).includes(
            value.split("/")[0] ?? "",
          ),
        "The app already uses that address",
      ),
  );
const pageTitleSchema = z
  .string()
  .trim()
  .min(1, "Enter a title")
  .max(pageLimits.title);

export const pageStatusSchema = z.enum(["draft", "published"]);
export type PageStatus = z.infer<typeof pageStatusSchema>;

export const pageSummarySchema = z.object({
  id: z.string(),
  slug: z.string(),
  title: z.string(),
  status: pageStatusSchema,
  // The draft differs from what visitors see (always true before publishing).
  hasUnpublishedChanges: z.boolean(),
  publishedAt: z.string().nullable(),
  updatedAt: z.string(),
  updatedBy: z.string().nullable(),
  // An agent drafted the page (an article, PRD 59) and no person has edited
  // or published it since.
  draftedByAgent: z.boolean().default(false),
  // Visitors need a password to see the page (PRD 80, part C). Defaults to
  // false, so an older server's answer still reads.
  passwordProtected: z.boolean().default(false),
  // The old site's address an agent imported the page from (PRD 66), kept
  // so the editor can flag its images and a person can redirect it.
  importedFrom: z.string().nullable().default(null),
});
export type PageSummary = z.infer<typeof pageSummarySchema>;

export const pageSchema = pageSummarySchema.extend({
  description: z.string(),
  content: pageContentSchema,
  // Code for this page's head on the live site (PRD 80), published with it.
  // Defaults to none, so an older server's answer still reads.
  headCode: z.string().default(""),
  // Its own share image (empty uses the site's) and whether search engines
  // are asked to leave it out (PRD 80), published with it.
  shareImage: z.string().default(""),
  noindex: z.boolean().default(false),
  // Whether the site's own search finds it (PRD 80, part F), published
  // with it.
  inSiteSearch: z.boolean().default(true),
});
export type Page = z.infer<typeof pageSchema>;

/** Password-protected pages (PRD 80, part C). */
export const pagePasswordLimits = { min: 4, max: 128, days: 7 };

/** Sets a page's password, or removes it with null. Takes effect at once. */
export const pagePasswordSchema = z.object({
  password: z
    .string()
    .min(
      pagePasswordLimits.min,
      `Use at least ${pagePasswordLimits.min} characters.`,
    )
    .max(
      pagePasswordLimits.max,
      `Use at most ${pagePasswordLimits.max} characters.`,
    )
    .nullable(),
});

/** A visitor's password for the page at a public address. */
export const pageUnlockSchema = z.object({
  path: z.string().max(300),
  password: z
    .string()
    .min(1, "Enter the password.")
    .max(pagePasswordLimits.max, "That password isn't right."),
});

export const pageListSchema = z.object({ pages: z.array(pageSummarySchema) });

export const pageCreateSchema = z.object({
  title: pageTitleSchema,
  slug: pageSlugSchema,
});
export type PageCreate = z.infer<typeof pageCreateSchema>;

export const pageUpdateSchema = z
  .object({
    title: pageTitleSchema,
    slug: pageSlugSchema,
    description: z.string().trim().max(pageLimits.description),
    content: pageContentSchema,
    headCode: codeSchema,
    shareImage: imageAddressSchema,
    noindex: z.boolean(),
    inSiteSearch: z.boolean(),
  })
  .partial()
  .extend({
    // The draft's updatedAt the editor last loaded or saved. When the draft
    // has changed since (an agent added a test), the save is refused with
    // CONFLICT instead of overwriting it. Left out, the save always goes.
    baseUpdatedAt: z.string().datetime({ offset: true }).optional(),
  })
  .refine(
    ({ baseUpdatedAt: _, ...change }) => Object.keys(change).length > 0,
    "Nothing to change",
  );
export type PageUpdate = z.infer<typeof pageUpdateSchema>;

/* Folders and many pages at once (PRD 80, part G) ---------------------- */

/** Pages changed by one request, at most. */
export const pageBatchLimit = 200;
const pageIdSchema = z.string().min(1).max(200);

/**
 * New addresses for several pages, all or none: pages moved into a folder,
 * or a folder renamed. A published page's old address redirects to it.
 */
export const pageMoveSchema = z.object({
  moves: z
    .array(z.object({ id: pageIdSchema, slug: pageSlugSchema }))
    .min(1)
    .max(pageBatchLimit, `Move up to ${pageBatchLimit} pages at a time.`),
});
export type PageMove = z.infer<typeof pageMoveSchema>;

export const pageBulkActionSchema = z.enum(["publish", "unpublish", "delete"]);
export type PageBulkAction = z.infer<typeof pageBulkActionSchema>;
/** One action on several pages, each on its own: one failing leaves the rest done. */
export const pageBulkSchema = z.object({
  ids: z.array(pageIdSchema).min(1).max(pageBatchLimit),
  action: pageBulkActionSchema,
});
export type PageBulk = z.infer<typeof pageBulkSchema>;
export const pageBulkResultSchema = z.object({
  done: z.array(z.string()),
  failed: z.array(z.object({ id: z.string(), message: z.string() })),
});
export type PageBulkResult = z.infer<typeof pageBulkResultSchema>;

/** Whether a page has an address of its own: not the header, footer or not-found page. */
export function pageHasAddress(slug: string) {
  return !sitePartSlugs.includes(slug) && slug !== notFoundSlug;
}

/** The last part of an address, a page's or a folder's: "launch" for "blog/launch". */
export function pageName(slug: string) {
  return slug.slice(slug.lastIndexOf("/") + 1);
}

/** The address a page gets in another folder: the folder, then its own last part. */
export function slugInFolder(slug: string, folder: string) {
  return folder ? `${folder}/${pageName(slug)}` : pageName(slug);
}

/** Whether a page is folder `folder`'s own page or in it, however deep. */
export function inFolder(slug: string, folder: string) {
  return slug === folder || slug.startsWith(`${folder}/`);
}

/**
 * The address a page gets when folder `from` is renamed `to`: the folder's
 * own page and everything in it move; other pages keep theirs.
 */
export function slugInRenamedFolder(slug: string, from: string, to: string) {
  return inFolder(slug, from) ? to + slug.slice(from.length) : slug;
}

/** What visitors get: the last published version only. */
export const publicPageSchema = z.object({
  slug: z.string(),
  title: z.string(),
  description: z.string(),
  content: pageContentSchema,
  publishedAt: z.string(),
  // Set only when the page has its own (PRD 80).
  shareImage: z.string().optional(),
  noindex: z.boolean().optional(),
});
export type PublicPage = z.infer<typeof publicPageSchema>;

/** A public page with the site's shared header and footer, when published. */
/** Where a renamed page's old address now goes, or null. */
export const pageMovedSchema = z.object({ to: z.string().nullable() });
/** One language a public page is published in, for hreflang and the switcher (PRD 54). */
export const pageAlternateSchema = z.object({
  /** The language's code, as in `siteLanguages`. */
  language: z.string(),
  path: z.string(),
  /** The site's default language: also the page's x-default. */
  isDefault: z.boolean(),
});
export type PageAlternate = z.infer<typeof pageAlternateSchema>;
export const sitePageSchema = z.object({
  page: publicPageSchema,
  header: publicPageSchema.nullable(),
  footer: publicPageSchema.nullable(),
  // Running experiments on this page; the browser asks for its variants.
  experiments: z.array(z.string()).optional(),
  // Whether the page shows some audiences other content (PRD 49); the
  // browser asks which, if any, is this visitor's.
  personalised: z.boolean().optional(),
  // The site's name, share image and verification token for the head.
  site: publicSiteSchema.optional(),
  // Localised pages (PRD 54): the page's language code, its address in that
  // language, and every language it's published in when there's more than
  // one.
  language: z.string().optional(),
  path: z.string().optional(),
  alternates: z.array(pageAlternateSchema).optional(),
  // The library assets the page, header and footer show (PRD 75), by id:
  // their sizes for srcset, alt text and blur placeholder.
  media: mediaManifestSchema.optional(),
  // Custom code (PRD 80): the site's head and body-end code and this page's
  // published head code, added to the live page only.
  code: pageCodeSchema.optional(),
  // The page asks for a password (PRD 80, part C) and this visitor hasn't
  // given it: `page` holds no content, only the root's settings.
  locked: z.boolean().optional(),
});
export type SitePage = z.infer<typeof sitePageSchema>;

/** Installing the site template: the addresses added and those already taken. */
export const templateInstallSchema = z.object({
  created: z.array(z.string()),
  skipped: z.array(z.string()),
});
export type TemplateInstall = z.infer<typeof templateInstallSchema>;
