/*
 * Emails built like pages (PRD 146, part A). A campaign, an automation's
 * email or a saved template can carry a design beside its Markdown: a tree
 * of email-safe blocks in the site editor's own format (Craft.js's
 * serialized nodes, keyed by id from "ROOT"), so the editor's canvas,
 * layers, drag and undo open it as they open a page.
 *
 * The root holds sections; a section holds blocks and columns; a column
 * holds blocks. Styles are the email brand's (PRD 145, part A): a section's
 * ground is the card, the background or the accent, a heading has three
 * sizes, a text four styles, so a built email can't leave the brand or fail
 * its contrast. Anything else in a saved tree (a block where it can't go, a
 * prop out of range) is left out or read as its default, so the server's
 * render and the editor's canvas read a tree the same way.
 *
 * Writing (Markdown with email blocks) turns into a design one way:
 * `emailTreeFromMarkdown`. A design never turns back into Markdown.
 */
import type { Nodes, PhrasingContent } from "mdast";
import { z } from "zod";
import type { EmailCard, EmailCardKind, EmailPart } from "./email-blocks.js";
import {
  emailBlockLimits,
  emailButtonHref,
  emailPartsOf,
} from "./email-blocks.js";
import { emailCardKey } from "./email-cards.js";
import {
  escapeInlineMarkdown,
  inlineMarkdownLinks,
  inlineMarkdownPlain,
} from "./inline-markdown.js";
import { markdownTree } from "./markdown.js";

/** The tree's root node, as Craft names it. */
export const emailTreeRoot = "ROOT";

export const emailBlockNames = [
  "EmailRoot",
  "EmailSection",
  "EmailColumns",
  "EmailColumn",
  "EmailHeading",
  "EmailText",
  "EmailImage",
  "EmailButton",
  "EmailDivider",
  "EmailSpacer",
  "EmailSocial",
  "EmailFooter",
  "EmailCard",
] as const;
export type EmailBlockName = (typeof emailBlockNames)[number];

/** Blocks that go in a section or a column. */
export const emailLeafBlocks = [
  "EmailHeading",
  "EmailText",
  "EmailImage",
  "EmailButton",
  "EmailDivider",
  "EmailSpacer",
  "EmailSocial",
  "EmailFooter",
  "EmailCard",
] as const satisfies readonly EmailBlockName[];
export type EmailLeafName = (typeof emailLeafBlocks)[number];

export const isEmailLeaf = (name: string): name is EmailLeafName =>
  (emailLeafBlocks as readonly string[]).includes(name);

export const emailTreeLimits = {
  /** Nodes in one design, the root included. */
  nodes: 300,
  /** Children of one node. */
  children: 60,
  /** A node's id, as Craft makes them. */
  id: 64,
  heading: 300,
  text: 5000,
  footer: 1000,
  alt: 300,
  /** A design, as JSON. */
  bytes: 200_000,
  /** A row's columns. */
  columns: { min: 2, max: 3 },
} as const;

export const emailSectionGrounds = ["card", "background", "accent"] as const;
export type EmailSectionGround = (typeof emailSectionGrounds)[number];
export const emailSectionGroundLabels: Record<EmailSectionGround, string> = {
  card: "Card",
  background: "Background",
  accent: "Accent",
};

/** A section's room above and below; "none" also drops the sides. */
export const emailSectionPaddings = [
  "none",
  "small",
  "medium",
  "large",
] as const;
export type EmailSectionPadding = (typeof emailSectionPaddings)[number];
export const emailSectionPaddingPx: Record<EmailSectionPadding, number> = {
  none: 0,
  small: 16,
  medium: 32,
  large: 48,
};

export const emailAligns = ["left", "center", "right"] as const;
export type EmailAlign = (typeof emailAligns)[number];

export const emailHeadingLevels = ["h1", "h2", "h3"] as const;
export type EmailHeadingLevel = (typeof emailHeadingLevels)[number];

export const emailTextStyles = ["body", "large", "small", "quote"] as const;
export type EmailTextStyle = (typeof emailTextStyles)[number];

export const emailImageSizes = ["full", "medium", "small"] as const;
export type EmailImageSize = (typeof emailImageSizes)[number];
/** An image's share of the width it sits in. */
export const emailImageShare: Record<EmailImageSize, number> = {
  full: 1,
  medium: 0.66,
  small: 0.4,
};

export const emailSpacerSizes = ["small", "medium", "large"] as const;
export type EmailSpacerSize = (typeof emailSpacerSizes)[number];
export const emailSpacerPx: Record<EmailSpacerSize, number> = {
  small: 16,
  medium: 32,
  large: 48,
};

export const emailButtonWidths = ["auto", "full"] as const;
export type EmailButtonWidth = (typeof emailButtonWidths)[number];

/**
 * The per-recipient slot a text can hold (PRD 146): the reader's first
 * name. Automation emails fill it; elsewhere it isn't offered.
 */
export const emailFirstNameSlot = "{{first_name}}";

/**
 * The footer (PRD 146): every design has exactly one, the root's linked
 * node under this name, drawn under the card with why the email came, the
 * unsubscribe link and the postal address. It can be styled (a note of
 * its own, its alignment) but never moved or removed.
 */
export const emailFooterSlot = "footer";

/* Each block's props ---------------------------------------------------- */

const text = (max: number) => z.string().max(max);
const blockShapes = {
  EmailRoot: {},
  EmailSection: {
    ground: z.enum(emailSectionGrounds),
    padding: z.enum(emailSectionPaddings),
  },
  EmailColumns: {},
  EmailColumn: {},
  EmailHeading: {
    text: text(emailTreeLimits.heading),
    level: z.enum(emailHeadingLevels),
    align: z.enum(emailAligns),
  },
  EmailText: {
    text: text(emailTreeLimits.text),
    style: z.enum(emailTextStyles),
    align: z.enum(emailAligns),
  },
  EmailImage: {
    src: text(emailBlockLimits.href),
    alt: text(emailTreeLimits.alt),
    href: text(emailBlockLimits.href),
    size: z.enum(emailImageSizes),
    align: z.enum(emailAligns),
  },
  EmailButton: {
    label: text(emailBlockLimits.label),
    href: text(emailBlockLimits.href),
    align: z.enum(emailAligns),
    width: z.enum(emailButtonWidths),
  },
  EmailDivider: {},
  EmailSpacer: { size: z.enum(emailSpacerSizes) },
  EmailSocial: { align: z.enum(emailAligns) },
  EmailFooter: {
    text: text(emailTreeLimits.footer),
    align: z.enum(emailAligns),
  },
  EmailCard: {
    kind: z.enum(["post", "product"]),
    ref: text(emailBlockLimits.ref),
    label: text(emailBlockLimits.label),
  },
} satisfies Record<EmailBlockName, z.ZodRawShape>;

type Shapes = typeof blockShapes;
export type EmailBlockProps<N extends EmailBlockName> = {
  [K in keyof Shapes[N]]: Shapes[N][K] extends z.ZodType
    ? z.infer<Shapes[N][K]>
    : never;
};

/** What a new block of each kind starts with, and what a missing prop reads as. */
export const emailBlockDefaults: {
  [N in EmailBlockName]: EmailBlockProps<N>;
} = {
  EmailRoot: {},
  EmailSection: { ground: "card", padding: "medium" },
  EmailColumns: {},
  EmailColumn: {},
  EmailHeading: { text: "", level: "h2", align: "left" },
  EmailText: { text: "", style: "body", align: "left" },
  EmailImage: { src: "", alt: "", href: "", size: "full", align: "center" },
  EmailButton: { label: "", href: "", align: "left", width: "auto" },
  EmailDivider: {},
  EmailSpacer: { size: "medium" },
  EmailSocial: { align: "center" },
  EmailFooter: { text: "", align: "center" },
  EmailCard: { kind: "post", ref: "", label: "" },
};

/** Each block's props as saved: what's sent is checked, what's missing is fine. */
const strictProps = Object.fromEntries(
  emailBlockNames.map((name) => [
    name,
    z.object(blockShapes[name] as z.ZodRawShape).partial(),
  ]),
) as Record<EmailBlockName, z.ZodObject>;

/**
 * A block's props as the render and the canvas read them: each one that's
 * missing or out of range is its default.
 */
export function emailBlockProps<N extends EmailBlockName>(
  name: N,
  props: unknown,
): EmailBlockProps<N> {
  const given =
    props && typeof props === "object"
      ? (props as Record<string, unknown>)
      : {};
  const shape = blockShapes[name] as z.ZodRawShape;
  const defaults = emailBlockDefaults[name] as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(shape)) {
    const parsed = (shape[key] as z.ZodType).safeParse(given[key]);
    out[key] = parsed.success ? parsed.data : defaults[key];
  }
  return out as EmailBlockProps<N>;
}

/* The tree --------------------------------------------------------------- */

/**
 * Names every object already has (`constructor`, `__proto__`, ...): never
 * a block's id, or reading the tree by id would find the object's own.
 */
const objectNames = new Set(Object.getOwnPropertyNames(Object.prototype));

const nodeIdSchema = z
  .string()
  .min(1)
  .max(emailTreeLimits.id)
  .regex(/^[A-Za-z0-9_-]+$/)
  .refine((id) => !objectNames.has(id), "That name can't be a block's id.");

/**
 * The tree's node with this id, or undefined: only the tree's own, never
 * a name every object has.
 */
export function emailTreeNode(
  tree: Record<string, EmailTreeNode> | null | undefined,
  id: string | null | undefined,
): EmailTreeNode | undefined {
  return tree && id && Object.hasOwn(tree, id) ? tree[id] : undefined;
}

/** One node, as Craft serializes it. */
export const emailTreeNodeSchema = z.object({
  type: z.object({ resolvedName: z.enum(emailBlockNames) }),
  isCanvas: z.boolean().default(false),
  props: z.record(z.string(), z.unknown()).default({}),
  displayName: z.string().max(80).default(""),
  custom: z.record(z.string(), z.unknown()).default({}),
  hidden: z.boolean().default(false),
  nodes: z.array(nodeIdSchema).max(emailTreeLimits.children).default([]),
  linkedNodes: z.record(z.string(), nodeIdSchema).default({}),
  parent: nodeIdSchema.nullable().default(null),
});
export type EmailTreeNode = z.infer<typeof emailTreeNodeSchema>;

const blockLabels: Record<EmailBlockName, string> = {
  EmailRoot: "The email",
  EmailSection: "A section",
  EmailColumns: "Columns",
  EmailColumn: "A column",
  EmailHeading: "A heading",
  EmailText: "A text",
  EmailImage: "An image",
  EmailButton: "A button",
  EmailDivider: "A divider",
  EmailSpacer: "A spacer",
  EmailSocial: "Social links",
  EmailFooter: "A footer",
  EmailCard: "A card",
};

/**
 * A design as it's saved: Craft's nodes by id, with a root that's the
 * email, children that are there, and each block's props in range.
 */
export const emailTreeSchema = z
  .record(nodeIdSchema, emailTreeNodeSchema)
  .superRefine((tree, ctx) => {
    const ids = Object.keys(tree);
    if (ids.length > emailTreeLimits.nodes) {
      ctx.addIssue({
        code: "custom",
        message: `A design can have up to ${emailTreeLimits.nodes} blocks.`,
      });
      return;
    }
    if (emailTreeNode(tree, emailTreeRoot)?.type.resolvedName !== "EmailRoot") {
      ctx.addIssue({ code: "custom", message: "The design has no root." });
      return;
    }
    let footers = 0;
    for (const [id, node] of Object.entries(tree)) {
      const name = node.type.resolvedName;
      if (name === "EmailFooter") footers += 1;
      for (const [slot, child] of Object.entries(node.linkedNodes))
        if (
          id !== emailTreeRoot ||
          slot !== emailFooterSlot ||
          emailTreeNode(tree, child)?.type.resolvedName !== "EmailFooter"
        )
          ctx.addIssue({
            code: "custom",
            path: [id, "linkedNodes"],
            message: "Only the email's footer is fixed in place.",
          });
      if (name === "EmailRoot" && id !== emailTreeRoot)
        ctx.addIssue({
          code: "custom",
          path: [id],
          message: "A design has one root.",
        });
      for (const child of [...node.nodes, ...Object.values(node.linkedNodes)])
        if (!emailTreeNode(tree, child))
          ctx.addIssue({
            code: "custom",
            path: [id],
            message: "A block in the design isn't there.",
          });
      const props = strictProps[name].safeParse(node.props);
      if (!props.success)
        ctx.addIssue({
          code: "custom",
          path: [id, "props"],
          message: `${blockLabels[name]} has a setting out of range: ${props.error.issues[0]?.message ?? ""}`,
        });
    }
    if (footers > 1)
      ctx.addIssue({
        code: "custom",
        message: "An email has one footer.",
      });
    if (JSON.stringify(tree).length > emailTreeLimits.bytes)
      ctx.addIssue({
        code: "custom",
        message: "The design is too large: split it into fewer blocks.",
      });
  });
export type EmailTree = z.infer<typeof emailTreeSchema>;

/* Reading a tree -------------------------------------------------------- */

export type EmailLeafView = {
  [N in EmailLeafName]: { id: string; name: N; props: EmailBlockProps<N> };
}[EmailLeafName];
export type EmailColumnsView = {
  id: string;
  name: "EmailColumns";
  columns: EmailLeafView[][];
};
export type EmailBlockView = EmailLeafView | EmailColumnsView;
export type EmailSectionView = {
  id: string;
  props: EmailBlockProps<"EmailSection">;
  blocks: EmailBlockView[];
};

/**
 * A design's sections and blocks in reading order, each with its props
 * read: what the render, the text, the checks and the canvas all draw.
 * Hidden layers, blocks where they can't go, and columns beyond three are
 * left out; every node is read once, so a tree can't loop.
 */
export function emailTreeView(
  tree: EmailTree | null | undefined,
): EmailSectionView[] {
  const root = emailTreeNode(tree, emailTreeRoot);
  if (!root) return [];
  const seen = new Set<string>([emailTreeRoot]);
  const take = (id: string) => {
    if (seen.has(id)) return null;
    seen.add(id);
    const node = emailTreeNode(tree, id);
    return node && !node.hidden ? node : null;
  };
  const leaves = (ids: readonly string[]): EmailLeafView[] =>
    ids.flatMap((id) => {
      const node = take(id);
      if (!node) return [];
      const name = node.type.resolvedName;
      if (!isEmailLeaf(name) || name === "EmailFooter") return [];
      return [
        { id, name, props: emailBlockProps(name, node.props) } as EmailLeafView,
      ];
    });
  return root.nodes.flatMap((id) => {
    const node = take(id);
    if (node?.type.resolvedName !== "EmailSection") return [];
    const blocks = node.nodes.flatMap((childId): EmailBlockView[] => {
      const child = take(childId);
      if (!child) return [];
      const name = child.type.resolvedName;
      if (name === "EmailColumns") {
        const columns = child.nodes
          .flatMap((columnId) => {
            const column = take(columnId);
            return column?.type.resolvedName === "EmailColumn"
              ? [leaves(column.nodes)]
              : [];
          })
          .slice(0, emailTreeLimits.columns.max);
        return columns.length ? [{ id: childId, name, columns }] : [];
      }
      if (!isEmailLeaf(name) || name === "EmailFooter") return [];
      return [
        {
          id: childId,
          name,
          props: emailBlockProps(name, child.props),
        } as EmailLeafView,
      ];
    });
    return [{ id, props: emailBlockProps("EmailSection", node.props), blocks }];
  });
}

/**
 * The footer's settings: the root's footer, or the defaults when a design
 * has none (the footer's required lines are drawn either way).
 */
export function emailTreeFooter(
  tree: EmailTree | null | undefined,
): EmailBlockProps<"EmailFooter"> & { id: string | null } {
  const linked = emailTreeNode(tree, emailTreeRoot)?.linkedNodes;
  const id =
    linked && Object.hasOwn(linked, emailFooterSlot)
      ? (linked[emailFooterSlot] ?? null)
      : null;
  const node = emailTreeNode(tree, id);
  return node?.type.resolvedName === "EmailFooter" && !node.hidden
    ? { id, ...emailBlockProps("EmailFooter", node.props) }
    : { id: null, ...emailBlockDefaults.EmailFooter };
}

/** Every block of a design, columns opened, in reading order. */
export function emailTreeLeaves(
  tree: EmailTree | null | undefined,
): EmailLeafView[] {
  return emailTreeView(tree).flatMap((section) =>
    section.blocks.flatMap((block) =>
      block.name === "EmailColumns" ? block.columns.flat() : [block],
    ),
  );
}

/** A design's cards, to look up before it's drawn. */
export function emailTreeCards(
  tree: EmailTree | null | undefined,
): EmailCard[] {
  return emailTreeLeaves(tree).flatMap((block) =>
    block.name === "EmailCard" && block.props.ref
      ? [
          {
            kind: block.props.kind as EmailCardKind,
            ref: block.props.ref,
            label: block.props.label,
          },
        ]
      : [],
  );
}

/**
 * A design's words as plain text, block by block: for the spam check, the
 * word count and anything else that reads words.
 */
export function emailTreePlain(tree: EmailTree | null | undefined): string {
  return emailTreeLeaves(tree)
    .map((block) => {
      switch (block.name) {
        case "EmailHeading":
          return block.props.text;
        case "EmailText":
        case "EmailFooter":
          return inlineMarkdownPlain(block.props.text);
        case "EmailButton":
          return block.props.label;
        case "EmailImage":
          return block.props.alt;
        case "EmailCard":
          return block.props.label;
        default:
          return "";
      }
    })
    .concat(inlineMarkdownPlain(emailTreeFooter(tree).text))
    .filter((words) => words.trim())
    .join("\n\n");
}

/** Whether a design has anything a reader would see. */
export function emailTreeHasContent(
  tree: EmailTree | null | undefined,
): boolean {
  return emailTreeLeaves(tree).some((block) => {
    switch (block.name) {
      case "EmailHeading":
        return !!block.props.text.trim();
      case "EmailText":
        return !!inlineMarkdownPlain(block.props.text).trim();
      case "EmailImage":
        return !!block.props.src.trim();
      case "EmailButton":
        return !!block.props.label.trim();
      case "EmailCard":
        return !!block.props.ref.trim();
      default:
        return false;
    }
  });
}

/** An image's address as a design keeps it: a site path or https. */
export function emailImageSrc(src: string) {
  const value = src.trim();
  if (!value || /[\s<>"]/.test(value)) return null;
  return /^\/(?![/\\])/.test(value) ||
    /^https:\/\/[^/?#\s]+\.[^/?#\s]+/i.test(value)
    ? value
    : null;
}

export type EmailTreeProblem = {
  /** As the pre-send check groups it. */
  kind: "content" | "links";
  level: "error" | "warning";
  message: string;
  /** The block to select. */
  nodeId?: string;
};

/**
 * What's wrong with a design before it goes out: errors block the send
 * (an empty design, a button or a link that goes nowhere), warnings don't
 * (an image without a picture or alt text, a card without its post or
 * product). The pre-send check, the editor and automations' checks share
 * it.
 */
export function emailTreeProblems(
  tree: EmailTree | null | undefined,
): EmailTreeProblem[] {
  const problems: EmailTreeProblem[] = [];
  if (!emailTreeHasContent(tree))
    problems.push({
      kind: "content",
      level: "error",
      message: "The design is empty: add a heading, some text or an image.",
    });
  const footer = emailTreeFooter(tree);
  const blocks: EmailLeafView[] = [
    ...emailTreeLeaves(tree),
    ...(footer.id
      ? [
          {
            id: footer.id,
            name: "EmailFooter" as const,
            props: { text: footer.text, align: footer.align },
          },
        ]
      : []),
  ];
  for (const block of blocks) {
    switch (block.name) {
      case "EmailButton": {
        const label = block.props.label.trim();
        if (!label)
          problems.push({
            kind: "content",
            level: "error",
            message: "A button has no words.",
            nodeId: block.id,
          });
        if (!block.props.href.trim())
          problems.push({
            kind: "links",
            level: "error",
            message: `The button "${label || "Button"}" has no link.`,
            nodeId: block.id,
          });
        else if (!emailButtonHref(block.props.href))
          problems.push({
            kind: "links",
            level: "error",
            message: `The button "${label || "Button"}" links to ${block.props.href}, which isn't a page on this site, an https:// address, an email address or a phone number.`,
            nodeId: block.id,
          });
        break;
      }
      case "EmailImage":
        if (!block.props.src.trim())
          problems.push({
            kind: "content",
            level: "warning",
            message: "An image has no picture yet, so it's left out.",
            nodeId: block.id,
          });
        else if (!emailImageSrc(block.props.src))
          problems.push({
            kind: "content",
            level: "error",
            message: `An image's picture (${block.props.src}) isn't from the media library or an https:// address.`,
            nodeId: block.id,
          });
        else if (!block.props.alt.trim())
          problems.push({
            kind: "content",
            level: "warning",
            message:
              "An image has no alt text: with images off, readers see nothing there.",
            nodeId: block.id,
          });
        if (block.props.href.trim() && !emailButtonHref(block.props.href))
          problems.push({
            kind: "links",
            level: "error",
            message: `An image links to ${block.props.href}, which isn't a page on this site or an https:// address.`,
            nodeId: block.id,
          });
        break;
      case "EmailText":
      case "EmailFooter":
        for (const href of inlineMarkdownLinks(block.props.text))
          if (!emailButtonHref(href))
            problems.push({
              kind: "links",
              level: "error",
              message: `A link goes to ${href}, which isn't a page on this site, an https:// address, an email address or a phone number.`,
              nodeId: block.id,
            });
        break;
      case "EmailCard":
        if (!block.props.ref.trim())
          problems.push({
            kind: "content",
            level: "warning",
            message: "A card has no post or product chosen, so it's left out.",
            nodeId: block.id,
          });
        break;
    }
  }
  return problems;
}

/**
 * Every text a reader sees, changed by `change`: to fill the first name.
 * `markdown` says the text is inline Markdown (a text or a footer), where
 * what's put in needs escaping.
 */
export function mapEmailTreeText(
  tree: EmailTree,
  change: (text: string, markdown: boolean) => string,
): EmailTree {
  const out: EmailTree = {};
  for (const [id, node] of Object.entries(tree)) {
    const name = node.type.resolvedName;
    const key =
      name === "EmailHeading" || name === "EmailText" || name === "EmailFooter"
        ? "text"
        : name === "EmailButton"
          ? "label"
          : null;
    const value = key ? node.props[key] : undefined;
    out[id] =
      key && typeof value === "string"
        ? {
            ...node,
            props: {
              ...node.props,
              [key]: change(
                value,
                name === "EmailText" || name === "EmailFooter",
              ),
            },
          }
        : node;
  }
  return out;
}

/* Building a tree ------------------------------------------------------- */

const blockDisplayNames: Record<EmailBlockName, string> = {
  EmailRoot: "Email",
  EmailSection: "Section",
  EmailColumns: "Columns",
  EmailColumn: "Column",
  EmailHeading: "Heading",
  EmailText: "Text",
  EmailImage: "Image",
  EmailButton: "Button",
  EmailDivider: "Divider",
  EmailSpacer: "Spacer",
  EmailSocial: "Social links",
  EmailFooter: "Footer",
  EmailCard: "Card",
};
export const emailBlockDisplayName = (name: EmailBlockName) =>
  blockDisplayNames[name];

const canvases = new Set<EmailBlockName>([
  "EmailRoot",
  "EmailSection",
  "EmailColumns",
  "EmailColumn",
]);

/** Builds a tree in Craft's format, with ids in order: n1, n2… */
export function emailTreeBuilder() {
  const tree: EmailTree = {};
  let next = 0;
  const add = <N extends EmailBlockName>(
    name: N,
    parent: string | null,
    props: Partial<EmailBlockProps<N>> = {},
    id = `n${++next}`,
  ) => {
    tree[id] = {
      type: { resolvedName: name },
      isCanvas: canvases.has(name),
      props: { ...emailBlockDefaults[name], ...props },
      displayName: blockDisplayNames[name],
      custom: {},
      hidden: false,
      nodes: [],
      linkedNodes: {},
      parent,
    };
    if (parent) tree[parent]?.nodes.push(id);
    return id;
  };
  add("EmailRoot", null, {}, emailTreeRoot);
  /** Sets the footer: the root's fixed last part. */
  const footer = (props: Partial<EmailBlockProps<"EmailFooter">> = {}) => {
    const id = "footer";
    tree[id] = {
      type: { resolvedName: "EmailFooter" },
      isCanvas: false,
      props: { ...emailBlockDefaults.EmailFooter, ...props },
      displayName: blockDisplayNames.EmailFooter,
      custom: {},
      hidden: false,
      nodes: [],
      linkedNodes: {},
      parent: emailTreeRoot,
    };
    const root = tree[emailTreeRoot];
    if (root) root.linkedNodes = { [emailFooterSlot]: id };
    return id;
  };
  return { tree, add, footer };
}

/** A design with its footer, as every design the editor saves has one. */
export function withEmailFooter(tree: EmailTree): EmailTree {
  const root = tree[emailTreeRoot];
  if (!root || emailTreeFooter(tree).id) return tree;
  const id = tree.footer ? `footer${Object.keys(tree).length}` : "footer";
  return {
    ...tree,
    [emailTreeRoot]: { ...root, linkedNodes: { [emailFooterSlot]: id } },
    [id]: {
      type: { resolvedName: "EmailFooter" },
      isCanvas: false,
      props: { ...emailBlockDefaults.EmailFooter },
      displayName: blockDisplayNames.EmailFooter,
      custom: {},
      hidden: false,
      nodes: [],
      linkedNodes: {},
      parent: emailTreeRoot,
    },
  };
}

/** A design to start from: one section with a heading, words and a button. */
export function starterEmailTree(): EmailTree {
  const { tree, add, footer } = emailTreeBuilder();
  const section = add("EmailSection", emailTreeRoot);
  add("EmailHeading", section, { level: "h1" });
  add("EmailText", section);
  footer();
  return tree;
}

/** Inline Markdown from Markdown's phrasing: what a design's text keeps. */
function inlineOf(nodes: readonly PhrasingContent[]): string {
  return nodes
    .map((node): string => {
      switch (node.type) {
        case "text":
          // A soft break in Markdown reads as a space.
          return escapeInlineMarkdown(node.value.replace(/\s*\n\s*/g, " "));
        case "strong":
          return `**${inlineOf(node.children)}**`;
        case "emphasis":
          return `*${inlineOf(node.children)}*`;
        case "delete":
          return inlineOf(node.children);
        case "inlineCode":
          return node.value.includes("`")
            ? escapeInlineMarkdown(node.value)
            : `\`${node.value}\``;
        case "break":
          return "\n";
        case "link":
          return `[${inlineOf(node.children) || escapeInlineMarkdown(node.url)}](${node.url})`;
        case "image":
          return node.alt ? escapeInlineMarkdown(node.alt) : "";
        case "html":
          return escapeInlineMarkdown(node.value);
        default:
          return "children" in node
            ? inlineOf(node.children as PhrasingContent[])
            : "";
      }
    })
    .join("");
}

/** Plain words of any Markdown node, for what a design has no block for. */
function wordsOf(node: Nodes): string {
  if (
    node.type === "text" ||
    node.type === "inlineCode" ||
    node.type === "code"
  )
    return node.value;
  if (node.type === "break") return "\n";
  const kids = (node as { children?: Nodes[] }).children ?? [];
  return kids
    .map(wordsOf)
    .join(node.type === "tableRow" ? " | " : node.type === "table" ? "\n" : "");
}

type Add = ReturnType<typeof emailTreeBuilder>["add"];

/** Markdown's blocks as a design's blocks, added to `parent`. */
function addMarkdown(add: Add, parent: string, markdown: string) {
  const list = (
    node: Extract<Nodes, { type: "list" }>,
    depth: number,
  ): string[] =>
    node.children.flatMap((item, index) => {
      const marker = node.ordered ? `${(node.start ?? 1) + index}. ` : "• ";
      const box =
        item.checked === true ? "☑ " : item.checked === false ? "☐ " : "";
      const lead = `${"  ".repeat(depth)}${marker}${box}`;
      return item.children.flatMap((child, at) =>
        child.type === "paragraph"
          ? [`${at ? "  ".repeat(depth + 1) : lead}${inlineOf(child.children)}`]
          : child.type === "list"
            ? list(child, depth + 1)
            : [
                `${"  ".repeat(depth + 1)}${escapeInlineMarkdown(wordsOf(child))}`,
              ],
      );
    });
  for (const node of markdownTree(markdown).children) {
    switch (node.type) {
      case "heading":
        add("EmailHeading", parent, {
          text: inlineMarkdownPlain(inlineOf(node.children)).slice(
            0,
            emailTreeLimits.heading,
          ),
          level: node.depth <= 1 ? "h1" : node.depth === 2 ? "h2" : "h3",
        });
        break;
      case "paragraph": {
        const images = node.children.filter((child) => child.type === "image");
        const rest = node.children.filter(
          (child) =>
            child.type !== "image" &&
            !(child.type === "text" && !child.value.trim()),
        );
        // A picture on its own line is an image block.
        if (images.length && !rest.length) {
          for (const image of images)
            add("EmailImage", parent, {
              src: image.url.slice(0, emailBlockLimits.href),
              alt: (image.alt ?? "").slice(0, emailTreeLimits.alt),
            });
          break;
        }
        add("EmailText", parent, {
          text: inlineOf(node.children).slice(0, emailTreeLimits.text),
        });
        break;
      }
      case "blockquote":
        add("EmailText", parent, {
          style: "quote",
          text: node.children
            .map((child) =>
              child.type === "paragraph"
                ? inlineOf(child.children)
                : escapeInlineMarkdown(wordsOf(child)),
            )
            .join("\n\n")
            .slice(0, emailTreeLimits.text),
        });
        break;
      case "list":
        add("EmailText", parent, {
          text: list(node, 0).join("\n").slice(0, emailTreeLimits.text),
        });
        break;
      case "thematicBreak":
        add("EmailDivider", parent);
        break;
      case "code":
      case "table":
      case "html":
        // No block for these in an email: their words, as a text.
        if (wordsOf(node).trim())
          add("EmailText", parent, {
            text: escapeInlineMarkdown(wordsOf(node)).slice(
              0,
              emailTreeLimits.text,
            ),
          });
        break;
      default:
        if (wordsOf(node).trim())
          add("EmailText", parent, {
            text: escapeInlineMarkdown(wordsOf(node)).slice(
              0,
              emailTreeLimits.text,
            ),
          });
    }
  }
}

function addParts(
  add: Add,
  parent: string,
  parts: readonly EmailPart[],
  inColumn: boolean,
) {
  for (const part of parts) {
    switch (part.type) {
      case "markdown":
        addMarkdown(add, parent, part.markdown);
        break;
      case "button":
        add("EmailButton", parent, { label: part.label, href: part.href });
        break;
      case "card":
        add("EmailCard", parent, {
          kind: part.kind,
          ref: part.ref,
          label: part.label,
        });
        break;
      case "columns": {
        // Columns don't nest: inside one, the other's words follow on.
        if (inColumn) {
          for (const side of part.columns) addParts(add, parent, side, true);
          break;
        }
        const row = add("EmailColumns", parent);
        for (const side of part.columns)
          addParts(add, add("EmailColumn", row), side, true);
        break;
      }
    }
  }
}

/**
 * Writing as a design, one way (PRD 146): one section holding a block for
 * each part, in order. Headings, paragraphs, pictures on a line of their
 * own, quotes, lists (as lines of a text), dividers, buttons, cards and two
 * columns come across as blocks; code and tables keep their words as text.
 * Empty writing starts the starter design.
 */
export function emailTreeFromMarkdown(markdown: string): EmailTree {
  if (!markdown.trim()) return starterEmailTree();
  const { tree, add, footer } = emailTreeBuilder();
  const section = add("EmailSection", emailTreeRoot);
  addParts(add, section, emailPartsOf(markdown).parts, false);
  footer();
  return tree;
}

/** Where a card in a design is looked up, by its key. */
export const emailTreeCardKeys = (tree: EmailTree | null | undefined) =>
  emailTreeCards(tree).map(emailCardKey);

/* Cards on the canvas ---------------------------------------------------- */

/** Cards the editor's canvas (PRD 146) draws, looked up as a send would. */
export const emailCardLookupSchema = z.object({
  cards: z
    .array(
      z.object({
        kind: z.enum(["post", "product"]),
        ref: z.string().trim().min(1).max(200),
      }),
    )
    .max(emailTreeLimits.nodes),
});
export type EmailCardLookup = z.infer<typeof emailCardLookupSchema>;

export const emailCardDataSchema = z.object({
  title: z.string(),
  detail: z.string(),
  image: z.object({ src: z.string(), alt: z.string() }).nullable(),
  path: z.string(),
  action: z.string(),
});

/** What each card shows, by its key; one that isn't there is left out. */
export const emailCardLookupResultSchema = z.object({
  cards: z.record(z.string(), emailCardDataSchema),
});
