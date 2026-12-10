// The newsletter's two system pages (PRD 100, part A): how every post
// looks, and the archive, designed once in the editor; the post's made of
// layers bound to its fields and the Post blocks (PRD 156, part B).
// Neither has an address of its own: the post page shows at
// /newsletter/<slug>, the archive at /newsletter.
import { newsletterPageSlugs } from "../../newsletter-site.js";
import type { BlockSpec, TemplatePage } from "../build.js";
import {
  block,
  image,
  section,
  stack,
  sx,
  text,
  wrap,
} from "../presets/kit.js";
import { builtWith } from "../showcases.js";

/**
 * The template's Post page: the topics, title, subtitle and byline over
 * the cover, then the post itself (the free part, then the paid part or
 * the paywall) and its comments, in one reading column; then the signup.
 * A layer whose field is empty (no subtitle, no cover) is left out.
 */
function newsletterPostSections(): BlockSpec[] {
  return [
    section(
      {
        name: "Post",
        tag: "article",
        style: sx(
          {
            ...wrap,
            background: "#ffffff",
            alignItems: "center",
            paddingTop: 64,
            paddingBottom: 0,
          },
          undefined,
          { paddingTop: 40 },
        ),
      },
      [
        stack(
          {
            name: "Column",
            style: sx(
              { gap: 32, width: "100%", maxWidth: 760, minWidth: 0 },
              undefined,
              { gap: 24 },
            ),
          },
          [
            stack({ name: "Head", tag: "header", style: sx({ gap: 20 }) }, [
              block("PostTopics", "Topics"),
              text("{post.title}", {
                name: "Title",
                tag: "h1",
                preset: "h2",
                style: sx({ color: "var(--ink-2)" }),
              }),
              text("{post.subtitle}", {
                name: "Subtitle",
                tag: "p",
                preset: "lg",
                style: sx({ color: "var(--dark-text)" }),
              }),
              block("PostAuthors", "Byline", { look: "byline" }),
            ]),
            image(
              { src: "{post.cover}", alt: "{post.coverAlt}" },
              {
                name: "Cover",
                eager: true,
                style: sx({
                  aspectRatio: "16 / 9",
                  borderRadius: "var(--radius)",
                  alignSelf: "stretch",
                  background: "var(--card)",
                }),
              },
            ),
            block("PostBody", "Post body", { comments: true }),
          ],
        ),
      ],
    ),
    {
      block: "NewsletterSignup",
      name: "Signup",
      props: {
        heading: "Get the next issue by email",
        text: "One email when a new issue is out. Unsubscribe in one click, any time.",
        archiveLink: false,
        source: "newsletter-post",
      },
    },
  ];
}

export const newsletterPostPage: TemplatePage = {
  slug: newsletterPageSlugs.post,
  title: "Newsletter post",
  description:
    "How every newsletter post looks: its topics, title, byline and cover, the post itself, the paywall break and the signup under it, each a layer filled in from the post.",
  // Bound layers and the Post blocks (PRD 156, part B), in place of the
  // one Newsletter post block, which stays for pages that use it.
  sections: newsletterPostSections(),
};

export const newsletterArchivePage: TemplatePage = {
  slug: newsletterPageSlugs.archive,
  title: "Newsletter",
  description:
    "Every issue of the newsletter, newest first, with topic filters, search, the signup and the newsletters it recommends.",
  sections: [
    {
      block: "NewsletterArchive",
      name: "Archive",
      props: {
        heading: "The newsletter",
        intro:
          "Notes on building and running a subscription business, from the people who run this one. Every issue, newest first.",
        search: true,
        topics: true,
        signup: true,
        signupHeading: "Get every issue by email",
      },
    },
    // Hidden from visitors until the creator recommends one (part C2).
    {
      block: "NewsletterRecommendations",
      name: "Recommendations",
      props: {
        heading: "Newsletters we read",
        text: "Other newsletters we open every week, and think you'd like too.",
      },
    },
    // The site shows itself off (PRD 106, part B).
    builtWith("newsletter"),
  ],
};
