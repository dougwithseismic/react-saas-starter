// WithSeismic Starter versus ShipFast (PRD 115, part B). The facts are from
// docs/market/versus-part-b.md (section 6, read 2026-12-09); each one's source
// is below.
import type { Competitor } from "./types.js";

const read = "2026-12-09";

export const shipfast: Competitor = {
  key: "shipfast",
  name: "ShipFast",
  group: "kits",
  icon: "rocket",
  what: "A Next.js boilerplate with sign-in, payments, emails and a blog, sold once.",
  title: "WithSeismic Starter vs ShipFast",
  description:
    "ShipFast or WithSeismic Starter: a small Next.js boilerplate for a quick launch, or a free codebase with the whole business built. What each includes, the licence, who keeps it up to date, and how to move over.",
  hero: {
    title:
      "ShipFast for a quick launch on Next.js. WithSeismic Starter for the whole business, free.",
    text: "Both give you code you own. ShipFast is a Next.js boilerplate with sign-in, payments, emails, SEO and a blog, from $199 once. WithSeismic Starter is free and MIT-licensed, with organisations, an admin panel, an editable site, courses, a community and a store already built and tested.",
    stats: [
      {
        value: "$249",
        label:
          "once for ShipFast All-in, the plan with lifetime updates and the Discord",
      },
      {
        value: "$0",
        label: "for WithSeismic Starter, MIT-licensed on GitHub",
      },
      {
        value: "8,455",
        label: "makers ShipFast says have bought it",
      },
    ],
  },
  rent: [
    {
      topic: "code",
      them: "Yours to change under ShipFast's licence: unlimited projects, but never resold as a boilerplate. No refund once you have the repository.",
      us: "Every line, MIT-licensed in your own Git repository: use it for clients, fork it or publish it.",
    },
    {
      topic: "roadmap",
      them: "Marc Lou's. Lifetime updates come with All-in, not Starter, and ShipFast's page said its last update was 10 months ago when we read it on 9 December 2026.",
    },
    {
      topic: "payments",
      them: "Stripe or Lemon Squeezy, in your own account. Lemon Squeezy stops processing payments on 31 March 2027.",
    },
    {
      topic: "members",
      them: "Your users, in your own MongoDB or Supabase database.",
    },
    {
      topic: "design",
      them: "Copy-and-paste sections and UI components, changed in code.",
    },
  ],
  clips: ["admin-panel", "page-editor", "ab-tests"],
  rows: [
    {
      feature: "Built on Next.js, in JavaScript or TypeScript",
      note: "ShipFast comes with the App Router or the Pages Router, your choice.",
      us: "no",
      usText: "React, Vite and Hono, in TypeScript",
      them: "yes",
    },
    {
      feature: "A choice of database",
      us: "partly",
      usText: "Any Postgres",
      them: "yes",
      themText: "MongoDB or Supabase",
    },
    {
      feature: "Launch on free hosting",
      note: "ShipFast points to Vercel and the free tiers of MongoDB and Supabase.",
      us: "no",
      usText: "About $20 a month on Railway",
      them: "yes",
    },
    {
      feature: "A large makers' community",
      us: "no",
      them: "yes",
      themText: "Discord of 5,000+ makers, on All-in",
    },
    {
      feature: "Less code to learn",
      note: "ShipFast is sign-in, payments, emails, SEO and a blog. WithSeismic Starter holds a whole business, so there's more to read.",
      us: "partly",
      usText: "More to read, with a handbook page per part",
      them: "yes",
    },
    {
      feature: "Organisations, roles and invitations",
      us: "yes",
      them: "no",
      themText: "Not in its feature list",
    },
    {
      feature: "An admin panel with impersonation and an audit log",
      us: "yes",
      them: "no",
      themText: "Not in its feature list",
    },
    {
      feature: "A site owners edit without code",
      us: "yes",
      them: "no",
      themText: "Sections you change in code",
    },
    {
      feature: "Courses, a community and a store",
      us: "yes",
      them: "no",
      themText: "Not in its feature list",
    },
    {
      feature: "Free, with updates when you want them",
      us: "yes",
      usText: "$0, MIT-licensed",
      them: "partly",
      themText: "$249 once for lifetime updates",
    },
  ],
  picks: {
    us: "you want organisations, an admin panel, an editable site, courses and a store already built and tested, free under MIT, and you're happy to run a server for about $20 a month.",
    them: "you know Next.js, want a small boilerplate with just sign-in, payments, emails and a blog that launches on a free host, and you'd like a big community of makers on Discord around you.",
  },
  switching: [
    {
      title: "Bring your users",
      text: "Export them from MongoDB or Supabase. Your agent writes a script that adds them as accounts, and they sign in with an emailed link.",
      icon: "users",
    },
    {
      title: "Keep your Stripe account",
      text: "Connect the same Stripe account, so customers and their payment history stay where they are. Set your plans in packages/contracts/src/billing.ts.",
      icon: "card",
    },
    {
      title: "Rebuild your pages",
      text: "Make the landing page and the rest of the site in the editor, from blocks, or have your agent draft them with the site's tools.",
      icon: "pen",
    },
    {
      title: "Deploy",
      text: "Deploy with Railway's one-click template, or anywhere Docker Compose runs.",
      icon: "rocket",
    },
  ],
  faqs: [
    {
      question: "Why pay for ShipFast if WithSeismic Starter is free?",
      answer:
        "Pay for ShipFast if you want Next.js, a smaller codebase that launches on a free host, and its makers' Discord. WithSeismic Starter costs nothing and holds much more, but it's React with a Hono API, and it needs a server and Postgres.",
    },
    {
      question: "What's the difference between ShipFast's $199 and $249 plans?",
      answer:
        "The code is the same. The $249 All-in plan adds lifetime updates, the Discord and leaderboard, and the partner discounts, which the $199 Starter plan leaves out. ShipFast's page said its last update was 10 months ago when we read it on 9 December 2026. Neither plan can be refunded once you have the repository.",
    },
    {
      question: "Can I keep using Lemon Squeezy?",
      answer:
        "Not for long. ShipFast takes payments through Stripe or Lemon Squeezy, and Lemon Squeezy stopped taking new stores on 16 November 2026 and stops processing payments on 31 March 2027. WithSeismic Starter bills through your own Stripe account, with Stripe Tax available for sales tax.",
    },
    {
      question: "Do I need to be a developer?",
      answer:
        "Someone sets it up and deploys it: a developer, or you with Claude Code or another agent. After that, owners edit pages in the editor and run members, plans and orders in the admin, without code.",
    },
    {
      question: "When is ShipFast the better choice?",
      answer:
        "When you know Next.js, want a small boilerplate with just sign-in, payments, emails and a blog that launches on a free host, and you'd like a big community of makers on Discord around you.",
    },
  ],
  sources: [
    {
      label: "ShipFast's site, pricing and FAQ",
      href: "https://shipfa.st",
      read,
    },
    {
      label: "ShipFast's licences",
      href: "https://shipfa.st/license",
      read,
    },
    {
      label: "ShipFast's terms of service",
      href: "https://shipfa.st/tos",
      read,
    },
    {
      label: "ShipFast's docs",
      href: "https://shipfa.st/docs",
      read,
    },
    {
      label: "Lemon Squeezy's shutdown notice",
      href: "https://www.lemonsqueezy.com/blog/saying-goodbye-to-lemon-squeezy",
      read,
    },
  ],
  alternatives: {
    bestFor: "A quick Next.js launch",
    reasons: [
      {
        title: "Updates have slowed",
        text: "ShipFast's own page said its last update was 10 months ago when we read it on 9 December 2026.",
      },
      {
        title: "Updates cost extra",
        text: "The $199 Starter plan leaves out lifetime updates and the Discord, which come with the $249 All-in plan.",
      },
      {
        title: "Lemon Squeezy is closing",
        text: "One of ShipFast's two payment options, Lemon Squeezy, stops processing payments on 31 March 2027.",
      },
      {
        title: "No admin or teams",
        text: "ShipFast's feature list covers sign-in, payments, emails, SEO and a blog, with no admin panel or team accounts.",
      },
    ],
    others: ["makerkit", "supastarter", "open-saas"],
  },
};
