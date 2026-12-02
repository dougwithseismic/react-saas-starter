/*
 * Formatting in short fields (PRD 97 part B): an author's bio, a topic's
 * description, a form's Paragraph and step intro, and a form's auto-reply.
 * Each was plain text, shown as typed. Once someone formats one in its
 * compact editor (bold, italic, links and lists), it's saved as Markdown and
 * its format says so (`"markdown"`). Without the flag a value is still plain
 * text, so nothing written before changes meaning until it's edited.
 *
 * Here: the plain text as Markdown for the editor to open, a value's words
 * for search and descriptions, and the auto-reply as email-safe HTML.
 */
import type { Nodes, Root } from "mdast";
import { z } from "zod";
import { inlineMarkdownFormat, isMarkdownFormat } from "./inline-markdown.js";
import { markdownTree, refusedScheme, unsafeMarkdownLink } from "./markdown.js";

/** A short field's format: Markdown once formatted, else absent (plain). */
export const textFormatSchema = z.literal(inlineMarkdownFormat);

/**
 * Why a short field's text can't be kept in `format`: Markdown with an
 * unsafe link (`javascript:` and the like), as `checkMarkdownLinks` says of
 * long text. Plain text has no links to check. The server asks this of a
 * stored text too when only its format changes.
 */
export function unsafeShortText(
  value: string | undefined,
  format: unknown,
): string | null {
  if (!value || !isMarkdownFormat(format)) return null;
  return unsafeMarkdownLink(value);
}

/**
 * How long a formatted short field's Markdown can be for `limit` characters
 * of words: room for its marks, escapes and links' addresses. A field's
 * limit counts the words its reader sees (`shortTextLength`), so a plain
 * text near its limit still fits once it's Markdown.
 */
export const shortMarkdownCap = (limit: number) => limit * 4;

/**
 * A short field's schema check: its words within `limit` (plain text as
 * typed, Markdown by its words), and no link the site refuses. The field's
 * own `.max` is `shortMarkdownCap(limit)`, for the Markdown.
 */
export function checkShortText(
  value: string | undefined,
  format: unknown,
  ctx: z.RefinementCtx,
  path: (string | number)[],
  limit: number,
) {
  if (value && shortTextLength(value, format) > limit)
    ctx.addIssue({
      code: "custom",
      message: `Keep it to ${limit.toLocaleString("en-GB")} characters`,
      path,
    });
  const issue = unsafeShortText(value, format);
  if (issue) ctx.addIssue({ code: "custom", message: issue, path });
}

/** A line of plain text as Markdown that reads as the same words. */
function plainLine(line: string) {
  return (
    line
      .trim()
      // What would start a mark, a link, code, HTML, a strikethrough or a
      // table cell, and an ampersand only where it starts a reference.
      .replace(/[\\`*_[\]<~|]/g, (char) => `\\${char}`)
      .replace(/&(?=#?[a-z0-9]+;)/gi, "\\&")
      // What would start a heading, a quote, a list or a setext underline.
      .replace(/^[#>+=-]/, (char) => `\\${char}`)
      .replace(/^(\d{1,9})([.)])/, "$1\\$2")
  );
}

/**
 * Plain text as Markdown with the same words, for the compact editor to
 * open: a blank line starts a paragraph and a line break stays one. Web
 * and email addresses become links, as they do in any Markdown on the site.
 */
export function plainTextMarkdown(text: string) {
  return text
    .replace(/\r\n?/g, "\n")
    .split(/\n[ \t]*\n\s*/)
    .map((paragraph) =>
      paragraph.split("\n").map(plainLine).filter(Boolean).join("\\\n"),
    )
    .filter(Boolean)
    .join("\n\n");
}

/**
 * Where a link in an email goes: a page on the site with `origin` in front,
 * a web, email or phone address as it is, and nothing else (an email has no
 * page for "#faq" to be on).
 */
function emailHref(url: string, origin: string) {
  if (refusedScheme(url)) return null;
  if (/^\/(?![/\\])/.test(url)) return `${origin.replace(/\/$/, "")}${url}`;
  return /^(https?:|mailto:|tel:)/i.test(url) ? url : null;
}

type Parent = Nodes & { children?: Nodes[] };
const childrenOf = (node: Nodes) => (node as Parent).children ?? [];

/**
 * A short field's Markdown as plain text: paragraphs apart, lines and list
 * items each on a line. With `links`, for an email's text version, a link's
 * address follows its words where the HTML would link them (`emailHref`),
 * `fillAddress` run on it first (an auto-reply's merge tags).
 */
export function shortMarkdownText(
  markdown: string,
  {
    links = false,
    origin = "",
    fillAddress = (url) => url,
  }: {
    links?: boolean;
    origin?: string;
    fillAddress?: (url: string) => string;
  } = {},
) {
  const inline = (node: Nodes): string => {
    switch (node.type) {
      case "text":
      case "inlineCode":
        return node.value;
      case "break":
        return "\n";
      case "link": {
        const words = childrenOf(node).map(inline).join("");
        if (!links || node.url.replace(/^mailto:/, "") === words) return words;
        const to = emailHref(fillAddress(node.url), origin);
        return to ? `${words} (${to.replace(/^mailto:/, "")})` : words;
      }
      case "image":
      case "html":
        return "";
      default:
        return childrenOf(node).map(inline).join("");
    }
  };
  const block = (node: Nodes): string => {
    switch (node.type) {
      case "list":
        return node.children
          .map((item, index) => {
            const marker = node.ordered
              ? `${(node.start ?? 1) + index}. `
              : "- ";
            return `${marker}${item.children.map(block).join("\n")}`;
          })
          .join("\n");
      case "paragraph":
      case "heading":
        return childrenOf(node).map(inline).join("");
      case "code":
        return node.value;
      case "thematicBreak":
      case "html":
        return "";
      default:
        return childrenOf(node).map(block).filter(Boolean).join("\n\n");
    }
  };
  return block(markdownTree(markdown)).trim();
}

/** A short field's words, whichever format it's in. */
export const shortTextPlain = (text: string, format: unknown) =>
  isMarkdownFormat(format) ? shortMarkdownText(text) : text;

/** How long a short field is as its reader sees it, for its limit. */
export const shortTextLength = (text: string, format: unknown) =>
  shortTextPlain(text, format).length;

const escapeHtml = (text: string) =>
  text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

// Inline styles, as email clients ignore style sheets.
const emailStyles = {
  p: "margin:0 0 16px;",
  list: "margin:0 0 16px;padding-left:24px;",
  li: "margin:0 0 4px;",
  code: "font-family:ui-monospace,Menlo,Consolas,monospace;font-size:0.9em;background:#f2f2f2;border-radius:3px;padding:1px 4px;",
  pre: "margin:0 0 16px;padding:12px;background:#f2f2f2;border-radius:6px;white-space:pre-wrap;font-family:ui-monospace,Menlo,Consolas,monospace;font-size:0.9em;",
  quote: "margin:0 0 16px;padding-left:12px;border-left:3px solid #ddd;",
  a: "color:inherit;text-decoration:underline;",
} as const;

/**
 * Markdown as email-safe HTML: paragraphs, lists, bold, italic, code and
 * links, with inline styles and nothing else (no images, no raw HTML). A
 * link to a page on the site gets the site's address in front; one the site
 * wouldn't follow keeps only its words. `fill` runs on the words, so what
 * it puts in (a visitor's answers) is text, never a link, and `fillAddress`
 * on a link's address before it's checked (`fillFormAddress`, which keeps
 * an answer to part of the address).
 */
export function markdownEmailHtml(
  markdown: string,
  {
    origin,
    fill = (text) => text,
    fillAddress = (url) => url,
  }: {
    origin: string;
    fill?: (text: string) => string;
    fillAddress?: (url: string) => string;
  },
) {
  const render = (node: Nodes, tight = false): string => {
    const inner = (loose = false) =>
      childrenOf(node)
        .map((child) => render(child, loose))
        .join("");
    switch (node.type) {
      case "root":
        return inner();
      case "text":
        return escapeHtml(fill(node.value));
      case "break":
        return "<br>";
      case "strong":
        return `<strong>${inner()}</strong>`;
      case "emphasis":
        return `<em>${inner()}</em>`;
      case "delete":
        return `<s>${inner()}</s>`;
      case "inlineCode":
        return `<code style="${emailStyles.code}">${escapeHtml(node.value)}</code>`;
      case "link": {
        const to = emailHref(fillAddress(node.url), origin);
        return to
          ? `<a href="${escapeHtml(to)}" style="${emailStyles.a}">${inner()}</a>`
          : inner();
      }
      // A list item's paragraphs in a tight list are its lines.
      case "paragraph":
        return tight ? inner() : `<p style="${emailStyles.p}">${inner()}</p>`;
      case "heading":
        return `<p style="${emailStyles.p}"><strong>${inner()}</strong></p>`;
      case "list": {
        const tag = node.ordered ? "ol" : "ul";
        const start =
          node.ordered && node.start && node.start !== 1
            ? ` start="${node.start}"`
            : "";
        const items = node.children
          .map(
            (item) =>
              `<li style="${emailStyles.li}">${item.children
                .map((child) => render(child, !node.spread && !item.spread))
                .join(node.spread || item.spread ? "" : "<br>")}</li>`,
          )
          .join("");
        return `<${tag}${start} style="${emailStyles.list}">${items}</${tag}>`;
      }
      case "blockquote":
        return `<blockquote style="${emailStyles.quote}">${inner()}</blockquote>`;
      case "code":
        return `<pre style="${emailStyles.pre}">${escapeHtml(node.value)}</pre>`;
      case "thematicBreak":
        return '<hr style="border:0;border-top:1px solid #ddd;margin:0 0 16px;">';
      case "image":
      case "imageReference":
      case "html":
      case "definition":
        return "";
      default:
        return inner();
    }
  };
  return render(markdownTree(markdown) as Root);
}
