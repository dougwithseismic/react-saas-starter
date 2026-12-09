/*
 * The editor's schema and its Markdown (PRD 97): TipTap's StarterKit, links,
 * images, tables and task lists, read and written by `@tiptap/markdown` in
 * the house style (`**bold**`, `*italic*`, `-` bullets, `1.` numbers, fenced
 * code, unpadded tables), so saving doesn't rewrite text nobody touched.
 * Nothing here writes HTML: cells stay on one line without <br>, and text is
 * escaped only where Markdown would read it as something else.
 */
import {
  type DialectOptions,
  dialectIssue,
  emailMarkdownDifference,
  type HeadingLevel,
  isMarkdownImageSrc,
  markdownDifference,
  markdownLinkProblem,
  markdownTree,
} from "@repo/contracts";
import type { AnyExtension, JSONContent } from "@tiptap/core";
import { CodeBlock } from "@tiptap/extension-code-block";
import { Heading } from "@tiptap/extension-heading";
import { Image } from "@tiptap/extension-image";
import { Link } from "@tiptap/extension-link";
import { OrderedList, TaskItem, TaskList } from "@tiptap/extension-list";
import { Paragraph } from "@tiptap/extension-paragraph";
import {
  Table,
  TableCell,
  TableHeader,
  TableRow,
} from "@tiptap/extension-table";
import { MarkdownManager } from "@tiptap/markdown";
import StarterKit from "@tiptap/starter-kit";
import { emailBlockExtensions } from "./email-blocks";
import { Video } from "./video";

const isSpace = (char: string) => /\s/.test(char);
const isWord = (char: string) => /[\p{L}\p{N}]/u.test(char);
const isPunctuation = (char: string) => /[!-/:-@[-`{-~]/.test(char);

/**
 * Text as Markdown that reads back as the same text, escaping only what
 * would otherwise be read as formatting: `snake_case`, "5 * 3", "R&D" and
 * "a < b" stay as typed.
 */
function escapeText(text: string) {
  let out = "";
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index] as string;
    const before = text[index - 1] ?? "";
    const after = text[index + 1] ?? "";
    switch (char) {
      case "\\":
        out +=
          after === "" || after === "\n" || isPunctuation(after)
            ? "\\\\"
            : "\\";
        break;
      case "`":
      case "[":
      case "]":
        out += `\\${char}`;
        break;
      case "*":
      case "~":
        out += isSpace(before) && isSpace(after) ? char : `\\${char}`;
        break;
      case "_":
        out += isWord(before) && isWord(after) ? char : "\\_";
        break;
      case "<":
        out += /[A-Za-z/!?]/.test(after) ? "\\<" : "<";
        break;
      case "&":
        out += /^#?[A-Za-z0-9]+;/.test(text.slice(index + 1)) ? "\\&" : "&";
        break;
      default:
        out += char;
    }
  }
  return out;
}

/** A line a table's header row would take as its delimiter row: `--- | :---:`. */
const delimiterRow = /^\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;

/**
 * A paragraph's lines, escaped where a line's start would begin a block: a
 * heading, list, quote, divider, a setext underline, or a table's delimiter
 * row after a line break.
 */
function escapeLineStarts(markdown: string, emailBlocks = false) {
  return markdown
    .split("\n")
    .map((line) =>
      line
        .replace(/^[ \t]+/, "")
        // With email blocks, a line of text that would read as one.
        .replace(/^:(?=:)|^\+(?=\+\+[ \t]*$)/, (start) =>
          emailBlocks ? `\\${start}` : start,
        )
        .replace(/^(#{1,6})(?=\s|$)/, "\\$1")
        .replace(/^([-+])(?=\s|$)/, "\\$1")
        .replace(/^(\d{1,9})([.)])(?=\s|$)/, "$1\\$2")
        .replace(/^>/, "\\>")
        .replace(/^(=+|-+)(\s*)$/, "\\$1$2"),
    )
    .map((line) =>
      line.includes("|") && delimiterRow.test(line)
        ? line.replace(/[-:]/, "\\$&")
        : line,
    )
    .join("\n");
}

/**
 * The manager with the house escaping. `encodeTextForMarkdown` is private in
 * the package's types, so it's replaced on the prototype.
 */
class DialectManager extends MarkdownManager {}
type Encoder = {
  codeTypes: Set<string>;
  encodeTextForMarkdown(
    text: string,
    node: JSONContent,
    parent?: JSONContent,
  ): string;
};
(DialectManager.prototype as unknown as Encoder).encodeTextForMarkdown =
  function (this: Encoder, text, node, parent) {
    const inCode =
      (parent?.type != null && this.codeTypes.has(parent.type)) ||
      (node.marks ?? []).some((mark) =>
        this.codeTypes.has(typeof mark === "string" ? mark : mark.type),
      );
    return inCode ? text : escapeText(text);
  };

/** A link's address in Markdown: angle brackets when it has spaces or parentheses. */
const destination = (href: string) =>
  /[\s()<>]/.test(href) ? `<${href.replace(/[<>]/g, "")}>` : href;
const titled = (title: unknown) =>
  typeof title === "string" && title
    ? ` "${title.replace(/(["\\])/g, "\\$1")}"`
    : "";

/** One line of a table cell: no <br>, pipes escaped, whitespace collapsed. */
const cellText = (markdown: string) =>
  markdown
    .replace(/\s*\n\s*/g, " ")
    .replace(/\\.|\|/g, (match) => (match === "|" ? "\\|" : match))
    .replace(/\s+/g, " ")
    .trim();

const alignMarks: Record<string, string> = {
  left: ":---",
  center: ":---:",
  right: "---:",
};

/**
 * Every extension the editor's content uses, for the editor and for reading
 * and writing Markdown without one. `levels` are the heading levels the
 * field offers.
 */
function dialectExtensions(
  levels: readonly HeadingLevel[],
  {
    video = false,
    compact = false,
    code = false,
    emailBlocks = false,
  }: DialectOptions = {},
) {
  const all = [
    StarterKit.configure({
      heading: false,
      orderedList: false,
      paragraph: false,
      codeBlock: false,
      link: false,
      underline: false,
      // A short field has no quotes, dividers, code or strikethrough
      // (DialectOptions.compact): bold, italic, links and lists.
      ...(compact
        ? {
            blockquote: false,
            horizontalRule: false,
            ...(code ? {} : { code: false }),
            strike: false,
          }
        : {}),
      // The editor's undo is its own; the page editor's history is separate.
      // Steps a pause apart are separate undos, as the field passes each
      // pause on (`commitDelay`), so one undo matches one change on the page.
      undoRedo: { depth: 200, newGroupDelay: 250 },
      trailingNode: false,
    }),
    Heading.extend({
      // A heading is one line in Markdown: a line break in one is a space.
      // A # run at its end would be read as a closing sequence: escaped.
      renderMarkdown: (node, helpers) =>
        node.content?.length
          ? `${"#".repeat(Number(node.attrs?.level) || levels[0] || 2)} ${helpers
              .renderChildren(node.content)
              .replace(/ *\\?\n+/g, " ")
              .trim()
              .replace(/(^|\s)(#+)$/, "$1\\$2")}`
          : "",
    }).configure({ levels: [...levels] }),
    // marked's own list reading, items read as bullets' are: TipTap's misreads
    // a code block in a numbered item, shifting its lines by a space.
    OrderedList.extend({
      parseMarkdown: (token, helpers) =>
        token.type === "list" && token.ordered
          ? helpers.createNode(
              "orderedList",
              token.start && token.start !== 1 ? { start: token.start } : {},
              helpers.parseChildren(token.items ?? []),
            )
          : [],
      markdownTokenizer: {
        name: "orderedList",
        level: "block",
        start: () => -1,
        tokenize: () => undefined,
      },
    }),
    Paragraph.extend({
      // An image is inline here, as in Markdown: a picture on its own line
      // is a paragraph holding it, never unwrapped.
      parseMarkdown: (token, helpers) =>
        helpers.createNode(
          "paragraph",
          undefined,
          helpers.parseInline(token.tokens ?? []),
        ),
      renderMarkdown: (node, helpers) =>
        node.content?.length
          ? escapeLineStarts(helpers.renderChildren(node.content), emailBlocks)
          : "",
    }),
    CodeBlock.extend({
      renderMarkdown: (node, helpers) => {
        const code = node.content ? helpers.renderChildren(node.content) : "";
        const longest = Math.max(
          0,
          ...(code.match(/^\s*`+/gm) ?? []).map((run) => run.trim().length),
        );
        const fence = "`".repeat(Math.max(3, longest + 1));
        return `${fence}${node.attrs?.language ?? ""}\n${code}\n${fence}`;
      },
    }).configure({ defaultLanguage: null, enableTabIndentation: true }),
    Link.extend({
      // A link's address is checked when it's set, so the stored Markdown
      // only ever holds a safe one.
      inclusive: false,
      renderMarkdown: (node, helpers) =>
        `[${helpers.renderChildren(node)}](${destination(String(node.attrs?.href ?? ""))}${titled(node.attrs?.title)})`,
    }).configure({
      openOnClick: false,
      enableClickSelection: false,
      autolink: true,
      linkOnPaste: true,
      defaultProtocol: "https",
      protocols: ["mailto", "tel"],
      HTMLAttributes: { rel: null, target: null, class: null },
      isAllowedUri: (url) => markdownLinkProblem(url) === null,
      shouldAutoLink: (url) => markdownLinkProblem(url) === null,
    }),
    Image.extend({
      // The parser leaves the alt's backslash escapes in: read them as the
      // characters they stand for, as a page shows them.
      parseMarkdown: (token, helpers) =>
        helpers.createNode("image", {
          src: token.href,
          title: token.title,
          alt: String(token.text ?? "").replace(/\\([!-/:-@[-`{-~])/g, "$1"),
        }),
      renderMarkdown: (node) => {
        // An image still uploading has no address to keep yet.
        if (node.attrs?.upload) return "";
        const alt = escapeText(String(node.attrs?.alt ?? ""));
        return `![${alt}](${destination(String(node.attrs?.src ?? ""))}${titled(node.attrs?.title)})`;
      },
      parseHTML() {
        return [
          {
            tag: "img[src]",
            getAttrs: (element) => {
              const src = (element as HTMLElement).getAttribute("src") ?? "";
              return isMarkdownImageSrc(src) ? null : false;
            },
          },
        ];
      },
    }).configure({ inline: true, allowBase64: false }),
    Table.extend({
      // Unpadded GitHub tables, one line per row, the first row the header.
      renderMarkdown: (node, helpers) =>
        tableMarkdown(node, (content) => helpers.renderChildren(content)),
    }).configure({ resizable: false, renderWrapper: true }),
    TableRow,
    TableHeader.extend({ content: "paragraph" }),
    TableCell.extend({ content: "paragraph" }),
    TaskList,
    TaskItem.configure({ nested: true }),
    ...(video ? [Video] : []),
    ...(emailBlocks ? emailBlockExtensions : []),
  ] as AnyExtension[];
  // What a short field leaves out (DialectOptions.compact).
  const block = new Set([
    "heading",
    "codeBlock",
    "image",
    "table",
    "tableRow",
    "tableHeader",
    "tableCell",
    "taskList",
    "taskItem",
  ]);
  // A comment's field keeps code blocks (DialectOptions.code).
  if (code) block.delete("codeBlock");
  return compact ? all.filter((each) => !block.has(each.name)) : all;
}

/** The house table, written for the Table node (see `dialectExtensions`). */
function tableMarkdown(
  node: JSONContent,
  render: (content: JSONContent[]) => string,
) {
  const rows = (node.content ?? []).map((row) =>
    (row.content ?? []).map((cell) => ({
      text: cellText(render(cell.content ?? [])),
      align: (cell.attrs?.align as string | null | undefined) ?? null,
    })),
  );
  const columns = Math.max(0, ...rows.map((row) => row.length));
  if (!columns) return "";
  const line = (cells: string[]) =>
    `|${cells.map((cell) => (cell ? ` ${cell} ` : " ")).join("|")}|`;
  const at = (row: (typeof rows)[number], index: number) =>
    row[index]?.text ?? "";
  const header = rows[0] ?? [];
  const aligns = Array.from(
    { length: columns },
    (_, index) => rows.map((row) => row[index]?.align).find(Boolean) ?? null,
  );
  return [
    line(Array.from({ length: columns }, (_, index) => at(header, index))),
    line(aligns.map((align) => (align && alignMarks[align]) || "---")),
    ...rows
      .slice(1)
      .map((row) =>
        line(Array.from({ length: columns }, (_, index) => at(row, index))),
      ),
  ].join("\n");
}

/* Reading and writing ----------------------------------------------------- */

export type Dialect = {
  levels: readonly HeadingLevel[];
  options: DialectOptions;
  extensions: AnyExtension[];
  parse: (markdown: string) => JSONContent;
  serialize: (doc: JSONContent) => string;
};

const dialects = new Map<string, Dialect>();

/** The dialect for a field's heading levels and options, made once and shared. */
export function dialectFor(
  levels: readonly HeadingLevel[],
  options: DialectOptions = {},
): Dialect {
  const key = `${levels.join(",")}${options.video ? " video" : ""}${options.compact ? " compact" : ""}${options.code ? " code" : ""}${options.emailBlocks ? " email" : ""}`;
  const known = dialects.get(key);
  if (known) return known;
  const extensions = dialectExtensions(levels, options);
  const manager = new DialectManager({
    indentation: { style: "space", size: 2 },
    extensions,
  });
  const dialect: Dialect = {
    levels,
    options,
    extensions,
    parse: (markdown) => {
      const doc = manager.parse(markdown);
      return doc.content?.length
        ? doc
        : { type: "doc", content: [{ type: "paragraph" }] };
    },
    serialize: (doc) => trimEnd(manager.serialize(withoutBlankLines(doc))),
  };
  dialects.set(key, dialect);
  return dialect;
}

/** No trailing blank lines: an empty last paragraph isn't content. */
const trimEnd = (markdown: string) => markdown.replace(/\s+$/, "");

const isBlankLine = (node: JSONContent) =>
  node.type === "paragraph" && !node.content?.length;

/**
 * Empty paragraphs (Return pressed twice) out of the Markdown: they'd only
 * add blank lines that render as nothing, and make an untouched-looking text
 * count as changed. One stays where it's all there is.
 */
function withoutBlankLines(node: JSONContent): JSONContent {
  if (!node.content?.length || node.type === "codeBlock") return node;
  const kept = node.content.filter((child) => !isBlankLine(child));
  return {
    ...node,
    content: (kept.length ? kept : node.content.slice(0, 1)).map(
      withoutBlankLines,
    ),
  };
}

/**
 * How a field opens: visually, with its document, when the editor can show
 * the Markdown exactly; otherwise as Markdown, with why.
 */
export type Opening =
  | { mode: "visual"; doc: JSONContent }
  | { mode: "markdown"; reason: string };

export function openMarkdown(markdown: string, dialect: Dialect): Opening {
  if (!markdown.trim()) return { mode: "visual", doc: dialect.parse("") };
  const tree = markdownTree(markdown);
  const issue = dialectIssue(markdown, dialect.levels, tree, dialect.options);
  if (issue) return { mode: "markdown", reason: `It has ${issue}.` };
  let doc: JSONContent;
  try {
    doc = dialect.parse(markdown);
  } catch {
    return {
      mode: "markdown",
      reason: "The visual editor couldn't read it.",
    };
  }
  const written = dialect.serialize(doc);
  const difference = dialect.options.emailBlocks
    ? emailMarkdownDifference(markdown, written)
    : markdownDifference(markdown, written, tree);
  return difference
    ? {
        mode: "markdown",
        reason: `The visual editor would change ${difference}.`,
      }
    : { mode: "visual", doc };
}
