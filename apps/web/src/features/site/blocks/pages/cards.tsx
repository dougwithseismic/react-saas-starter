/*
 * The guide and post cards, measured from the reference's "Case Studies" and
 * "Blog" pages, and the three sections built from them: CaseGrid (the guides
 * page), PostGrid (the blog page) and RelatedCards ("You might also like"
 * under a guide or a post). A guide card's tag slides down into view and its
 * image grows in hover; a post card's image grows in hover.
 */
import {
  EImage,
  ELink,
  EText,
  Line,
  Reveal,
  SiteLink,
} from "../../kit/editable";
import type { Field } from "../../kit/fields";
import { defineBlock } from "../../kit/ui";
import { Chip, cx, imageField, PAD_B, PAD_Y, Section, WRAP } from "./shared";

type Link = { label?: string; href?: string };
type Image = { src?: string; alt?: string };
export type CaseCardValue = {
  tag?: string;
  image?: Image;
  title?: string;
  text?: string;
  link?: Link;
};
export type PostCardValue = {
  image?: Image;
  date?: string;
  tags?: string;
  title?: string;
  text?: string;
  href?: string;
};

const CASE_GRID =
  "grid grid-cols-3 gap-8 @max-[1280px]/page:grid-cols-2 @max-[1280px]/page:gap-7 @max-[810px]/page:grid-cols-1 @max-[810px]/page:gap-5";
const POST_GRID =
  "grid grid-cols-3 gap-x-8 gap-y-12 @max-[1280px]/page:grid-cols-2 @max-[1280px]/page:gap-x-7 @max-[1280px]/page:gap-y-11 @max-[810px]/page:grid-cols-1 @max-[810px]/page:gap-y-9";

/** A guide card: image over a paper panel with a title, a line and a button. */
export function CaseCard({ base, index }: { base: string; index: number }) {
  return (
    <Reveal delay={(index % 3) * 0.1} className="h-full">
      <article className="pages-case-card relative flex h-full flex-col overflow-hidden rounded-[2px]">
        <Chip path={`${base}.tag`} className="pages-case-tag" />
        <EImage
          path={`${base}.image`}
          reveal="zoom"
          className="pages-case-img aspect-[3/2] w-full"
        />
        <div
          className="flex flex-1 flex-col items-start p-8 @max-[1280px]/page:p-6"
          style={{ background: "var(--paper)" }}
        >
          <EText
            path={`${base}.title`}
            as="h3"
            className="t-h4"
            style={{ color: "var(--ink-2)" }}
          />
          <EText
            path={`${base}.text`}
            as="p"
            multiline
            className="t-body mt-5 @max-[1280px]/page:mt-4"
            style={{ color: "var(--muted)" }}
          />
          <div className="mt-auto pt-5 @max-[1280px]/page:pt-4">
            <ELink
              path={`${base}.link`}
              variant="outline-dark"
              arrow={false}
              className="pages-case-btn"
            />
          </div>
        </div>
      </article>
    </Reveal>
  );
}

/** A post card: image with its date and tags, then a title and a line. */
export function PostCard({
  base,
  index,
  href,
}: {
  base: string;
  index: number;
  href: string;
}) {
  return (
    <Reveal delay={(index % 3) * 0.1}>
      <SiteLink href={href} className="pages-post-card flex flex-col">
        <div className="relative">
          <EImage
            path={`${base}.image`}
            reveal="zoom"
            className="pages-post-img h-[256px] w-full"
          />
          <div className="absolute bottom-2 left-2 flex gap-1.5">
            <Chip path={`${base}.date`} tone="date" />
            <Chip path={`${base}.tags`} />
          </div>
        </div>
        <EText
          path={`${base}.title`}
          as="h3"
          className="t-h4 mt-5 max-w-[95%]"
          style={{ color: "var(--ink-2)" }}
        />
        <EText
          path={`${base}.text`}
          as="p"
          multiline
          className="t-body mt-3 max-w-[90%]"
          style={{ color: "var(--muted)" }}
        />
      </SiteLink>
    </Reveal>
  );
}

const caseCardFields: Field[] = [
  { type: "text", key: "tag", label: "Tag" },
  imageField(),
  { type: "text", key: "title", label: "Title" },
  { type: "text", key: "text", label: "Text", multiline: true },
  { type: "link", key: "link", label: "Button" },
];
const caseCardsField = (label = "Guides"): Field => ({
  type: "list",
  key: "cards",
  label,
  title: "title",
  fields: caseCardFields,
  make: () => ({
    tag: "Guide",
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
    { type: "text", key: "tags", label: "Tags" },
    { type: "text", key: "title", label: "Title" },
    { type: "text", key: "text", label: "Text", multiline: true },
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
    <Section className={cx("bg-white", PAD_Y)}>
      <div className={cx(WRAP, CASE_GRID)}>
        {cards.map((_, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: cards have no ids
          <CaseCard key={i} base={`cards.${i}`} index={i} />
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

export type PostGridProps = { posts?: PostCardValue[] };

function PostGridView({ posts = [] }: PostGridProps) {
  return (
    <Section className={cx("bg-white", PAD_B)}>
      <div className={cx(WRAP, POST_GRID)}>
        {posts.map((post, i) => (
          <PostCard
            // biome-ignore lint/suspicious/noArrayIndexKey: posts have no ids
            key={i}
            base={`posts.${i}`}
            index={i}
            href={post.href ?? ""}
          />
        ))}
      </div>
    </Section>
  );
}

export const PostGrid = defineBlock(PostGridView, {
  label: "Post cards",
  fields: [postCardsField()],
});

/* ------------------------------------------------------------------ */

export type RelatedCardsProps = {
  variant?: "guides" | "posts";
  title?: string;
  cards?: CaseCardValue[];
  posts?: PostCardValue[];
};

function RelatedCardsView({
  variant = "guides",
  cards = [],
  posts = [],
}: RelatedCardsProps) {
  const guides = variant === "guides";
  return (
    <Section className={cx("bg-white", PAD_B)}>
      <div className={WRAP}>
        <Line />
        <EText
          path="title"
          as="h2"
          className={cx(
            "t-h1 pt-24",
            guides
              ? "@max-[1280px]/page:pt-16 @max-[810px]/page:pt-12"
              : "@max-[1280px]/page:pt-14 @max-[810px]/page:pt-10",
          )}
          style={{ lineHeight: 1.1 }}
        />
        <div
          className={cx(
            "mt-10 @max-[1280px]/page:mt-8 @max-[810px]/page:mt-6",
            guides ? CASE_GRID : POST_GRID,
          )}
        >
          {guides
            ? cards.map((_, i) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: cards have no ids
                <CaseCard key={i} base={`cards.${i}`} index={i} />
              ))
            : posts.map((post, i) => (
                <PostCard
                  // biome-ignore lint/suspicious/noArrayIndexKey: posts have no ids
                  key={i}
                  base={`posts.${i}`}
                  index={i}
                  href={post.href ?? ""}
                />
              ))}
        </div>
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
    { type: "text", key: "title", label: "Heading" },
    caseCardsField("Guides (when showing guides)"),
    postCardsField("Posts (when showing posts)"),
  ],
});
