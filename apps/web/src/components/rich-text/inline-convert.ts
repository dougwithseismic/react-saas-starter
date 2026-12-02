/*
 * A Text block's words as the inline editor holds them, and back (PRD 97
 * part B). Plain text opens as typed, line breaks and all. Once any word is
 * bold, italic, code or a link, the text is saved as inline Markdown (see
 * `inline-markdown.ts` in contracts) and says so; with every mark taken off
 * again it's saved plain, so a no-op edit never changes how a text is kept.
 */
import {
  escapeInlineMarkdown,
  type InlineRun,
  inlineMarkdownRuns,
  refusedScheme,
} from "@repo/contracts";
import type { JSONContent } from "@tiptap/core";

type MarkJSON = { type: string; attrs?: Record<string, unknown> };
type Phrasing = InlineRun["children"][number];

/** Outermost first, as the Markdown nests them. */
const markOrder = ["link", "bold", "italic", "code"];
const known = new Set(markOrder);
const rank = (mark: MarkJSON) => markOrder.indexOf(mark.type);
const hrefOf = (mark: MarkJSON) => String(mark.attrs?.href ?? "");
const sameMark = (a: MarkJSON, b: MarkJSON) =>
  a.type === b.type && (a.type !== "link" || hrefOf(a) === hrefOf(b));

/** The editor's document for a text, in whichever format it's kept. */
export function inlineDoc(value: string, markdown: boolean): JSONContent {
  const content: JSONContent[] = [];
  const push = (text: string, marks: MarkJSON[]) =>
    text.split("\n").forEach((part, index) => {
      if (index) content.push({ type: "hardBreak" });
      if (part)
        content.push(
          marks.length
            ? { type: "text", text: part, marks: marks.map((m) => ({ ...m })) }
            : { type: "text", text: part },
        );
    });
  const add = (marks: MarkJSON[], mark: MarkJSON) =>
    marks.some((each) => each.type === mark.type) ? marks : [...marks, mark];
  const walk = (node: Phrasing, marks: MarkJSON[]) => {
    switch (node.type) {
      case "text":
        push(node.value, marks);
        return;
      case "inlineCode":
        push(node.value, add(marks, { type: "code" }));
        return;
      case "break":
        content.push({ type: "hardBreak" });
        return;
      case "strong":
        for (const child of node.children)
          walk(child, add(marks, { type: "bold" }));
        return;
      case "emphasis":
        for (const child of node.children)
          walk(child, add(marks, { type: "italic" }));
        return;
      case "link": {
        // A link the site wouldn't follow keeps its words, as the page does.
        const next = refusedScheme(node.url)
          ? marks
          : add(marks, { type: "link", attrs: { href: node.url } });
        for (const child of node.children) walk(child, next);
        return;
      }
      default:
        for (const child of (node as { children?: Phrasing[] }).children ?? [])
          walk(child, marks);
    }
  };
  if (!markdown) push(value, []);
  else
    for (const run of inlineMarkdownRuns(value)) {
      for (const _ of run.gap) content.push({ type: "hardBreak" });
      for (const child of run.children) walk(child, []);
    }
  return { type: "doc", content };
}

const destination = (href: string) =>
  /[\s()<>]/.test(href) ? `<${href.replace(/[<>]/g, "")}>` : href;

/** Inline code with a fence longer than any run of backticks inside it. */
function fenced(code: string) {
  const longest = Math.max(
    0,
    ...(code.match(/`+/g) ?? []).map((run) => run.length),
  );
  const fence = "`".repeat(longest + 1);
  const pad =
    /^`|`$/.test(code) || (/^ /.test(code) && / $/.test(code) && code.trim())
      ? " "
      : "";
  return `${fence}${pad}${code}${pad}${fence}`;
}

/**
 * The document as inline Markdown: marks open and close as the text moves
 * through them, outermost first, with spaces at a mark's edges outside it
 * (`** bold**` isn't bold) and every break closing what's open, so nothing
 * spans a blank line.
 */
function serialize(content: readonly JSONContent[], italic: "*" | "_") {
  let out = "";
  let open: MarkJSON[] = [];
  // Inline code is written whole, once its length is known.
  let code: string | null = null;
  const emit = (text: string) => {
    if (code !== null) code += text;
    else out += escapeInlineMarkdown(text);
  };
  const close = (depth: number) => {
    for (let index = open.length - 1; index >= depth; index--) {
      const mark = open[index] as MarkJSON;
      if (mark.type === "code") {
        out += fenced(code ?? "");
        code = null;
        continue;
      }
      const trailing = /\s*$/.exec(out)?.[0] ?? "";
      const closer =
        mark.type === "link"
          ? `](${destination(hrefOf(mark))})`
          : mark.type === "bold"
            ? "**"
            : italic;
      out = out.slice(0, out.length - trailing.length) + closer + trailing;
    }
    open = open.slice(0, depth);
  };
  for (const node of content) {
    if (node.type === "hardBreak") {
      close(0);
      out += "\n";
      continue;
    }
    if (node.type !== "text" || !node.text) continue;
    const marks = ((node.marks ?? []) as MarkJSON[])
      .filter((mark) => known.has(mark.type))
      .sort((a, b) => rank(a) - rank(b));
    let text = node.text;
    let keep = 0;
    while (
      keep < open.length &&
      keep < marks.length &&
      sameMark(open[keep] as MarkJSON, marks[keep] as MarkJSON)
    )
      keep++;
    if (keep < open.length) close(keep);
    // Spaces alone never open a mark: `** **` would show its asterisks.
    if (!text.trim()) {
      emit(text);
      continue;
    }
    if (keep < marks.length) {
      const lead = /^\s*/.exec(text)?.[0] ?? "";
      if (lead) emit(lead);
      text = text.slice(lead.length);
      for (const mark of marks.slice(keep)) {
        if (mark.type === "code") code = "";
        else
          out +=
            mark.type === "link" ? "[" : mark.type === "bold" ? "**" : italic;
        open.push(mark);
      }
    }
    emit(text);
  }
  close(0);
  return out;
}

/**
 * What a document says, for comparing two: each letter with its marks,
 * spaces and breaks as they show.
 */
function reading(content: readonly JSONContent[]) {
  let out = "";
  for (const node of content) {
    if (node.type === "hardBreak") out += "\n";
    else if (node.type === "text" && node.text) {
      const marks = ((node.marks ?? []) as MarkJSON[])
        .filter((mark) => known.has(mark.type))
        .map((mark) =>
          mark.type === "link" ? `link:${hrefOf(mark)}` : mark.type,
        )
        .sort()
        .join(",");
      for (const char of node.text)
        out += /\s/.test(char) ? " " : `${char}{${marks}}`;
    }
  }
  return out
    .replace(/ *\n */g, "\n")
    .replace(/ +/g, " ")
    .trim();
}

export type InlineValue = { text: string; markdown: boolean };

/**
 * A document as the block keeps it: plain text when nothing in it is
 * formatted, else inline Markdown. One-line text (a label) keeps no breaks.
 */
export function inlineValue(
  doc: JSONContent,
  { multiline }: { multiline: boolean },
): InlineValue {
  // One-line text: a break (in a value saved before) is a space.
  const content = (doc.content ?? []).map((node) =>
    multiline || node.type !== "hardBreak" ? node : { type: "text", text: " " },
  );
  const formatted = content.some(
    (node) =>
      node.type === "text" &&
      node.text?.trim() &&
      (node.marks ?? []).some((mark) => known.has(mark.type)),
  );
  if (!formatted) {
    const text = content
      .map((node) =>
        node.type === "hardBreak"
          ? "\n"
          : node.type === "text"
            ? (node.text ?? "")
            : "",
      )
      .join("");
    return {
      text: multiline ? text.trim() : text.replace(/\s+/g, " ").trim(),
      markdown: false,
    };
  }
  const tidy = (markdown: string) =>
    (multiline ? markdown : markdown.replace(/\n+/g, " ")).trim();
  const wanted = reading(content);
  // Emphasis that touches other emphasis can read differently than meant
  // ("**a***b*"); with underscores for italics it reads as written.
  for (const italic of ["*", "_"] as const) {
    const text = tidy(serialize(content, italic));
    if (reading(inlineDoc(text, true).content ?? []) === wanted)
      return { text, markdown: true };
  }
  return { text: tidy(serialize(content, "*")), markdown: true };
}
