// Comparison pages and a case study (PRD 37). The comparison is with the
// honest alternative, building it yourself, so it names no competitor and
// gives that side the rows it wins. The case study is this site's own:
// every figure is read from the code, and the client (us) has approved it.

import { siteBlockNames } from "../../site.js";
import type { TemplatePage } from "../build.js";
import { homeProps } from "../home.js";
import { sitemap } from "../sitemap.js";
import { facts, img } from "./common.js";

const us = "The starter";
const them = "Building it yourself";

export const comparisonPage: TemplatePage = {
  slug: sitemap.compare.diy.slice(1),
  title: "The starter vs building it yourself",
  description:
    "What you get on day one with the starter and what you'd build yourself: sign-in, billing, admin, an editable site, tests and affiliates, row by row.",
  nav: "transparent",
  sections: [
    {
      block: "PageHero",
      props: { variant: "plain", title: "The starter vs building it yourself" },
    },
    {
      block: "Comparison",
      props: {
        kicker: "Ready on day one",
        title: "Everything a SaaS needs before it's different, row by row.",
        text: "Building it yourself wins on control and on knowing every line. The starter wins on everything you'd otherwise build before your first customer.",
        us,
        them,
        rows: [
          {
            feature: "Sign-in with passkeys, magic links and two-factor",
            note: `Passwords of ${facts.minPassword}+ characters, checked against breached lists.`,
            us: "yes",
            them: "no",
            themText: "Weeks of work",
          },
          {
            feature: "Organisations, roles and invitations",
            us: "yes",
            them: "no",
          },
          {
            feature: "Plans, checkout and the customer portal",
            note: "Stripe's webhook is the only writer of subscription state.",
            us: "yes",
            them: "no",
          },
          {
            feature: "Admin panel with impersonation and an audit log",
            us: "yes",
            them: "no",
          },
          {
            feature: "A marketing site you edit without a deploy",
            us: "yes",
            them: "no",
          },
          {
            feature: "A/B tests on site pages",
            us: "yes",
            them: "no",
          },
          {
            feature: "An affiliate programme paid from invoices",
            note: `${facts.commission} commission by default, held for the ${facts.refundDays}-day refund window.`,
            us: "yes",
            them: "no",
          },
          {
            feature: "First-party analytics",
            us: "yes",
            them: "partly",
            themText: "Add a tool",
          },
          {
            feature: "Every library is your choice",
            note: "The starter picks React, Hono, Drizzle and Better Auth.",
            us: "partly",
            usText: "Swap what you like",
            them: "yes",
          },
          {
            feature: "You know every line",
            us: "partly",
            usText: "Read the handbook",
            them: "yes",
          },
          {
            feature: "The code is yours to change and keep",
            us: "yes",
            them: "yes",
          },
        ],
        picks: [
          {
            title: "Choose the starter if…",
            text: "you want to sell a product this month and spend your time on what makes it different, not on sign-in, billing and an admin panel.",
          },
          {
            title: "Build it yourself if…",
            text: "the infrastructure is the product, you need a stack the starter doesn't use, or learning to build it is the point.",
          },
        ],
      },
    },
    { block: "LetsTalk", props: homeProps("LetsTalk") },
  ],
};

export const alternativesPage: TemplatePage = {
  slug: sitemap.compare.alternatives.slice(1),
  title: "Alternatives to building a SaaS from scratch",
  description:
    "Five ways to get a SaaS to market, from a minimal boilerplate to an agency, with what each is best for and what it leaves you to do.",
  nav: "transparent",
  sections: [
    {
      block: "PageHero",
      props: {
        variant: "plain",
        title: "Alternatives to building from scratch",
      },
    },
    {
      block: "Alternatives",
      props: {
        kicker: "Five ways to launch",
        title: "Every route to a paid product, and what it leaves you to do.",
        text: "None of these is right for everyone. Pick by how soon you need to charge, who will change the product after launch, and how much of it you want to own.",
        items: [
          {
            name: us,
            bestFor: "Selling a product soon",
            text: "Sign-in, organisations, billing, an admin panel, an editable site, A/B tests and affiliates, working together. You build what makes your product different.",
            link: { label: "See the plans", href: sitemap.pricing },
            ours: true,
          },
          {
            name: "A minimal boilerplate",
            bestFor: "A head start on sign-in",
            text: "Gives you sign-in and a layout. Billing, the admin side, the marketing site and testing are still yours to build and keep working.",
            link: { label: "", href: "" },
            ours: false,
          },
          {
            name: "A no-code builder",
            bestFor: "Testing an idea this week",
            text: "The fastest way to a first version. You rent the platform, and custom logic, pricing models and data you can take with you hit its limits.",
            link: { label: "", href: "" },
            ours: false,
          },
          {
            name: "An agency or freelancer",
            bestFor: "Budget, but no developers",
            text: "Someone else builds it. You pay for every change after launch, and the code is only as good as the handover.",
            link: { label: "", href: "" },
            ours: false,
          },
          {
            name: "From scratch",
            bestFor: "When infrastructure is the product",
            text: "Full control and nothing to learn but your own code. Expect months on sign-in, billing and admin before the first customer.",
            link: {
              label: "Compare it with the starter",
              href: sitemap.compare.diy,
            },
            ours: false,
          },
        ],
      },
    },
    { block: "LetsTalk", props: homeProps("LetsTalk") },
  ],
};

export const storyPage: TemplatePage = {
  slug: sitemap.customers.thisSite.slice(1),
  title: "How this site runs on the starter it sells",
  description:
    "A case study of this site: built in the page editor, tested with A/B tests and changed without a deploy, all on the starter.",
  nav: "transparent",
  sections: [
    {
      block: "CustomerStory",
      props: {
        approved: true,
        client: "Case study · This site",
        title: "How this site runs on the starter it sells",
        summary:
          "A starter's own site has to prove the product. This one is built, tested and changed with the same editor, tests and analytics a buyer gets.",
        image: img("desk", "A tidy desk with a laptop open"),
        facts: [
          { label: "Built with", value: "React, Hono, Postgres" },
          { label: "Hosted on", value: "Railway" },
          { label: "Billing", value: "Stripe" },
          { label: "Pages edited in", value: "Admin → Pages" },
        ],
        stats: [
          {
            value: String(siteBlockNames.length),
            text: "section blocks to build pages from, without code",
          },
          {
            value: String(facts.plans),
            text: "plans billed through Stripe, defined in one file",
          },
          {
            value: "0",
            text: "deploys needed to change, test or publish a page",
          },
        ],
        chapters: [
          {
            title: "The problem",
            text: "A starter is judged by its demo. A site that needed a developer for every headline would argue against the product it's selling.",
          },
          {
            title: "What we did",
            text: "Every page here is a page in the editor, made from the same blocks a buyer gets. Headlines and calls to action run as A/B tests on measured events, and the answers library, free tools and this case study are all site content.",
          },
          {
            title: "The result",
            text: "Copy changes, new pages and tests ship from Admin → Pages with no deploy. The site is the starter's longest-running demo, and its own proof.",
          },
        ],
        quote: {
          text: "We change the site the way our buyers will: in the editor, with a test running, and never with a deploy.",
          name: "The starter team",
          role: "Builders of this site",
        },
      },
    },
    { block: "LetsTalk", props: homeProps("LetsTalk") },
  ],
};
