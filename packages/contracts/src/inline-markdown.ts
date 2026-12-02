/*
 * Inline formatting in short text (PRD 97 part B): a Text block on a page,
 * once someone bolds a word in it, keeps its words as inline Markdown and
 * says so with `format: "markdown"`. Without the flag a text is plain and
 * shows as typed, asterisks and brackets included, so nothing written before
 * changes meaning.
 *
 * Inline Markdown here is bold (**), italic (*), inline code (`) and links
 * ([words](/path)), with backslash escapes and character references. Nothing
 * that makes a block: a line starting with "#", "-", "1." or ">" is words, and
 * line breaks are kept as typed. The page renderer, the canvas editor, the
 * server's link guard and the agents' link check all read it through
 * `inlineMarkdownTree`, so they agree on what's a link.
 */
import type { Nodes, PhrasingContent, Root } from "mdast";
import { fromMarkdown } from "mdast-util-from-markdown";

/** The value of a text's `format` prop when its words are inline Markdown. */
export const inlineMarkdownFormat = "markdown";
export type TextFormat = typeof inlineMarkdownFormat;

/** Whether a block's props say its `text` is inline Markdown. */
export const isMarkdownFormat = (format: unknown): format is TextFormat =>
  format === inlineMarkdownFormat;

// Everything CommonMark has that isn't bold, italic, code or a link.
const blockConstructs = {
  disable: {
    null: [
      "autolink",
      "blockQuote",
      "codeFenced",
      "codeIndented",
      "definition",
      "headingAtx",
      "htmlFlow",
      "htmlText",
      "labelStartImage",
      "list",
      "setextUnderline",
      "thematicBreak",
    ],
  },
};

/**
 * A text's inline Markdown as a tree: paragraphs (split where a blank line
 * is) holding text, emphasis, strong, inline code, links and breaks.
 */
export function inlineMarkdownTree(text: string): Root {
  return fromMarkdown(text, { extensions: [blockConstructs] });
}

type Parent = Nodes & { children?: Nodes[] };

function plainOf(node: Nodes): string {
  switch (node.type) {
    case "text":
    case "inlineCode":
      return node.value;
    case "break":
      return "\n";
    default:
      return ((node as Parent).children ?? []).map(plainOf).join("");
  }
}

export type InlineRun = { gap: string; children: PhrasingContent[] };

/**
 * The paragraphs of a tree with the line breaks before each (the blank
 * lines between them), so a renderer keeps the breaks as typed.
 */
export function inlineMarkdownRuns(
  text: string,
  tree: Root = inlineMarkdownTree(text),
): InlineRun[] {
  const runs: InlineRun[] = [];
  let at = 0;
  for (const node of tree.children) {
    if (node.type !== "paragraph") continue;
    const start = node.position?.start.offset ?? at;
    runs.push({
      // Only the breaks: spaces around them don't show (white-space: pre-line).
      gap: runs.length ? text.slice(at, start).replace(/[^\n]/g, "") : "",
      children: node.children,
    });
    at = node.position?.end.offset ?? start;
  }
  return runs;
}

/**
 * A text's words without its Markdown: what a reader sees, for search, the
 * llms files, a page's description and the letter-by-letter effects.
 */
export function inlineMarkdownPlain(text: string) {
  return inlineMarkdownRuns(text)
    .map((run) => run.gap + run.children.map(plainOf).join(""))
    .join("");
}

/** Plain words of a text, whichever format it's in. */
export const plainTextOf = (text: string, format: unknown) =>
  isMarkdownFormat(format) ? inlineMarkdownPlain(text) : text;

/** The link addresses in a text's inline Markdown, in order. */
export function inlineMarkdownLinks(text: string) {
  const links: string[] = [];
  const visit = (node: Nodes) => {
    if (node.type === "link") links.push(node.url);
    for (const child of (node as Parent).children ?? []) visit(child);
  };
  visit(inlineMarkdownTree(text));
  return links;
}

/**
 * Words as inline Markdown that reads back as the same words: the characters
 * that would start a mark or a link are escaped, and an ampersand only where
 * it would start a character reference.
 */
export function escapeInlineMarkdown(text: string) {
  return text
    .replace(/[\\*_`[\]]/g, (char) => `\\${char}`)
    .replace(/&(?=#?[a-z0-9]+;)/gi, "\\&");
}
