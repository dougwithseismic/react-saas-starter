import { z } from "zod";

// Building blocks the page editor offers. The server stores nothing else, and
// the public renderer resolves only these names.
export const pageComponentNames = [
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
export type PageComponentName = (typeof pageComponentNames)[number];

export const pageLimits = { nodes: 500, string: 10_000, title: 200 } as const;

// Links and images may point at the web, an address on this site, an email
// address or an anchor. Anything else (javascript:, data:) is refused, and so
// is "//" or "/\", which browsers read as another host.
export function isSafeUrl(value: string) {
  return value === "" || /^(https?:\/\/|mailto:|\/(?![/\\])|#)/i.test(value);
}
const urlProps = new Set(["href", "src"]);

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
    for (const [id, node] of Object.entries(nodes)) {
      for (const child of node.nodes)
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
      for (const [key, value] of Object.entries(node.props)) {
        if (typeof value === "string" && value.length > pageLimits.string)
          ctx.addIssue({ code: "custom", message: "A text is too long" });
        if (
          urlProps.has(key) &&
          (typeof value !== "string" || !isSafeUrl(value))
        )
          ctx.addIssue({
            code: "custom",
            message: "Links must start with https://, /, mailto: or #",
          });
      }
    }
  });
export type PageContent = z.infer<typeof pageContentSchema>;

/** A new page: one section with a heading, a paragraph and a button. */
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
    hero: node("Section", {}, "ROOT", ["heading", "intro", "cta"], true),
    heading: node("Heading", { text: title, level: 1 }, "hero"),
    intro: node(
      "Text",
      { text: "Say who this page is for and what they can do here." },
      "hero",
    ),
    cta: node("Button", { label: "Get started", href: "/sign-up" }, "hero"),
  };
}

export const pageSlugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(1, "Enter an address")
  .max(100)
  .regex(
    /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
    "Use lowercase letters, numbers and single hyphens",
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
});
export type PageSummary = z.infer<typeof pageSummarySchema>;

export const pageSchema = pageSummarySchema.extend({
  description: z.string(),
  content: pageContentSchema,
});
export type Page = z.infer<typeof pageSchema>;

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
    description: z.string().trim().max(300),
    content: pageContentSchema,
  })
  .partial()
  .refine((value) => Object.keys(value).length > 0, "Nothing to change");
export type PageUpdate = z.infer<typeof pageUpdateSchema>;

/** What visitors get: the last published version only. */
export const publicPageSchema = z.object({
  slug: z.string(),
  title: z.string(),
  description: z.string(),
  content: pageContentSchema,
  publishedAt: z.string(),
});
export type PublicPage = z.infer<typeof publicPageSchema>;
