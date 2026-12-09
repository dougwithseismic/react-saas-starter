// WithSeismic Starter versus Bubble (PRD 115, part B). The facts are from
// docs/market/versus-part-b.md (section 5, read 2026-12-09); each one's source
// is below. Bubble takes no cut of checkout (payments go through your own
// Stripe keys), so there are no fees to chart.
import type { Competitor } from "./types.js";

const read = "2026-12-09";

export const bubble: Competitor = {
  key: "bubble",
  name: "Bubble",
  group: "builders",
  icon: "layers",
  what: "A visual no-code builder for web and native mobile apps, hosted on Bubble.",
  title: "WithSeismic Starter vs Bubble",
  description:
    "Bubble or WithSeismic Starter for building an app: a visual builder on Bubble's servers, or a tested codebase you own. What you rent and what you own, row by row, and how to move over.",
  hero: {
    title: "Build visually on Bubble, or own every line here.",
    text: "Both get a business app running without writing it all yourself. On Bubble you build in a visual editor, Bubble hosts the app, and it can't be exported as code. WithSeismic Starter is a codebase with payments, admin and an editor already built and tested, in your own repository, extended with Claude Code.",
    stats: [
      {
        value: "$32",
        label:
          "a month for Bubble's web Starter plan billed yearly, or $39 monthly",
      },
      {
        value: "175K",
        label: "workload units a month on Starter, then $0.30 per 1,000",
      },
      {
        value: "100%",
        label: "of the code, the data and the Stripe account in your name here",
      },
    ],
  },
  rent: [
    {
      topic: "code",
      them: "Bubble keeps ownership of the code behind your app, and there's no way to export it as code. The app's JSON can't run outside Bubble.",
    },
    {
      topic: "members",
      them: "Your data, exported one data type at a time as CSV or JSON. Files come out as links, and user passwords don't export.",
    },
    {
      topic: "payments",
      them: "Your own Stripe account through Bubble's Stripe plugin, with no Bubble fee on the pricing page. The plugin supports fixed tax rates only.",
    },
    {
      topic: "domain",
      them: "A custom domain needs Starter or above. The Free plan is a development version only.",
    },
    {
      topic: "roadmap",
      them: "Bubble's. The web Starter plan rose from $29 to $32 a month on yearly billing on 20 October 2026, and existing apps move at renewal.",
    },
    {
      topic: "leaving",
      them: "The app stays on Bubble. Its MCP can help an agent recreate it in code, without a promise of perfect fidelity, and API keys are copied by hand.",
    },
  ],
  clips: ["billing", "organisations", "admin-panel"],
  rows: [
    {
      feature: "Nothing to host or keep running",
      note: "Bubble runs the app, and its workload units pay for the server resources.",
      us: "no",
      usText: "You host it, on Railway or anywhere",
      them: "yes",
    },
    {
      feature: "Generate a new app from a prompt",
      note: "Bubble's Agent generates a new app without spending AI credits.",
      us: "no",
      usText: "Your agent builds on the code",
      them: "yes",
    },
    {
      feature: "Native iOS and Android apps in the stores",
      note: "Bubble publishes to the App Store and Google Play from its editor, generally available since 12 November 2026.",
      us: "partly",
      usText: "Your site on their home screen, with notifications",
      them: "yes",
      themText: "On a paid plan",
    },
    {
      feature: "Build features without reading code",
      us: "partly",
      usText: "Owners edit pages; features need an agent",
      them: "yes",
      themText: "Visual editor",
    },
    {
      feature: "Branches and restoring an earlier version",
      us: "yes",
      usText: "Git, and a version for every publish",
      them: "yes",
      themText: "Branches from Growth",
    },
    {
      feature: "An MCP server for your own agent",
      us: "yes",
      them: "yes",
      themText: "In beta, every plan",
    },
    {
      feature:
        "Billing, store, courses and newsletter built and tested before you start",
      us: "yes",
      them: "partly",
      themText: "Built by you in the editor",
    },
    {
      feature: "Sales tax worked out at checkout",
      us: "yes",
      usText: "Stripe Tax, when switched on",
      them: "partly",
      themText: "Fixed rates in the Stripe plugin",
    },
    {
      feature: "Code in your own Git repository",
      us: "yes",
      them: "no",
      themText: "No code export",
    },
    {
      feature: "Runs on any host",
      us: "yes",
      usText: "Railway, or anywhere Docker Compose runs",
      them: "no",
      themText: "Only on Bubble",
    },
    {
      feature: "Members' passwords come with you",
      us: "yes",
      usText: "In your own database",
      them: "no",
      themText: "Not exported",
    },
  ],
  picks: {
    us: "you're comfortable directing Claude Code, want the code, the data and the Stripe account in your name, and want payments, an admin and an editor already built and tested rather than assembled in a visual editor.",
    them: "you want to build an app visually without touching code or servers, want native iOS and Android apps from the same editor, and are happy for the app to live on Bubble.",
  },
  session: {
    ask: "Let customers on Pro go past 10,000 API calls a month and pay for the extra, instead of being refused.",
    steps: [
      "Read docs/handbook/20-billing.md: plans, seats and usage",
      "Edit packages/contracts/src/billing.ts: Pro's apiCalls allowance keeps 10,000 calls and pays as it goes past them",
      "Read apps/server/src/modules/billing/usage.ts: how a call is counted and reported to Stripe",
      "Leave you a note to create Pro's usage-based price in Stripe and set STRIPE_USAGE_PRICE_PRO",
      "Extend apps/server/tests/integration/usage.test.ts: past 10,000, Pro is counted, not refused",
      "Run pnpm verify: types, lint and tests pass",
    ],
    result:
      "Done. Calls past 10,000 are counted and reported to Stripe's meter, members see usage and the projected overage on the Billing tab, and owners hear at 80% and 100%. The allowance is one line in billing.ts, and Pro's usage price is one variable.",
  },
  switching: [
    {
      title: "Bring the data",
      text: "Export each data type from Bubble as CSV or JSON. Your agent maps them into Drizzle migrations in packages/db and loads the rows. Files come out as links, so download them while the Bubble app is still live.",
      icon: "database",
    },
    {
      title: "Rebuild the screens in code",
      text: "Bubble doesn't export an app as code, so the screens and workflows are rebuilt. Bubble's MCP can help your agent recreate them, without a promise of perfect fidelity, and payments, the admin and sign-in are already here.",
      icon: "code",
    },
    {
      title: "Move your members",
      text: "User passwords don't export from Bubble. Moving the accounts is a script your agent writes; people then sign in with an emailed link or set a new password.",
      icon: "users",
    },
    {
      title: "Keep your payments",
      text: "Bubble's Stripe plugin runs on your own Stripe keys, so customers and subscriptions are already in your Stripe account and stay there.",
      icon: "card",
    },
  ],
  faqs: [
    {
      question: "Can I export my Bubble app as code?",
      answer:
        "No. Bubble says there's no way to export an app as code, and its app JSON can't run outside Bubble. Your data exports as CSV or JSON. In WithSeismic Starter the code is in your own Git repository from the start.",
    },
    {
      question: "Do I need to know how to code?",
      answer:
        "You need to be comfortable directing an agent like Claude Code and checking what it did. The tests and the handbook make that safer. If you want to build every screen visually and never see code, Bubble fits better.",
    },
    {
      question: "Does WithSeismic Starter make phone apps?",
      answer:
        "Not for the app stores. Members add the site to their home screen, where it opens like an app with a tab bar and can show their notifications. Bubble publishes native iOS and Android apps from its editor on a paid plan.",
    },
    {
      question: "What are workload units?",
      answer:
        "Bubble's measure of the server resources your app uses. Starter includes 175,000 a month, Growth 250,000 and Team 500,000, and past that it's $0.30 per 1,000. Here you pay your host for the server you run.",
    },
    {
      question: "When is Bubble the better choice?",
      answer:
        "When you want to build an app visually without touching code or servers, want native iOS and Android apps from the same editor, and are happy for the app to live on Bubble.",
    },
  ],
  sources: [
    {
      label: "Bubble's pricing",
      href: "https://bubble.io/pricing",
      read,
    },
    {
      label: "Bubble's plan comparison",
      href: "https://bubble.io/pricing/compare",
      read,
    },
    {
      label: "Bubble's help on pricing and plans",
      href: "https://bubble.io/support/en/articles/10845711-pricing-and-plans",
      read,
    },
    {
      label: "Bubble's manual on pricing plans",
      href: "https://manual.bubble.io/account-and-marketplace/account-and-billing/pricing-plans",
      read,
    },
    {
      label: "Bubble's manual on its Stripe plugin",
      href: "https://manual.bubble.io/core-resources/bubble-made-plugins/stripe",
      read,
    },
    {
      label: "Bubble's manual on app and data ownership",
      href: "https://manual.bubble.io/account-and-marketplace/application-and-data-ownership",
      read,
    },
    {
      label: "Bubble's help on exporting your app",
      href: "https://bubble.io/support/en/articles/18337497-exporting-your-bubble-app",
      read,
    },
    {
      label: "Bubble on Agent 2 and the new Starter price",
      href: "https://bubble.io/blog/agent-2",
      read,
    },
    {
      label: "Bubble on native mobile, generally available",
      href: "https://bubble.io/blog/native-mobile-ga/",
      read,
    },
    {
      label: "Bubble's December 2026 community update",
      href: "https://forum.bubble.io/t/monthly-community-update-december-2026/403800",
      read,
    },
  ],
  alternatives: {
    bestFor: "Visual apps without code",
    reasons: [
      {
        title: "No code export",
        text: "Bubble says there's no way to export an app as code, and its app JSON can't run outside Bubble.",
      },
      {
        title: "Starter price went up",
        text: "The web Starter plan rose from $29 to $32 a month on yearly billing on 20 October 2026, with existing apps moving at renewal.",
      },
      {
        title: "Usage on a meter",
        text: "Each plan includes a set number of workload units, and Starter, Growth and Team pay $0.30 per 1,000 past them.",
      },
      {
        title: "Passwords stay behind",
        text: "Bubble's data export leaves out user passwords.",
      },
    ],
    others: ["lovable", "bolt", "v0", "webflow"],
  },
};
