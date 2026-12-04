// The newsletter's two system pages (PRD 100, part A): how every post
// looks, and the archive, designed once in the editor. Neither has an
// address of its own: the post page shows at /newsletter/<slug>, the
// archive at /newsletter.
import { newsletterPageSlugs } from "../../newsletter-site.js";
import type { TemplatePage } from "../build.js";
import { builtWith } from "../showcases.js";

export const newsletterPostPage: TemplatePage = {
  slug: newsletterPageSlugs.post,
  title: "Newsletter post",
  description:
    "How every newsletter post looks: its cover, byline, the post itself, the paywall break and the signup under it.",
  sections: [
    {
      block: "NewsletterPost",
      name: "Post",
      props: {
        showCover: true,
        showByline: true,
        showTopics: true,
        signup: true,
        signupHeading: "Get the next issue by email",
        signupText:
          "One email when a new issue is out. Unsubscribe in one click, any time.",
      },
    },
  ],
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
