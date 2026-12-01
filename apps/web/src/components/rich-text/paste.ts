/*
 * Pasted HTML, tidied before the editor reads it (PRD 97): what Google Docs,
 * Notion, Word, Pages and web pages put on the clipboard, down to the
 * headings, marks, links, lists, quotes, tables and images the field keeps.
 * Styles that carry meaning (Google's bold spans, Word's list paragraphs)
 * become tags first; then every style, class and wrapper goes.
 */
import type { HeadingLevel } from "@repo/contracts";
import {
  type Node as ProseNode,
  type ResolvedPos,
  Slice,
} from "@tiptap/pm/model";

const dropped =
  "style, script, meta, link, title, xml, template, noscript, iframe, object, embed, svg, canvas, button, input:not([type=checkbox]), select, textarea, o\\:p";

const monospace = /mono|courier|consolas|menlo|monaco|source code/i;

/** An element's inline style, as a lowercase map. */
function styles(element: Element) {
  const map = new Map<string, string>();
  for (const rule of (element.getAttribute("style") ?? "").split(";")) {
    const [name, ...rest] = rule.split(":");
    if (name && rest.length)
      map.set(name.trim().toLowerCase(), rest.join(":").trim().toLowerCase());
  }
  return map;
}

function unwrap(element: Element) {
  element.replaceWith(...Array.from(element.childNodes));
}

function rename(element: Element, tag: string) {
  const next = element.ownerDocument.createElement(tag);
  next.append(...Array.from(element.childNodes));
  element.replaceWith(next);
  return next;
}

function wrapChildren(element: Element, tag: string) {
  const wrapper = element.ownerDocument.createElement(tag);
  wrapper.append(...Array.from(element.childNodes));
  element.append(wrapper);
}

const isBlank = (element: Element) =>
  !element.textContent?.replace(/[\s ​]/g, "") &&
  !element.querySelector("img, hr, table, input");

/** A Google redirect (`google.com/url?q=…`) to where it goes. */
function realHref(href: string) {
  try {
    const url = new URL(href);
    if (/(^|\.)google\.[a-z.]+$/.test(url.hostname) && url.pathname === "/url")
      return url.searchParams.get("q") ?? href;
  } catch {
    // A site path or an anchor: kept as it is.
  }
  return href;
}

/** Word's list paragraphs (`mso-list`) as real lists, nested by level. */
function wordLists(body: HTMLElement) {
  const paragraphs = Array.from(
    body.querySelectorAll("p, h1, h2, h3, h4, h5, h6"),
  ).filter((element) =>
    /mso-list:\s*l\d+\s+level\d+/i.test(element.getAttribute("style") ?? ""),
  );
  let stack: { list: Element; level: number }[] = [];
  let last: Element | null = null;
  for (const paragraph of paragraphs) {
    const style = paragraph.getAttribute("style") ?? "";
    const level = Number(/level(\d+)/i.exec(style)?.[1] ?? 1);
    const marker = paragraph.querySelector(
      "[style*='mso-list:Ignore' i], [style*='mso-list: Ignore' i]",
    );
    const ordered = /^\s*(\d+|[a-z]|[ivxlc]+)[.)]/i.test(
      marker?.textContent ?? "",
    );
    marker?.remove();
    // A list continues while its paragraphs follow one another.
    if (!last || paragraph.previousElementSibling !== last) stack = [];
    while (stack.length && (stack.at(-1)?.level ?? 0) > level) stack.pop();
    let top = stack.at(-1);
    if (!top || top.level < level) {
      const list = paragraph.ownerDocument.createElement(ordered ? "ol" : "ul");
      if (top) {
        const host = top.list.lastElementChild ?? top.list;
        host.append(list);
      } else paragraph.before(list);
      top = { list, level };
      stack.push(top);
    }
    const item = paragraph.ownerDocument.createElement("li");
    item.append(...Array.from(paragraph.childNodes));
    top.list.append(item);
    last = paragraph;
    // Keep the empty paragraph until the next one is checked against it.
    paragraph.removeAttribute("style");
    paragraph.setAttribute("data-word-list", "");
  }
  for (const paragraph of body.querySelectorAll("[data-word-list]"))
    paragraph.remove();
}

/** A table cell's content as one line: Markdown cells hold no blocks. */
function flattenCell(cell: Element) {
  const blocks = cell.querySelectorAll(
    "p, div, li, h1, h2, h3, h4, h5, h6, blockquote, pre",
  );
  if (!blocks.length) return;
  const parts: Node[][] = [];
  const leaves = Array.from(blocks).filter(
    (block) =>
      !block.querySelector(
        "p, div, li, h1, h2, h3, h4, h5, h6, blockquote, pre",
      ),
  );
  for (const leaf of leaves) parts.push(Array.from(leaf.childNodes));
  const paragraph = cell.ownerDocument.createElement("p");
  parts.forEach((nodes, index) => {
    if (index) paragraph.append(" ");
    paragraph.append(...nodes);
  });
  cell.replaceChildren(paragraph);
}

/** A table GFM can store: no merged cells, a header row first. */
function tidyTable(table: HTMLTableElement) {
  for (const nested of Array.from(table.querySelectorAll("table")))
    nested.replaceWith(nested.textContent ?? "");
  const rows = Array.from(table.querySelectorAll("tr"));
  for (const row of rows) {
    for (const cell of Array.from(row.children)) {
      const span = Number(cell.getAttribute("colspan") ?? 1);
      for (let extra = 1; extra < Math.min(span, 20); extra += 1)
        cell.after(cell.ownerDocument.createElement(cell.tagName));
      cell.removeAttribute("colspan");
      cell.removeAttribute("rowspan");
      flattenCell(cell);
    }
  }
  const first = rows[0];
  if (first)
    for (const cell of Array.from(first.children))
      if (cell.tagName === "TD") rename(cell, "th");
  // Header cells are bold already: a document's own bold there is noise.
  for (const bold of Array.from(table.querySelectorAll("th b, th strong")))
    unwrap(bold);
  for (const row of rows.slice(1))
    for (const cell of Array.from(row.children))
      if (cell.tagName === "TH") rename(cell, "td");
}

/**
 * Pasted HTML as the editor should read it. `levels` are the field's heading
 * levels: an h1 becomes the first, anything below the last becomes the last.
 */
export function cleanPastedHtml(html: string, levels: readonly HeadingLevel[]) {
  const doc = new DOMParser().parseFromString(html, "text/html");
  const body = doc.body;

  // Comments and Word's conditional comments.
  const walker = doc.createTreeWalker(body, NodeFilter.SHOW_COMMENT);
  const comments: Node[] = [];
  while (walker.nextNode()) comments.push(walker.currentNode);
  for (const comment of comments) comment.parentNode?.removeChild(comment);
  for (const element of Array.from(body.querySelectorAll(dropped)))
    element.remove();

  wordLists(body);

  // Google Docs wraps everything in <b style="font-weight:normal">.
  for (const element of Array.from(body.querySelectorAll("b, strong")))
    if (/^(normal|[1-4]00)$/.test(styles(element).get("font-weight") ?? ""))
      unwrap(element);

  // Meaningful styles as tags: Google's bold, italic and struck spans.
  for (const element of Array.from(body.querySelectorAll("span, font, a"))) {
    const style = styles(element);
    const weight = style.get("font-weight") ?? "";
    if (/^(bold|bolder|[6-9]00)$/.test(weight)) wrapChildren(element, "strong");
    if (style.get("font-style") === "italic") wrapChildren(element, "em");
    if (/line-through/.test(style.get("text-decoration") ?? ""))
      wrapChildren(element, "s");
    if (
      monospace.test(style.get("font-family") ?? "") &&
      !element.closest("pre")
    )
      wrapChildren(element, "code");
  }

  // Notion's and GitHub's to-dos as task items.
  for (const list of Array.from(
    body.querySelectorAll("ul.to-do-list, ul.contains-task-list"),
  )) {
    list.setAttribute("data-type", "taskList");
    for (const item of Array.from(list.children)) {
      if (item.tagName !== "LI") continue;
      const box = item.querySelector("input[type=checkbox], .checkbox");
      const checked =
        (box as HTMLInputElement | null)?.checked ||
        box?.classList.contains("checkbox-on") ||
        box?.hasAttribute("checked");
      box?.remove();
      item.setAttribute("data-type", "taskItem");
      item.setAttribute("data-checked", checked ? "true" : "false");
    }
  }
  for (const box of Array.from(body.querySelectorAll("input"))) box.remove();

  // Google Docs nests a list beside its parent item, not inside it.
  for (const list of Array.from(
    body.querySelectorAll("ul > ul, ul > ol, ol > ul, ol > ol"),
  )) {
    const previous = list.previousElementSibling;
    if (previous?.tagName === "LI") previous.append(list);
  }

  // Headings to the field's levels.
  const top = levels[0] ?? 2;
  const bottom = levels.at(-1) ?? 3;
  for (const heading of Array.from(
    body.querySelectorAll("h1, h2, h3, h4, h5, h6"),
  )) {
    const level = Number(heading.tagName[1]);
    const target = Math.min(Math.max(level, top), bottom);
    if (target !== level) rename(heading, `h${target}`);
  }

  // Links: Google's redirects undone, http upgraded; the editor refuses the rest.
  for (const link of Array.from(body.querySelectorAll("a[href]"))) {
    let href = realHref(link.getAttribute("href") ?? "");
    if (/^http:\/\//i.test(href)) href = `https://${href.slice(7)}`;
    link.setAttribute("href", href);
  }

  for (const table of Array.from(body.querySelectorAll("table")))
    tidyTable(table as HTMLTableElement);

  // Every attribute but the ones the editor reads.
  const kept = new Set([
    "href",
    "src",
    "alt",
    "title",
    "data-type",
    "data-checked",
    "start",
    "align",
  ]);
  for (const element of Array.from(body.querySelectorAll("*"))) {
    for (const attribute of Array.from(element.attributes))
      if (!kept.has(attribute.name)) element.removeAttribute(attribute.name);
    if (element.tagName === "IMG") {
      const src = element.getAttribute("src") ?? "";
      if (!/^https:\/\//i.test(src) && !/^\/(?![/\\])/.test(src))
        element.remove();
    }
  }
  for (const cell of Array.from(body.querySelectorAll("td, th"))) {
    const align = cell.getAttribute("align");
    if (align && !/^(left|center|right)$/.test(align))
      cell.removeAttribute("align");
  }

  // Empty paragraphs and stray line breaks between blocks.
  for (const paragraph of Array.from(
    body.querySelectorAll("p, div, h2, h3, h4, li > p"),
  ))
    if (isBlank(paragraph) && !paragraph.closest("td, th")) paragraph.remove();
  for (const element of Array.from(body.children))
    if (element.tagName === "BR") element.remove();

  return body.innerHTML;
}

/**
 * Whether plain text reads as Markdown: a heading, a list, a quote, a fence,
 * a table, a link or bold text. A sentence with an asterisk doesn't count.
 */
export function looksLikeMarkdown(text: string) {
  return (
    /^ {0,3}(#{1,6} \S|[-*+] \S|\d{1,9}[.)] \S|> |```|~~~|\|.*\|\s*$)/m.test(
      text,
    ) ||
    /\[[^\]\n]+\]\([^)\s]+\)/.test(text) ||
    /(\*\*|__)\S[^\n]*?\S\1/.test(text)
  );
}

/** The HTML a code editor (VS Code, a terminal) puts beside plain text: colour, no structure. */
export function isStyledPlainText(html: string) {
  return !/<(h[1-6]|p|ul|ol|li|table|blockquote|strong|b|em|i|a|img)\b/i.test(
    html.replace(/<(meta|style)[^>]*>/gi, ""),
  );
}

/**
 * Pasted Markdown as a slice to put in at the cursor, `at`. Text at either end joins
 * the paragraph it lands in, and a list joins the list the cursor is in;
 * anything else there (a divider, heading, quote, table or code) stays whole.
 */
export function pastedSlice(doc: ProseNode, at: ResolvedPos): Slice {
  let inList = false;
  for (let depth = at.depth; depth > 0; depth--)
    if (/^(listItem|taskItem)$/.test(at.node(depth).type.name)) inList = true;
  const open = (side: "firstChild" | "lastChild") => {
    let node = doc[side];
    if (node?.type.name === "paragraph") return 1;
    if (!inList || !node?.type.name.endsWith("List")) return 0;
    // Down through the list and its item to the text.
    let depth = 0;
    while (node && !node.isTextblock) {
      depth++;
      node = node[side];
    }
    return node ? depth + 1 : 0;
  };
  return new Slice(doc.content, open("firstChild"), open("lastChild"));
}
