// WithSeismic Starter versus Bolt (PRD 115, part B). The facts are from
// docs/market/versus-part-b.md (section 5, read 2026-12-09); each one's source
// is below. Bolt takes no cut of checkout (payments go through your own Stripe
// key), so there are no fees to chart.
import type { Competitor } from "./types.js";

const read = "2026-12-09";

export const bolt: Competitor = {
  key: "bolt",
  name: "Bolt",
  group: "builders",
  icon: "rocket",
  what: "An AI builder from StackBlitz that writes apps from a prompt on tokens and hosts them on Bolt Cloud.",
  title: "WithSeismic Starter vs Bolt",
  description:
    "Bolt and WithSeismic Starter compared: both build with AI and leave the code with you. One prompts a new app on a token balance and hosts it on Bolt Cloud; one starts from a tested business codebase you own.",
  hero: {
    title:
      "Prompt a new app on Bolt, or start from one already built and tested.",
    text: "Both are AI-assisted ways to build, and both leave the code in your hands. Bolt writes an app from your prompts on a token balance and hosts it on Bolt Cloud. WithSeismic Starter is a codebase with payments, admin and an editor already built and tested, extended with Claude Code.",
    stats: [
      {
        value: "$25",
        label:
          "a month for Bolt Pro with 10M tokens, or $18 a month billed yearly",
      },
      {
        value: "1M",
        label:
          "web requests a month on Pro hosting, then pay as you go up to your cap",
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
      them: "All code made with Bolt is yours, for commercial use too. It syncs with a private GitHub repository, or downloads as a zip.",
      us: "Your repository from day one, with billing, the admin, the editor and the store already built and tested.",
    },
    {
      topic: "members",
      them: "Bolt Database is Postgres run by Bolt, on Supabase. Table rows export, and on Pro or Teams you can claim it into your own Supabase account.",
      us: "Your own Postgres on your own host, migrated with Drizzle. Back it up and move it as you like.",
    },
    {
      topic: "payments",
      them: "Your own Stripe secret key, with Supabase or Bolt Database and edge functions. Bolt names no fee of its own.",
    },
    {
      topic: "domain",
      them: "Every project gets a .bolt.host address. A custom domain needs a paid plan, and it doesn't move with a transferred project.",
    },
    {
      topic: "roadmap",
      them: "Bolt's. It retired its v1 Agent on 3 August 2026 and ended Bolt Forge on 30 November 2026, without converting unused Forge usage to tokens.",
    },
    {
      topic: "leaving",
      them: "Cancelling moves you to Free at the end of the period, and you lose all allocated tokens. Free hosting stops a site at its monthly cap until the reset.",
    },
  ],
  clips: ["billing", "sign-in", "deploy"],
  rows: [
    {
      feature: "From an idea to a running app with no setup",
      note: "Bolt's projects come with hosting, a database, sign-in, server functions and storage.",
      us: "partly",
      usText: "Deploy, then build",
      them: "yes",
    },
    {
      feature: "Start free, with hosting included",
      us: "partly",
      usText: "Railway Hobby, from $5 a month",
      them: "yes",
      themText: "Free plan, capped hosting",
    },
    {
      feature: "Phone apps for iOS and Android",
      note: "Bolt builds phone apps with Expo. Publishing needs the EAS CLI and Apple and Google developer accounts.",
      us: "partly",
      usText: "Your site on their home screen, with notifications",
      them: "yes",
      themText: "With Expo",
    },
    {
      feature: "Security checks before publishing",
      note: "Bolt reviews security when you publish, and paid plans get an audit that uses no tokens.",
      us: "partly",
      usText: "Server checks, tests, audit log",
      them: "yes",
    },
    {
      feature: "Code in your own Git repository",
      us: "yes",
      them: "yes",
      themText: "GitHub sync, private by default",
    },
    {
      feature: "Payments in your own Stripe account",
      us: "yes",
      them: "yes",
      themText: "Your own key",
    },
    {
      feature:
        "Billing, store, courses and newsletter built and tested before you start",
      us: "yes",
      them: "partly",
      themText: "Built from your prompts",
    },
    {
      feature: "Owners change pages at no cost per edit",
      us: "yes",
      usText: "In the editor",
      them: "partly",
      themText: "Visual edits cost tokens to save",
    },
  ],
  picks: {
    us: "you're comfortable directing Claude Code and want to start from tested payments, admin and an editor, want your database and Stripe account on a host you choose, and want owners who don't code to edit the site without spending tokens.",
    them: "you want to go from an idea to a hosted app today without setting anything up, like a free plan with hosting to try ideas on, or want phone apps through Expo from the same chat.",
  },
  switching: [
    {
      title: "Start from your repository",
      text: "Bolt commits each working change to your GitHub repository, or you download the project as a zip. Your agent moves the screens you want into WithSeismic Starter's React app.",
      icon: "code",
    },
    {
      title: "Bring the data",
      text: "Export Bolt Database's table rows, or claim the database into your own Supabase account on Pro. Your agent maps the tables into Drizzle migrations in packages/db.",
      icon: "database",
    },
    {
      title: "Set up sign-in again",
      text: "Sign-in and secrets are set up again on the new host. Moving existing users is a script your agent writes; people can then sign in with an emailed link.",
      icon: "key",
    },
    {
      title: "Keep your payments",
      text: "Bolt uses your own Stripe secret key, so customers and subscriptions are already in your Stripe account and stay there.",
      icon: "card",
    },
  ],
  faqs: [
    {
      question: "Isn't WithSeismic Starter just another AI builder?",
      answer:
        "No. It's a codebase, not a hosted builder. You build with Claude Code or any agent you like, and no AI model runs on WithSeismic Starter's servers. What you start from is a typed, tested business core with a handbook page for every part.",
    },
    {
      question: "Bolt says the code is mine. What's different?",
      answer:
        "It is: Bolt says code made with it is yours to use commercially, synced to GitHub or downloaded as a zip. The difference is where you start. Bolt starts from your prompt. WithSeismic Starter starts from payments, an admin, an editor, courses and a store already built, with tests and a handbook page for each part.",
    },
    {
      question: "Do I need to know how to code?",
      answer:
        "You need to be comfortable directing an agent like Claude Code and checking what it did. The tests and the handbook make that safer. If you'd rather describe what you want and never see the code, Bolt fits better.",
    },
    {
      question: "What happens to a Bolt site if I stop paying?",
      answer:
        "You move to Free at the end of the period and lose your tokens. Published custom-domain sites stay online but can't be republished, and Free hosting takes a site offline at its monthly cap until the reset.",
    },
    {
      question: "When is Bolt the better choice?",
      answer:
        "When you want to go from an idea to a hosted app today without setting anything up, want a free plan with hosting to try ideas on, or want phone apps through Expo from the same chat.",
    },
  ],
  sources: [
    {
      label: "Bolt's pricing",
      href: "https://bolt.new/pricing",
      read,
    },
    {
      label: "Bolt's help on billing",
      href: "https://support.bolt.new/account-and-subscription/billing",
      read,
    },
    {
      label: "Bolt's help on tokens",
      href: "https://support.bolt.new/account-and-subscription/tokens",
      read,
    },
    {
      label: "Bolt's help on hosting",
      href: "https://support.bolt.new/bolt-cloud/hosting",
      read,
    },
    {
      label: "Bolt's help on hosting plans",
      href: "https://support.bolt.new/bolt-cloud/hosting/plans",
      read,
    },
    {
      label: "Bolt's help on Bolt Database",
      href: "https://support.bolt.new/cloud/database",
      read,
    },
    {
      label: "Bolt's help on claiming a database in Supabase",
      href: "https://support.bolt.new/bolt-cloud/database/advanced",
      read,
    },
    {
      label: "Bolt's help on Stripe",
      href: "https://support.bolt.new/integrations/stripe",
      read,
    },
    {
      label: "Bolt's help on Git",
      href: "https://support.bolt.new/integrations/git",
      read,
    },
    {
      label: "Bolt's help on Expo",
      href: "https://support.bolt.new/integrations/expo",
      read,
    },
    {
      label: "Bolt's help on projects and files",
      href: "https://support.bolt.new/managing-projects/projects-files",
      read,
    },
    {
      label: "Bolt's help on commercial use",
      href: "https://support.bolt.new/account/corporate-commercial",
      read,
    },
    {
      label: "Bolt's release notes",
      href: "https://support.bolt.new/release-notes.md",
      read,
    },
    {
      label: "Supabase on the Bolt Cloud launch",
      href: "https://supabase.com/blog/bolt-cloud-launch",
      read,
    },
  ],
  alternatives: {
    bestFor: "Prompted apps, hosted for you",
    reasons: [
      {
        title: "Tokens don't last",
        text: "Paid plans' tokens roll over for two months, and cancelling loses all allocated tokens.",
      },
      {
        title: "Free sites go offline",
        text: "Free hosting has a hard cap of 333,333 requests a month, and sites stay offline until it resets.",
      },
      {
        title: "Features come and go",
        text: "Bolt ended its Forge preview on 30 November 2026 and closed its $9 Lite plan to new subscribers.",
      },
      {
        title: "Edits cost tokens",
        text: "Visual edits in the preview are free to make, but saving them uses tokens.",
      },
    ],
    others: ["lovable", "v0", "bubble"],
  },
};
