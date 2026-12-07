// The changelog page. Its entries come from CHANGELOG.md through the
// ChangelogFeed block, so the page lists exactly what shipped. It opens and
// closes in the Operator Stack look (PRD 133, part B), and on a phone the
// feed comes in pages.
import type { TemplatePage } from "../build.js";
import { canyonSlides, closingBand } from "../features.js";
import { sitemap, starterCode } from "../sitemap.js";

export const changelogPage: TemplatePage = {
  slug: "changelog",
  title: "Changelog",
  description:
    "Everything new, improved and fixed in the Operator Stack, newest first.",
  nav: "transparent",
  sections: [
    {
      block: "PhotoHero",
      props: {
        size: "page",
        title: "What we\nshipped",
        text: "Every change to Operator Stack, newest first, with a link to try each one.",
        primary: { label: "Get the code", href: starterCode },
        secondary: { label: "Open the demo", href: sitemap.demo },
        slides: canyonSlides(3),
      },
    },
    {
      block: "ChangelogFeed",
      props: {
        tryLabel: "Try it:",
        empty: "Nothing has shipped yet. Check back soon.",
        error: "The changelog couldn't load. Refresh the page to try again.",
        newer: "Newer",
        older: "Older",
      },
    },
    closingBand(),
  ],
};
