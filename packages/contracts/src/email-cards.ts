// What an email's cards show and where they go (PRD 145, part B), and a
// post's Markdown with its email blocks as plain Markdown, for the site.
import {
  type EmailCard,
  type EmailPart,
  emailPartsOf,
} from "./email-blocks.js";
import { escapeInlineMarkdown } from "./inline-markdown.js";
import { postPath } from "./newsletter-site.js";
import { productPath } from "./store.js";

/** Where a card links on the site. */
const emailCardPath = (card: Pick<EmailCard, "kind" | "ref">) =>
  card.kind === "post" ? postPath(card.ref) : productPath(card.ref);

/** A card's key in a post's looked-up cards. */
export const emailCardKey = (card: Pick<EmailCard, "kind" | "ref">) =>
  `${card.kind}:${card.ref}`;

/**
 * What a card shows, looked up when the email is drawn: the post's or the
 * product's picture, name and a line about it.
 */
export type EmailCardData = {
  title: string;
  /** A post's subtitle, or a product's price. */
  detail: string;
  image: { src: string; alt: string } | null;
  /** On the site. */
  path: string;
  /** The link's words: "Read the post", "View the product". */
  action: string;
};

/**
 * The Markdown with every block as plain Markdown: a button and a card as a
 * link on a line of their own, columns one after the other. For the site's
 * page, search, translations and anything else that reads Markdown.
 */
export function plainEmailMarkdown(markdown: string): string {
  // Most posts have no blocks: no line starting "::" means nothing to do.
  if (!/^::/m.test(markdown)) return markdown;
  const { parts } = emailPartsOf(markdown);
  if (!parts.some((part) => part.type !== "markdown")) return markdown;
  const plain = (each: readonly EmailPart[]): string[] =>
    each.flatMap((part) => {
      switch (part.type) {
        case "markdown":
          return [part.markdown.trim()];
        case "button":
          return [`[${escapeInlineMarkdown(part.label)}](${part.href})`];
        case "card":
          return [
            `[${escapeInlineMarkdown(part.label || part.ref)}](${emailCardPath(part)})`,
          ];
        case "columns":
          return part.columns.flatMap((side) => plain(side));
      }
      return [];
    });
  return plain(parts).filter(Boolean).join("\n\n");
}
