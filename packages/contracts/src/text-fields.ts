/*
 * The words on a page, field by field. A field is one string prop of one
 * block, addressed as "<node id>:<prop path>" ("hero:cards.0.title"), so
 * text can be read out of a page's tree, rewritten or translated somewhere
 * else, and put back without moving, adding or dropping a block, a link or
 * an image. Translations (PRD 54) and agent-written tests (PRD 57) share it.
 *
 * A block's `text` is plain words unless its `format` is "markdown" (PRD 97
 * part B), when it's inline Markdown: such fields say so, and their links
 * are read the way the page reads them.
 */
import {
  inlineMarkdownLinks,
  isMarkdownFormat,
  type TextFormat,
} from "./inline-markdown.js";

export type TextTreeNode = {
  type?: { resolvedName: string } | string;
  props?: Record<string, unknown>;
  displayName?: string;
  nodes?: string[];
  linkedNodes?: Record<string, string>;
};
export type TextTree = Record<string, TextTreeNode>;

export type TextField = {
  key: string;
  nodeId: string;
  path: (string | number)[];
  /** What the field is, for people and models: "Home hero cards 1 title". */
  label: string;
  text: string;
  /** "markdown" when the text is inline Markdown; plain words otherwise. */
  format?: TextFormat;
};

export type TextFieldOptions = {
  /** The nodes to read, in order; by default the page from ROOT down. */
  ids?: string[];
  /** Prop names to skip on top of `settingKeys`, with everything under them. */
  skip?: Iterable<string>;
  /** Whether a string is words; `isText` by default. */
  isText?: (text: string, key: string | undefined) => boolean;
};

/**
 * Props that hold settings, addresses, media sources or names rather than
 * words. A key here skips everything under it.
 */
export const settingKeys: ReadonlySet<string> = new Set([
  "href",
  "src",
  "icon",
  "overlay",
  "id",
  "slug",
  "tag",
  "preset",
  "style",
  "styles",
  "motion",
  "effect",
  "fill",
  "imageMotion",
  "variant",
  "tone",
  "theme",
  "layout",
  "align",
  "size",
  "color",
  "background",
  "kind",
  "type",
  "url",
  "target",
  "experimentId",
  "arms",
  "nav",
  "name",
  "company",
  "anchor",
  "date",
  "price",
  "prices",
  "amount",
  "email",
  "phone",
  "value",
  "key",
  "source",
  "newsletterSource",
  "download",
  "topic",
  // Embeds (PRD 79): code, a map's place and a video's shape stay as typed.
  "html",
  "place",
  "ratio",
  // How a text is written (PRD 97 part B): "markdown" or nothing.
  "format",
  // The comparison pages (PRD 115): an agent's connect command, the cost
  // chart's currency code and the date a source was read.
  "command",
  "currency",
  "read",
]);

// Words even when they're one word ("Pricing", "monthly", "free").
const textKeys = new Set([
  "title",
  "label",
  "heading",
  "kicker",
  "eyebrow",
  "text",
  "lead",
  "subtitle",
  "question",
  "answer",
  "quote",
  "body",
  "description",
  "caption",
  "button",
  "badge",
  "period",
  "placeholder",
]);
const textSuffix = /(Label|Title|Text|Heading|Button|Placeholder)$/;

const looksLikeAddress = (text: string) =>
  /^(\/|#|https?:|mailto:|tel:)/i.test(text) || /^[^\s@]+@[^\s@]+$/.test(text);

/**
 * Whether a string is words: it has a letter and isn't an address, and a
 * single word counts only under a prop that holds words (a title, a label),
 * so settings like "dark" or an icon's name stay as they are.
 */
export function isText(text: string, key: string | undefined) {
  const trimmed = text.trim();
  if (!trimmed || !/\p{L}/u.test(trimmed) || looksLikeAddress(trimmed))
    return false;
  if (/\s/.test(trimmed)) return true;
  return !!key && (textKeys.has(key) || textSuffix.test(key));
}

const nameOf = (node: TextTreeNode) =>
  typeof node.type === "string" ? node.type : (node.type?.resolvedName ?? "");

const words = (key: string) =>
  key
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .trim();

function pathLabel(path: (string | number)[]) {
  return path
    .map((part) => (typeof part === "number" ? String(part + 1) : words(part)))
    .join(" ");
}

/** The ids under a node, the node first, in reading order. */
export function subtree(tree: TextTree, rootId: string): string[] {
  const node = tree[rootId];
  if (!node) return [];
  return [
    rootId,
    ...(node.nodes ?? []).flatMap((id) => subtree(tree, id)),
    ...Object.values(node.linkedNodes ?? {}).flatMap((id) => subtree(tree, id)),
  ];
}

export function parseFieldKey(key: string) {
  const split = key.indexOf(":");
  if (split < 1) return null;
  return { nodeId: key.slice(0, split), path: key.slice(split + 1).split(".") };
}

/** Every string of words in the tree, in reading order. */
export function textFields(
  tree: TextTree,
  options: TextFieldOptions = {},
): TextField[] {
  const skip = new Set([...settingKeys, ...(options.skip ?? [])]);
  const wordy = options.isText ?? isText;
  const fields: TextField[] = [];
  for (const id of options.ids ?? subtree(tree, "ROOT")) {
    const node = tree[id];
    // A split test's own props are its experiment; its arms are walked.
    if (!node?.props || nameOf(node) === "SplitTest") continue;
    const block = node.displayName || nameOf(node);
    const walk = (value: unknown, path: (string | number)[], depth: number) => {
      if (depth > 8) return;
      // The nearest prop name: "title" for cards.0.title.
      const key = path
        .filter((part): part is string => typeof part === "string")
        .at(-1);
      if (key !== undefined && skip.has(key)) return;
      if (typeof value === "string") {
        const markdown =
          path.length === 1 &&
          path[0] === "text" &&
          isMarkdownFormat(node.props?.format);
        if (wordy(value, key))
          fields.push({
            ...(markdown ? { format: "markdown" as const } : {}),
            key: `${id}:${path.join(".")}`,
            nodeId: id,
            path,
            // "Text" rather than "Text text".
            label:
              pathLabel(path) === words(block)
                ? block
                : `${block} ${pathLabel(path)}`.trim(),
            text: value,
          });
      } else if (Array.isArray(value))
        value.forEach((item, index) => {
          walk(item, [...path, index], depth + 1);
        });
      else if (value && typeof value === "object")
        for (const [name, item] of Object.entries(value))
          walk(item, [...path, name], depth + 1);
    };
    for (const [name, value] of Object.entries(node.props))
      walk(value, [name], 0);
  }
  return fields;
}

/**
 * Puts text at a field's key in the tree, in place. Only replaces a string
 * that's already there; returns whether it did.
 */
export function setTextAt(tree: TextTree, key: string, text: string) {
  const field = parseFieldKey(key);
  let cursor: unknown = field && tree[field.nodeId]?.props;
  if (!field || !cursor) return false;
  for (const part of field.path.slice(0, -1)) {
    if (!cursor || typeof cursor !== "object") return false;
    cursor = (cursor as Record<string, unknown>)[part];
  }
  const last = field.path.at(-1) as string;
  if (
    !cursor ||
    typeof cursor !== "object" ||
    typeof (cursor as Record<string, unknown>)[last] !== "string"
  )
    return false;
  (cursor as Record<string, unknown>)[last] = text;
  return true;
}

// A quote's markers, so a link split over quoted lines reads as one.
const quoteMarks = /^[ \t]*(?:>[ \t]?)+/gm;
// A reference definition ("[1]: /pricing"), in a list too, with its address
// on the same line or the next.
const definition = /^[ \t]*\[[^\]\n]+\]:[ \t]*(?:\r?\n[ \t]*)?<?([^\s>]+)>?/gm;
// An autolink: "<https://acme.test>", "<mailto:a@b.c>".
const autolink = /<([a-z][a-z0-9+.-]{1,31}:[^\s<>]*)>/gi;

/**
 * The link addresses in a piece of text: Markdown link and image targets,
 * reference definitions, autolinks and bare web addresses, sorted, for
 * checking a rewrite kept them.
 */
export function linkTargets(text: string) {
  const targets: string[] = [];
  const unquoted = text.replace(quoteMarks, "");
  for (const match of unquoted.matchAll(
    /\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g,
  ))
    if (match[1]) targets.push(match[1]);
  let rest = unquoted.replace(/\]\([^)]*\)/g, "](");
  for (const pattern of [definition, autolink]) {
    for (const match of rest.matchAll(pattern))
      if (match[1]) targets.push(match[1]);
    rest = rest.replace(pattern, "");
  }
  // Bare addresses outside a Markdown link.
  for (const match of rest.matchAll(/\bhttps?:\/\/[^\s<>()"'\]]+/g))
    targets.push(match[0].replace(/[.,;:!?]+$/, ""));
  return targets.sort();
}

/**
 * Whether a rewrite kept every link of the original, and added none. A
 * field in inline Markdown (`format` "markdown") has its links read as the
 * page reads them, so an escaped bracket isn't a link and a link written
 * with a title or angle brackets is.
 */
export function sameLinks(
  original: string,
  rewrite: string,
  format?: TextFormat,
) {
  const targets = isMarkdownFormat(format)
    ? (text: string) => inlineMarkdownLinks(text).sort()
    : linkTargets;
  const before = targets(original);
  const after = targets(rewrite);
  return (
    before.length === after.length &&
    before.every((target, index) => target === after[index])
  );
}
