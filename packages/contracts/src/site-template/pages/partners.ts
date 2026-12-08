// The affiliate program's page. The rate, how long it lasts, the cookie and
// the payout minimum come from affiliates.ts through the AffiliateProgram
// block, so the page offers what the program pays. WithSeismic Starter is free
// (PRD 133), so the page says it's the programme your own product gets,
// running here as a sample, like the demo's plans.
import type { TemplatePage } from "../build.js";
import { homeProps } from "../home.js";
import { sitemap } from "../sitemap.js";
import { facts } from "./common.js";

export const partnersPage: TemplatePage = {
  slug: "partners",
  title: "Partner programme",
  description: `The affiliate programme your own product gets from WithSeismic Starter, running here as a sample: partners earn ${facts.commission} of what the customers they refer pay.`,
  nav: "transparent",
  sections: [
    {
      block: "PageHero",
      props: {
        title: "Partner\nprogramme",
        text: `The affiliate programme your own product gets, running here as a sample: partners apply, share their links and earn ${facts.commission} of what the customers they refer pay.`,
      },
    },
    {
      block: "AffiliateProgram",
      props: {
        title: "Earn on every payment",
        intro:
          "The terms below are the ones the programme pays on, read live from its settings.",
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
        text: "Track every link you share from your own dashboard",
        primary: { label: "Apply to the programme", href: sitemap.affiliates },
      },
    },
    { block: "FaqList", props: homeProps("FaqList") },
    { block: "LetsTalk", props: homeProps("LetsTalk") },
  ],
};
