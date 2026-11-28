// The changelog page. Its entries come from CHANGELOG.md through the
// ChangelogFeed block, so the page lists exactly what shipped.
import type { TemplatePage } from "../build.js";
import { homeProps } from "../home.js";

export const changelogPage: TemplatePage = {
  slug: "changelog",
  title: "Changelog",
  description:
    "Everything new, improved and fixed in React SaaS Starter, newest first.",
  nav: "light",
  sections: [
    {
      block: "PageHero",
      props: {
        variant: "plain",
        title: "Changelog",
      },
    },
    {
      block: "ChangelogFeed",
      props: {
        tryLabel: "Try it:",
        empty: "Nothing has shipped yet. Check back soon.",
        error: "The changelog couldn't load. Refresh the page to try again.",
      },
    },
    { block: "LetsTalk", props: homeProps("LetsTalk") },
  ],
};
