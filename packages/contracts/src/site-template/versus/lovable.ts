// WithSeismic Starter versus Lovable (PRD 115). Lovable's facts are from
// docs/market/creators-ai.md ("Lovable", researched 2026-12-03); each
// one's source is below.
import type { Competitor } from "./types.js";

const read = "2026-12-03";

export const lovable: Competitor = {
  key: "lovable",
  name: "Lovable",
  group: "builders",
  icon: "sparkles",
  what: "An AI builder that writes and hosts apps from a prompt, on Lovable Cloud.",
  title: "WithSeismic Starter vs Lovable",
  description:
    "Lovable and WithSeismic Starter compared: both build with AI. One generates an app from prompts on credits; one starts from a tested business codebase you own.",
  hero: {
    title: "Start from a tested business, not a blank prompt.",
    text: "Both are AI-assisted ways to build. Lovable generates an app from prompts on a credit balance. WithSeismic Starter is a best-practice codebase with payments, admin and an editor already built and tested, extended with Claude Code.",
    stats: [
      {
        value: "$25",
        label:
          "a month for Lovable Pro: 100 credits for building, Cloud hosting and AI in your app",
      },
      {
        value: "$0",
        label: "a change when owners edit pages here, in the editor",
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
      them: "You own the code, synced two ways with your own repository on one branch. Editing and downloading code need Pro or above.",
      us: "Your repository from day one, with billing, the admin, the editor and the store already built and tested.",
    },
    {
      topic: "members",
      them: "Lovable Cloud runs on Supabase, managed by Lovable. The database exports as an SQL dump, up to 5 GB, once a day.",
      us: "Your own Postgres on your own host, migrated with Drizzle. Back it up and move it as you like.",
    },
    {
      topic: "payments",
      them: "Built-in payments: Lovable creates the Paddle or Stripe account. Paddle is merchant of record at 5% + 50¢.",
      us: "Your own payment setup from the start — direct Stripe, Stripe Managed Payments (MoR), Paddle, Lemon Squeezy, or Whop — with refunds, orders, and Customer Portal built in.",
    },
    {
      topic: "roadmap",
      them: "Lovable's. Since 18 Jun 2026 one credit balance pays for building, Cloud hosting and AI inside your app.",
      us: "Yours. Building and hosting are paid for separately, and you take new features from WithSeismic Starter when you want them.",
    },
    {
      topic: "design",
      them: "Inline text edits are free up to 100 per account. Other visual changes cost credits like any build message.",
      us: "Owners edit pages, styles and copy in the editor at no cost per change, and publish without a deploy.",
    },
    {
      topic: "leaving",
      them: "Cloud apps pause when credits run out. Paddle subscriptions don't move if you switch payment provider.",
    },
  ],
  clips: ["admin-panel", "billing", "page-editor"],
  rows: [
    {
      feature: "From an idea to a running app with no setup",
      note: "Lovable builds the frontend, backend, auth and storage from chat.",
      us: "partly",
      usText: "Deploy, then build",
      them: "yes",
    },
    {
      feature: "Start free, with hosting included",
      us: "partly",
      usText: "Railway Hobby, from $5 a month",
      them: "yes",
      themText: "Free plan, free hosting",
    },
    {
      feature: "Sales tax handled for you",
      note: "Both support Merchant of Record tax remittance; here physical goods or mixed carts automatically fall back to standard Stripe.",
      us: "yes",
      usText: "Stripe Managed Payments, Paddle, Lemon Squeezy, or Whop",
      them: "yes",
      themText: "With Paddle",
    },
    {
      feature: "Security checks before publishing",
      note: "Lovable runs checks, dependency review, an SBOM and Aikido pen testing on all plans.",
      us: "partly",
      usText: "Server checks, tests, audit log",
      them: "yes",
    },
    {
      feature: "A catalogue of connectors",
      us: "partly",
      usText: "Webhooks and your own code",
      them: "yes",
    },
    {
      feature: "Single sign-on and an audit log",
      us: "yes",
      usText: "Okta, Google, Entra",
      them: "yes",
    },
    {
      feature:
        "Billing, store, courses and newsletter built and tested before you start",
      us: "yes",
      them: "partly",
      themText: "Built from your prompts",
    },
    {
      feature: "Refunds and orders run in the app",
      us: "yes",
      them: "partly",
      themText: "In Stripe or Paddle",
    },
    {
      feature: "Owners change pages at no cost per edit",
      us: "yes",
      them: "partly",
      themText: "100 free text edits",
    },
    {
      feature: "Hosting billed apart from building",
      us: "yes",
      them: "no",
      themText: "One credit balance",
    },
    {
      feature: "Code in your own Git repository",
      us: "yes",
      them: "yes",
      themText: "Two-way sync",
    },
    {
      feature: "An MCP server for outside agents",
      us: "yes",
      them: "yes",
      themText: "All plans",
    },
  ],
  picks: {
    us: "you're comfortable directing Claude Code and want to start from tested payments, admin and an editor, want hosting, data and your Stripe account kept apart from any credit balance, and want owners who don't code to edit the site without spending credits.",
    them: "you want to go from an idea to a hosted app today without setting anything up, you'd rather describe changes than read code and a credit balance suits how you work, or you want free starter hosting and built-in connectors out of the box.",
  },
  cost: [
    {
      name: "Lovable Pro, Paddle",
      plan: "Pro with 100 credits, billed yearly, taking payments through Paddle",
      monthly: 21,
      percent: 5,
      perOrder: 0.5,
      note: "Paddle as merchant of record at 5% + 50¢ (a flat 10% on orders under $10), handling sales tax; we assume no card fee on top. Credits past the first 100 and Cloud usage aren't counted.",
    },
    {
      name: "Lovable Pro, Stripe",
      plan: "Pro with 100 credits, billed yearly, taking payments through Stripe",
      monthly: 21,
      percent: 3.6,
      perOrder: 0.3,
      note: "Stripe's 2.9% + 30¢ a card and 0.7% for Stripe Billing, as here. Credits past the first 100 and Cloud usage aren't counted.",
    },
  ],
  session: {
    ask: "Add a reports endpoint our customers' scripts can call, only on plans with API access, and prove the Free plan is refused.",
    steps: [
      "Read docs/handbook/42-hooks.md",
      "Read packages/contracts/src/billing.ts: plans and entitlements",
      'Edit apps/server/src/app/index.ts: GET /api/app/reports behind requireEntitlement("apiAccess")',
      "Add a test beside apps/server/tests/integration/hooks-jobs.test.ts: Pro gets 200, Free gets 403",
      "Run pnpm verify: types, lint and tests pass",
    ],
    result:
      "Done. The route joins the API's OpenAPI document, and the plan check runs on the server from the session, never from the request. Which plans include it is one line in billing.ts.",
  },
  switching: [
    {
      title: "Start from your repository",
      text: "Your Lovable code is already in your Git repository, and disconnecting keeps its history. It's React, so your agent can move the screens you want into WithSeismic Starter's app, which also uses TanStack Router.",
      icon: "code",
    },
    {
      title: "Bring the data",
      text: "Export the Cloud database as an SQL dump, up to 5 GB once a day, and download storage files separately. Your agent maps the tables into Drizzle migrations in packages/db.",
      icon: "database",
    },
    {
      title: "Set up auth and secrets again",
      text: "Auth, secrets and outside services are set up again on the new host. Moving existing users is a script your agent writes; people can then sign in with an emailed link.",
      icon: "key",
    },
    {
      title: "Keep your payments",
      text: "On Stripe, claim the account and keep its subscriptions, or remove your own key from the old functions so they stop charging. Paddle subscriptions stay with Paddle and don't move.",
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
      question: "Isn't WithSeismic Starter just another AI builder?",
      answer:
        "No. It's a codebase, not a hosted builder. You build with Claude Code or any agent you like, and no AI model runs on WithSeismic Starter's servers. What you start from is a typed, tested business core with a handbook page for every part.",
    },
    {
      question: "Do I need to know how to code?",
      answer:
        "You need to be comfortable directing an agent like Claude Code and checking what it did. The tests and the handbook make that safer. If you'd rather describe what you want and never see the code, Lovable fits better.",
    },
    {
      question: "What about a cofounder who doesn't code?",
      answer:
        "They run the site from the editor and the admin: pages, styles, products, orders, courses and the newsletter, with no credits spent and no deploy.",
    },
    {
      question: "Both have MCP servers. What's different?",
      answer:
        "Lovable's MCP server lets outside agents create projects and prompt Lovable's own agent. In WithSeismic Starter your agent works directly on the code and database you own, and the live site's tools are there for content and data.",
    },
    {
      question: "When is Lovable the better choice?",
      answer:
        "When you want to go from an idea to a hosted app today without setting anything up, when you'd rather describe changes than read code, or when you want free starter hosting and built-in connectors.",
    },
  ],
  sources: [
    {
      label: "Lovable's pricing",
      href: "https://lovable.dev/pricing",
      read,
      fees: true,
    },
    {
      label: "Lovable's docs on subscription plans",
      href: "https://docs.lovable.dev/introduction/subscription-plans",
      read,
      fees: true,
    },
    {
      label: "Lovable's docs on payments",
      href: "https://docs.lovable.dev/features/payments",
      read,
      fees: true,
    },
    {
      label: "Lovable's docs on plans and credits",
      href: "https://docs.lovable.dev/introduction/plans-and-credits",
      read,
    },
    {
      label: "Lovable's docs on credits and usage",
      href: "https://docs.lovable.dev/introduction/credits-and-usage",
      read,
    },
    {
      label: "Lovable's docs on Cloud",
      href: "https://docs.lovable.dev/features/cloud",
      read,
    },
    {
      label: "Lovable's docs on design",
      href: "https://docs.lovable.dev/features/design",
      read,
    },
    {
      label: "Lovable's docs on Stripe",
      href: "https://docs.lovable.dev/integrations/stripe",
      read,
    },
    {
      label: "Lovable's docs on GitHub",
      href: "https://docs.lovable.dev/integrations/github",
      read,
    },
    {
      label: "Lovable's docs on its MCP server",
      href: "https://docs.lovable.dev/integrations/lovable-mcp-server",
      read,
    },
    {
      label: "Lovable's changelog",
      href: "https://docs.lovable.dev/changelog",
      read,
    },
    {
      label: "Lovable's terms",
      href: "https://lovable.dev/terms",
      read,
    },
  ],
  alternatives: {
    bestFor: "An app from a prompt",
    reasons: [
      {
        title: "One balance for everything",
        text: "Since 18 June 2026 one credit balance pays for building, Cloud hosting and AI inside your app.",
      },
      {
        title: "Apps pause without credits",
        text: "Lovable Cloud apps pause when credits run out.",
      },
      {
        title: "Visual changes cost credits",
        text: "Beyond 100 free inline text edits, visual changes cost credits like any build message.",
      },
      {
        title: "Paddle subscriptions stay put",
        text: "Paddle subscriptions don't move if you switch payment provider.",
      },
    ],
    others: ["bolt", "v0", "bubble"],
  },
  footer: true,
};
