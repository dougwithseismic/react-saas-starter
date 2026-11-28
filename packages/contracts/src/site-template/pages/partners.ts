// The affiliate program's page. The rate, how long it lasts, the cookie and
// the payout minimum come from affiliates.ts through the AffiliateProgram
// block, so the page offers what the program pays.
import type { TemplatePage } from "../build.js";
import { homeProps } from "../home.js";
import { sitemap } from "../sitemap.js";
import { facts } from "./common.js";

export const partnersPage: TemplatePage = {
  slug: "partners",
  title: "Partner program",
  description: `Earn ${facts.commission} of what the customers you refer pay. Apply to the affiliate program.`,
  nav: "light",
  sections: [
    {
      block: "PageHero",
      props: { variant: "plain", title: "Partner Program" },
    },
    {
      block: "AffiliateProgram",
      props: {
        kicker: "Affiliate program",
        title:
          "Recommend us to the people you work with, and earn on every payment they make.",
        steps: [
          {
            title: "Apply",
            text: "Sign in and tell us where you'll share the link. An admin reads every application.",
          },
          {
            title: "Share your link",
            text: "Once approved, build a link to any page and tag each place you share it to see which works.",
          },
          {
            title: "Get paid",
            text: "Commission waits out the refund window, then it's paid at the start of each month.",
          },
        ],
        text: "Your dashboard shows visits, sign-ups, paying customers and earnings for every link you share.",
        primary: { label: "Apply to the program", href: sitemap.affiliates },
      },
    },
    { block: "FaqList", props: homeProps("FaqList") },
    { block: "LetsTalk", props: homeProps("LetsTalk") },
  ],
};
