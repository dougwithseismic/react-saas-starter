// WithSeismic Starter versus v0 (PRD 115, part B). The facts are from
// docs/market/versus-part-b.md (section 5, read 2026-12-09); each one's source
// is below. v0 takes no cut of checkout (Stripe is claimed into your own
// account), so there are no fees to chart.
import type { Competitor } from "./types.js";

const read = "2026-12-09";

export const v0: Competitor = {
  key: "v0",
  name: "v0",
  group: "builders",
  icon: "code",
  what: "Vercel's AI builder that generates Next.js apps from a prompt, on credits, and deploys them to Vercel.",
  title: "WithSeismic Starter vs v0",
  description:
    "v0 and WithSeismic Starter compared: both put AI to work on React code you own. One generates a Next.js app from prompts on credits and deploys it to Vercel; one starts from a tested business codebase you host where you like.",
  hero: {
    title:
      "v0 writes what you ask for. WithSeismic Starter starts with the business built.",
    text: "Both leave you with React code you own. v0 generates a Next.js app from prompts, screenshots or Figma, pays for each message in credits and deploys to Vercel. WithSeismic Starter is a codebase with payments, admin and an editor already built and tested, extended with Claude Code on any host.",
    stats: [
      {
        value: "$30",
        label:
          "a user a month for v0 Plus: $30 of credits, plus $2 each day you use it",
      },
      {
        value: "$20",
        label:
          "a month per developer for Vercel Pro, as Hobby is for non-commercial use",
      },
      {
        value: "Day one",
        label:
          "billing, the admin, the store and the editor, already built and tested",
      },
    ],
  },
  rent: [
    {
      topic: "code",
      them: "Vercel doesn't own the generated code. It syncs with a private GitHub repository, and you can export it and deploy elsewhere.",
      us: "Your repository from day one, with billing, the admin, the editor and the store already built and tested.",
    },
    {
      topic: "members",
      them: "Databases come from the Vercel Marketplace, such as Supabase or Neon, each set up as a new account on that service.",
      us: "Your own Postgres on your own host, migrated with Drizzle. Back it up and move it as you like.",
    },
    {
      topic: "payments",
      them: "Stripe through the Vercel Marketplace: a sandbox first, then claimed into a new or existing Stripe account. Neither v0 nor Vercel names a fee on payments.",
    },
    {
      topic: "domain",
      them: "Deploys go to a Vercel project, with custom domains through Vercel. Vercel's Hobby plan is for personal or non-commercial use only.",
    },
    {
      topic: "roadmap",
      them: "Vercel's. Premium is closed to new users and being sunset, and new Free users get $5 of credits once rather than every month.",
    },
    {
      topic: "leaving",
      them: "Cancelling moves you to Free at the end of the period, and unused monthly credits don't carry over. The code stays in your repository.",
    },
  ],
  clips: ["page-editor", "agents", "billing"],
  rows: [
    {
      feature: "Generate UI from a prompt, a screenshot or Figma",
      note: "v0 turns prompts, screenshots, mockups and Figma designs into working code.",
      us: "partly",
      usText: "Your agent writes the code",
      them: "yes",
    },
    {
      feature: "From an idea to a deployed app with no setup",
      us: "partly",
      usText: "Deploy, then build",
      them: "yes",
      themText: "Deploys to Vercel",
    },
    {
      feature: "A preview link for every change",
      note: "In v0 each working branch gets a preview deployment with its own URL.",
      us: "partly",
      usText: "Page drafts; code previews depend on your host",
      them: "yes",
    },
    {
      feature: "Visual editing on the running site",
      us: "yes",
      usText: "The page editor",
      them: "yes",
      themText: "Design mode",
    },
    {
      feature: "Code in your own Git repository",
      us: "yes",
      them: "yes",
      themText: "Private GitHub repository",
    },
    {
      feature: "Payments in your own Stripe account",
      us: "yes",
      them: "yes",
      themText: "Claimed from a sandbox",
    },
    {
      feature: "An MCP server for outside agents",
      us: "yes",
      them: "yes",
      themText: "Chats and deploys",
    },
    {
      feature:
        "Billing, store, courses and newsletter built and tested before you start",
      us: "yes",
      them: "partly",
      themText: "Built from your prompts",
    },
    {
      feature: "Owners who don't code edit any page",
      us: "yes",
      usText: "In the editor",
      them: "partly",
      themText: "v0 CMS for content, in beta",
    },
    {
      feature: "The full experience on any host",
      us: "yes",
      usText: "Railway, or anywhere Docker Compose runs",
      them: "partly",
      themText: "Exports; previews need Vercel",
    },
  ],
  picks: {
    us: "you're comfortable directing Claude Code, want to start from payments, an admin, an editor and a store already built and tested, and want to host on Railway or anywhere Docker Compose runs.",
    them: "you want polished React and Next.js UI from a prompt, a screenshot or a Figma file, deployed to Vercel with a preview for every change, and you're happy building the rest of the product prompt by prompt.",
  },
  session: {
    ask: "Turn the pricing card from our v0 prototype into a block owners can drop on any page and edit.",
    steps: [
      "Read docs/handbook/42-hooks.md: page-editor blocks",
      "Edit packages/contracts/src/app/blocks.ts: defineAppBlock app_pricing_card, its props as a zod schema with an example",
      "Edit apps/web/src/app/blocks.tsx: the card's React view under the same name",
      "Extend apps/server/tests/integration/app-blocks.test.ts: a save with props the schema refuses is turned down",
      "Run pnpm verify: types, lint and tests pass",
    ],
    result:
      "Done. The card is in the page editor's Insert tab under Your blocks, with a Style panel made from its props, and it renders on the server and in the browser like the built-in blocks. Agents can place it too.",
  },
  switching: [
    {
      title: "Start from your repository",
      text: "Your v0 code is already in your GitHub repository. It's React and Tailwind, like WithSeismic Starter's web app, so your agent can move the components you want across.",
      icon: "code",
    },
    {
      title: "Make pages editable",
      text: "Sections owners should change become page-editor blocks: a zod schema and a React view, with a Style panel made from the schema.",
      icon: "pen",
    },
    {
      title: "Bring the data",
      text: "Export from the Supabase or Neon database v0 set up. Your agent maps the tables into Drizzle migrations in packages/db.",
      icon: "database",
    },
    {
      title: "Keep your payments",
      text: "A Stripe account claimed from v0 is yours, so customers and subscriptions stay in it.",
      icon: "card",
    },
  ],
  faqs: [
    {
      question: "v0 also gives me code I own. What's different?",
      answer:
        "Where you start. v0 generates what you ask for, a message at a time, on credits. WithSeismic Starter starts with payments, an admin, an editor, courses, a newsletter and a store already built, each with tests and a handbook page.",
    },
    {
      question: "Do I have to host on Vercel?",
      answer:
        "v0 deploys to Vercel, and its docs say you can export the code and deploy elsewhere, though previews and deployments need a Vercel project. Vercel's Hobby plan is for personal or non-commercial use, and Pro is $20 a month per developer. WithSeismic Starter deploys with Railway's one-click template, or anywhere Docker Compose runs.",
    },
    {
      question: "How do v0's credits work?",
      answer:
        "Each message is paid for in credits, by model and tokens used. Plus includes $30 of credits a user a month, plus $2 each day you use it. Monthly credits expire after 65 days, and generation pauses when they run out.",
    },
    {
      question: "Do I need to know how to code?",
      answer:
        "You need to be comfortable directing an agent like Claude Code and checking what it did. The tests and the handbook make that safer. If you'd rather build by prompt, screenshot or Figma file and see the result straight away, v0 fits better.",
    },
    {
      question: "When is v0 the better choice?",
      answer:
        "When you want polished React and Next.js UI from a prompt, a screenshot or a Figma file, deployed to Vercel with a preview for every change, and you're happy building the rest of the product prompt by prompt.",
    },
  ],
  sources: [
    {
      label: "v0's pricing",
      href: "https://v0.app/pricing",
      read,
    },
    {
      label: "v0's docs on pricing and credits",
      href: "https://v0.app/docs/pricing",
      read,
    },
    {
      label: "v0's docs, full text (Design mode, CMS, MCP, Vercel)",
      href: "https://v0.app/docs/llms.txt",
      read,
    },
    {
      label: "v0's FAQs",
      href: "https://v0.app/docs/faqs",
      read,
    },
    {
      label: "v0's docs on GitHub",
      href: "https://v0.app/docs/github",
      read,
    },
    {
      label: "v0's docs on deployments",
      href: "https://v0.app/docs/deployments",
      read,
    },
    {
      label: "v0's docs on databases",
      href: "https://v0.app/docs/databases",
      read,
    },
    {
      label: "v0's docs on Figma",
      href: "https://v0.app/docs/figma",
      read,
    },
    {
      label: "Vercel on Stripe in the Marketplace and v0",
      href: "https://vercel.com/changelog/stripe-is-now-generally-available-on-the-marketplace-and-v0",
      read,
    },
    {
      label: "Vercel's pricing",
      href: "https://vercel.com/pricing",
      read,
    },
    {
      label: "Vercel's docs on the Hobby plan",
      href: "https://vercel.com/docs/plans/hobby",
      read,
    },
    {
      label: "Vercel's terms",
      href: "https://vercel.com/legal/terms",
      read,
    },
  ],
  alternatives: {
    bestFor: "React UI from a prompt",
    reasons: [
      {
        title: "Credits on every message",
        text: "Each v0 message is paid for in credits by model and tokens, and generation pauses when they run out.",
      },
      {
        title: "Commercial hosting costs extra",
        text: "Vercel's free Hobby plan is for personal or non-commercial use, and Pro costs $20 a month per developer.",
      },
      {
        title: "Credits expire",
        text: "Monthly credits expire after 65 days, and bought credits need an active paid plan to use.",
      },
      {
        title: "Free credits cut back",
        text: "New Free users get $5 of credits once, while existing Free users keep $5 a month.",
      },
    ],
    others: ["lovable", "bolt", "bubble"],
  },
};
