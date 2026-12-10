/*
 * Account mail in the editor (PRD 146, part C). Each account email (Reset
 * password, Verify email, an order…) opens on the canvas as itself: its
 * template in code, or the words an admin wrote for it, become blocks, with
 * the parts the email is for locked in place (the action link's button and
 * the message block, see `emailNodeSlot`). The admin's changes are a draft
 * until Publish, so a half-made password reset never sends; a kind that's
 * never designed still sends its words, as it did.
 */
import { z } from "zod";
import {
  type EmailBlockName,
  type EmailBlockProps,
  type EmailSlot,
  type EmailTree,
  type EmailTreeSlots,
  emailTreeBuilder,
  emailTreeRoot,
  emailTreeSchema,
  escapeWords,
  isEmailUrlSlot,
} from "./email-builder.js";
import {
  type EmailKind,
  type EmailTemplateDoc,
  emailBlockSchema,
  emailReadsVariable,
  emailTemplateVariables,
} from "./emails.js";
import {
  eventEmailValuesSchema,
  withEventFields,
} from "./event-email-fields.js";

/** What an account email is given as it's sent, for its checks. */
export function accountEmailSlots(kind: EmailKind): EmailTreeSlots {
  const { allowed, required, sources } = emailTemplateVariables[kind];
  // Its subject and preview text are filled as its words are, and a name
  // it reads but isn't given arrives blank.
  const slots: EmailTreeSlots = {
    variables: allowed,
    required,
    blank: emailReadsVariable,
    envelope: true,
  };
  // An event's emails hold its fields too (PRD 155, part E).
  return sources?.includes("event") ? withEventFields(slots) : slots;
}

/* Converting a template ------------------------------------------------- */

type Block = {
  [N in EmailBlockName]: {
    name: N;
    props: Partial<EmailBlockProps<N>>;
    slot?: EmailSlot;
  };
}[EmailBlockName];

/** Blocks in one section, then the footer, the slots marked on their layers. */
function treeOf(blocks: Block[]): EmailTree {
  const { tree, add, footer } = emailTreeBuilder();
  const section = add("EmailSection", emailTreeRoot);
  let linked = false;
  let message = false;
  for (const block of blocks) {
    const id = add(block.name, section, block.props as never);
    // One of each: a second action link is a plain button.
    const slot =
      block.slot === "url" && !linked
        ? "url"
        : block.slot === "body" && !message
          ? "body"
          : null;
    if (slot === "url") linked = true;
    if (slot === "body") message = true;
    const node = tree[id];
    if (node && slot) node.custom = { slot };
  }
  footer();
  return tree;
}

const entities: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};

/** Text with its HTML entities read. */
function decode(text: string) {
  return text.replace(
    /&(#x[0-9a-f]+|#\d+|[a-z]+);/gi,
    (whole, code: string) => {
      if (code[0] !== "#") return entities[code.toLowerCase()] ?? whole;
      const value =
        code[1]?.toLowerCase() === "x"
          ? Number.parseInt(code.slice(2), 16)
          : Number.parseInt(code.slice(1), 10);
      return Number.isFinite(value) ? String.fromCodePoint(value) : whole;
    },
  );
}

/** Words wrapped in a mark, the spaces at their ends left outside it. */
function wrap(text: string, open: string, close = open) {
  const match = /^(\s*)([\s\S]*?)(\s*)$/.exec(text);
  const [, before = "", words = "", after = ""] = match ?? [];
  return words ? `${before}${open}${words}${close}${after}` : text;
}

/** An element's attribute, read. */
const attribute = (attrs: string, name: string) =>
  decode(new RegExp(`${name}="([^"]*)"`, "i").exec(attrs)?.[1] ?? "");

/** Inline HTML as inline Markdown: bold, italics and links kept, the rest as words. */
function inlineHtml(html: string): string {
  let out = "";
  const links: string[] = [];
  for (const match of html.matchAll(/<(\/?)([a-z0-9]+)([^>]*)>|([^<]+)/gi)) {
    const [, close, tag = "", attrs = "", words] = match;
    if (words !== undefined) {
      out += escapeWords(decode(words));
      continue;
    }
    switch (tag.toLowerCase()) {
      case "strong":
      case "b":
        out += "**";
        break;
      case "em":
      case "i":
        out += "*";
        break;
      case "br":
        out += "\n";
        break;
      case "a":
        if (close) out += `](${links.pop() ?? ""})`;
        else {
          links.push(attribute(attrs, "href"));
          out += "[";
        }
        break;
    }
  }
  return out.trim();
}

/** Inline HTML's plain words, for a heading or a button. */
const plainHtml = (html: string) =>
  decode(html.replace(/<[^>]*>/g, ""))
    .replace(/\s+/g, " ")
    .trim();

/** A paragraph holding nothing but `{{body}}`: the email's message. */
const isMessage = (words: string) => /^\s*\{\{\s*body\s*\}\}\s*$/.test(words);

/**
 * A template's words as `templateDefault` writes them (plain tags with
 * `{{name}}` where values go) as a design: headings, paragraphs, buttons,
 * lists, quotes and dividers come across as blocks; the paragraph that's
 * only `{{body}}` becomes the message block and the first button going to
 * `{{url}}` the action link, both locked.
 */
export function emailTreeFromTemplateHtml(html: string): EmailTree {
  const blocks: Block[] = [];
  const clean = html.replace(/<!--[\s\S]*?-->/g, "");
  const pattern =
    /<(h[1-6]|p|a|ul|ol|blockquote)\b([^>]*)>([\s\S]*?)<\/\1>|<hr\b[^>]*>/gi;
  for (const match of clean.matchAll(pattern)) {
    const [whole, tag = "", attrs = "", inner = ""] = match;
    const name = tag.toLowerCase();
    if (whole.toLowerCase().startsWith("<hr")) {
      blocks.push({ name: "EmailDivider", props: {} });
      continue;
    }
    if (name.startsWith("h")) {
      const text = plainHtml(inner);
      if (text)
        blocks.push({
          name: "EmailHeading",
          props: {
            text,
            level: name === "h1" ? "h1" : name === "h2" ? "h2" : "h3",
          },
        });
    } else if (name === "p") {
      const words = plainHtml(inner);
      if (isMessage(words))
        blocks.push({ name: "EmailMessage", props: {}, slot: "body" });
      else if (words)
        blocks.push({ name: "EmailText", props: { text: inlineHtml(inner) } });
    } else if (name === "a") {
      const href = attribute(attrs, "href");
      const label = plainHtml(inner);
      if (label)
        blocks.push({
          name: "EmailButton",
          props: { label, href },
          slot: isEmailUrlSlot(href) ? "url" : undefined,
        });
    } else if (name === "ul" || name === "ol") {
      const items = [...inner.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/gi)].map(
        (item, index) =>
          `${name === "ol" ? `${index + 1}.` : "•"} ${inlineHtml(item[1] ?? "")}`,
      );
      if (items.length)
        blocks.push({ name: "EmailText", props: { text: items.join("\n") } });
    } else if (name === "blockquote") {
      const text = inlineHtml(inner);
      if (text)
        blocks.push({ name: "EmailText", props: { text, style: "quote" } });
    }
  }
  return treeOf(blocks);
}

type DocNode = {
  type?: string;
  text?: string;
  attrs?: Record<string, unknown>;
  marks?: readonly { type?: string; attrs?: Record<string, unknown> }[];
  content?: readonly DocNode[];
};

/** A document's phrasing as inline Markdown. */
function inlineDoc(nodes: readonly DocNode[] = []): string {
  return nodes
    .map((node) => {
      if (node.type === "hardBreak") return "\n";
      if (node.type !== "text") return inlineDoc(node.content);
      let text = escapeWords(node.text ?? "");
      for (const mark of node.marks ?? []) {
        const href = mark.attrs?.href;
        if (mark.type === "bold") text = wrap(text, "**");
        else if (mark.type === "italic") text = wrap(text, "*");
        else if (mark.type === "strike") text = wrap(text, "~~");
        else if (mark.type === "code") text = wrap(text, "`");
        else if (mark.type === "link" && typeof href === "string")
          text = `[${text}](${href})`;
      }
      return text;
    })
    .join("");
}

/** A document's plain words. */
const plainDoc = (nodes: readonly DocNode[] = []): string =>
  nodes
    .map((node) =>
      node.type === "text" ? (node.text ?? "") : plainDoc(node.content),
    )
    .join("")
    .replace(/\s+/g, " ")
    .trim();

/**
 * An admin's written edit (the TipTap document of PRD 116, part B) as a
 * design, the same way: what they wrote stays, now as blocks.
 */
export function emailTreeFromTemplateDoc(doc: EmailTemplateDoc): EmailTree {
  const blocks: Block[] = [];
  const walk = (nodes: readonly DocNode[]) => {
    for (const node of nodes)
      switch (node.type) {
        case "paragraph": {
          const words = plainDoc(node.content);
          if (isMessage(words))
            blocks.push({ name: "EmailMessage", props: {}, slot: "body" });
          else if (words)
            blocks.push({
              name: "EmailText",
              props: { text: inlineDoc(node.content) },
            });
          break;
        }
        case "heading": {
          const text = plainDoc(node.content);
          const level = node.attrs?.level;
          if (text)
            blocks.push({
              name: "EmailHeading",
              props: {
                text,
                level: level === 1 ? "h1" : level === 2 ? "h2" : "h3",
              },
            });
          break;
        }
        case "button": {
          const href =
            typeof node.attrs?.href === "string" ? node.attrs.href : "";
          const label = plainDoc(node.content);
          if (label)
            blocks.push({
              name: "EmailButton",
              props: { label, href },
              slot: isEmailUrlSlot(href) ? "url" : undefined,
            });
          break;
        }
        case "bulletList":
        case "orderedList": {
          const items = (node.content ?? []).map(
            (item, index) =>
              `${node.type === "orderedList" ? `${index + 1}.` : "•"} ${(item.content ?? []).map((part) => inlineDoc(part.content)).join(" ")}`,
          );
          if (items.length)
            blocks.push({
              name: "EmailText",
              props: { text: items.join("\n") },
            });
          break;
        }
        case "blockquote": {
          const text = (node.content ?? [])
            .map((part) => inlineDoc(part.content))
            .filter(Boolean)
            .join("\n\n");
          if (text)
            blocks.push({ name: "EmailText", props: { text, style: "quote" } });
          break;
        }
        case "codeBlock": {
          const text = escapeWords(plainDoc(node.content));
          if (text) blocks.push({ name: "EmailText", props: { text } });
          break;
        }
        case "horizontalRule":
          blocks.push({ name: "EmailDivider", props: {} });
          break;
        default:
          // Columns, sections and tables keep their words, one under another.
          walk(node.content ?? []);
      }
  };
  walk((doc.content ?? []) as DocNode[]);
  return treeOf(blocks);
}

/* The API ---------------------------------------------------------------- */

/** Where what an account email sends comes from. */
export const accountEmailSources = ["design", "words", "code"] as const;
export type AccountEmailSource = (typeof accountEmailSources)[number];

/** The draft on the canvas, as the editor saves it. */
export const accountEmailDraftSchema = z.object({
  design: emailTreeSchema,
  subject: z.string().max(300),
  preheader: z.string().max(300),
  updatedAt: z.string(),
});
export type AccountEmailDraft = z.infer<typeof accountEmailDraftSchema>;

/** One account email open in the editor. */
export const accountEmailDesignSchema = z.object({
  kind: z.string(),
  label: z.string(),
  description: z.string(),
  /** The values it's given, and those it can't go without. */
  variables: z.array(
    z.object({ name: z.string(), label: z.string(), required: z.boolean() }),
  ),
  draft: accountEmailDraftSchema,
  /** What sends now: its design, its written words, or its template in code. */
  live: z.enum(accountEmailSources),
  /** The draft has changes that don't send until Publish. */
  changed: z.boolean(),
  /** Why the reader is getting it, and the footer's links, as sent. */
  footer: z.object({
    reason: z.string(),
    links: z.array(z.object({ href: z.string(), label: z.string() })),
  }),
  /** The sample values the canvas fills its slots with. */
  sample: z.object({
    values: z.record(z.string(), z.string()),
    /**
     * The sample message, as the message block draws it: its blocks when
     * it has some (a ticket's QR codes, "How was it?"), drawn as the email
     * draws them, else its HTML, else its text.
     */
    message: z.object({
      body: z.string().optional(),
      html: z.string().optional(),
      blocks: z.array(emailBlockSchema).optional(),
    }),
  }),
  /** When it last went live, and who published it. */
  publishedAt: z.string().nullable(),
  publishedBy: z.string().nullable(),
});
export type AccountEmailDesign = z.infer<typeof accountEmailDesignSchema>;

export const accountEmailSaveSchema = z.object({
  design: emailTreeSchema.optional(),
  subject: z.string().max(300).optional(),
  preheader: z.string().max(300).optional(),
  /** The draft this change was made on: a newer one is a clash (409). */
  baseUpdatedAt: z.string(),
});
export type AccountEmailSave = z.infer<typeof accountEmailSaveSchema>;

export const accountEmailSavedSchema = z.object({ updatedAt: z.string() });

/** The draft drawn as it would arrive, with sample values. */
export const accountEmailPreviewSchema = z.object({
  design: emailTreeSchema,
  subject: z.string().max(300),
  preheader: z.string().max(300),
  /** An event's email: the previewed event's fields (PRD 155, part E). */
  fields: eventEmailValuesSchema.optional(),
});

/** A test of an account email: an event's, with the previewed event's fields. */
export const accountEmailTestSchema = z.object({
  fields: eventEmailValuesSchema.optional(),
});
