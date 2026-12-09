// WithSeismic Starter versus supastarter (PRD 115, part B). The facts are from
// docs/market/versus-part-b.md (section 6, read 2026-12-09); each one's source
// is below.
import type { Competitor } from "./types.js";

const read = "2026-12-09";

export const supastarter: Competitor = {
  key: "supastarter",
  name: "supastarter",
  group: "kits",
  icon: "plug",
  what: "A Next.js or TanStack Start SaaS kit with a choice of payment providers, sold once.",
  title: "WithSeismic Starter vs supastarter",
  description:
    "supastarter or WithSeismic Starter: a SaaS kit with your choice of framework and payment provider, or a free codebase with the whole business built. What each includes, the licence terms, who keeps it up to date, and how to move over.",
  hero: {
    title:
      "supastarter for a SaaS with your choice of payment provider. WithSeismic Starter for the whole business, free.",
    text: "Both are codebases you own, with sign-in, organisations, billing, an admin panel and a blog. supastarter sells a Next.js or TanStack Start kit that takes payments through Stripe, Polar, Creem or Dodo Payments, at $249 once until 31 December and $349 after. WithSeismic Starter is free and MIT-licensed, with an editable site, courses, a community and a store built in.",
    stats: [
      {
        value: "$249",
        label:
          "once for supastarter Solo until 31 December 2026, then $349: one developer seat",
      },
      {
        value: "$0",
        label: "for WithSeismic Starter, MIT-licensed on GitHub",
      },
      {
        value: "1,525",
        label: "developers supastarter says use it",
      },
    ],
  },
  rent: [
    {
      topic: "code",
      them: "Yours to change under supastarter's licence: unlimited projects, but the codebase can't be resold, and a public repository needs the author's permission.",
      us: "Every line, MIT-licensed in your own Git repository: use it for clients, fork it or publish it.",
    },
    {
      topic: "payments",
      them: "Stripe, Polar, Creem or Dodo Payments, in your own account, chosen in one file. Lemon Squeezy was removed on 1 December 2026.",
    },
    {
      topic: "roadmap",
      them: "supastarter's. Each purchase is one framework: Next.js and TanStack Start are sold separately.",
    },
    {
      topic: "members",
      them: "In your own database, through Prisma or Drizzle.",
    },
    {
      topic: "design",
      them: "Tailwind and Base UI, with blog posts in MDX and docs in Fumadocs.",
    },
  ],
  clips: ["page-editor", "courses", "store"],
  rows: [
    {
      feature: "A choice of payment provider",
      note: "WithSeismic Starter bills through Stripe, with Stripe Tax for sales tax.",
      us: "no",
      usText: "Stripe, with Stripe Tax",
      them: "yes",
      themText: "Stripe, Polar, Creem or Dodo Payments",
    },
    {
      feature: "Next.js or TanStack Start, Prisma or Drizzle",
      us: "no",
      usText: "React, Vite and Hono, on Drizzle",
      them: "yes",
      themText: "One framework per purchase",
    },
    {
      feature: "An AI chatbot to start from",
      us: "no",
      usText: "Agents change the code; no model in the app",
      them: "yes",
      themText: "A chatbot example and AI adapters",
    },
    {
      feature: "Consulting from the people who build it",
      us: "no",
      them: "yes",
      themText: "A 60-minute call on Startup and Agency",
    },
    {
      feature: "A Discord community",
      us: "no",
      them: "yes",
      themText: "1,200+ members",
    },
    {
      feature: "Passkeys, magic links and two-factor",
      us: "yes",
      them: "yes",
    },
    {
      feature: "Organisations with roles and their own billing",
      us: "yes",
      them: "yes",
    },
    {
      feature: "An admin panel with impersonation",
      us: "yes",
      them: "yes",
    },
    {
      feature: "A site in more languages",
      us: "yes",
      usText: "Pages, answers and docs",
      them: "yes",
      themText: "Blog, docs and emails",
    },
    {
      feature: "A site owners edit without code",
      us: "yes",
      them: "no",
      themText: "Pages and MDX in the code",
    },
    {
      feature: "Courses, a community and a store",
      us: "yes",
      them: "no",
      themText: "Not in its feature list",
    },
    {
      feature: "Free, for any number of developers",
      us: "yes",
      usText: "MIT-licensed",
      them: "no",
      themText: "$249 for one seat, $799 for five",
    },
  ],
  picks: {
    us: "you want courses, a community, a store and an editable site beside your SaaS, free under MIT for as many developers as you like, and you're happy taking payments through Stripe.",
    them: "you want Next.js or TanStack Start with Prisma or Drizzle, a choice of Stripe, Polar, Creem or Dodo Payments, an AI chatbot to start from, and consulting and a Discord with the people who build it.",
  },
  switching: [
    {
      title: "Bring your data",
      text: "Dump your database. Your agent maps the tables into Drizzle migrations in packages/db and adds your users and their organisations.",
      icon: "database",
    },
    {
      title: "Set up sign-in again",
      text: "Users sign in with an emailed link, a passkey, Google or GitHub. Your agent writes the script that moves existing accounts across.",
      icon: "key",
    },
    {
      title: "Move your payments",
      text: "On Stripe, connect the same account and set your plans in packages/contracts/src/billing.ts. Subscriptions on Polar, Creem or Dodo Payments stay there until they end.",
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
      question: "Why pay for supastarter if WithSeismic Starter is free?",
      answer:
        "Pay for supastarter if you want Next.js or TanStack Start, a choice of payment provider, an AI chatbot to start from, or consulting from the people who build it. WithSeismic Starter costs nothing and holds courses, a community and a store too, but it takes payments through Stripe only.",
    },
    {
      question: "Which payment providers does each support?",
      answer:
        "supastarter supports Stripe, Polar, Creem and Dodo Payments, chosen in one file. It removed Lemon Squeezy on 1 December 2026, as Lemon Squeezy is shutting down. WithSeismic Starter bills through your own Stripe account, with Stripe Tax available for sales tax.",
    },
    {
      question: "How many developers can work on it?",
      answer:
        "As many as you like on WithSeismic Starter: it's MIT-licensed. supastarter's Solo plan is one developer seat; Startup covers up to five for $799 and Agency up to ten for $1,499.",
    },
    {
      question: "Do I need to be a developer?",
      answer:
        "Someone sets it up and deploys it: a developer, or you with Claude Code or another agent. After that, owners edit pages in the editor and run members, plans and orders in the admin, without code.",
    },
    {
      question: "When is supastarter the better choice?",
      answer:
        "When you want Next.js or TanStack Start with Prisma or Drizzle, a choice of Stripe, Polar, Creem or Dodo Payments, an AI chatbot to start from, and consulting and a Discord with the people who build it.",
    },
  ],
  sources: [
    {
      label: "supastarter's pricing",
      href: "https://supastarter.dev/pricing",
      read,
    },
    {
      label: "supastarter's homepage",
      href: "https://supastarter.dev",
      read,
    },
    {
      label: "supastarter's licence",
      href: "https://supastarter.dev/legal/license",
      read,
    },
    {
      label: "supastarter's FAQ",
      href: "https://supastarter.dev/faq",
      read,
    },
    {
      label: "supastarter's changelog",
      href: "https://supastarter.dev/changelog",
      read,
    },
    {
      label: "supastarter's payments docs",
      href: "https://supastarter.dev/docs/nextjs/payments/overview",
      read,
    },
  ],
  alternatives: {
    bestFor: "Flexible payments on Next.js",
    reasons: [
      {
        title: "One framework per purchase",
        text: "Each supastarter purchase is one framework version; Next.js and TanStack Start are sold separately.",
      },
      {
        title: "Seats cost more",
        text: "Solo is one developer seat; up to five seats cost $799 and up to ten $1,499.",
      },
      {
        title: "Lemon Squeezy was dropped",
        text: "supastarter removed Lemon Squeezy on 1 December 2026, as Lemon Squeezy is shutting down.",
      },
    ],
    others: ["makerkit", "shipfast", "open-saas"],
  },
};
