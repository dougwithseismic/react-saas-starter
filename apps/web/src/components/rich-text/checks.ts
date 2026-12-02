/*
 * Writing checks (PRD 97 part B): what a reader or a search engine would
 * trip on, read from the document after each pause. Each points at its
 * place in the text, so the footer can jump there. Links to pages that
 * aren't published are checked by the screen (`providers.checkLink`), so
 * this only lists the site addresses the text links to.
 */
import type { HeadingLevel } from "@repo/contracts";
import type { Node as ProseNode } from "@tiptap/pm/model";

/** Words in a paragraph past which it reads as a wall of text. */
export const longParagraphWords = 150;
/** Reading speed for "N min read", as the site counts it (readingMinutes). */
export const wordsPerMinute = 230;

export type WritingCheck = {
  /** Unique within one report, for keys. */
  key: string;
  kind: "heading" | "alt" | "link" | "paragraph";
  message: string;
  /** Where in the document it is. */
  pos: number;
};

export type WritingReport = {
  words: number;
  minutes: number;
  checks: WritingCheck[];
  /** Addresses on this site the text links to, each with its first place. */
  siteLinks: { href: string; pos: number }[];
};

const countWords = (text: string) =>
  text.split(/\s+/).filter((word) => /[\p{L}\p{N}]/u.test(word)).length;

const clip = (text: string, max = 32) => {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
};

export function writingReport(
  doc: ProseNode,
  levels: readonly HeadingLevel[],
): WritingReport {
  const checks: WritingCheck[] = [];
  const siteLinks = new Map<string, number>();
  // The level a heading may follow without skipping one: the field's top
  // level comes first.
  let previous = (levels[0] ?? 2) - 1;
  let words = 0;
  doc.descendants((node, pos) => {
    switch (node.type.name) {
      case "heading": {
        const level = Number(node.attrs.level);
        if (level > previous + 1)
          checks.push({
            key: `heading-${pos}`,
            kind: "heading",
            message: `“${clip(node.textContent) || "A heading"}” skips a level: a ${"#".repeat(level)} after a ${"#".repeat(Math.max(1, previous))}`,
            pos,
          });
        previous = level;
        words += countWords(node.textContent);
        return false;
      }
      case "paragraph": {
        const count = countWords(node.textContent);
        words += count;
        if (count > longParagraphWords)
          checks.push({
            key: `paragraph-${pos}`,
            kind: "paragraph",
            message: `A paragraph runs to ${count} words: “${clip(node.textContent, 24)}”`,
            pos,
          });
        // Its links and images.
        return true;
      }
      case "codeBlock":
        words += countWords(node.textContent);
        return false;
      case "image":
        if (!String(node.attrs.alt ?? "").trim() && !node.attrs.upload)
          checks.push({
            key: `alt-${pos}`,
            kind: "alt",
            message: "An image has no alt text",
            pos,
          });
        return false;
      case "text": {
        const link = node.marks.find((mark) => mark.type.name === "link");
        const href = String(link?.attrs.href ?? "");
        if (href.startsWith("/") && !href.startsWith("//"))
          if (!siteLinks.has(href)) siteLinks.set(href, pos);
        return false;
      }
      default:
        return true;
    }
  });
  return {
    words,
    minutes: Math.max(1, Math.round(words / wordsPerMinute)),
    checks,
    siteLinks: [...siteLinks].map(([href, pos]) => ({ href, pos })),
  };
}
