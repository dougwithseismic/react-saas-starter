// WithSeismic Starter versus Open SaaS (PRD 115, part B). The facts are from
// docs/market/versus-part-b.md (section 6, read 2026-12-09); each one's source
// is below.
import type { Competitor } from "./types.js";

const read = "2026-12-09";

export const openSaas: Competitor = {
  key: "open-saas",
  name: "Open SaaS",
  group: "kits",
  icon: "code",
  what: "A free, MIT-licensed SaaS template on the Wasp framework: React, Node.js and Prisma.",
  title: "WithSeismic Starter vs Open SaaS",
  description:
    "Open SaaS and WithSeismic Starter are both free and MIT-licensed. One is a SaaS template on the Wasp framework; one is a whole business on React, Hono and Postgres. What each includes, who keeps it up to date, and how to move over.",
  hero: {
    title:
      "Both free, both MIT. Open SaaS for a SaaS on Wasp. WithSeismic Starter for the whole business.",
    text: "Open SaaS is a React, Node.js and Prisma template on Wasp, with sign-in, payments, an admin dashboard, a blog and an OpenAI example, kept up to date by the Wasp team. WithSeismic Starter adds organisations, an editable site, courses, a community and a store, on plain React, Hono and Drizzle.",
    stats: [
      {
        value: "$0",
        label: "for either: both are MIT-licensed on GitHub",
      },
      {
        value: "16.6k",
        label: "GitHub stars on Open SaaS, on 9 December 2026",
      },
      {
        value: "Beta",
        label: "Wasp, the framework under Open SaaS, says it's still in beta",
      },
    ],
  },
  rent: [
    {
      topic: "code",
      them: "Yours, MIT-licensed. The app is written for the Wasp framework, which builds it into a React client and an Express server.",
      us: "Every line, MIT-licensed in your own Git repository, on plain React, Hono and Drizzle with no framework of its own.",
    },
    {
      topic: "roadmap",
      them: "The Wasp team's, backed by Y Combinator. Wasp is still in beta, moving towards 1.0, and Open SaaS follows its releases.",
    },
    {
      topic: "payments",
      them: "Stripe, Polar or Lemon Squeezy, in your own account, with a guide for Paddle. Lemon Squeezy stops processing payments on 31 March 2027.",
    },
    {
      topic: "members",
      them: "In your own Postgres, through Prisma.",
    },
    {
      topic: "design",
      them: "Tailwind and shadcn, with the docs and blog on Astro Starlight.",
    },
  ],
  clips: ["organisations", "page-editor", "courses"],
  rows: [
    {
      feature: "A big open-source community",
      note: "16.6k stars and 2.0k forks on GitHub, and a Discord.",
      us: "no",
      usText: "A newer project",
      them: "yes",
    },
    {
      feature: "An AI example app to start from",
      us: "no",
      usText: "Agents change the code; no model in the app",
      them: "yes",
      themText: "OpenAI with function calling",
    },
    {
      feature: "A choice of payment provider",
      note: "WithSeismic Starter bills through Stripe, with Stripe Tax for sales tax.",
      us: "no",
      usText: "Stripe, with Stripe Tax",
      them: "yes",
      themText: "Stripe, Polar or Lemon Squeezy",
    },
    {
      feature: "Deploy with one command",
      us: "yes",
      usText: "Railway's one-click template",
      them: "yes",
      themText: "To Fly.io or Railway",
    },
    {
      feature: "End-to-end tests and CI",
      us: "yes",
      them: "yes",
      themText: "Playwright and GitHub Actions",
    },
    {
      feature: "An admin panel",
      us: "yes",
      usText: "With impersonation and an audit log",
      them: "yes",
      themText: "Users and analytics",
    },
    {
      feature: "Passkeys, magic links and two-factor",
      us: "yes",
      them: "partly",
      themText: "Email and social sign-in",
    },
    {
      feature: "Organisations, roles and invitations",
      us: "yes",
      them: "no",
      themText: "Not in its feature list",
    },
    {
      feature: "A site owners edit without code",
      us: "yes",
      them: "no",
      themText: "Blog and docs in Astro files",
    },
    {
      feature: "Courses, a community and a store",
      us: "yes",
      them: "no",
      themText: "Not in its feature list",
    },
    {
      feature: "No framework of its own to learn",
      us: "yes",
      usText: "Plain React, Hono and Drizzle",
      them: "partly",
      themText: "Built on Wasp",
    },
  ],
  picks: {
    us: "you want organisations, an editable site, courses, a community and a store already built and tested, on plain React, Hono and Drizzle, free under the same MIT licence.",
    them: "you want a free SaaS template with a large community, an OpenAI example to start from and a choice of Stripe or Polar, and you're happy building on Wasp.",
  },
  switching: [
    {
      title: "Bring your data",
      text: "Dump your Postgres database. Your agent maps the Prisma tables into Drizzle migrations in packages/db and adds your users.",
      icon: "database",
    },
    {
      title: "Move your screens",
      text: "Both use React. Your agent moves the screens you want into apps/web, and your server operations become routes in apps/server/src/modules.",
      icon: "code",
    },
    {
      title: "Keep your Stripe account",
      text: "Connect the same Stripe account and set your plans in packages/contracts/src/billing.ts. Customers and their history stay in Stripe.",
      icon: "card",
    },
    {
      title: "Deploy",
      text: "Deploy with Railway's one-click template, or anywhere Docker Compose runs.",
      icon: "rocket",
    },
  ],
  faqs: [
    {
      question: "Both are free and MIT-licensed. What's the difference?",
      answer:
        "Open SaaS is a SaaS template: sign-in, payments, an admin dashboard, a blog and an OpenAI example, on Wasp. WithSeismic Starter is a whole business: it adds organisations, an editable site, courses, a community, a newsletter and a store, on React, Hono and Drizzle.",
    },
    {
      question: "What is Wasp?",
      answer:
        "A full-stack framework over React, Node.js and Prisma, from Wasp, Inc., which is backed by Y Combinator. Wasp says it's still in beta and moving towards 1.0, and Open SaaS follows its releases.",
    },
    {
      question: "Can I keep using Lemon Squeezy?",
      answer:
        "Not for long. Lemon Squeezy stopped taking new stores on 16 November 2026 and stops processing payments on 31 March 2027. Open SaaS also supports Stripe and Polar. WithSeismic Starter bills through your own Stripe account, with Stripe Tax available for sales tax.",
    },
    {
      question: "Do I need to be a developer?",
      answer:
        "Someone sets it up and deploys it: a developer, or you with Claude Code or another agent. After that, owners edit pages in the editor and run members, plans and orders in the admin, without code.",
    },
    {
      question: "When is Open SaaS the better choice?",
      answer:
        "When you want a free SaaS template with a large community, an OpenAI example to start from and a choice of Stripe or Polar, and you're happy building on Wasp.",
    },
  ],
  sources: [
    {
      label: "Open SaaS's site",
      href: "https://opensaas.sh",
      read,
    },
    {
      label: "Open SaaS on GitHub",
      href: "https://github.com/wasp-lang/open-saas",
      read,
    },
    {
      label: "Open SaaS's docs",
      href: "https://docs.opensaas.sh/",
      read,
    },
    {
      label: "Open SaaS's recent commits",
      href: "https://api.github.com/repos/wasp-lang/open-saas/commits?per_page=5",
      read,
    },
    {
      label: "Wasp's site",
      href: "https://wasp.sh",
      read,
    },
    {
      label: "Wasp's deployment docs",
      href: "https://wasp.sh/docs/deployment/intro",
      read,
    },
    {
      label: "Lemon Squeezy's shutdown notice",
      href: "https://www.lemonsqueezy.com/blog/saying-goodbye-to-lemon-squeezy",
      read,
    },
  ],
  alternatives: {
    bestFor: "A free SaaS on Wasp",
    reasons: [
      {
        title: "Wasp is still in beta",
        text: "Wasp, the framework Open SaaS is built on, says it's still in beta and moving towards 1.0.",
      },
      {
        title: "Lemon Squeezy is closing",
        text: "Lemon Squeezy, one of Open SaaS's three payment options, stops processing payments on 31 March 2027.",
      },
      {
        title: "No team accounts",
        text: "Its feature list covers sign-in, payments, an admin dashboard, a blog and an AI example, with no organisations or team accounts.",
      },
    ],
    others: ["shipfast", "makerkit", "supastarter"],
    free: true,
  },
};
