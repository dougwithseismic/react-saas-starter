// WithSeismic Starter versus MakerKit (PRD 115, part B). The facts are from
// docs/market/versus-part-b.md (section 6, read 2026-12-09); each one's source
// is below.
import type { Competitor } from "./types.js";

const read = "2026-12-09";

export const makerkit: Competitor = {
  key: "makerkit",
  name: "MakerKit",
  group: "kits",
  icon: "layers",
  what: "A B2B SaaS kit for Next.js, React Router or TanStack Start, on Supabase, Drizzle or Prisma, sold once.",
  title: "WithSeismic Starter vs MakerKit",
  description:
    "MakerKit or WithSeismic Starter: a B2B SaaS kit on the stack you choose, or a free codebase with the whole business built. What each includes, the licence terms, who keeps it up to date, and how to move over.",
  hero: {
    title:
      "MakerKit for a B2B SaaS on the stack you choose. WithSeismic Starter for the whole business, free.",
    text: "Both are codebases you own, with sign-in, teams, billing and an admin panel. MakerKit sells a kit for Next.js, React Router or TanStack Start on Supabase, Drizzle or Prisma, at $226.85 once today against a list price of $349. WithSeismic Starter is free and MIT-licensed, with an editable site, courses, a community and a store built in.",
    stats: [
      {
        value: "$226.85",
        label:
          "once for MakerKit Pro today, listed at $349: one developer, lifetime updates",
      },
      {
        value: "$0",
        label: "for WithSeismic Starter, MIT-licensed on GitHub",
      },
      {
        value: "4 kits",
        label:
          "to choose from at MakerKit: Supabase, Drizzle, Prisma and Cloudflare, each its own licence",
      },
    ],
  },
  rent: [
    {
      topic: "code",
      them: "Yours to change under MakerKit's licence: unlimited products of your own, but never open-sourced, and client work needs Teams and a licence for each client who gets the code.",
      us: "Every line, MIT-licensed in your own Git repository: use it for clients, fork it or publish it.",
    },
    {
      topic: "roadmap",
      them: "Makerkit Pte Ltd's, in Singapore. Lifetime updates cover the kit you bought; another stack is another licence.",
    },
    {
      topic: "payments",
      them: "Stripe, Lemon Squeezy or Paddle, in your own account, on the Supabase kit.",
    },
    {
      topic: "members",
      them: "In Supabase, or the Postgres you choose, in your own account.",
    },
    {
      topic: "design",
      them: "shadcn UI with a Figma kit. Blog and docs content through Keystatic, WordPress or Supabase.",
    },
  ],
  clips: ["page-editor", "affiliates", "ab-tests"],
  rows: [
    {
      feature: "Choose your framework and database",
      note: "MakerKit ships Next.js 16, React Router 8 and TanStack Start, on Supabase, Drizzle or Prisma, and a Cloudflare kit.",
      us: "no",
      usText: "React, Hono and Drizzle on Postgres",
      them: "yes",
    },
    {
      feature: "A mobile app for iOS and Android",
      note: "MakerKit's Expo app comes with the Supabase licence; checkout stays on the web, and push notifications aren't built yet.",
      us: "partly",
      usText: "Your site on their home screen, with notifications",
      them: "yes",
      themText: "Expo app, with the Supabase kit",
    },
    {
      feature: "Supabase's auth, storage and row-level security",
      us: "no",
      usText: "Better Auth on any Postgres",
      them: "yes",
      themText: "On the Supabase kit",
    },
    {
      feature: "A choice of payment provider",
      us: "no",
      usText: "Stripe, with Stripe Tax",
      them: "yes",
      themText: "Stripe, Lemon Squeezy or Paddle",
    },
    {
      feature: "Support on Discord",
      us: "no",
      them: "yes",
      themText: "A private channel on Teams",
    },
    {
      feature: "Organisations, roles and invitations",
      us: "yes",
      them: "yes",
    },
    {
      feature: "Per-seat and metered plans",
      us: "yes",
      them: "yes",
    },
    {
      feature: "An admin panel",
      us: "yes",
      usText: "With impersonation and an audit log",
      them: "yes",
      themText: "Super admin",
    },
    {
      feature: "A site owners edit without code",
      us: "yes",
      them: "partly",
      themText: "Blog and docs in a CMS",
    },
    {
      feature: "Courses, a community and a store",
      note: "Not in MakerKit's feature list or among its 13 plugins.",
      us: "yes",
      them: "no",
    },
    {
      feature: "Free to use, publish and hand to clients",
      us: "yes",
      usText: "MIT-licensed",
      them: "no",
      themText: "A paid licence; no open-sourcing",
    },
  ],
  picks: {
    us: "you want courses, a community, a store and an editable site beside your SaaS, free under MIT so you can publish it or hand it to clients, and you're happy on React, Hono and Postgres.",
    them: "you want a B2B SaaS kit on Next.js, React Router or TanStack Start with Supabase, Drizzle or Prisma, a companion app for iOS and Android, a choice of Stripe, Lemon Squeezy or Paddle, and support on Discord from the people who build it.",
  },
  session: {
    ask: "Cap the Team plan at 20 seats, and prove an invitation past the cap is refused.",
    steps: [
      "Read docs/handbook/20-billing.md: Make a plan per seat, or flat",
      "Read packages/contracts/src/billing.ts: plans and entitlements",
      "Read apps/server/src/modules/billing/seats.ts",
      "Edit billing.ts: Team's entitlements.seats from 100 to 20",
      "Add a case to apps/server/tests/integration/seats.test.ts: the 21st invitation is refused",
      "Run pnpm verify: types, lint and tests pass",
    ],
    result:
      "Done. Team stops at 20 members, the 21st invitation is refused, and the cap is checked on the server.",
  },
  switching: [
    {
      title: "Bring your data",
      text: "Dump your Supabase or Postgres database. Your agent maps the tables into Drizzle migrations in packages/db and adds your users and their organisations.",
      icon: "database",
    },
    {
      title: "Set up sign-in again",
      text: "Users sign in with an emailed link, a passkey, Google or GitHub. Your agent writes the script that moves existing accounts across.",
      icon: "key",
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
      question: "Why pay for MakerKit if WithSeismic Starter is free?",
      answer:
        "Pay for MakerKit if you want Next.js, React Router or TanStack Start on Supabase, Drizzle or Prisma, a companion mobile app, or support on Discord. WithSeismic Starter costs nothing and holds courses, a community and a store too, but it's one stack: React, Hono and Drizzle on Postgres.",
    },
    {
      question: "Can I use it for client work?",
      answer:
        "WithSeismic Starter is MIT-licensed, so yes, and you can hand the code over. MakerKit's Pro licence covers your own products; client work needs Teams, and a client who gets the code needs a licence of their own.",
    },
    {
      question: "Can I open-source what I build?",
      answer:
        "With WithSeismic Starter, yes. MakerKit's paid kits can't be published. Its free MakerKit Lite is MIT-licensed, without billing, teams or the admin panel.",
    },
    {
      question: "Do I need to be a developer?",
      answer:
        "Someone sets it up and deploys it: a developer, or you with Claude Code or another agent. After that, owners edit pages in the editor and run members, plans and orders in the admin, without code.",
    },
    {
      question: "When is MakerKit the better choice?",
      answer:
        "When you want a B2B SaaS kit on Next.js, React Router or TanStack Start with Supabase, Drizzle or Prisma, a companion app for iOS and Android, a choice of Stripe, Lemon Squeezy or Paddle, and support on Discord.",
    },
  ],
  sources: [
    {
      label: "MakerKit's pricing",
      href: "https://makerkit.dev/pricing",
      read,
    },
    {
      label: "MakerKit's licence",
      href: "https://makerkit.dev/license",
      read,
    },
    {
      label: "MakerKit's changelog",
      href: "https://makerkit.dev/changelog",
      read,
    },
    {
      label: "MakerKit's billing docs",
      href: "https://makerkit.dev/docs/next-supabase-turbo/billing/overview",
      read,
    },
    {
      label: "MakerKit's CMS docs",
      href: "https://makerkit.dev/docs/next-supabase-turbo/content/cms",
      read,
    },
    {
      label: "MakerKit's React Native kit",
      href: "https://makerkit.dev/react-native-supabase",
      read,
    },
    {
      label: "MakerKit's plugin system",
      href: "https://makerkit.dev/blog/changelog/introducing-makerkit-plugin-system",
      read,
    },
  ],
  alternatives: {
    bestFor: "B2B SaaS on your stack",
    reasons: [
      {
        title: "A licence per developer",
        text: "MakerKit Pro gives one developer access; Teams covers up to five, at $421.85 today against a list price of $649.",
      },
      {
        title: "No open-sourcing",
        text: "MakerKit's paid licence doesn't allow publishing the code, so open projects need the free MakerKit Lite.",
      },
      {
        title: "Clients need a licence",
        text: "Client work needs a Teams licence, and each client who gets the code needs a licence of their own.",
      },
      {
        title: "No refunds",
        text: "MakerKit doesn't offer refunds on source-code purchases.",
      },
    ],
    others: ["supastarter", "shipfast", "open-saas"],
  },
};
