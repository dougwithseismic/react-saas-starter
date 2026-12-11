import { z } from "zod";
import {
  isAnswerPageSlug,
  isGlossaryPageSlug,
  siteAnswerSchema,
  siteTermSchema,
} from "./answers-site.js";
import {
  type AppBlockField,
  appBlockKeyPattern,
  appBlockName,
  appBlockNames,
} from "./app-block-define.js";
import {
  appBlockFields,
  appBlockOf,
  checkAppBlockProps,
  mapAppBlockText,
} from "./app-blocks.js";
import { isBookingPageSlug, siteBookingSchema } from "./bookings.js";
import { isCommunityPageSlug, siteCommunitySchema } from "./community.js";
import {
  componentBlockNames,
  componentInstanceBlock,
  componentInstanceIssue,
} from "./component-instance.js";
import {
  coursePageSlugs,
  isCoursePageSlug,
  siteCourseSchema,
} from "./courses.js";
import { boundField } from "./data-fields.js";
import { embedIssue, embedLimits } from "./embeds.js";
import { isEventPageSlug, siteEventsSchema } from "./events.js";
import { inlineMarkdownTree, isMarkdownFormat } from "./inline-markdown.js";
import { layoutBlockNames, layoutIssues, layoutLimits } from "./layout.js";
import { linkTermSchema } from "./link-term.js";
import { unsafeMarkdownLink } from "./markdown.js";
import { mediaManifestSchema } from "./media.js";
import { isMembersPageSlug } from "./members-site.js";
import {
  isNewsletterPageSlug,
  siteNewsletterSchema,
} from "./newsletter-site.js";
import { overlaySiteRulesSchema } from "./overlay-rules.js";
import {
  isOverlaySlug,
  overlayIssue,
  overlaySettingsSchema,
} from "./overlays.js";
import {
  hasLockedBlocks,
  lockBlockNames,
  lockedBlockName,
  overlayLockedMessage,
  pageAccessSchema,
  pageMeterSchema,
  readAccessRule,
} from "./paywalls.js";
import { shownWords } from "./plan-facts.js";
import { imageAddressSchema, publicSiteSchema } from "./seo.js";
import {
  homeSlug,
  notFoundSlug,
  reservedPaths,
  siteBlockNames,
  sitePartBlockNames,
  sitePartSlugs,
} from "./site.js";
import { codeSchema, pageCodeSchema } from "./site-code.js";
import { isModePageSlug, shownSiteStatusSchema } from "./site-status.js";
import { isStorePageSlug, siteStoreSchema } from "./store.js";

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
// Overlay starters (PRD 95): a live countdown, and the spot on a page where
// an in-place overlay shows (the server puts it there).
export const starterBlockNames = ["Countdown", "InPlaceOverlay"] as const;
export const pageComponentNames = [
  ...basicBlockNames,
  ...layoutBlockNames,
  ...siteBlockNames,
  ...experimentBlockNames,
  // Members-only content (PRD 94): the Locked block, and the blocks only
  // a paywall offers.
  ...lockBlockNames,
  ...starterBlockNames,
  // Reusable components (PRD 78): an instance of one, by reference.
  ...componentBlockNames,
  // A block registered in code (PRD 105, part C2), by its name.
  ...appBlockNames,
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
    // A link or picture from the page's item (`{event.register}`, PRD 155)
    // is checked once it's filled in, where it's drawn.
    if (urlProps.has(key) && !isSafeUrl(value) && !boundField(value))
      issues.push("unsafe");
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

/**
 * Whether a layer's props hold a string that's too long or a link or image
 * address that isn't safe, the checks every saved tree's props get (an
 * instance's overrides are checked again once applied, PRD 78).
 */
export const unsafeProps = (props: Record<string, unknown>) =>
  propIssues(props, "").length > 0;

/**
 * What's wrong with a block from code (PRD 105, part C2): its props checked
 * against its schema, and its link and image props as every block's are.
 * Writes check it (`unsafeContentLink`); reading doesn't, as a schema can
 * change in code after a page saves the block: the page still renders (the
 * block draws nothing) and opens in the editor, which says what to fix. A
 * block no longer in code passes as it is, so removing one never stops its
 * pages saving or publishing; the editor says it's gone.
 */
export function appBlockIssue(props: Record<string, unknown>): string | null {
  if (typeof props.block !== "string" || !appBlockKeyPattern.test(props.block))
    return "A block from code is named app_ and then snake_case";
  const block = appBlockOf(props.block);
  if (!block) return null;
  const checked = checkAppBlockProps(block, props.props);
  if ("where" in checked)
    return `The ${block.title} block's ${checked.where}: ${checked.message}`;
  return unsafeAppBlockText(appBlockFields(block), checked.data);
}

/**
 * A block from code's link, image and Markdown props checked as every
 * block's are, by field whatever they're called, or null.
 */
export function unsafeAppBlockText(
  fields: AppBlockField[],
  props: Record<string, unknown>,
): string | null {
  let issue: string | null = null;
  mapAppBlockText(fields, props, (value, field) => {
    if (issue) return value;
    if ((field === "href" || field === "image") && !isSafeUrl(value))
      issue = "Links must start with https://, /, mailto: or #";
    else if (field === "markdown") issue = unsafeMarkdownLink(value);
    return value;
  });
  return issue;
}

/** One Craft.js node whose block is one of `names`. */
function nodeSchemaOf<const T extends readonly [string, ...string[]]>(
  names: T,
) {
  return z.object({
    type: z.object({ resolvedName: z.enum(names) }),
    isCanvas: z.boolean().optional(),
    props: z.record(z.string(), z.unknown()),
    displayName: z.string().max(100).optional(),
    custom: z.record(z.string(), z.unknown()).optional(),
    hidden: z.boolean().optional(),
    nodes: z.array(z.string().max(100)).max(pageLimits.nodes),
    linkedNodes: z.record(z.string(), z.string()).optional(),
    parent: z.string().max(100).nullable().optional(),
  });
}
const nodeSchema = nodeSchemaOf(pageComponentNames);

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

/**
 * The checks every stored Craft.js tree gets, a page's or a form's (PRD 87):
 * at most `max` elements, a Page at ROOT, no element listed twice, nesting
 * no deeper than the layout allows, children that exist, and safe, short
 * props.
 */
export function checkContentTree(
  nodes: Record<
    string,
    {
      type: { resolvedName: string };
      props: Record<string, unknown>;
      nodes: string[];
      linkedNodes?: Record<string, string>;
    }
  >,
  ctx: z.RefinementCtx,
  max: { nodes: number; noun: string } = {
    nodes: pageLimits.nodes,
    noun: "A page",
  },
) {
  const ids = Object.keys(nodes);
  if (ids.length > max.nodes)
    ctx.addIssue({
      code: "custom",
      message: `${max.noun} can hold up to ${max.nodes} elements`,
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
    if (node.type.resolvedName === componentInstanceBlock) {
      const instance = componentInstanceIssue(node.props, node.nodes);
      if (instance) ctx.addIssue({ code: "custom", message: instance });
    }
    if (
      node.type.resolvedName === lockedBlockName &&
      !readAccessRule(node.props.rule)
    )
      ctx.addIssue({
        code: "custom",
        message:
          "A Locked block needs a rule: signed in, a paid plan, plans or a feature",
      });
    // A text block's links once it's formatted (PRD 97 part B), which no
    // page saved before then has. An Article's are checked where a tree is
    // written (`unsafeContentLink`).
    const formatted =
      isMarkdownFormat(node.props.format) &&
      typeof node.props.text === "string" &&
      unsafeMarkdownLink(node.props.text, inlineMarkdownTree);
    if (formatted) ctx.addIssue({ code: "custom", message: formatted });
    const issues = new Set(propIssues(node.props, ""));
    if (issues.has("long"))
      ctx.addIssue({ code: "custom", message: "A text is too long" });
    if (issues.has("unsafe"))
      ctx.addIssue({
        code: "custom",
        message: "Links must start with https://, /, mailto: or #",
      });
  }
}

/**
 * A Craft.js tree of these blocks, with the checks every tree gets. A form's
 * layout (PRD 87, part B) is one of these with the form's own blocks added.
 */
export function contentTreeSchema<
  const T extends readonly [string, ...string[]],
>(names: T, max?: { nodes: number; noun: string }) {
  return z
    .record(z.string().max(100), nodeSchemaOf(names))
    .superRefine((nodes, ctx) => checkContentTree(nodes, ctx, max));
}

/** A page as Craft.js serializes it: nodes keyed by id, starting at ROOT. */
export const pageContentSchema = z
  .record(z.string().max(100), nodeSchema)
  .superRefine((nodes, ctx) => {
    checkContentTree(nodes, ctx);
    const root = nodes.ROOT;
    // An overlay's settings, on its root (PRD 79, part C), and its frame's
    // styles (PRD 88), checked like any layer's.
    const overlay = overlayIssue(root?.props);
    if (overlay) ctx.addIssue({ code: "custom", message: overlay });
    // An overlay (a paywall too) can't hold members-only blocks (PRD 94).
    // The server refuses them by the overlay's address too, translations
    // included, and seals what it serves of one as everyone sees it.
    if (root?.props.overlay !== undefined && hasLockedBlocks(nodes))
      ctx.addIssue({ code: "custom", message: overlayLockedMessage });
    if (
      root?.props.style !== undefined &&
      layoutIssues("Section", { style: root.props.style }).length > 0
    )
      ctx.addIssue({
        code: "custom",
        message:
          "The overlay's frame has a style that can't be saved. Check its border, shadow and padding",
      });
  });
export type PageContent = z.infer<typeof pageContentSchema>;

/**
 * The refusal every write of a block tree runs, or null: a javascript:
 * address and the like in an Article's Markdown or a formatted text's
 * words, however it's written (PRD 97 part B), and a block from code whose
 * props don't fit its schema (`appBlockIssue`, PRD 105 part C2). The page
 * save, agent tools, proposals, components, overlays, experiments, template
 * and site patches, form screens and translations all call it, through
 * `pageContentInputSchema`, `checkContentLinks` or the server's
 * `refuseUnsafeLinks`. Reading doesn't (`pageContentSchema` leaves both
 * alone), so a page saved before the check, or before its block's schema
 * changed, still opens in the editor to be fixed.
 */
export function unsafeContentLink(
  nodes: Record<
    string,
    | {
        type?: { resolvedName: string } | string;
        props?: Record<string, unknown>;
      }
    | undefined
  >,
): string | null {
  for (const node of Object.values(nodes)) {
    const props = node?.props;
    if (!props) continue;
    // As stored and as the site shows it (shownWords): a plan token that
    // fills in empty or the Article's trim can't make an address appear.
    const issue =
      (typeof props.markdown === "string" &&
        (unsafeMarkdownLink(props.markdown) ||
          unsafeMarkdownLink(
            shownWords(props.markdown, { markdown: true }),
          ))) ||
      (isMarkdownFormat(props.format) &&
        typeof props.text === "string" &&
        (unsafeMarkdownLink(props.text, inlineMarkdownTree) ||
          unsafeMarkdownLink(shownWords(props.text), inlineMarkdownTree))) ||
      ((typeof node.type === "string" ? node.type : node.type?.resolvedName) ===
        appBlockName &&
        appBlockIssue(props));
    if (issue) return issue;
  }
  return null;
}

/** `unsafeContentLink` as a schema check: `.superRefine(checkContentLinks)`. */
export function checkContentLinks(
  nodes: Parameters<typeof unsafeContentLink>[0],
  ctx: z.RefinementCtx,
) {
  const issue = unsafeContentLink(nodes);
  if (issue) ctx.addIssue({ code: "custom", message: issue });
}

/** A page's content as it's written: its checks and its links. */
export const pageContentInputSchema =
  pageContentSchema.superRefine(checkContentLinks);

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
const tidySlug = z
  .string()
  .trim()
  .toLowerCase()
  .transform((value) => value.replace(/^\/+|\/+$/g, ""));
const slugText = z
  .string()
  .min(1, "Enter an address")
  .max(200)
  .regex(
    new RegExp(`^${segment}(?:/${segment}){0,3}$`),
    "Use lowercase letters, numbers and single hyphens, with / between parts",
  );
/** A new or renamed page's address: never one the app has reserved. */
export const pageSlugSchema = tidySlug.pipe(
  slugText.superRefine((value, ctx) => {
    const first = value.split("/")[0] ?? "";
    if (!(reservedPaths as readonly string[]).includes(first)) return;
    ctx.addIssue({
      code: "custom",
      // The glossary (PRD 96) is a part of the site a visitor knows by name.
      message:
        first === "glossary"
          ? "The glossary answers at /glossary and every address under it. Pick another address."
          : "The app already uses that address",
    });
  }),
);
/**
 * An address shaped like a page's, reserved or not: a page made before its
 * address was reserved (the store's /shop and /products, PRD 93) keeps it.
 */
export const anyPageSlugSchema = tidySlug.pipe(slugText);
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
  // The page has a password of its own (PRD 80, part C); its folder's is
  // `passwordFolder`, and `pageProtection` says which one it asks for.
  // Defaults to false, so an older server's answer still reads.
  passwordProtected: z.boolean().default(false),
  // The deepest folder over the page with a password (PRD 80, part H). The
  // page asks for that folder's password, unless it has its own.
  passwordFolder: z.string().nullable().default(null),
  // Shown as it is while the site is in coming soon or maintenance mode
  // (PRD 92). Missing means no, so an older server's answer still reads.
  keepOpen: z.boolean().optional(),
  // Who may read it (PRD 94): its own access (null follows its folder;
  // a rule of null is Everyone), and the deepest folder over it that sets
  // access. Missing means none, so an older server's answer still reads.
  access: pageAccessSchema.nullable().optional(),
  accessFolder: z
    .object({ folder: z.string(), access: pageAccessSchema })
    .nullable()
    .optional(),
  // The old site's address an agent imported the page from (PRD 66), kept
  // so the editor can flag its images and a person can redirect it.
  importedFrom: z.string().nullable().default(null),
  // A scheduled publish or unpublish (PRD 81, part B), in the list only:
  // the page's own schedule is its own request.
  schedule: z
    .object({
      publishAt: z.string().nullable(),
      unpublishAt: z.string().nullable(),
      // A due one was refused; the page's schedule says why.
      failed: z.boolean(),
    })
    .optional(),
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

export const pageListSchema = z.object({
  pages: z.array(pageSummarySchema),
  // Folders with a password of their own (PRD 80, part H), by address.
  folderPasswords: z.array(z.string()).default([]),
});
export type PageList = z.infer<typeof pageListSchema>;

export const pageCreateSchema = z.object({
  title: pageTitleSchema,
  slug: pageSlugSchema,
  // A saved template to start from (PRD 80, part H); the starter section
  // without one.
  templateId: z.string().min(1).max(200).optional(),
});
export type PageCreate = z.infer<typeof pageCreateSchema>;

export const pageUpdateSchema = z
  .object({
    title: pageTitleSchema,
    slug: pageSlugSchema,
    description: z.string().trim().max(pageLimits.description),
    content: pageContentInputSchema,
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
  // The folder renamed, when the moves are a rename (PRD 80, part H): its
  // password, and those of folders inside it, go with it. It can be renamed
  // from an address the app has since reserved (/shop, PRD 93), not to one.
  folder: z
    .object({ from: anyPageSlugSchema, to: pageSlugSchema })
    .refine((folder) => folder.from !== folder.to, "That's its name already.")
    .optional(),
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

/**
 * A page's or overlay's publish (PRD 88, part A): the draft forms on it to
 * publish in the same go, and the components (PRD 78) its instances use
 * whose changes should go live with it. All of them go live with it, or
 * nothing does.
 */
export const pagePublishSchema = z.strictObject({
  forms: z.array(z.string().min(1).max(200)).max(20).optional(),
  components: z.array(z.string().min(1).max(200)).max(50).optional(),
});
export type PagePublish = z.infer<typeof pagePublishSchema>;
export const pageBulkResultSchema = z.object({
  done: z.array(z.string()),
  failed: z.array(z.object({ id: z.string(), message: z.string() })),
});
export type PageBulkResult = z.infer<typeof pageBulkResultSchema>;

/**
 * Whether a page has an address of its own: not the header, footer,
 * not-found page, an overlay (PRD 79, part C), the coming soon and
 * maintenance pages (PRD 92), one of the store's system pages (PRD 93),
 * which show at every product's or category's address, the courses'
 * (PRD 99), the newsletter's (PRD 100), members' home and the profile page
 * (PRD 101), the community's (PRD 102), the events' (PRD 147) or the
 * booking types' (PRD 156, part D).
 */
export function pageHasAddress(slug: string) {
  return (
    !sitePartSlugs.includes(slug) &&
    slug !== notFoundSlug &&
    !isOverlaySlug(slug) &&
    !isModePageSlug(slug) &&
    !isStorePageSlug(slug) &&
    !isCoursePageSlug(slug) &&
    !isNewsletterPageSlug(slug) &&
    !isMembersPageSlug(slug) &&
    !isCommunityPageSlug(slug) &&
    !isEventPageSlug(slug) &&
    !isBookingPageSlug(slug) &&
    !isAnswerPageSlug(slug) &&
    !isGlossaryPageSlug(slug)
  );
}

/**
 * Whether an A/B test can run on a page: any page with an address of its
 * own, and the Course page (PRD 99, part B2), which is every course's page,
 * so a test of it runs at every course's address.
 */
export function pageIsTestable(slug: string) {
  return pageHasAddress(slug) || slug === coursePageSlugs.course;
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

/* Folder passwords (PRD 80, part H) ----------------------------------- */

/**
 * The folders a page is in, outermost first, its own address last: the
 * page at /blog is the blog folder's own page. The home page lives at /,
 * and the header, footer and not-found page have no address, so none.
 */
export function foldersOver(slug: string): string[] {
  if (slug === homeSlug || !pageHasAddress(slug)) return [];
  const parts = slug.split("/");
  return parts.map((_, end) => parts.slice(0, end + 1).join("/"));
}

/**
 * The deepest of `folders` (those with a password: a Set, or a Map by
 * folder) the page at `slug` is in, or null. The page asks for that
 * folder's password unless it has its own.
 */
export function passwordFolderOf(
  slug: string,
  folders: { has(folder: string): boolean },
): string | null {
  const over = foldersOver(slug);
  for (let at = over.length - 1; at >= 0; at--) {
    const folder = over[at] as string;
    if (folders.has(folder)) return folder;
  }
  return null;
}

/**
 * What a page asks visitors for (PRD 80, parts C and H): its own password,
 * else its folder's, else nothing (null).
 */
export function pageProtection(
  page: Pick<PageSummary, "passwordProtected" | "passwordFolder">,
): { scope: "page" } | { scope: "folder"; folder: string } | null {
  if (page.passwordProtected) return { scope: "page" };
  return page.passwordFolder === null
    ? null
    : { scope: "folder", folder: page.passwordFolder };
}

/** Whether a folder exists: some page's address is inside it. */
function folderInUse(folder: string, slugs: Iterable<string>) {
  for (const slug of slugs) if (slug.startsWith(`${folder}/`)) return true;
  return false;
}

/**
 * The folders with a password once pages have moved to `slugs`: a renamed
 * folder's goes with it (and those of folders inside it), and a folder
 * left without pages loses its own.
 */
export function folderPasswordsAfter(
  folders: Iterable<string>,
  slugs: string[],
  rename?: { from: string; to: string },
) {
  return [...folders]
    .map((folder) =>
      rename ? slugInRenamedFolder(folder, rename.from, rename.to) : folder,
    )
    .filter((folder) => folderInUse(folder, slugs));
}

/**
 * Sets a folder's password, or removes it with null. Takes effect at once.
 * An existing folder, so one at an address reserved since (/shop) counts.
 */
export const pageFolderPasswordSchema = pagePasswordSchema.extend({
  folder: anyPageSlugSchema,
});

/* Page templates (PRD 80, part H) ------------------------------------- */

export const pageTemplateLimits = { count: 50, name: 80, description: 200 };

/** The names of a page's top-level sections, as the Layers panel shows them. */
export function pageOutline(content: PageContent, max = 8): string[] {
  const names: string[] = [];
  for (const id of content.ROOT?.nodes ?? []) {
    const node = content[id];
    if (!node || node.hidden) continue;
    const named = node.custom?.displayName;
    names.push(
      typeof named === "string" && named
        ? named
        : (node.displayName ?? node.type.resolvedName),
    );
    if (names.length === max) break;
  }
  return names;
}

/**
 * A layer's lock and the name it's given in Layers (PRD 77, part A): the
 * editor's own. Both save, with the draft and when it's published, but a
 * visitor sees neither, so a change to them leaves nothing to publish.
 */
export const editorOnlyKeys = ["locked", "displayName"] as const;

/** Content without its layers' editor-only keys, to compare what visitors see. */
export function withoutEditorKeys<T>(content: T): T {
  if (!content || typeof content !== "object") return content;
  return Object.fromEntries(
    Object.entries(content).map(([id, node]) => {
      const custom = (node as { custom?: unknown } | null)?.custom;
      if (!custom || typeof custom !== "object") return [id, node];
      const rest = Object.fromEntries(
        Object.entries(custom).filter(
          ([key]) => !(editorOnlyKeys as readonly string[]).includes(key),
        ),
      );
      const { custom: _, ...bare } = node as Record<string, unknown>;
      // An empty `custom` and none at all read the same.
      return [id, Object.keys(rest).length ? { ...bare, custom: rest } : bare];
    }),
  ) as T;
}

/** A template's name from a page's title, which may be longer. */
export function templateNameFor(title: string) {
  return title.slice(0, pageTemplateLimits.name).trim();
}

const templateNameSchema = z
  .string()
  .trim()
  .min(1, "Name the template")
  .max(
    pageTemplateLimits.name,
    `Use at most ${pageTemplateLimits.name} characters.`,
  );
const templateDescriptionSchema = z
  .string()
  .trim()
  .max(
    pageTemplateLimits.description,
    `Use at most ${pageTemplateLimits.description} characters.`,
  );

export const pageTemplateSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string(),
  // Its top-level sections' names, for the picker's preview.
  sections: z.array(z.string()),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type PageTemplate = z.infer<typeof pageTemplateSchema>;
export const pageTemplateListSchema = z.object({
  templates: z.array(pageTemplateSchema),
});

/** Saves a page's draft as a template; its title names it by default. */
export const pageTemplateCreateSchema = z.object({
  pageId: pageIdSchema,
  name: templateNameSchema.optional(),
  description: templateDescriptionSchema.optional(),
});
export type PageTemplateCreate = z.infer<typeof pageTemplateCreateSchema>;
export const pageTemplateUpdateSchema = z
  .object({ name: templateNameSchema, description: templateDescriptionSchema })
  .partial()
  .refine((change) => Object.keys(change).length > 0, "Nothing to change");
export type PageTemplateUpdate = z.infer<typeof pageTemplateUpdateSchema>;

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
/**
 * A published overlay a public page carries (PRD 79, part C): its content
 * and settings, and whether its automatic triggers run on this page. When
 * they don't, only a link on the page opens it.
 */
export const siteOverlaySchema = z.object({
  id: z.string(),
  name: z.string(),
  title: z.string(),
  settings: overlaySettingsSchema,
  content: pageContentSchema,
  targeted: z.boolean(),
  // Its place in Admin → Overlays' priority order: 0 goes first when
  // several would open at once (PRD 88, part B).
  priority: z.number().int().optional(),
});
export type SiteOverlay = z.infer<typeof siteOverlaySchema>;
/**
 * The in-place overlays for an address the site's own pages don't answer,
 * like a doc or an answer (PRD 106): `GET /api/site/in-place`.
 */
export const siteInPlaceSchema = z.object({
  inPlace: z.array(siteOverlaySchema),
});
/**
 * A paywall a page shows in place of what it locks (PRD 94): an overlay of
 * the paywall kind, with its settings and content.
 */
export const sitePaywallSchema = z.object({
  id: z.string(),
  name: z.string(),
  title: z.string(),
  settings: overlaySettingsSchema,
  content: pageContentSchema,
});
export type SitePaywall = z.infer<typeof sitePaywallSchema>;
/** Whether a coded page's `<Locked>` opens, and its paywall when not. */
export const lockCheckSchema = z.object({
  open: z.boolean(),
  signedIn: z.boolean(),
  paywall: sitePaywallSchema.nullable(),
});
export type LockCheck = z.infer<typeof lockCheckSchema>;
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
  // Overlays this page shows or links to (PRD 79, part C); left out when
  // there are none, so a page without any loads no overlay code.
  overlays: z.array(siteOverlaySchema).optional(),
  // The site-wide overlay rules (quiet time, time zone), with overlays.
  overlayRules: overlaySiteRulesSchema.optional(),
  // The site isn't live (PRD 92): `page` is its coming soon or maintenance
  // page, shown at this address instead, with no header or footer.
  siteStatus: shownSiteStatusSchema.optional(),
  // On a store page (PRD 93): the product or category it shows.
  store: siteStoreSchema.optional(),
  // On a course's page, the course list, or a lesson (PRD 99): the course,
  // its outline and the lesson. Nobody's own progress: that's asked apart.
  course: siteCourseSchema.optional(),
  // On a newsletter page (PRD 100): the archive, or the post it shows.
  newsletter: siteNewsletterSchema.optional(),
  // On an events page (PRD 147): the list, or the event it shows.
  events: siteEventsSchema.optional(),
  // At /book/<slug> drawn from its system page (PRD 156, part D): the
  // booking type it shows. Its open times are asked for apart.
  booking: siteBookingSchema.optional(),
  // At /answers/<slug> drawn from its system page (PRD 159, part A).
  answer: siteAnswerSchema.optional(),
  // At /glossary/<slug> drawn from its system page (PRD 159, part A).
  term: siteTermSchema.optional(),
  // On a community address (PRD 102): the community's base address and
  // what this one shows. Its posts are asked for apart, per member.
  community: siteCommunitySchema.optional(),
  // At /members/<handle> (PRD 101, part A2): the handle the profile page
  // shows. The profile is asked for apart, as the visitor may see it.
  memberProfile: z.object({ handle: z.string() }).optional(),
  // Members-only content (PRD 94): the page or a block on it is locked,
  // whoever's looking (for its structured data). Left out when not.
  paywalled: z.boolean().optional(),
  // With paywalled: whether its locks were sealed for a signed-in visitor.
  // A signed-in browser handed the shared, signed-out answer (the server
  // sends one past a visitor's limit of personal renders) asks again.
  signedIn: z.boolean().optional(),
  // The paywalls its sealed locks show, in the page's language, for a
  // visitor who doesn't pass them. Left out when there are none.
  paywalls: z.array(sitePaywallSchema).optional(),
  // Free reads (PRD 94, part B): where this visitor stands, on a page whose
  // lock allows one and doesn't pass them. `opened` when it's open on one.
  meter: pageMeterSchema.optional(),
  // With paywalled: the site's time zone, which free reads' months and an
  // early-access date are shown in.
  timeZone: z.string().optional(),
  // The glossary terms the page's text mentions or links (PRD 96), its
  // tests' variants and audiences' content included, for its term links
  // and their cards. None on a translation.
  terms: z.array(linkTermSchema).optional(),
  // In-place overlays (PRD 95), drawn where the server put their
  // InPlaceOverlay nodes in the page.
  inPlace: z.array(siteOverlaySchema).optional(),
});
export type SitePage = z.infer<typeof sitePageSchema>;

/** Installing the site template: the addresses added and those already taken. */
export const templateInstallSchema = z.object({
  created: z.array(z.string()),
  skipped: z.array(z.string()),
});
export type TemplateInstall = z.infer<typeof templateInstallSchema>;
