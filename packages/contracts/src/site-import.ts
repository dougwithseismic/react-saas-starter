/*
 * Importing an existing marketing site (PRD 66). The buyer's agent reads the
 * old site itself (the server never fetches it) and recreates each page from
 * the site's section blocks with `import_page`, as an unpublished draft.
 * `list_blocks` hands the agent this catalogue: each importable block's props
 * as a schema and a short example. Every section is checked against its
 * block's schema, so a section that doesn't fit is refused with the field to
 * fix. Images stay as links to the old site until the buyer replaces them;
 * the editor flags them (`oldSiteImages`).
 */
import { z } from "zod";
import { appBlockName } from "./app-block-define.js";
import {
  type AppBlockKey,
  appBlockFields,
  appBlockLayer,
  appBlockOf,
  appBlocks,
  mapAppBlockText,
} from "./app-blocks.js";
import {
  componentInstanceBlock,
  componentLimits,
} from "./component-instance.js";
import { isSafeUrl, pageLimits, pageSlugSchema } from "./pages.js";
import { blockListLimits, decodedPath, type SiteBlockName } from "./site.js";

// A path on a site ("/images/a.jpg"), never "//host" or "/\host".
const sitePath = /^\/(?![/\\])/;
// A Markdown image: what comes before its address, and the address.
const markdownImage = /(!\[[^\]]*\]\(\s*<?)([^\s)>]+)/g;

const short = (max = 200) => z.string().trim().max(max).optional();
const long = (max = 2000) => z.string().trim().max(max).optional();
const href = z
  .string()
  .trim()
  .max(2000)
  .refine(isSafeUrl, "Links start with https://, /, mailto: or #");
const link = z
  .object({ label: short(80), href: href.optional() })
  .strict()
  .optional();
const image = z
  .object({
    src: z
      .string()
      .trim()
      .max(2000)
      .refine(
        (value) =>
          value === "" || /^https:\/\//i.test(value) || sitePath.test(value),
        "Images are an https:// address, or a path on the old site (/images/team.jpg), which is read against sourceUrl",
      )
      .optional()
      .describe(
        "The image's https:// address. A path on the old site, like /wp-content/team.jpg, is turned into the full address on sourceUrl's host.",
      ),
    alt: short(300),
  })
  .strict()
  .optional();
const list = <T extends z.ZodType>(item: T, max = 24) =>
  z.array(item).max(max).optional();
// The site's icons (featureIcons in the web app); other names show a
// default icon rather than failing.
export const importIconNames = [
  "shield",
  "users",
  "card",
  "handshake",
  "dashboard",
  "pen",
  "mail",
  "database",
  "rocket",
  "globe",
  "lock",
  "zap",
  "chart",
  "code",
  "layers",
  "book",
  "sparkles",
  "help",
  "bell",
  "bot",
  "flask",
  "server",
  "terminal",
  "building",
  "image",
  "history",
  "calendar",
  "message",
  "search",
  "languages",
  "target",
  "cookie",
  "key",
  "workflow",
  "compare",
  "send",
  "pointer",
  "calculator",
] as const;
const icon = z
  .string()
  .trim()
  .max(40)
  .optional()
  .describe(`One of: ${importIconNames.join(", ")}`);

// The pastel card fills (site kit brand.tsx).
const cardTones = [
  "sky",
  "mint",
  "rose",
  "lemon",
  "peach",
  "pink",
  "leaf",
  "ice",
  "apricot",
  "pistachio",
  "lilac",
  "sand",
  "cyan",
  "card",
  "dark",
] as const;
// PageHero's older layouts; every one now draws the same dark band.
const heroVariants = ["plain", "center", "story", "split", "kicker"] as const;

type ImportBlock = {
  /** What the block is for, so the agent can pick it. */
  about: string;
  props: z.ZodObject;
  example: Record<string, unknown>;
};

/** The blocks an imported page is built from, with their props and examples. */
export const importBlocks = {
  PageHero: {
    about:
      "The page's opening band: near-black, with an optional kicker line, the title, a line of text and a button, centred. An image, if given, sits behind it under a dark shade. Put anything longer in the next section (IntroStatement).",
    props: z
      .object({
        /** Accepted from older calls; the band looks the same for each. */
        variant: z.enum(heroVariants).optional(),
        image,
        kicker: short(80),
        title: short(),
        text: long(600),
        cta: link,
      })
      .strict(),
    example: {
      image: { src: "https://old-site.example/hero.jpg", alt: "Our team" },
      kicker: "Pricing",
      title: "Pricing that grows with you",
      text: "Start free. Upgrade when your team does.",
      cta: { label: "Start free", href: "/sign-up" },
    },
  },
  IntroStatement: {
    about:
      "A large statement with a short lead and up to two buttons, for an about or mission section.",
    props: z
      .object({
        kicker: short(80),
        title: short(400),
        lead: long(600),
        text: long(),
        primary: link,
        secondary: link,
      })
      .strict(),
    example: {
      kicker: "Why we exist",
      title: "We build tools that get out of your way.",
      text: "Founded in 2019, we help small teams ship faster.",
      primary: { label: "Our story", href: "/about" },
    },
  },
  FeatureGrid: {
    about:
      "A heading over a grid of cards, each with an icon, a title and a sentence, and an optional closing line with buttons.",
    props: z
      .object({
        kicker: short(80),
        title: short(400),
        items: list(
          z.object({ icon, title: short(), text: long(600) }).strict(),
          blockListLimits.FeatureGrid.items,
        ),
        text: long(600),
        primary: link,
        secondary: link,
      })
      .strict(),
    example: {
      kicker: "Features",
      title: "Everything you need to launch",
      items: [
        { icon: "zap", title: "Fast", text: "Pages load in under a second." },
        {
          icon: "lock",
          title: "Secure",
          text: "Encrypted at rest and in transit.",
        },
      ],
    },
  },
  SolutionPoints: {
    about:
      "A heading and intro over a short list of points (two to four read best), each with an icon, a title and text.",
    props: z
      .object({
        kicker: short(80),
        title: short(400),
        text: long(),
        items: list(
          z.object({ icon, title: short(), text: long(600) }).strict(),
          blockListLimits.SolutionPoints.items,
        ),
      })
      .strict(),
    example: {
      title: "Why teams switch",
      items: [
        {
          icon: "users",
          title: "One login",
          text: "Everyone shares a workspace.",
        },
        {
          icon: "chart",
          title: "Clear reports",
          text: "See what changed each week.",
        },
      ],
    },
  },
  ProcessSteps: {
    about:
      "Numbered steps, each with a title, text, optional ticked points and an optional image: a how-it-works section.",
    props: z
      .object({
        kicker: short(80),
        title: short(400),
        steps: list(
          z
            .object({
              title: short(),
              text: long(),
              checks: list(z.object({ text: short(300) }).strict(), 8),
              image,
            })
            .strict(),
          blockListLimits.ProcessSteps.steps,
        ),
      })
      .strict(),
    example: {
      title: "How it works",
      steps: [
        { title: "Connect", text: "Link your account in a minute." },
        {
          title: "Launch",
          text: "Publish when you're ready.",
          checks: [{ text: "No code" }],
        },
      ],
    },
  },
  StatsRow: {
    about: "A title and a row of big numbers, each with a short caption.",
    props: z
      .object({
        title: short(400),
        note: short(),
        items: list(
          z.object({ value: short(40), text: short(300) }).strict(),
          blockListLimits.StatsRow.items,
        ),
      })
      .strict(),
    example: {
      title: "Trusted by growing teams",
      items: [
        { value: "12k", text: "customers" },
        { value: "99.9%", text: "uptime" },
      ],
    },
  },
  ImageCallout: {
    about:
      "A wide image with a title, text and a button over it: a closing call to action.",
    props: z
      .object({ image, title: short(400), text: long(600), cta: link })
      .strict(),
    example: {
      image: { src: "https://old-site.example/hero.jpg", alt: "Our office" },
      title: "Ready to start?",
      cta: { label: "Book a demo", href: "/contact" },
    },
  },
  Testimonials: {
    about:
      "A row of pastel cards, each a short answer under the question it answers, with where the answer comes from and a link to it.",
    props: z
      .object({
        title: short(400),
        items: list(
          z
            .object({
              quote: long(1000),
              question: short(),
              source: short(),
              href: href.optional(),
              icon,
              tone: z.enum(cardTones).optional(),
            })
            .strict(),
          blockListLimits.Testimonials.items,
        ),
      })
      .strict(),
    example: {
      title: "Asked before you buy",
      items: [
        {
          question: "Can I cancel any time?",
          quote: "Yes. Plans run month to month.",
          source: "From the FAQs",
          href: "/faq",
          tone: "sky",
        },
      ],
    },
  },
  LogoWall: {
    about:
      "Names of customers, partners or tools as a wall of tiles, each with a label and a line of text. Logos are shown as names.",
    props: z
      .object({
        title: short(400),
        note: short(),
        items: list(
          z
            .object({ label: short(60), name: short(80), text: short(300) })
            .strict(),
          blockListLimits.LogoWall.items,
        ),
        ctaText: short(),
        cta: link,
      })
      .strict(),
    example: {
      title: "Works with your stack",
      items: [
        { label: "Payments", name: "Stripe", text: "Billing and invoices." },
      ],
    },
  },
  FaqList: {
    about: "Questions and answers that open one at a time.",
    props: z
      .object({
        tone: z.enum(["light", "dark"]).optional(),
        title: short(400),
        note: short(),
        intro: long(600),
        askLabel: short(80),
        cta: link,
        items: list(
          z.object({ question: short(300), answer: long(4000) }).strict(),
          blockListLimits.FaqList.items,
        ),
      })
      .strict(),
    example: {
      title: "Questions",
      items: [{ question: "Can I cancel?", answer: "Yes, at any time." }],
    },
  },
  SolutionCards: {
    about:
      "A heading over cards that link elsewhere, each with a label, an icon, a title, text and a link: related pages or use cases.",
    props: z
      .object({
        kicker: short(80),
        title: short(400),
        text: long(600),
        cards: list(
          z
            .object({
              label: short(60),
              icon,
              title: short(),
              text: long(600),
              link,
            })
            .strict(),
          blockListLimits.SolutionCards.cards,
        ),
      })
      .strict(),
    example: {
      title: "Keep reading",
      cards: [
        {
          label: "Guide",
          icon: "book",
          title: "Getting started",
          text: "Set up in ten minutes.",
          link: { label: "Read it", href: "/guides/start" },
        },
      ],
    },
  },
  LegalText: {
    about:
      "A legal page (terms, privacy): a title, the date it was updated, an intro and numbered sections of paragraphs and bullets.",
    props: z
      .object({
        title: short(),
        updated: short(80),
        notice: long(1000),
        intro: list(z.object({ text: long() }).strict(), 20),
        sections: list(
          z
            .object({
              title: short(),
              paragraphs: list(z.object({ text: long() }).strict(), 40),
              bullets: list(z.object({ text: long(1000) }).strict(), 40),
              after: list(z.object({ text: long() }).strict(), 20),
            })
            .strict(),
          blockListLimits.LegalText.sections,
        ),
      })
      .strict(),
    example: {
      title: "Privacy policy",
      updated: "1 March 2026",
      intro: [{ text: "This policy explains what we collect." }],
      sections: [
        {
          title: "What we collect",
          paragraphs: [{ text: "Your name and email." }],
          bullets: [{ text: "Account details" }],
        },
      ],
    },
  },
  Article: {
    about:
      "Long-form writing in Markdown (## and ### headings, lists, links, images, tables): a blog post, a guide or any page that is mostly text. No raw HTML.",
    props: z
      .object({
        kicker: short(60),
        title: short(),
        lead: long(600),
        markdown: z.string().trim().max(pageLimits.markdown).optional(),
      })
      .strict(),
    example: {
      kicker: "Blog",
      title: "Five ways to onboard faster",
      lead: "What we learned from a thousand sign-ups.",
      markdown:
        "## Start small\n\nAsk for one thing at a time.\n\n![A sign-up form](https://old-site.example/form.png)",
    },
  },
  LetsTalk: {
    about:
      "A closing card with a big title and one button: dark on near-black, or pale sky on white.",
    props: z
      .object({
        title: short(400),
        cta: link,
        tone: z.enum(["dark", "sky"]).optional(),
      })
      .strict(),
    example: {
      title: "Let's talk",
      cta: { label: "Contact us", href: "/contact" },
    },
  },
} satisfies Partial<Record<SiteBlockName, ImportBlock>>;

export type ImportBlockName = keyof typeof importBlocks;
export const importBlockNames = Object.keys(importBlocks) as [
  ImportBlockName,
  ...ImportBlockName[],
];

/**
 * A section that places one of the site's reusable components (PRD 78): an
 * instance, so it changes when the component is published. The server
 * checks the component, variant and values against list_components.
 */
export const importInstanceSection = {
  about:
    "One of the site's own components (list_components), placed as an instance: it looks like the component and changes when the component is published. Name it by id, pick a variant by id (null is Default) and set its props' values by key. Use it for anything the site already has a component for, such as a call to action.",
  props: z
    .object({
      component: z
        .string()
        .min(1)
        .max(100)
        .describe("The component's id from list_components"),
      variant: z
        .string()
        .min(1)
        .max(100)
        .nullable()
        .default(null)
        .describe("A variant's id from list_components, or null for Default"),
      values: z
        .record(z.string().min(1).max(componentLimits.key), z.unknown())
        .default({})
        .describe(
          "Values for the component's props by key: text for text, rich text, image, link and colour props, true or false for a toggle, one of its options for an option",
        ),
    })
    .strict(),
  example: { component: "cmp_cta", variant: null, values: { title: "Hello" } },
} satisfies ImportBlock;

/**
 * The buyer's blocks from code (PRD 105, part C2), by name, beside the
 * site's: each placed as an AppBlock layer holding its props.
 */
type ImportSectionBlock =
  | ImportBlockName
  | typeof componentInstanceBlock
  | AppBlockKey;
const importSectionBlocks = [
  ...importBlockNames,
  componentInstanceBlock,
  ...appBlocks.map((block) => block.name),
] as [ImportSectionBlock, ...ImportSectionBlock[]];

/** One section of an imported page: a block and its props. */
export const importSectionSchema = z
  .object({
    block: z.enum(importSectionBlocks).describe("A block from list_blocks"),
    props: z
      .record(z.string(), z.unknown())
      .default({})
      .describe("The block's props, as list_blocks describes them"),
  })
  .strict()
  .transform((section, ctx) => {
    const fromCode = appBlockOf(section.block);
    const schema = fromCode
      ? fromCode.props
      : section.block === componentInstanceBlock
        ? importInstanceSection.props
        : importBlocks[section.block as ImportBlockName].props;
    const checked = schema.safeParse(section.props);
    if (checked.success)
      return fromCode
        ? {
            block: appBlockName as typeof appBlockName,
            props: appBlockLayer(
              fromCode,
              checked.data as Record<string, unknown>,
            ),
          }
        : {
            block: section.block as
              | ImportBlockName
              | typeof componentInstanceBlock,
            props:
              section.block === componentInstanceBlock
                ? { ...checked.data, overrides: [] }
                : (checked.data as Record<string, unknown>),
          };
    for (const issue of checked.error.issues)
      ctx.addIssue({
        code: "custom",
        path: ["props", ...issue.path.map((part) => part as string | number)],
        message: `${section.block}: ${issue.message}`,
      });
    return z.NEVER;
  });
export type ImportSection = z.infer<typeof importSectionSchema>;

/** An old page's full web address. */
export const importSourceUrlSchema = z
  .string()
  .trim()
  .max(2000)
  .url()
  .refine(
    (value) => /^https?:\/\//i.test(value),
    "Use the page's http(s) address",
  );

export const importPageInputSchema = z
  .object({
    sourceUrl: importSourceUrlSchema.describe(
      "The old page's full address, e.g. https://old-site.example/pricing. Stored on the page so a person can redirect it later.",
    ),
    title: z.string().trim().min(1).max(pageLimits.title),
    slug: pageSlugSchema.describe(
      'The new page\'s address without the leading slash, e.g. "pricing". Keep the old path where you can. It must be free.',
    ),
    description: z
      .string()
      .trim()
      .max(pageLimits.description)
      .default("")
      .describe(
        "The search result description: the old page's meta description.",
      ),
    nav: z
      .enum(["light", "transparent"])
      .optional()
      .describe(
        "How the site header sits: over a dark hero (transparent) or on white (light). Worked out from the first section when left out.",
      ),
    sections: z
      .array(importSectionSchema)
      .min(1)
      .max(40)
      .describe(
        "The old page's sections from top to bottom, each mapped to a block from list_blocks. Leave out the old header and footer: the site has its own.",
      ),
  })
  .strict()
  // An image path on the old site (/wp-content/team.jpg) becomes its full
  // address there, so it never lands as a broken image on this site.
  .transform((input, ctx) => {
    const refuse = (path: (string | number)[], message: string) =>
      ctx.addIssue({ code: "custom", path, message });
    const resolve = (src: string, path: (string | number)[], block: string) => {
      if (!sitePath.test(src)) return src;
      const url = new URL(src, input.sourceUrl);
      if (url.protocol === "https:") return url.href;
      refuse(
        path,
        `${block}: ${src} is on an http:// site, so it can't load here. Use the image's https:// address.`,
      );
      return src;
    };
    const resolveMarkdown = (
      markdown: string,
      path: (string | number)[],
      block: string,
    ) =>
      markdown.replace(markdownImage, (whole, start: string, src: string) => {
        if (/^https:\/\//i.test(src)) return whole;
        if (sitePath.test(src)) return `${start}${resolve(src, path, block)}`;
        refuse(
          path,
          `${block}: the Markdown image ${src} needs an https:// address or a path on the old site`,
        );
        return whole;
      });
    const walk = (
      value: unknown,
      key: string,
      path: (string | number)[],
      block: string,
    ): unknown => {
      if (typeof value === "string") {
        if (key === "src") return resolve(value, path, block);
        if (key !== "markdown") return value;
        return resolveMarkdown(value, path, block);
      }
      if (Array.isArray(value))
        return value.map((item, i) => walk(item, "", [...path, i], block));
      if (value && typeof value === "object")
        return Object.fromEntries(
          Object.entries(value).map(([k, v]) => [
            k,
            walk(v, k, [...path, k], block),
          ]),
        );
      return value;
    };
    return {
      ...input,
      sections: input.sections.map((section, i) => {
        const path = ["sections", i, "props"];
        // A block from code's images and Markdown, by field whatever
        // they're called (PRD 105, part C2).
        const fromCode =
          section.block === appBlockName
            ? appBlockOf(section.props.block)
            : undefined;
        if (fromCode)
          return {
            ...section,
            props: {
              ...section.props,
              props: mapAppBlockText(
                appBlockFields(fromCode),
                section.props.props as Record<string, unknown>,
                (value, field, at) =>
                  field === "image"
                    ? resolve(value, [...path, ...at], fromCode.name)
                    : field === "markdown"
                      ? resolveMarkdown(value, [...path, ...at], fromCode.name)
                      : value,
              ),
            },
          };
        return {
          ...section,
          props: walk(section.props, "", path, section.block) as Record<
            string,
            unknown
          >,
        };
      }),
    };
  });
export type ImportPageInput = z.infer<typeof importPageInputSchema>;

/** The header over a dark first band (a hero or legal text), else on white. */
export function importNav(input: Pick<ImportPageInput, "nav" | "sections">) {
  if (input.nav) return input.nav;
  const first = input.sections[0]?.block;
  return first === "PageHero" || first === "LegalText"
    ? "transparent"
    : "light";
}

export const importInstructions =
  "Read the old page yourself and recreate it top to bottom from the blocks list_blocks returns: pick the closest block for each section, keep its words as they are, and leave out the old header, footer, cookie banner and navigation. Keep links and image addresses as they are on the old site (an image path like /wp-content/team.jpg is turned into its full address there); images stay there until a person replaces them. Where the site has a component for a section (list_components), place it as a ComponentInstance section instead. Blocks named app_ are the site's own, made for it: prefer one where it fits. Use the old page's path as the slug where it's free. Send each page once with import_page. Nothing is published: a person reviews each page in the editor, publishes it, and can then redirect the old address to it.";

/**
 * The old page's address as the site's router reads it: "/about", and
 * "/über-uns" for https://old.example/%C3%BCber-uns/.
 */
export function importOldPath(sourceUrl: string) {
  try {
    const { pathname } = new URL(sourceUrl);
    return decodedPath(`/${pathname.replace(/^\/+|\/+$/g, "")}`);
  } catch {
    return null;
  }
}

function originOf(url: string | null | undefined) {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    return /^https?:$/.test(parsed.protocol) ? parsed.origin : null;
  } catch {
    return null;
  }
}

/** An image loading from another site, and where it sits on the page. */
export type OldSiteImage = {
  nodeId: string;
  src: string;
  host: string;
  block: string;
};

/**
 * Images on a page that load from another site (PRD 66): every absolute
 * `src` prop at any depth and every Markdown image (a block from code's
 * image and Markdown props, by field), whose origin isn't one of the site's
 * own (`ownOrigins`). An imported page's images may sit on the old site's
 * CDN (Webflow's, Framer's, WordPress's i0.wp.com) rather than its own
 * host, so every other origin counts.
 */
export function oldSiteImages(
  content: Record<
    string,
    { type: { resolvedName: string }; props?: Record<string, unknown> }
  >,
  ownOrigins: readonly (string | null | undefined)[],
): OldSiteImage[] {
  const own = new Set(ownOrigins.map(originOf).filter(Boolean));
  const found: OldSiteImage[] = [];
  for (const [nodeId, node] of Object.entries(content)) {
    const seen = new Set<string>();
    const add = (src: string) => {
      const origin = originOf(src);
      if (!origin || own.has(origin) || seen.has(src)) return;
      seen.add(src);
      found.push({
        nodeId,
        src,
        host: new URL(origin).host,
        block: node.type.resolvedName,
      });
    };
    const visit = (kind: "image" | "markdown", value: string) => {
      if (kind === "image") add(value);
      else
        for (const match of value.matchAll(markdownImage))
          if (match[2]) add(match[2]);
    };
    const walk = (value: unknown, key: string, depth: number) => {
      if (depth > 8) return;
      if (typeof value === "string") {
        if (key === "src") visit("image", value);
        else if (key === "markdown") visit("markdown", value);
        return;
      }
      if (Array.isArray(value))
        for (const item of value) walk(item, "", depth + 1);
      else if (value && typeof value === "object")
        for (const [k, v] of Object.entries(value)) walk(v, k, depth + 1);
    };
    // A block from code's by field, whatever they're called (PRD 105, part
    // C2); the rest by key.
    const fromCode =
      node.type.resolvedName === appBlockName
        ? appBlockOf(node.props?.block)
        : undefined;
    const props = node.props?.props;
    if (fromCode && props && typeof props === "object")
      mapAppBlockText(
        appBlockFields(fromCode),
        props as Record<string, unknown>,
        (value, field) => {
          if (field === "image" || field === "markdown") visit(field, value);
          return value;
        },
      );
    else walk(node.props ?? {}, "", 0);
  }
  return found;
}

/** The redirect an imported page's old address can get, once reviewed. */
export const importRedirectSchema = z.object({
  from: z.string(),
  to: z.string(),
});
export type ImportRedirect = z.infer<typeof importRedirectSchema>;
