/*
 * What an email's cards show (PRD 145, part B): each `::card` line in a
 * post's or an automation email's words is looked up before the email is
 * drawn, a post by its slug among the published posts on the web and a
 * product by its slug among the shop's. One that isn't there (unpublished,
 * archived, deleted) is left out of the email, and the pre-send check says
 * so. A lookup that fails returns undefined, so the email is drawn without
 * cards and the next draw asks again; nothing is reported missing. Set once
 * at startup, as the email design is.
 */
import {
  type EmailCard,
  type EmailCardData,
  type EmailTree,
  emailCardKey,
  emailCardsIn,
  emailTreeCards,
  formatPrice,
  type PostCard,
  postPath,
  productPath,
} from "@repo/contracts";

export type EmailCardSources = {
  /** Published posts on the web by slug. */
  posts: (
    slugs: readonly string[],
  ) => Promise<Pick<PostCard, "slug" | "title" | "subtitle" | "cover">[]>;
  /** A listed product by slug with the shop's currency; null when there's none, and throws when it can't tell. */
  product: (slug: string) => Promise<{
    title: string;
    slug: string;
    image: { src: string; alt: string } | null;
    price: number | null;
    currency: string;
  } | null>;
};

let sources: EmailCardSources | null = null;
let warn: (message: string) => void = () => {};

/*
 * Lookups kept for 30 seconds by the cards asked for, so an automation step
 * sending to many people, or a send's two copies, ask once.
 */
const keep = 30_000;
const kept = new Map<
  string,
  { at: number; cards: Record<string, EmailCardData> }
>();

export function setEmailCards(
  next: EmailCardSources | null,
  log: (message: string) => void = () => {},
) {
  sources = next;
  warn = log;
  kept.clear();
}

/**
 * The cards some Markdown names, and a design's (PRD 146), looked up; none
 * when nothing is set, and undefined when the lookup failed.
 */
export async function emailCardsFor(
  markdown: readonly string[],
  design?: EmailTree | null,
): Promise<Record<string, EmailCardData> | undefined> {
  return emailCardsLookup([
    ...markdown.flatMap(emailCardsIn),
    ...emailTreeCards(design),
  ]);
}

/** These cards looked up, as `emailCardsFor` does (the email editor's canvas). */
export async function emailCardsLookup(
  cards: readonly Pick<EmailCard, "kind" | "ref">[],
): Promise<Record<string, EmailCardData> | undefined> {
  if (!sources || !cards.length) return {};
  const key = [...new Set(cards.map(emailCardKey))].sort().join("\n");
  const hit = kept.get(key);
  if (hit && Date.now() - hit.at < keep) return hit.cards;
  const found: Record<string, EmailCardData> = {};
  const unique = (kind: "post" | "product") => [
    ...new Set(
      cards.filter((card) => card.kind === kind).map((card) => card.ref),
    ),
  ];
  try {
    const [posts, products] = await Promise.all([
      unique("post").length ? sources.posts(unique("post")) : [],
      Promise.all(unique("product").map((slug) => sources?.product(slug))),
    ]);
    for (const post of posts)
      found[emailCardKey({ kind: "post", ref: post.slug })] = {
        title: post.title,
        detail: post.subtitle,
        image: post.cover ? { src: post.cover.src, alt: post.cover.alt } : null,
        path: postPath(post.slug),
        action: "Read the post",
      };
    for (const product of products) {
      if (!product) continue;
      found[emailCardKey({ kind: "product", ref: product.slug })] = {
        title: product.title,
        detail:
          product.price === null
            ? ""
            : formatPrice(product.price, product.currency),
        image: product.image,
        path: productPath(product.slug),
        action: "View the product",
      };
    }
  } catch {
    warn("Couldn't look up an email's cards, so they were left out");
    return undefined;
  }
  if (kept.size >= 100) kept.clear();
  kept.set(key, { at: Date.now(), cards: found });
  return found;
}
