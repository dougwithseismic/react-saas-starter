// WithSeismic Starter versus Webflow (PRD 115). Webflow's facts are from
// docs/market/sites-commerce.md ("Webflow", researched 2026-12-03); each
// one's source is below.
import type { Competitor } from "./types.js";

const read = "2026-12-03";

export const webflow: Competitor = {
  key: "webflow",
  name: "Webflow",
  group: "sites",
  icon: "layers",
  what: "A visual site builder with a CMS, a store and managed hosting, on Webflow.",
  title: "WithSeismic Starter vs Webflow",
  description:
    "Webflow and WithSeismic Starter side by side: design, hosting, members, payments and who owns the code. Where Webflow wins, and when the Starter fits better.",
  hero: {
    title: "Own the site, the members and the code, and still edit in place.",
    text: "Webflow is a strong visual builder on managed hosting. WithSeismic Starter is a codebase you own, with members, payments and a store on your own Stripe, edited in place by people who don't code and extended with Claude Code.",
    stats: [
      {
        value: "0%",
        label: "taken from your sales here, on top of Stripe's own fees",
      },
      {
        value: "2%",
        label:
          "Webflow's cut of every sale on Ecommerce Standard, on top of the card fee",
      },
      {
        value: "100%",
        label: "of the code, the members and the Stripe account in your name",
      },
    ],
  },
  rent: [
    {
      topic: "code",
      them: "Code export needs a paid Workspace plan. Dynamic CMS pages aren't exported, and exported forms stop working.",
      us: "Every line, in your own Git repository under an MIT licence. Change any of it, with Claude Code or by hand.",
    },
    {
      topic: "members",
      them: "User Accounts, Webflow's memberships, were switched off on 29 Jan 2026. Webflow points you to partners such as Memberstack and Outseta.",
      us: "Sign-in, plans, paywalls and members' pages, with every member in your own Postgres database.",
    },
    {
      topic: "payments",
      them: "Ecommerce Standard adds a 2% Webflow fee on top of Stripe or PayPal. Plus and Advanced add none.",
      us: "Your own Stripe account with no cut. Plans, the store and refunds all run through it.",
    },
    {
      topic: "domain",
      them: "Cancel a Site plan and the custom domain is removed and the site unpublished at the end of the billing period.",
      us: "Your domain points at your host, and the newsletter sends from it through your own Resend or Amazon SES.",
    },
    {
      topic: "roadmap",
      them: "Webflow's. Logic was switched off in Jun 2025, and the prices set in May 2026 reach existing sites at renewal.",
      us: "Yours. Nothing changes your copy unless you bring it in, and you take new features from WithSeismic Starter when you want them.",
    },
    {
      topic: "design",
      them: "Class-based visual styling, code components on the canvas, and Interactions that run on GSAP.",
      us: "Layers, site-wide styles and hover, press and scroll effects. Less design depth than Webflow, in code you own.",
    },
    {
      topic: "leaving",
      them: "Static HTML and CSS export on Core or above. CMS collections export as CSV, one at a time.",
    },
  ],
  clips: ["page-editor", "paywalls", "hooks"],
  rows: [
    {
      feature: "Visual CSS control without code",
      note: "Webflow styles with classes on a visual canvas.",
      us: "partly",
      usText: "Layers and site styles",
      them: "yes",
    },
    {
      feature: "Animation and interactions",
      note: "Webflow's Interactions run on GSAP, which it made free for everyone in Apr 2025.",
      us: "partly",
      usText: "Hover, press and scroll",
      them: "yes",
    },
    {
      feature: "Managed hosting that scales on its own",
      note: "Webflow runs a Cloudflare CDN with automatic scaling and unlimited backups.",
      us: "partly",
      usText: "You run it on Railway or Docker",
      them: "yes",
    },
    {
      feature: "Publishing workflows and page branching",
      us: "partly",
      usText: "Previews, schedules, history",
      them: "yes",
      themText: "Team plan, $2,500 a month",
    },
    {
      feature: "Machine translation built in",
      note: "WithSeismic Starter's translations are drafted by you or your agent.",
      us: "partly",
      usText: "Your agent drafts",
      them: "yes",
      themText: "Localize, from $9 a month",
    },
    {
      feature: "Members, sign-in and members-only pages",
      us: "yes",
      them: "no",
      themText: "Partners since Jan 2026",
    },
    {
      feature: "A store with no platform fee",
      us: "yes",
      them: "partly",
      themText: "0% from Plus, $74 a month",
    },
    {
      feature: "A/B tests on pages",
      note: "WithSeismic Starter runs A/B and bandit tests with no third-party script.",
      us: "yes",
      them: "partly",
      themText: "Optimize, contact sales",
    },
    {
      feature: "Analytics",
      us: "yes",
      usText: "First-party, built in",
      them: "partly",
      themText: "Analyze, from $9 a month",
    },
    {
      feature: "The whole source, to change and keep",
      us: "yes",
      them: "partly",
      themText: "Static export on Core",
    },
    {
      feature: "An MCP server for agents",
      us: "yes",
      them: "yes",
      themText: "Since Apr 2025",
    },
  ],
  picks: {
    us: "you need members, plans, a store or courses on your own Stripe without adding partner tools, build with Claude Code and want the code, the data and the roadmap, and want owners who don't code to edit pages in place.",
    them: "your team designs visually and wants class-level CSS control and GSAP animation without code, you want hosting, scaling and backups run for you, or you're a larger marketing team that needs publishing workflows on the Team plan.",
  },
  cost: [
    {
      name: "Webflow Standard",
      plan: "Ecommerce Standard, billed yearly",
      monthly: 29,
      percent: 4.9,
      perOrder: 0.3,
      note: "Webflow's 2% on every sale, on top of the card fee of 2.9% + 30¢ in your own Stripe account. Holds 500 items.",
    },
    {
      name: "Webflow Plus",
      plan: "Ecommerce Plus, billed yearly",
      monthly: 74,
      percent: 2.9,
      perOrder: 0.3,
      note: "No Webflow fee, so only the card fee of 2.9% + 30¢. Holds 5,000 items.",
    },
  ],
  session: {
    ask: "When someone sends the enquiry form with a budget over £10,000, post it to our Slack channel and tag them in our CRM as a lead.",
    steps: [
      "Read docs/handbook/42-hooks.md",
      "Read docs/handbook/36-forms.md",
      "Edit apps/server/src/app/index.ts: a form.submitted hook beside the switched-off examples",
      "Test it with fireAppEvent from apps/server/src/modules/hooks/testing.ts",
      "Run pnpm hooks:fire form.submitted to send a sample answer through it",
      "Run pnpm verify: types, lint and tests pass",
    ],
    result:
      "Done. The hook runs in the background after each answer is saved, retried for about a day, and Admin → Developers shows every run and any failure.",
  },
  switching: [
    {
      title: "Bring the pages over with your agent",
      text: "Admin → Pages → Import with an agent gives Claude Code a prompt. It reads your Webflow site and rebuilds each page from WithSeismic Starter's blocks as an unpublished draft, and lists the images still loading from Webflow's CDN so you can replace them.",
      icon: "bot",
    },
    {
      title: "Export the CMS",
      text: "Webflow exports each CMS collection as a CSV, or your agent pulls items through its CMS API. Glossary terms import straight from a Webflow CMS export; posts become drafts through the draft_article tool or a script your agent writes.",
      icon: "database",
    },
    {
      title: "Keep your old links",
      text: "Import your redirects as a CSV, or cover a section with a wildcard such as /blog/* to /articles/*. An imported page can redirect its old address in one step, and it answers once the page is published.",
      icon: "globe",
    },
    {
      title: "Rebuild forms and members",
      text: "Exported Webflow forms stop working, so rebuild them in Admin → Forms. Members move to WithSeismic Starter's own sign-in and paywalls.",
      icon: "users",
    },
    {
      title: "Connect your Stripe account",
      text: "Webflow's store took payments through your own Stripe or PayPal account, so that account comes with you.",
      icon: "card",
    },
  ],
  faqs: [
    {
      question: "Can someone who doesn't code still run the site?",
      answer:
        "Yes. Pages, forms, overlays, media and styles are edited in place and published without a deploy, with every publish kept in history. A developer or an agent is needed only to change the code.",
    },
    {
      question: "Is the editor as deep as Webflow's Designer?",
      answer:
        "No. WithSeismic Starter has layers, stacks and grids styled per screen size, site-wide colour and text styles, and hover, press and scroll effects. It has no CSS class system and no GSAP timeline. If design control comes first, Webflow is the better pick.",
    },
    {
      question: "Who hosts it?",
      answer:
        "You do, on Railway with one click or anywhere Docker Compose runs. A typical app with its database costs about $20 a month on Railway. You don't get Webflow's managed CDN and surge protection.",
    },
    {
      question: "What replaces Webflow's User Accounts?",
      answer:
        "WithSeismic Starter's own sign-in with passkeys and sign-in links, plans billed through your Stripe, members-only pages and sections, and a members' home. All of it is in your code and database.",
    },
    {
      question: "When is Webflow the better choice?",
      answer:
        "When your team designs visually and wants class-level CSS control and GSAP animation without code, when you want hosting, scaling and backups run for you, or when a larger marketing team needs publishing workflows on the Team plan.",
    },
  ],
  sources: [
    {
      label: "Webflow's pricing",
      href: "https://webflow.com/pricing",
      read,
      fees: true,
    },
    {
      label: "Webflow's help on connecting a payment provider",
      href: "https://help.webflow.com/hc/en-us/articles/33961361368979",
      read,
      fees: true,
    },
    {
      label: "Webflow on its simpler plans and new prices, 13 May 2026",
      href: "https://webflow.com/blog/simplified-plans-and-updated-pricing-2026",
      read,
    },
    {
      label:
        "Webflow on its pricing and product updates (Logic and User Accounts)",
      href: "https://webflow.com/blog/pricing-and-product-updates-wxp-2024",
      read,
    },
    {
      label: "Webflow's developer changelog, 29 January 2026",
      href: "https://developers.webflow.com/data/changelog/2026/1/29",
      read,
    },
    {
      label: "Webflow's help on the end of User Accounts",
      href: "https://help.webflow.com/hc/en-us/articles/36046006227731",
      read,
    },
    {
      label: "Webflow's developer changelog on its MCP server",
      href: "https://developers.webflow.com/data/changelog/04082025-mcp-server",
      read,
    },
    {
      label: "Webflow on GSAP becoming free",
      href: "https://webflow.com/blog/gsap-becomes-free",
      read,
    },
    {
      label: "Webflow on Interactions powered by GSAP",
      href: "https://webflow.com/updates/introducing-webflow-interactions-powered-by-gsap",
      read,
    },
    {
      label: "Webflow's help on cancelling a Site plan",
      href: "https://help.webflow.com/hc/en-us/articles/33961220482707",
      read,
    },
  ],
  alternatives: {
    bestFor: "Visual design with class-level CSS",
    reasons: [
      {
        title: "Memberships switched off",
        text: "Webflow switched off User Accounts, its memberships, on 29 January 2026, and points you to partner tools.",
      },
      {
        title: "Features taken away",
        text: "Logic was switched off in June 2025, and the prices set in May 2026 reach existing sites at renewal.",
      },
      {
        title: "A partial code export",
        text: "Code export needs a paid Workspace plan, dynamic CMS pages aren't exported, and exported forms stop working.",
      },
    ],
    others: ["framer", "wordpress", "squarespace", "wix"],
  },
  footer: true,
};
