/*
 * The Markdown the admin's visual editor writes (PRD 97): what
 * `AnswerMarkdown` renders, and nothing it doesn't. Fields stay Markdown in
 * the database; the editor opens a field visually only when it can show it
 * exactly, and these checks decide that. They parse with the same parser and
 * GFM extension the server's link guard uses (mdast-util-from-markdown), which
 * is what react-markdown and remark-gfm run on the site.
 */
import type { Nodes, Root, RootContent } from "mdast";
import { fromMarkdown } from "mdast-util-from-markdown";
import { gfmFromMarkdown } from "mdast-util-gfm";
import { gfm } from "micromark-extension-gfm";

/** Heading levels a field offers: ## and ###, and #### in an Article. */
export type HeadingLevel = 2 | 3 | 4;

/** Which heading levels each kind of field offers. */
export const markdownOutlines = {
  /** Answers, translations, store descriptions and glossary explanations. */
  standard: [2, 3],
  /** The Article block: one more level for long guides. */
  article: [2, 3, 4],
} as const satisfies Record<string, readonly HeadingLevel[]>;
export type MarkdownOutline = keyof typeof markdownOutlines;

/**
 * The dialect, as the public doc and the editor's help describe it. Anything
 * else (raw HTML, footnotes, reference links, directives, other heading
 * levels) opens the field as Markdown instead.
 */
export const markdownDialect = [
  { name: "Section heading", markdown: "## Heading" },
  { name: "Subheading", markdown: "### Subheading" },
  { name: "Minor heading (Article only)", markdown: "#### Minor heading" },
  { name: "Bold", markdown: "**bold**" },
  { name: "Italic", markdown: "*italic*" },
  { name: "Strikethrough", markdown: "~~struck~~" },
  { name: "Inline code", markdown: "`code`" },
  { name: "Link", markdown: "[text](/pricing)" },
  { name: "Image", markdown: "![alt text](/media/…)" },
  { name: "Bulleted list", markdown: "- item" },
  { name: "Numbered list", markdown: "1. step" },
  { name: "Task list", markdown: "- [ ] to do" },
  { name: "Quote", markdown: "> quote" },
  { name: "Code block", markdown: "```ts" },
  { name: "Table", markdown: "| A | B |" },
  { name: "Divider", markdown: "---" },
  { name: "Line break", markdown: "two spaces at the end of a line" },
] as const;

/** A piece of Markdown as the site's parser reads it. */
export function markdownTree(markdown: string): Root {
  return fromMarkdown(markdown, {
    extensions: [gfm()],
    mdastExtensions: [gfmFromMarkdown()],
  });
}

type AnyNode = Nodes & { children?: Nodes[] };

function walk(node: Nodes, visit: (node: Nodes) => boolean | undefined) {
  if (visit(node) === false) return;
  for (const child of (node as AnyNode).children ?? []) walk(child, visit);
}

const levelMarks = (levels: readonly HeadingLevel[]) =>
  levels.map((level) => "#".repeat(level)).join(" and ");

/**
 * The scheme of an address a link (or, with `image`, an image) can't use,
 * like javascript: or data:, or null. Browsers ignore spaces and control
 * characters in a scheme, so they're ignored here too.
 */
export function refusedScheme(url: string, image = false): string | null {
  const scheme = /^([a-z][a-z0-9+.-]*):/i
    .exec(url.replace(/[\s\p{Cc}]/gu, ""))?.[1]
    ?.toLowerCase();
  if (!scheme) return null;
  const allowed = image
    ? ["https", "http"]
    : ["https", "http", "mailto", "tel"];
  return allowed.includes(scheme) ? null : scheme;
}

const clip = (text: string, max = 40) => {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
};

/**
 * Why the visual editor can't show this Markdown exactly, or null when it
 * can: the first thing outside the dialect, as words that finish "It has …".
 */
export function dialectIssue(
  markdown: string,
  levels: readonly HeadingLevel[] = markdownOutlines.standard,
  tree: Root = markdownTree(markdown),
): string | null {
  let issue: string | null = null;
  walk(tree, (node) => {
    if (issue) return false;
    switch (node.type) {
      case "html":
        issue = `HTML (${clip(node.value, 24)}), which the site doesn't show`;
        return false;
      case "footnoteReference":
      case "footnoteDefinition":
        issue = "a footnote";
        return false;
      case "definition":
      case "linkReference":
      case "imageReference":
        issue = "a reference-style link ([text][1])";
        return false;
      case "link":
      case "image": {
        const scheme = refusedScheme(node.url, node.type === "image");
        if (scheme)
          issue = `${node.type === "image" ? "an image" : "a link"} to ${scheme}:, which the site doesn't allow`;
        return undefined;
      }
      case "heading":
        if (!levels.includes(node.depth as HeadingLevel))
          issue = `a ${"#".repeat(node.depth)} heading, and this field's headings are ${levelMarks(levels)}`;
        return undefined;
      case "paragraph": {
        const first = node.children[0];
        if (first?.type === "text" && /^:{2,3}[a-z]/i.test(first.value))
          issue = `a directive (${clip(first.value.split(/[\s{[]/)[0] ?? "", 20)})`;
        return undefined;
      }
      default:
        return undefined;
    }
  });
  return issue;
}

/* Comparing two pieces of Markdown -------------------------------------- */

type Flat = { key: string; line: number };

/**
 * The tree as a list of what renders, in order, without what doesn't change
 * the page: positions, tight or loose lists, and which marker or fence was
 * used. Adjacent text runs are joined.
 */
function flatten(tree: Root): Flat[] {
  const out: Flat[] = [];
  const visit = (node: Nodes) => {
    const line = node.position?.start.line ?? 0;
    const children = (node as AnyNode).children;
    let key: string;
    switch (node.type) {
      case "text":
        key = `text:${node.value}`;
        break;
      case "heading":
        key = `heading:${node.depth}`;
        break;
      case "list":
        key = `list:${node.ordered ? `ordered:${node.start ?? 1}` : "bullet"}`;
        break;
      case "listItem":
        key = `item:${node.checked ?? "none"}`;
        break;
      case "code":
        key = `code:${node.lang ?? ""}:${node.meta ?? ""}:${node.value}`;
        break;
      case "inlineCode":
        key = `inlineCode:${node.value}`;
        break;
      case "link":
        key = `link:${node.url}:${node.title ?? ""}`;
        break;
      case "image":
        key = `image:${node.url}:${node.alt ?? ""}:${node.title ?? ""}`;
        break;
      case "table":
        key = `table:${(node.align ?? []).map((a) => a ?? "none").join(",")}`;
        break;
      case "html":
        key = `html:${node.value}`;
        break;
      case "definition":
        key = `definition:${node.identifier}:${node.url}:${node.title ?? ""}`;
        break;
      case "linkReference":
      case "imageReference":
        key = `${node.type}:${node.identifier}:${node.referenceType}`;
        break;
      case "footnoteReference":
      case "footnoteDefinition":
        key = `${node.type}:${node.identifier}`;
        break;
      default:
        key = node.type;
    }
    const last = out.at(-1);
    if (node.type === "text" && last?.key.startsWith("text:"))
      last.key += node.value;
    else out.push({ key, line });
    if (children) {
      for (const child of children) visit(child);
      out.push({ key: `/${node.type}`, line });
    }
  };
  for (const child of tree.children as RootContent[]) visit(child);
  return out;
}

/**
 * Whether two pieces of Markdown render the same: the same headings, text,
 * marks, links, images, lists, quotes, code and tables, in the same order.
 * Writing style (`*` or `-` bullets, `_` or `*` emphasis, fence characters,
 * table padding, a tight or loose list) doesn't count.
 */
export function sameMarkdown(a: string, b: string) {
  return markdownDifference(a, b) === null;
}

/**
 * Where `b` first renders differently from `a`, as words for the person
 * reading `a` ("line 12, “…”"), or null when they render the same.
 */
export function markdownDifference(
  a: string,
  b: string,
  treeA: Root = markdownTree(a),
): string | null {
  const left = flatten(treeA);
  const right = flatten(markdownTree(b));
  const length = Math.max(left.length, right.length);
  for (let index = 0; index < length; index += 1) {
    if (left[index]?.key === right[index]?.key) continue;
    const at = left[index] ?? left.at(-1);
    const line = at?.line ?? 1;
    const text = a.split("\n")[line - 1] ?? "";
    return text.trim() ? `line ${line}, “${clip(text, 48)}”` : `line ${line}`;
  }
  return null;
}

/* Links ---------------------------------------------------------------- */

/**
 * Links and images the Markdown renders, as the translation guard counts
 * them (`linkChanges` on the server): links to other addresses (not `#`
 * anchors on the page) and images, with references resolved.
 */
export function markdownLinkCounts(markdown: string) {
  const tree = markdownTree(markdown);
  const defined = new Set<string>();
  walk(tree, (node) => {
    if (node.type === "definition") defined.add(node.identifier.toLowerCase());
    return undefined;
  });
  let links = 0;
  let images = 0;
  walk(tree, (node) => {
    if (node.type === "link" && !node.url.startsWith("#")) links += 1;
    else if (node.type === "image") images += 1;
    else if (
      (node.type === "linkReference" || node.type === "imageReference") &&
      defined.has(node.identifier.toLowerCase())
    ) {
      if (node.type === "imageReference") images += 1;
      else links += 1;
    }
    return undefined;
  });
  return { links, images };
}

/**
 * Why a link can't be saved, or null: links go to a page on the site
 * (`/pricing`), a heading on this page (`#…`), an `https:` address, an email
 * (`mailto:`) or a phone number (`tel:`). Anything else, `javascript:`
 * included, is refused.
 */
export function markdownLinkProblem(href: string): string | null {
  const value = href.trim();
  if (!value) return "Type an address, or search for a page.";
  if (/[\s\p{Cc}<>]/u.test(value)) return "An address can't have spaces in it.";
  if (/^\/(?![/\\])/.test(value) || /^#\S/.test(value)) return null;
  if (/^https:\/\/[^/?#\s]+\.[^/?#\s]+/i.test(value)) return null;
  if (/^mailto:[^@\s/]+@[^@\s/]+\.[^@\s/]+$/i.test(value)) return null;
  if (/^tel:\+?[\d().-]{3,}$/i.test(value)) return null;
  if (/^http:\/\//i.test(value))
    return "Use the https:// address: browsers warn about http:// links.";
  if (/^[a-z][a-z0-9+.-]*:/i.test(value))
    return `Links can't start with ${value.split(":")[0]?.toLowerCase()}:. Use a page on this site, an https:// address, mailto: or tel:.`;
  return "Start with / for a page on this site, # for a heading, or https:// for another site.";
}

/**
 * An address as it should be saved, from what someone typed: a bare domain
 * gets `https://`, an email `mailto:` and a phone number `tel:`. Anything
 * else comes back as typed, trimmed.
 */
export function tidyLinkInput(text: string) {
  const value = text.trim();
  if (/^[^@\s/:]+@[^@\s/]+\.[a-z]{2,}$/i.test(value)) return `mailto:${value}`;
  if (/^\+?[\d ().-]{6,}$/.test(value) && /\d{3}/.test(value))
    return `tel:${value.replace(/[^\d+]/g, "")}`;
  if (/^(www\.)?[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}(\/\S*)?$/i.test(value))
    return `https://${value}`;
  return value;
}

/** Whether an image address can be saved: a site path (the media library) or https. */
export function isMarkdownImageSrc(src: string) {
  return /^\/(?![/\\])\S*$/.test(src) || /^https:\/\/\S+$/i.test(src);
}
