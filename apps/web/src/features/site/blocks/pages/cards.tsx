/*
 * The guide and post cards, measured from the reference's "Case Studies" and
 * "Blog" pages, and the three sections built from them.
 *
 * A guide card (the reference's case card) is one grey link on 8px corners:
 * the image on top, then the name in heading 4 and a line. As it scrolls into
 * view a grey panel drops off the image while the image settles from 1.2 and
 * the text rises 20px (1s outQuad, the image and text 0.2s later); in hover
 * the image grows to 1.1 (500ms). CaseGrid sets them two to a row, one below
 * 992.
 *
 * A post card is a link with the image (8px corners), the date and tags in
 * grey and the title in heading 5, which turns orange in hover. PostGrid sets
 * them three to a row (two below 992, one below 768) under a row of filter
 * buttons, one per post's first tag; the images settle at 1.1 as they come
 * into view, as the reference's blog page does. RelatedCards is "See more
 * articles": a pale band between two grey rules with the heading and its
 * Explore stamp over the cards (posts zoom on hover there; below 992 only
 * two show, as the reference's).
 */
import { type CSSProperties, useState } from "react";
import {
  EImage,
  EText,
  Reveal,
  SiteLink,
  useEditing,
  useInViewRef,
} from "../../kit/editable";
import type { Field } from "../../kit/fields";
import { defineBlock } from "../../kit/ui";
import { StampTitle } from "../home/shared";
import { cx, imageField, Section, WRAP } from "./shared";

type Link = { label?: string; href?: string };
type Image = { src?: string; alt?: string };
export type CaseCardValue = {
  /** Shown by the earlier design; kept so saved cards still open. */
  tag?: string;
  image?: Image;
  title?: string;
  text?: string;
  /** The page the card opens. */
  link?: Link;
};
export type PostCardValue = {
  image?: Image;
  date?: string;
  /** Comma separated; the first is the post's filter. */
  tags?: string;
  title?: string;
  /** The summary, for search and the related cards' editors. */
  text?: string;
  href?: string;
};

/** A guide card: the whole card links to the guide. */
export function CaseCard({ base, href }: { base: string; href: string }) {
  const enabled = useEditing();
  const ref = useInViewRef<HTMLDivElement>(!enabled);
  return (
    <div ref={ref} className="pages-case-item">
      <SiteLink href={href} className="pages-case-card">
        <span className="pages-case-media">
          <EImage
            path={`${base}.image`}
            reveal="zoom"
            className="pages-case-img"
          />
          <span aria-hidden="true" className="pages-case-overlay" />
        </span>
        <span className="pages-case-text">
          <EText
            path={`${base}.title`}
            as="h3"
            className="pages-case-name t-h4"
          />
          <EText
            path={`${base}.text`}
            as="p"
            multiline
            className="pages-case-except t-body"
          />
        </span>
      </SiteLink>
    </div>
  );
}

/** A post card: image, date and tags, title. */
export function PostCard({ base, href }: { base: string; href: string }) {
  return (
    <SiteLink href={href} className="pages-post-card">
      <span className="pages-post-media">
        <EImage path={`${base}.image`} className="pages-post-img" />
      </span>
      <span className="pages-post-details">
        <span className="pages-post-info t-body">
          <EText path={`${base}.date`} />
          <span aria-hidden="true">-</span>
          <EText path={`${base}.tags`} />
        </span>
        <EText path={`${base}.title`} as="h3" className="t-h5" />
      </span>
    </SiteLink>
  );
}

const caseCardsField = (label = "Guides"): Field => ({
  type: "list",
  key: "cards",
  label,
  title: "title",
  fields: [
    imageField(),
    { type: "text", key: "title", label: "Title" },
    { type: "text", key: "text", label: "Text", multiline: true },
    { type: "link", key: "link", label: "Opens (the card is the link)" },
  ],
  make: () => ({
    image: { src: "/site/case-a.webp", alt: "" },
    title: "A new guide",
    text: "What it walks through.",
    link: { label: "Read guide", href: "/guides" },
  }),
  max: 12,
});
const postCardsField = (label = "Posts"): Field => ({
  type: "list",
  key: "posts",
  label,
  title: "title",
  fields: [
    imageField(),
    { type: "text", key: "date", label: "Date" },
    { type: "text", key: "tags", label: "Tags (the first is its filter)" },
    { type: "text", key: "title", label: "Title" },
    { type: "text", key: "text", label: "Summary", multiline: true },
    { type: "href", key: "href", label: "Link to" },
  ],
  make: () => ({
    image: { src: "/site/post-a.webp", alt: "" },
    date: "Nov 28, 2026",
    tags: "News",
    title: "A new post",
    text: "What it is about.",
    href: "/blog",
  }),
  max: 12,
});

/* ------------------------------------------------------------------ */

export type CaseGridProps = { cards?: CaseCardValue[] };

function CaseGridView({ cards = [] }: CaseGridProps) {
  return (
    <Section className="pages-cards">
      <div className={cx(WRAP, "pages-case-list")}>
        {cards.map((card, i) => (
          <CaseCard
            // biome-ignore lint/suspicious/noArrayIndexKey: cards have no ids
            key={i}
            base={`cards.${i}`}
            href={card.link?.href ?? ""}
          />
        ))}
      </div>
    </Section>
  );
}

export const CaseGrid = defineBlock(CaseGridView, {
  label: "Guide cards",
  fields: [caseCardsField()],
});

/* ------------------------------------------------------------------ */

export type PostGridProps = {
  posts?: PostCardValue[];
  /** The filter buttons over the posts (on by default). */
  filters?: boolean;
  /** The button that shows every post. */
  allLabel?: string;
};

/** A post's filter: its first tag. */
const categoryOf = (post: PostCardValue) =>
  (post.tags ?? "").split(",")[0]?.trim() ?? "";

function PostGridView({ posts = [], filters = true, allLabel }: PostGridProps) {
  const enabled = useEditing();
  const [active, setActive] = useState("");
  const categories = [...new Set(posts.map(categoryOf).filter(Boolean))];
  const showFilters = filters && (enabled || categories.length > 1);
  const current = categories.includes(active) ? active : "";
  return (
    <Section className="pages-cards pages-post-section">
      <div className={WRAP}>
        {showFilters && (
          <Reveal className="pages-tabs">
            <ul aria-label="Filter posts" className="pages-tabs-list">
              <li>
                <button
                  type="button"
                  className="pages-tab"
                  aria-pressed={current === ""}
                  onClick={() => setActive("")}
                >
                  {enabled ? (
                    <EText path="allLabel" placeholder="All posts" />
                  ) : (
                    allLabel || "All posts"
                  )}
                </button>
              </li>
              {categories.map((category) => (
                <li key={category}>
                  <button
                    type="button"
                    className="pages-tab"
                    aria-pressed={current === category}
                    onClick={() => setActive(category)}
                  >
                    {category}
                  </button>
                </li>
              ))}
            </ul>
          </Reveal>
        )}
        <div className="pages-post-list" data-zoom="view">
          {posts.map((post, i) =>
            current && categoryOf(post) !== current ? null : (
              <Reveal
                // biome-ignore lint/suspicious/noArrayIndexKey: posts have no ids
                key={i}
                className="pages-post-item"
              >
                <PostCard base={`posts.${i}`} href={post.href ?? ""} />
              </Reveal>
            ),
          )}
        </div>
      </div>
    </Section>
  );
}

export const PostGrid = defineBlock(PostGridView, {
  label: "Post cards",
  fields: [
    { type: "toggle", key: "filters", label: "Filter buttons (by first tag)" },
    { type: "text", key: "allLabel", label: "All posts button" },
    postCardsField(),
  ],
});

/* ------------------------------------------------------------------ */

export type RelatedCardsProps = {
  variant?: "guides" | "posts";
  /** A line break starts the second line; the stamp sits after it. */
  title?: string;
  /** The Explore stamp on the heading's last line. */
  explore?: Link;
  cards?: CaseCardValue[];
  posts?: PostCardValue[];
};

function RelatedCardsView({
  variant = "guides",
  cards = [],
  posts = [],
}: RelatedCardsProps) {
  const enabled = useEditing();
  const guides = variant === "guides";
  return (
    <Section className="pages-related">
      <div className={WRAP}>
        <StampTitle wipe="#fafafa" />
        {guides ? (
          <div
            className="pages-case-list"
            style={
              {
                "--pages-case-cols": Math.min(Math.max(cards.length, 1), 3),
              } as CSSProperties
            }
          >
            {cards.map((card, i) => (
              <CaseCard
                // biome-ignore lint/suspicious/noArrayIndexKey: cards have no ids
                key={i}
                base={`cards.${i}`}
                href={card.link?.href ?? ""}
              />
            ))}
          </div>
        ) : (
          <div
            className="pages-post-list pages-related-posts"
            data-all={enabled || undefined}
            style={
              {
                "--pages-post-count": Math.min(Math.max(posts.length, 1), 3),
              } as CSSProperties
            }
          >
            {posts.map((post, i) => (
              <Reveal
                // biome-ignore lint/suspicious/noArrayIndexKey: posts have no ids
                key={i}
                className="pages-post-item"
              >
                <PostCard base={`posts.${i}`} href={post.href ?? ""} />
              </Reveal>
            ))}
          </div>
        )}
      </div>
    </Section>
  );
}

export const RelatedCards = defineBlock(RelatedCardsView, {
  label: "Related cards",
  fields: [
    {
      type: "choice",
      key: "variant",
      label: "Cards",
      options: [
        ["guides", "Guides"],
        ["posts", "Posts"],
      ],
    },
    { type: "text", key: "title", label: "Heading", multiline: true },
    { type: "link", key: "explore", label: "Explore stamp" },
    caseCardsField("Guides (when showing guides)"),
    postCardsField("Posts (when showing posts)"),
  ],
});
