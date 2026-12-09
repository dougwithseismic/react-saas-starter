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
import type { z } from "zod";
import { parseDocVideo } from "./doc-video.js";
import { type EmailPart, emailBlockOf, emailPartsOf } from "./email-blocks.js";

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

/** A piece of Markdown as the site's parser reads it. */
export function markdownTree(markdown: string): Root {
  return fromMarkdown(markdown, {
    extensions: [gfm()],
    mdastExtensions: [gfmFromMarkdown()],
  });
}

type AnyNode = Nodes & { children?: Nodes[] };

function walk(
  node: Nodes,
  visit: (node: Nodes, parent: Nodes | null) => boolean | undefined,
  parent: Nodes | null = null,
) {
  if (visit(node, parent) === false) return;
  for (const child of (node as AnyNode).children ?? [])
    walk(child, visit, node);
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

export type DialectOptions = {
  /**
   * Whether the field takes a library video on a line of its own
   * (`::video{src="media:<id>"}`, PRD 97 part B): answers and the Article.
   */
  video?: boolean;
  /**
   * A short field (an author's bio, a form's paragraph): bold, italic,
   * links and lists only, so no headings, tables, images, quotes, code,
   * strikethrough or task lists.
   */
  compact?: boolean;
  /** With `compact`: code and code blocks too (comments, PRD 101 part B). */
  code?: boolean;
  /**
   * Email blocks on lines of their own (PRD 145 part B): buttons, cards and
   * two columns, in newsletter posts and automation emails.
   */
  emailBlocks?: boolean;
};

const compactRefusals: Partial<Record<Nodes["type"], string>> = {
  heading: "a heading",
  table: "a table",
  image: "an image",
  code: "a code block",
  inlineCode: "code",
  delete: "a strikethrough",
  blockquote: "a quote",
  thematicBreak: "a divider",
};

/**
 * Whether a paragraph is exactly one library video directive, as written
 * (escapes and references unread), so the editor can show it as a video.
 */
function isLibraryVideo(markdown: string, node: Nodes) {
  const start = node.position?.start.offset;
  const end = node.position?.end.offset;
  if (start === undefined || end === undefined) return false;
  const line = markdown.slice(start, end);
  if (/[\r\n]/.test(line)) return false;
  const parsed = parseDocVideo(line);
  return !!parsed && "video" in parsed && !!parsed.video.id;
}

/** A node's first line as written, escapes and all. */
function sourceLine(markdown: string, node: Nodes) {
  const start = node.position?.start.offset;
  if (start === undefined) return "";
  return markdown.slice(start).split(/\r?\n/)[0] ?? "";
}

/**
 * Why the visual editor can't show this Markdown exactly, or null when it
 * can: the first thing outside the dialect, as words that finish "It has …".
 */
export function dialectIssue(
  markdown: string,
  levels: readonly HeadingLevel[] = markdownOutlines.standard,
  tree: Root = markdownTree(markdown),
  options: DialectOptions = {},
): string | null {
  let issue: string | null = null;
  walk(tree, (node, parent) => {
    if (issue) return false;
    if (options.compact) {
      const coded =
        options.code && (node.type === "code" || node.type === "inlineCode");
      const refused = coded
        ? undefined
        : (compactRefusals[node.type] ??
          (node.type === "listItem" && typeof node.checked === "boolean"
            ? "a task list"
            : undefined));
      if (refused) {
        issue = `${refused}, which this field doesn't have`;
        return false;
      }
    }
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
        if (first?.type === "text" && /^:{2,3}[a-z]/i.test(first.value)) {
          if (options.emailBlocks && parent?.type === "root") {
            const line = first.value.split("\n")[0] ?? "";
            if (/^:::columns[ \t]*$/.test(line)) return undefined;
            const block = emailBlockOf(sourceLine(markdown, node));
            if (block && "block" in block) return undefined;
            if (block) {
              issue = `a block that isn't written right: ${block.problem}`;
              return false;
            }
          }
          const video = options.video && isLibraryVideo(markdown, node);
          // The page plays a video at the top level only, as the docs do.
          if (video && parent?.type === "root") return false;
          issue = video
            ? "a video inside a list or a quote, which the page only plays on a line of its own: move it out"
            : `a directive (${clip(first.value.split(/[\s{[]/)[0] ?? "", 20)})`;
        }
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

/**
 * `markdownDifference` for a post with email blocks (PRD 145 part B): the
 * same blocks in the same order, and the same Markdown between them, as
 * each would render. Where the blocks sit on their lines (a blank line
 * before one or not) doesn't count.
 */
export function emailMarkdownDifference(a: string, b: string): string | null {
  const lines = a.split("\n");
  const at = (line: number) => {
    const text = lines[line - 1] ?? "";
    return text.trim() ? `line ${line}, “${clip(text, 48)}”` : `line ${line}`;
  };
  const compare = (
    left: readonly EmailPart[],
    right: readonly EmailPart[],
    end: number,
  ): string | null => {
    const length = Math.max(left.length, right.length);
    for (let index = 0; index < length; index += 1) {
      const one = left[index];
      const two = right[index];
      if (!one) return at(end);
      if (!two || one.type !== two.type) return at(one.line);
      if (one.type === "markdown" && two.type === "markdown") {
        // Blank lines first, so the difference names a's own line.
        const found = markdownDifference(
          `${"\n".repeat(one.line - 1)}${one.markdown}`,
          two.markdown,
        );
        if (found) return found;
      } else if (one.type === "columns" && two.type === "columns") {
        const next = left[index + 1]?.line ?? end;
        const found =
          compare(one.columns[0], two.columns[0], next) ??
          compare(one.columns[1], two.columns[1], next);
        if (found) return found;
      } else if (
        JSON.stringify({ ...one, line: 0 }) !==
        JSON.stringify({ ...two, line: 0 })
      )
        return at(one.line);
    }
    return null;
  };
  return compare(emailPartsOf(a).parts, emailPartsOf(b).parts, lines.length);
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

/* Saving ---------------------------------------------------------------- */

// A link or image destination or a reference definition (angle brackets
// let a destination hold spaces), and an autolink's scheme. A destination
// that starts on the next line, after a quote's `>` or a list's indent,
// is caught as the line break itself, so the parser reads it.
const destination =
  /\](?:\(|:)[ \t]*(\r?\n|<[^>\n]*|[^\s)]*)|<([a-z][a-z0-9+.-]{1,31}):/gi;
const plainStart =
  /^(?:(?:https?|mailto|tel):[^&\\\s\p{Cc}]*|[^:&\\\s\p{Cc}]*)$/iu;

/**
 * Why Markdown can't be saved because of where a link or image goes, or
 * null. The server refuses it (PRD 97 part B): a `javascript:` link, a
 * `data:` image or any other scheme `refusedScheme` doesn't allow, wherever
 * it's written (inline, as a reference or an autolink, with entities or
 * spaces in the scheme). Most text has no such address, which a quick scan
 * shows; the rest is parsed as the site parses it.
 */
export function unsafeMarkdownLink(
  markdown: string,
  read: (text: string) => Root = markdownTree,
): string | null {
  let suspect = false;
  for (const match of markdown.matchAll(destination)) {
    const scheme = match[2];
    const address = match[1] ?? "";
    // An address up to its path: "/pricing", "#faq", "https:", "mailto:x@y.z".
    const head = address.replace(/^</, "").split(/[/?#]/)[0] ?? "";
    if (
      scheme
        ? !/^(https?|mailto|tel)$/i.test(scheme)
        : address.includes("\n") || !plainStart.test(head)
    ) {
      suspect = true;
      break;
    }
  }
  if (!suspect) return null;
  let found: string | null = null;
  walk(read(markdown), (node) => {
    if (found) return false;
    if (
      node.type === "link" ||
      node.type === "image" ||
      node.type === "definition"
    ) {
      const scheme = refusedScheme(node.url, node.type === "image");
      if (scheme)
        found =
          node.type === "image"
            ? `An image can't come from a ${scheme}: address. Use the media library or an https:// address.`
            : `A link can't go to a ${scheme}: address. Use a page on this site, an https:// address, mailto: or tel:.`;
    }
    return undefined;
  });
  return found;
}

/**
 * A schema check refusing Markdown with an unsafe link or image, as
 * `.superRefine(checkMarkdownLinks)`: the request gets a 400 saying which
 * address and what to use instead.
 */
export function checkMarkdownLinks(value: string, ctx: z.RefinementCtx) {
  const issue = unsafeMarkdownLink(value);
  if (issue) ctx.addIssue({ code: "custom", message: issue });
}
