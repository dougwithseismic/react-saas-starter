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
  emailButtonLine,
  emailCardLine,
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
  "EmailMessage",
  "EmailPaywallBreak",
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
  "EmailMessage",
  "EmailPaywallBreak",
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

/*
 * Account mail's slots (PRD 146, part C). An account email is given values
 * when it's sent (`emailTemplateVariables`): `{{name}}` and the rest go in
 * its words as they do in its written form, and two of them carry what the
 * email is for, so the layer holding each is locked (`custom.slot`):
 *
 * - `{{url}}`, the action link (a reset, a sign-in, an invitation): a
 *   button whose link is the slot;
 * - `{{body}}`, the message (an order's table, a notice's words): the
 *   message block, drawn as the server wrote it.
 *
 * A locked layer can't be deleted, cut or emptied, and its slot can't be
 * changed; the save refuses a design without a slot its email needs.
 */
export const emailSlotNames = ["url", "body"] as const;
export type EmailSlot = (typeof emailSlotNames)[number];

/** The slot a layer holds, locked in place, or null. */
export function emailNodeSlot(
  node: { custom?: Record<string, unknown> | null } | null | undefined,
): EmailSlot | null {
  const slot = node?.custom?.slot;
  return slot === "url" || slot === "body" ? slot : null;
}

/** A link that's the action link's slot, spaces and all. */
export const isEmailUrlSlot = (href: string) =>
  /^\{\{\s*url\s*\}\}$/.test(href.trim());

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
  EmailMessage: {},
  EmailPaywallBreak: {},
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
  EmailMessage: {},
  EmailPaywallBreak: {},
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
 * missing or out of range is its default. Words that are only too long are
 * kept: a saved design is held to the limits (`emailTreeSchema`), and one
 * filled in as it's sent can run past them, an event's 20,000-character
 * description in a text or its calendar link in a button (PRD 155, part E).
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
    const value = given[key];
    const parsed = (shape[key] as z.ZodType).safeParse(value);
    out[key] = parsed.success
      ? parsed.data
      : typeof value === "string" &&
          parsed.error.issues.every((issue) => issue.code === "too_big")
        ? value
        : defaults[key];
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
  EmailMessage: "The message",
  EmailPaywallBreak: "A paywall break",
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

/** Whether a design includes a paywall break block (PRD 159, part B). */
export function emailTreeHasPaywallBreak(
  tree: EmailTree | null | undefined,
): boolean {
  return emailTreeLeaves(tree).some(
    (block) => block.name === "EmailPaywallBreak",
  );
}

/**
 * Returns a new EmailTree containing only the blocks strictly before the first
 * EmailPaywallBreak, preserving EmailRoot and EmailFooter. Used for
 * server-side sealing so paid blocks never leave the server for free readers
 * on the web or in free subscriber emails (PRD 159, part B).
 */
export function emailTreeBeforePaywall(tree: EmailTree): EmailTree {
  if (!emailTreeHasPaywallBreak(tree)) return tree;
  const sections = emailTreeView(tree);
  const { tree: out, add, footer } = emailTreeBuilder();
  let stopped = false;
  for (const section of sections) {
    if (stopped) break;
    const kept: EmailBlockView[] = [];
    for (const block of section.blocks) {
      if (block.name === "EmailPaywallBreak") {
        stopped = true;
        break;
      }
      if (block.name === "EmailColumns") {
        const columns: EmailLeafView[][] = [];
        for (const column of block.columns) {
          const leaves: EmailLeafView[] = [];
          for (const leaf of column) {
            if (leaf.name === "EmailPaywallBreak") {
              stopped = true;
              break;
            }
            leaves.push(leaf);
          }
          columns.push(leaves);
          if (stopped) break;
        }
        if (columns.some((column) => column.length > 0)) {
          kept.push({ ...block, columns });
        }
        if (stopped) break;
      } else {
        kept.push(block);
      }
    }
    if (!kept.length) continue;
    const sectionId = add("EmailSection", emailTreeRoot, section.props);
    for (const block of kept) {
      if (block.name === "EmailColumns") {
        const rowId = add("EmailColumns", sectionId);
        for (const column of block.columns) {
          const colId = add("EmailColumn", rowId);
          for (const leaf of column) {
            add(leaf.name, colId, leaf.props as never);
          }
        }
      } else {
        add(block.name, sectionId, block.props as never);
      }
    }
  }
  const foot = emailTreeFooter(tree);
  footer({ text: foot.text, align: foot.align });
  return out;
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
      case "EmailMessage":
        return true;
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
  /** Or the line it's in: the subject or the preview text. */
  field?: "subject" | "preheader";
};

/**
 * The values an email is given, for account mail (PRD 146, part C): the
 * variables it may use and the ones it's no use without. Without it, a
 * design is a broadcast's, which has no slots but the first name.
 */
export type EmailTreeSlots = {
  /** Every `{{name}}` it's given, an event's `{{event.title}}` too. */
  variables: readonly string[];
  /** The ones it needs: `url` as a button's link, `body` as the message. */
  required: readonly string[];
  /** The ones that are addresses, a link whole: `{{event.url}}` (PRD 155). */
  links?: readonly string[];
  /** The value someone most likely meant by one it isn't given. */
  near?: (name: string) => string | undefined;
  /**
   * Whether a `{{name}}` it isn't given arrives blank: account mail reads
   * every name it can and blanks what it hasn't got. Without it, braces.
   */
  blank?: (name: string) => boolean;
  /**
   * Its subject and preview text are filled as its blocks are, so they're
   * checked as they are (account mail, an event's messages).
   */
  envelope?: boolean;
};

/**
 * The `{{name}}` slots in some text: `first_name`, `event.when`, an
 * event's field however it's spelled (`event.start_time`).
 */
const slotsIn = (text: string) =>
  [...text.matchAll(/\{\{\s*([a-zA-Z_]+(?:\.[\w-]+)?)\s*\}\}/g)].map(
    (match) => match[1] ?? "",
  );

/**
 * A link as a design may keep it: an address, the action link's slot, or
 * a value that's an address (an event's page).
 */
const linkOk = (href: string, slots?: EmailTreeSlots) => {
  if (emailButtonHref(href)) return true;
  if (slots?.variables.includes("url") && isEmailUrlSlot(href)) return true;
  const whole = /^\{\{\s*([a-zA-Z]+\.[\w-]+)\s*\}\}$/.exec(href.trim());
  return !!whole?.[1] && !!slots?.links?.includes(whole[1]);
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
  slots?: EmailTreeSlots,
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
        else if (!linkOk(block.props.href, slots))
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
        if (block.props.href.trim() && !linkOk(block.props.href, slots))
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
          if (!linkOk(href, slots))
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
      case "EmailMessage":
        if (!slots?.variables.includes("body"))
          problems.push({
            kind: "content",
            level: "error",
            message:
              "The message block is an account email's own: this email has no message to put there. Remove it.",
            nodeId: block.id,
          });
        break;
    }
  }
  if (slots) problems.push(...slotProblems(tree, blocks, slots));
  // A row draws three columns at most: a fourth would go unsent.
  const { max } = emailTreeLimits.columns;
  for (const section of emailTreeView(tree))
    for (const block of section.blocks) {
      if (block.name !== "EmailColumns") continue;
      const drawn = (emailTreeNode(tree, block.id)?.nodes ?? []).filter(
        (id) => {
          const column = emailTreeNode(tree, id);
          return column?.type.resolvedName === "EmailColumn" && !column.hidden;
        },
      ).length;
      if (drawn > max)
        problems.push({
          kind: "content",
          level: "error",
          message: `A row has ${drawn} columns, and an email shows up to ${max}: remove one so nothing in it is left out.`,
          nodeId: block.id,
        });
    }
  return problems;
}

/** The fields of a block a value can go in, as `fillEmailTree` fills them. */
function blockWords(block: EmailLeafView): string[] {
  const props = block.props as Record<string, unknown>;
  return (fillable[block.name] ?? [])
    .map(([key]) => props[key])
    .filter((value): value is string => typeof value === "string");
}

/**
 * The `{{name}}`s some words hold that the email isn't given, each once,
 * with what would happen to it: blank or braces, as it's sent.
 */
function unknownSlots(slots: EmailTreeSlots) {
  const given = new Set(slots.variables);
  const seen = new Set<string>();
  // An event's fields are many: they're named by one, not listed.
  const own = slots.variables.filter((each) => !each.includes("."));
  const fields = slots.variables.some((each) => each.startsWith("event."));
  const canUse = [
    ...own.map((each) => `{{${each}}}`),
    ...(fields ? ["its event's fields, like {{event.title}}"] : []),
  ];
  return (words: string): string[] =>
    slotsIn(words)
      .filter((name) => !given.has(name) && !seen.has(name))
      .map((name) => {
        seen.add(name);
        if (fields && name.startsWith("event.")) {
          const near = slots.near?.(name);
          return `{{${name}}} isn't one of an event's fields, so it would arrive blank.${near ? ` Did you mean {{${near}}}?` : ""}`;
        }
        const arrives = slots.blank?.(name) ? "blank" : "as braces";
        return `{{${name}}} isn't one of this email's values, so it would arrive ${arrives}. It can use ${canUse.join(", ")}.`;
      });
}

/**
 * The values its subject and preview text name that the email isn't
 * given, for one that fills them (`EmailTreeSlots.envelope`): a subject of
 * "Reminder: {{event.titel}}" would go as "Reminder: ".
 */
export function emailEnvelopeProblems(
  envelope: { subject: string; preheader: string },
  slots: EmailTreeSlots | undefined,
): EmailTreeProblem[] {
  if (!slots?.envelope) return [];
  const unknown = unknownSlots(slots);
  return (["subject", "preheader"] as const).flatMap((field) =>
    unknown(envelope[field]).map((message) => ({
      kind: "content" as const,
      level: "error" as const,
      message: `${field === "subject" ? "The subject" : "The preview text"}: ${message}`,
      field,
    })),
  );
}

/** What an account email's slots need (PRD 146, part C). */
function slotProblems(
  tree: EmailTree | null | undefined,
  blocks: readonly EmailLeafView[],
  slots: EmailTreeSlots,
): EmailTreeProblem[] {
  const problems: EmailTreeProblem[] = [];
  const unknown = unknownSlots(slots);
  for (const block of blocks)
    for (const words of blockWords(block))
      for (const message of unknown(words))
        problems.push({
          kind: "content",
          level: "error",
          message,
          nodeId: block.id,
        });
  if (slots.required.includes("url")) {
    const holds = blocks.some(
      (block) =>
        (block.name === "EmailButton" && isEmailUrlSlot(block.props.href)) ||
        (block.name === "EmailText" &&
          inlineMarkdownLinks(block.props.text).some(isEmailUrlSlot)),
    );
    if (!holds)
      problems.push({
        kind: "links",
        level: "error",
        message:
          "It has no button with its link ({{url}}): without it, the reader can't do what the email is for.",
      });
  }
  if (
    slots.required.includes("body") &&
    !emailTreeLeaves(tree).some((block) => block.name === "EmailMessage")
  )
    problems.push({
      kind: "content",
      level: "error",
      message:
        "It has no message block: the words the server writes for each email (an order, a notice) go there.",
    });
  return problems;
}

/** Each of a block's fields a value can go in, and how it's written. */
export type EmailFieldKind = "plain" | "markdown" | "href";
const fillable: Partial<Record<EmailBlockName, [string, EmailFieldKind][]>> = {
  EmailHeading: [["text", "plain"]],
  EmailText: [["text", "markdown"]],
  EmailFooter: [["text", "markdown"]],
  EmailButton: [
    ["label", "plain"],
    ["href", "href"],
  ],
  EmailImage: [
    ["alt", "plain"],
    ["href", "href"],
  ],
  EmailCard: [["label", "plain"]],
};

/**
 * Every field a value can go in, changed by `change`: account mail's slots
 * filled as it's sent (PRD 146, part C), escaped by the field's kind.
 */
export function fillEmailTree(
  tree: EmailTree,
  change: (value: string, kind: EmailFieldKind) => string,
): EmailTree {
  const out: EmailTree = {};
  for (const [id, node] of Object.entries(tree)) {
    const fields = fillable[node.type.resolvedName];
    if (!fields) {
      out[id] = node;
      continue;
    }
    const props = { ...node.props };
    for (const [key, kind] of fields)
      if (typeof props[key] === "string")
        props[key] = change(props[key] as string, kind);
    out[id] = { ...node, props };
  }
  return out;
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
  EmailMessage: "Message",
  EmailPaywallBreak: "Paywall break",
};
export const emailBlockDisplayName = (name: EmailBlockName) =>
  blockDisplayNames[name];

const canvases = new Set<EmailBlockName>([
  "EmailRoot",
  "EmailSection",
  "EmailColumns",
  "EmailColumn",
]);

/**
 * A new block of a kind, as Craft keeps it, under `parent`: what the agent
 * tools add (PRD 146, part C). The parent's list of children is the
 * caller's to change.
 */
export function newEmailNode<N extends EmailBlockName>(
  name: N,
  parent: string,
  props: Partial<EmailBlockProps<N>> = {},
): EmailTreeNode {
  return {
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
}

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

/**
 * Words escaped as inline Markdown, with a `{{slot}}` left whole: escaping
 * its underscore (`{{first\_name}}`) would stop it being filled, and the
 * reader would get the braces.
 */
export function escapeWords(text: string) {
  return text
    .split(/(\{\{\s*[a-z_][a-z0-9_]*(?:\.[\w-]+)?\s*\}\})/gi)
    .map((part, index) => (index % 2 ? part : escapeInlineMarkdown(part)))
    .join("");
}

/** Inline Markdown from Markdown's phrasing: what a design's text keeps. */
function inlineOf(nodes: readonly PhrasingContent[]): string {
  return nodes
    .map((node): string => {
      switch (node.type) {
        case "text":
          // A soft break in Markdown reads as a space.
          return escapeWords(node.value.replace(/\s*\n\s*/g, " "));
        case "strong":
          return `**${inlineOf(node.children)}**`;
        case "emphasis":
          return `*${inlineOf(node.children)}*`;
        case "delete":
          return inlineOf(node.children);
        case "inlineCode":
          return node.value.includes("`")
            ? escapeWords(node.value)
            : `\`${node.value}\``;
        case "break":
          return "\n";
        case "link":
          return `[${inlineOf(node.children) || escapeWords(node.url)}](${node.url})`;
        case "image":
          return node.alt ? escapeWords(node.alt) : "";
        case "html":
          return escapeWords(node.value);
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

/** A block the writing becomes, before it's placed in a section. */
type Item =
  | {
      name: Exclude<EmailBlockName, "EmailColumns" | "EmailColumn">;
      props: Record<string, unknown>;
    }
  | { name: "EmailColumns"; columns: Item[][] };

const isText = (item: Item): item is Item & { name: "EmailText" } =>
  item.name === "EmailText";

/**
 * Inline Markdown in pieces of at most `max` characters, split where a
 * paragraph, then a line, then a space falls (outside a link's brackets),
 * so long writing becomes several texts and no word is cut off.
 */
function splitInline(text: string, max: number): string[] {
  if (text.length <= max) return [text];
  const cut = (() => {
    const window = text.slice(0, max + 1);
    for (const gap of ["\n\n", "\n"]) {
      const at = window.lastIndexOf(gap);
      if (at > 0) return { at, skip: gap.length };
    }
    // A space outside [words](address), so a link stays whole.
    let depth = 0;
    let best = -1;
    for (let index = 0; index < window.length; index++) {
      const char = window[index];
      if (char === "\\") index++;
      else if (char === "[" || char === "(") depth++;
      else if ((char === "]" || char === ")") && depth > 0) depth--;
      else if (char === " " && depth === 0) best = index;
    }
    if (best <= 0) best = window.lastIndexOf(" ");
    return best > 0 ? { at: best, skip: 1 } : { at: max, skip: 0 };
  })();
  return [
    text.slice(0, cut.at),
    ...splitInline(text.slice(cut.at + cut.skip), max),
  ].filter((piece) => piece.trim());
}

const textItems = (text: string, props: Record<string, unknown> = {}) =>
  splitInline(text, emailTreeLimits.text).map(
    (piece): Item => ({ name: "EmailText", props: { ...props, text: piece } }),
  );

const imageItem = (image: { url: string; alt?: string | null }, href = "") =>
  ({
    name: "EmailImage",
    props: {
      src: image.url.slice(0, emailBlockLimits.href),
      alt: (image.alt ?? "").slice(0, emailTreeLimits.alt),
      href: href.slice(0, emailBlockLimits.href),
    },
  }) satisfies Item;

/** A picture, or a picture that's a link, standing alone in a paragraph. */
function pictureOf(node: PhrasingContent): Item[] | null {
  if (node.type === "image") return [imageItem(node)];
  if (
    node.type === "link" &&
    node.children.length > 0 &&
    node.children.every((child) => child.type === "image")
  )
    return node.children.map((child) =>
      imageItem(child as Extract<PhrasingContent, { type: "image" }>, node.url),
    );
  return null;
}

/** Markdown's blocks as a design's blocks. */
function markdownItems(markdown: string): Item[] {
  const items: Item[] = [];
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
            : [`${"  ".repeat(depth + 1)}${escapeWords(wordsOf(child))}`],
      );
    });
  for (const node of markdownTree(markdown).children) {
    switch (node.type) {
      case "heading": {
        const words = inlineMarkdownPlain(inlineOf(node.children));
        // A heading too long for one stays whole, as bold words.
        if (words.length > emailTreeLimits.heading) {
          items.push(...textItems(`**${inlineOf(node.children)}**`));
          break;
        }
        items.push({
          name: "EmailHeading",
          props: {
            text: words,
            level: node.depth <= 1 ? "h1" : node.depth === 2 ? "h2" : "h3",
          },
        });
        break;
      }
      case "paragraph": {
        // Pictures become image blocks, the words around them texts.
        let run: PhrasingContent[] = [];
        const flush = () => {
          const text = inlineOf(run).trim();
          if (text) items.push(...textItems(text));
          run = [];
        };
        for (const child of node.children) {
          const picture = pictureOf(child);
          if (!picture) {
            run.push(child);
            continue;
          }
          flush();
          items.push(...picture);
        }
        flush();
        break;
      }
      case "blockquote":
        items.push(
          ...textItems(
            node.children
              .map((child) =>
                child.type === "paragraph"
                  ? inlineOf(child.children)
                  : escapeWords(wordsOf(child)),
              )
              .join("\n\n"),
            { style: "quote" },
          ),
        );
        break;
      case "list":
        items.push(...textItems(list(node, 0).join("\n")));
        break;
      case "thematicBreak":
        items.push({ name: "EmailDivider", props: {} });
        break;
      default:
        // No block for code, tables or HTML in an email: their words.
        if (wordsOf(node).trim())
          items.push(...textItems(escapeWords(wordsOf(node))));
    }
  }
  return items;
}

function partItems(parts: readonly EmailPart[], inColumn: boolean): Item[] {
  return parts.flatMap((part): Item[] => {
    switch (part.type) {
      case "markdown":
        return markdownItems(part.markdown);
      case "button":
        return [
          {
            name: "EmailButton",
            props: { label: part.label, href: part.href },
          },
        ];
      case "card":
        return [
          {
            name: "EmailCard",
            props: { kind: part.kind, ref: part.ref, label: part.label },
          },
        ];
      default:
        // Columns don't nest: inside one, the other's words follow on.
        return inColumn
          ? part.columns.flatMap((side) => partItems(side, true))
          : [
              {
                name: "EmailColumns",
                columns: part.columns
                  .slice(0, emailTreeLimits.columns.max)
                  .map((side) => partItems(side, true)),
              },
            ];
    }
  });
}

/** Nodes the items make: each block, and a row's columns. */
const nodesOf = (items: readonly Item[]): number =>
  items.reduce(
    (sum, item) =>
      sum +
      1 +
      (item.name === "EmailColumns"
        ? item.columns.reduce((all, side) => all + 1 + nodesOf(side), 0)
        : 0),
    0,
  );

/** Neighbouring texts of one style joined, while they fit in one text. */
function joinTexts(items: readonly Item[]): Item[] {
  const out: Item[] = [];
  for (const item of items) {
    const last = out.at(-1);
    if (
      last &&
      isText(last) &&
      isText(item) &&
      (last.props.style ?? "body") === (item.props.style ?? "body") &&
      String(last.props.text).length + String(item.props.text).length + 2 <=
        emailTreeLimits.text
    ) {
      out[out.length - 1] = {
        ...last,
        props: {
          ...last.props,
          text: `${last.props.text}\n\n${item.props.text}`,
        },
      };
      continue;
    }
    out.push(
      item.name === "EmailColumns"
        ? { ...item, columns: item.columns.map(joinTexts) }
        : item,
    );
  }
  return out;
}

/**
 * Writing as a design, one way (PRD 146), with none of its words lost:
 * headings, paragraphs, pictures (inline ones too), quotes, lists (as lines
 * of a text), dividers, buttons, cards and columns come across as blocks;
 * code and tables keep their words as text, and struck-through words keep
 * their words. The blocks fill sections of up to 60 each, so a long post
 * still saves; when there are more blocks than a design holds, neighbouring
 * paragraphs share a text. Empty writing starts the starter design.
 */
export function emailTreeFromMarkdown(
  markdown: string,
  paidMarkdown = "",
): EmailTree {
  const hasFree = Boolean(markdown.trim());
  const hasPaid = Boolean(paidMarkdown.trim());
  if (!hasFree && !hasPaid) return starterEmailTree();
  let items = hasFree ? partItems(emailPartsOf(markdown).parts, false) : [];
  if (hasPaid) {
    items = [
      ...items,
      { name: "EmailPaywallBreak", props: {} },
      ...partItems(emailPartsOf(paidMarkdown).parts, false),
    ];
  }
  const room = (count: number) =>
    // The root, the footer and a section for every 60 blocks.
    count + 2 + Math.ceil(items.length / emailTreeLimits.children);
  if (room(nodesOf(items)) > emailTreeLimits.nodes) items = joinTexts(items);
  const { tree, add, footer } = emailTreeBuilder();
  let section = "";
  let held = 0;
  const place = () => {
    if (!section || held >= emailTreeLimits.children) {
      section = add("EmailSection", emailTreeRoot);
      held = 0;
    }
    held++;
    return section;
  };
  const put = (item: Item, parent: string) => {
    if (item.name !== "EmailColumns") {
      add(item.name, parent, item.props as never);
      return;
    }
    const row = add("EmailColumns", parent);
    const spill: Item[] = [];
    for (const side of item.columns) {
      const column = add("EmailColumn", row);
      side.forEach((each, index) => {
        if (index < emailTreeLimits.children) put(each, column);
        else spill.push(each);
      });
    }
    // What doesn't fit in a column follows the row.
    for (const each of spill) put(each, place());
  };
  for (const item of items) put(item, place());
  footer();
  return tree;
}

/**
 * A design written back as the newsletter's Markdown, block by block: what
 * a post started from a designed template reads, so its words are the
 * design's. Headings, words, quotes, pictures, buttons, cards and dividers
 * keep their kind; two columns stay columns, three are written one under
 * the other; spacers, social links and the footer are the email's own and
 * left out. Whole blocks are written up to `max` characters.
 */
export function emailTreeMarkdown(
  tree: EmailTree | null | undefined,
  max = Number.POSITIVE_INFINITY,
): string {
  const alt = (text: string) =>
    text.replace(/[[\]]/g, "").replace(/\s+/g, " ").trim();
  const leaf = (block: EmailLeafView): string => {
    switch (block.name) {
      case "EmailHeading": {
        const text = block.props.text.replace(/\s+/g, " ").trim();
        const marks = { h1: "#", h2: "##", h3: "###" }[block.props.level];
        return text ? `${marks} ${escapeWords(text)}` : "";
      }
      case "EmailText": {
        // A line break inside a text stays one.
        const text = block.props.text.trim().replace(/\n/g, "\\\n");
        if (!text) return "";
        return block.props.style === "quote"
          ? text
              .split("\n")
              .map((line) => `> ${line}`)
              .join("\n")
          : text;
      }
      case "EmailImage": {
        const src = emailImageSrc(block.props.src);
        if (!src) return "";
        const picture = `![${alt(block.props.alt)}](${src})`;
        const href = emailButtonHref(block.props.href);
        return href ? `[${picture}](${href})` : picture;
      }
      case "EmailButton": {
        const href = emailButtonHref(block.props.href);
        const label = block.props.label.trim();
        if (!label) return "";
        return href ? emailButtonLine({ label, href }) : escapeWords(label);
      }
      case "EmailCard":
        return block.props.ref.trim()
          ? emailCardLine({
              kind: block.props.kind,
              ref: block.props.ref.trim(),
              label: block.props.label,
            })
          : "";
      case "EmailDivider":
        return "---";
      default:
        return "";
    }
  };
  const run = (blocks: EmailLeafView[]) =>
    blocks.map(leaf).filter(Boolean).join("\n\n");
  const out: string[] = [];
  let size = 0;
  for (const section of emailTreeView(tree))
    for (const block of section.blocks) {
      const text =
        block.name !== "EmailColumns"
          ? leaf(block)
          : block.columns.length === 2
            ? `:::columns\n${run(block.columns[0] ?? [])}\n+++\n${run(block.columns[1] ?? [])}\n:::`
            : run(block.columns.flat());
      if (!text) continue;
      if (size + text.length + 2 > max) return out.join("\n\n");
      size += text.length + 2;
      out.push(text);
    }
  return out.join("\n\n");
}

/**
 * Splits a design's Markdown at the first EmailPaywallBreak into the free
 * `body` (indexed for search, RSS and translations) and `paidBody` (only for
 * readers who pass the post's lock). When there is no break, `paidBody` is
 * empty and `hasBreak` is false.
 */
export function emailTreeMarkdownParts(
  tree: EmailTree | null | undefined,
  max = Number.POSITIVE_INFINITY,
): { body: string; paidBody: string; hasBreak: boolean } {
  if (!tree || !emailTreeHasPaywallBreak(tree)) {
    return {
      body: emailTreeMarkdown(tree, max),
      paidBody: "",
      hasBreak: false,
    };
  }
  const freeTree = emailTreeBeforePaywall(tree);
  const body = emailTreeMarkdown(freeTree, max);
  // Build the tree after the first EmailPaywallBreak so paidBody mirrors only
  // the blocks below the break.
  const sections = emailTreeView(tree);
  const { tree: after, add, footer } = emailTreeBuilder();
  let past = false;
  for (const section of sections) {
    const kept: EmailBlockView[] = [];
    for (const block of section.blocks) {
      if (block.name === "EmailPaywallBreak") {
        past = true;
        continue;
      }
      if (block.name === "EmailColumns") {
        if (past) {
          kept.push(block);
          continue;
        }
        const columns: EmailLeafView[][] = [];
        for (const column of block.columns) {
          const leaves: EmailLeafView[] = [];
          for (const leaf of column) {
            if (leaf.name === "EmailPaywallBreak") {
              past = true;
              continue;
            }
            if (past) leaves.push(leaf);
          }
          if (leaves.length > 0) columns.push(leaves);
        }
        if (columns.length > 0) kept.push({ ...block, columns });
      } else if (past) {
        kept.push(block);
      }
    }
    if (!kept.length) continue;
    const sectionId = add("EmailSection", emailTreeRoot, section.props);
    for (const block of kept) {
      if (block.name === "EmailColumns") {
        const rowId = add("EmailColumns", sectionId);
        for (const column of block.columns) {
          const colId = add("EmailColumn", rowId);
          for (const leaf of column) add(leaf.name, colId, leaf.props as never);
        }
      } else {
        add(block.name, sectionId, block.props as never);
      }
    }
  }
  footer();
  return {
    body,
    paidBody: emailTreeMarkdown(after, max),
    hasBreak: true,
  };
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
