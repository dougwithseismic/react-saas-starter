/*
 * What the editor shows in the newsletter's blocks before there's a post to
 * show: a made-up issue with a cover, two authors, topics, headings, a list,
 * a quote and a paywall break, and an archive of a few cards (one paid, one
 * without a cover), so every part of the design can be seen and styled.
 * Visitors never see it.
 */
import type {
  Archive,
  PostCard,
  PublicPost,
  PublicRecommendation,
  SiteNewsletter,
} from "@repo/contracts";

const authors: PostCard["authors"] = [
  { slug: "sample-author", name: "Robin Hale", role: "Founder", photoUrl: "" },
  {
    slug: "sample-editor",
    name: "Maya Osei",
    role: "Head of growth",
    photoUrl: "",
  },
];

/** The authors as a post's page has them: with their bios (PRD 156). */
const bios: Record<string, string> = {
  "sample-author":
    "Robin started the company after ten years of pricing software for other people. Writes about pricing, packaging and the numbers behind them.",
  "sample-editor":
    "Maya runs growth: onboarding, the newsletter and every test on the pricing page.",
};
const authorsWithBios = authors.map((author) => ({
  ...author,
  bio: bios[author.slug],
}));

const topics = {
  pricing: { slug: "pricing", name: "Pricing" },
  growth: { slug: "growth", name: "Growth" },
  product: { slug: "product", name: "Product" },
};

/** The part above the break: what everyone reads. */
const body = `A month ago we put an annual plan on the pricing page. We expected a handful of customers to pick it. A third of new sign-ups chose it in the first week, and it changed how we think about every price we show.

## What we tried

We ran three versions of the pricing page, each for two weeks:

1. **Monthly first**, with annual behind a toggle.
2. **Annual first**, with the monthly price beside it.
3. **Both side by side**, with the saving written in money, not as a percentage.

The third won by a distance. Nobody works out 17% in their head, but everyone reads "two months free".

> The cheapest test we ran was one sentence on the pricing page. It moved more than the redesign before it.

## Before the next change

Now, before any price changes, we fill in one sheet: who pays what today, what they'd pay after, and how many would have to leave before the change loses money.`;

/** The part below the break, for a reader who passes its lock. */
export const samplePaidBody = `## The sheet itself

Three columns do most of the work:

- **Today**: customers on each plan, and what each pays a month.
- **After**: the same customers at the new prices.
- **Break-even**: how many could cancel before the month's revenue drops.

If the break-even number looks easy to hit, the change waits. If losing that many customers would surprise us, it goes ahead, with an email to everyone it affects a month before.`;

export const samplePost: PublicPost = {
  id: "sample",
  slug: "sample",
  title: "What an annual plan taught us about pricing",
  subtitle:
    "Three pricing pages, one clear winner, and the sheet we now fill in before any price changes.",
  cover: {
    src: "/site/post-a.webp",
    alt: "Two people talking across a round table with a laptop open between them",
  },
  authors: authorsWithBios,
  topics: [topics.pricing, topics.growth],
  publishedAt: "2026-11-24T09:00:00.000Z",
  paid: true,
  readingMinutes: 4,
  body,
  paidBody: null,
  sealed: { rule: { paid: true }, paywall: "" },
  updatedAt: "2026-11-24T09:00:00.000Z",
  seoTitle: "",
  seoDescription: "",
  poll: null,
};

/**
 * The sample issue as the Post page shows it: on the editor's canvas with
 * no post picked (PRD 156, part B) and in Admin → Design's drawings.
 */
export const sampleSiteNewsletter: SiteNewsletter = {
  kind: "post",
  post: samplePost,
  preview: false,
};

const card = (
  slug: string,
  title: string,
  subtitle: string,
  extra: Partial<PostCard>,
): PostCard => ({
  slug,
  title,
  subtitle,
  cover: null,
  authors: [authors[0] as PostCard["authors"][number]],
  topics: [topics.product],
  publishedAt: "2026-11-01T09:00:00.000Z",
  paid: false,
  readingMinutes: 5,
  ...extra,
});

export const sampleArchive: Archive = {
  posts: [
    card(samplePost.slug, samplePost.title, samplePost.subtitle, {
      cover: samplePost.cover,
      authors,
      topics: samplePost.topics,
      publishedAt: samplePost.publishedAt,
      paid: true,
      readingMinutes: 4,
    }),
    card(
      "sample-onboarding",
      "The five emails new customers actually open",
      "We cut our welcome series from nine emails to five. Replies went up.",
      {
        cover: {
          src: "/site/post-b.webp",
          alt: "Three colleagues around a laptop in a glass-walled meeting room",
        },
        topics: [topics.growth],
        publishedAt: "2026-11-17T09:00:00.000Z",
        readingMinutes: 6,
      },
    ),
    card(
      "sample-roadmap",
      "How we decide what to build next",
      "One question we ask of every idea on the list, and the ideas it ruled out.",
      {
        cover: {
          src: "/site/post-c.webp",
          alt: "Two people in conversation by a tall window, a laptop on the table",
        },
        publishedAt: "2026-11-10T09:00:00.000Z",
      },
    ),
    card(
      "sample-support",
      "A month of answering every support email ourselves",
      "What the founders learned from the inbox, and the three fixes that came out of it.",
      { publishedAt: "2026-11-03T09:00:00.000Z", readingMinutes: 3 },
    ),
  ],
  topics: [
    { ...topics.growth, count: 2 },
    { ...topics.pricing, count: 1 },
    { ...topics.product, count: 2 },
  ],
  matching: 4,
};

/**
 * Made-up newsletters for the recommendations block (part C2), on reserved
 * example domains: never a real newsletter's name.
 */
export const sampleRecommendations: PublicRecommendation[] = [
  {
    id: "sample-1",
    name: "Margin Notes Weekly",
    description:
      "One pricing teardown every Friday, with the numbers behind it.",
    image: "",
    host: "margin.example.com",
    href: "#",
  },
  {
    id: "sample-2",
    name: "The Small Batch Letter",
    description: "How tiny teams ship, support and sell. Short and practical.",
    image: "",
    host: "smallbatch.example.org",
    href: "#",
  },
  {
    id: "sample-3",
    name: "Support Desk Diaries",
    description: "Real tickets, real fixes, and what they taught the product.",
    image: "",
    host: "desk.example.net",
    href: "#",
  },
];
