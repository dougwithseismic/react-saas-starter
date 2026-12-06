// The about page: what the starter is, why it is organised the way it is,
// what it counts, the gaps still open (PRD 20's "Open" list) and the ideas
// behind it. Its stats and its feature grid's items are instances of the
// template's sample components (site-template/components.ts).
import type { TemplatePage } from "../build.js";
import { homeProps } from "../home.js";
import { sitemap } from "../sitemap.js";
import { email, facts, img } from "./common.js";

export const aboutPage: TemplatePage = {
  slug: "about",
  title: "About",
  description:
    "Why the Operator Stack exists, how it is organised and what is still on the list.",
  nav: "transparent",
  sections: [
    {
      block: "PageHero",
      props: {
        title: "The story behind\nthe Operator Stack",
        text: "The Operator Stack began as the code every product kept rewriting: accounts, teams, billing and an admin panel. Now it is one open, tested starting point you can read from end to end.",
      },
    },
    {
      block: "AboutSplit",
      props: {
        ...homeProps("AboutSplit"),
        image: img("lounge", "A person resting in a window seat"),
        title:
          "From the first commit to the first invoice, without rebuilding the plumbing.",
        text: "Each module has an obvious home: routes on the server, shared types in the contracts package and tables in the database package. Read one and you know where the next one lives.",
        primary: { label: "See features", href: sitemap.features },
        secondary: { label: "Read the guides", href: sitemap.guides },
        // The reference's about page has no row of features under the split.
        features: [],
      },
    },
    {
      block: "StatsRow",
      // Its cards are instances of the sample Stat card (PRD 78, part A2).
      instances: true,
      props: {
        title: "Counted in the code",
        note: "Every figure below is read from the repository, not claimed.",
        items: [
          {
            value: facts.commission,
            text: `Commission an affiliate earns on each paid invoice for ${facts.commissionMonths} months.`,
          },
          {
            value: String(facts.trialDays),
            text: "Days of free trial on a first paid subscription, set in billing.ts.",
          },
          {
            value: String(facts.minPassword),
            text: "Characters is the shortest password Better Auth will accept.",
          },
          {
            value: String(facts.maxNodes),
            text: "Blocks at most on one page, checked by the server on every save.",
          },
        ],
      },
    },
    {
      block: "ImageChart",
      props: {
        image: img("corridor", "People walking along a bright corridor"),
        title: "Sample data, for illustration only",
        icon: "chart",
        bars: [{ value: "86%" }, { value: "64%" }],
      },
    },
    {
      block: "TeamList",
      props: {
        ...homeProps("TeamList"),
        kicker: "How it is organised",
        title: "One module\nfor each job",
      },
    },
    {
      block: "Careers",
      props: {
        kicker: "Still on the list",
        title:
          "Help close the gaps we know about: each one is written down in the plan and open to anyone.",
        rows: [
          {
            title: "Resize handles on the canvas",
            area: "Page editor",
            status: "Open",
            link: { label: "Discuss", href: sitemap.contact },
          },
          {
            title: "Image upload",
            area: "Page editor",
            status: "Open",
            link: { label: "Discuss", href: sitemap.contact },
          },
          {
            title: "Page version history",
            area: "Page editor",
            status: "Open",
            link: { label: "Discuss", href: `mailto:${email}` },
          },
        ],
      },
    },
    {
      block: "FeatureGrid",
      // Its items are instances of the sample Feature card (PRD 78, part A2).
      instances: true,
      props: {
        kicker: "What guides the code",
        title:
          "A few rules that keep the starter easy to read, safe to change and ready to ship on the day you clone it.",
        items: [
          {
            icon: "lock",
            title: "Checked on the server",
            text: "Roles, plans and limits are enforced by the API, never trusted from the browser.",
          },
          {
            icon: "database",
            title: "Typed end to end",
            text: "Shared DTOs and Drizzle schemas keep the app and the API in step.",
          },
          {
            icon: "card",
            title: "One writer for billing",
            text: "Only Stripe's webhook changes subscription state, once per event.",
          },
          {
            icon: "shield",
            title: "Auth you don't rewrite",
            text: "Better Auth owns passwords, sessions and cookies; the app never handles them.",
          },
          {
            icon: "code",
            title: "Tested where it matters",
            text: "Database integration tests and browser tests cover the main flows.",
          },
          {
            icon: "rocket",
            title: "Ready to deploy",
            text: "A Railway template, or Docker Compose with Caddy on one HTTPS origin.",
          },
          {
            icon: "layers",
            title: "One owner per state",
            text: "TanStack Query holds server data, the URL holds navigation and Zustand only UI preferences.",
          },
          {
            icon: "pen",
            title: "Pages without a deploy",
            text: "The marketing site is edited and published from the admin panel, with tests on any section.",
          },
        ],
        text: "Read the code before you commit to it",
        primary: { label: "Start for free", href: sitemap.signUp },
        secondary: { label: "Pricing", href: sitemap.pricing },
      },
    },
    { block: "LetsTalk", props: homeProps("LetsTalk") },
  ],
};
