// WithSeismic Starter versus Framer (PRD 115). Framer's facts are from
// docs/market/sites-commerce.md ("Framer", researched 2026-12-03); each
// one's source is below. Framer has no store of its own, so there are no
// fees to chart.
import type { Competitor } from "./types.js";

const read = "2026-12-03";

export const framer: Competitor = {
  key: "framer",
  name: "Framer",
  group: "sites",
  icon: "pen",
  what: "A design-first site builder with motion, a CMS and hosting, on Framer's platform.",
  title: "WithSeismic Starter vs Framer",
  description:
    "Framer and WithSeismic Starter compared: the canvas, motion, price, selling, data and who owns the code. Where Framer leads, and when the Starter fits better.",
  hero: {
    title:
      "Framer for the canvas. WithSeismic Starter for the business behind it.",
    text: "Framer leads on design and motion. WithSeismic Starter gives you a store, members, courses and a newsletter in one codebase you own, on your own Stripe, edited in place and extended with Claude Code.",
    stats: [
      {
        value: "$10",
        label:
          "a month for Framer Basic, billed yearly, against about $20 of hosting here",
      },
      {
        value: "0%",
        label:
          "taken from your sales here, with the store and checkout built in",
      },
      {
        value: "100%",
        label: "of the code, the customers and the Stripe account in your name",
      },
    ],
  },
  rent: [
    {
      topic: "code",
      them: "Framer's help centre says self-hosting isn't offered. Sites rely on Framer's rendering and image optimisation.",
      us: "Every line, in your own Git repository under an MIT licence, with a handbook page for every part.",
    },
    {
      topic: "members",
      them: "No members built in. CMS content exports as CSV through Framer's CMS Export plugin; Basic holds 1,000 CMS items and Pro 2,500.",
      us: "Members, posts, orders and course progress, in your own Postgres database.",
    },
    {
      topic: "payments",
      them: "No store or checkout built in. Selling runs through plugins such as Stripe Shop, or Framer Commerce with Shopify.",
      us: "A store, plans and Stripe's checkout form on your own Stripe, with orders and refunds in the admin.",
    },
    {
      topic: "domain",
      them: "A custom domain needs a paid site plan. The free plan can't use one.",
      us: "Your domain points at your host, and the newsletter sends from it through your own Resend or Amazon SES.",
    },
    {
      topic: "roadmap",
      them: "Framer's. Recent changes mostly cut prices, but AI credits came to every plan in Jun 2026, and agent features stop when they run out.",
      us: "Yours, with no credits. Nothing changes your copy unless you bring it in, and you take new features when you want them.",
    },
    {
      topic: "design",
      them: "A free-form canvas with auto-layout stacks and grids, and scroll effects and interactions built in.",
      us: "Layers, stacks and grids styled per screen size, with hover, press and scroll effects. Not a free-form canvas.",
    },
    {
      topic: "leaving",
      them: "Export the CMS as CSV or pull it through the Server API. The design is rebuilt elsewhere.",
    },
  ],
  clips: ["page-editor", "store", "ab-tests"],
  rows: [
    {
      feature: "A free-form design canvas",
      note: "Changes Framer's agents make stay editable by hand on the canvas.",
      us: "partly",
      usText: "Layers, stacks and grids",
      them: "yes",
    },
    {
      feature: "Animation and scroll effects",
      us: "partly",
      usText: "Hover, press, scroll, parallax",
      them: "yes",
    },
    {
      feature: "Low price for a polished marketing site",
      us: "partly",
      usText: "About $20 a month to host",
      them: "yes",
      themText: "$10 a month on Basic",
    },
    {
      feature: "Branching, staging and live collaboration",
      us: "partly",
      usText: "Previews, comments, presence",
      them: "yes",
      themText: "On Pro",
    },
    {
      feature: "A marketplace of templates",
      us: "partly",
      usText: "One site template",
      them: "yes",
    },
    {
      feature: "Machine translation built in",
      us: "partly",
      usText: "Your agent drafts",
      them: "yes",
      themText: "$20 per locale",
    },
    {
      feature: "A/B tests on pages",
      us: "yes",
      usText: "A/B and bandit, built in",
      them: "partly",
      themText: "Convert add-on, Pro only",
    },
    {
      feature: "A store with checkout",
      us: "yes",
      them: "partly",
      themText: "Through plugins",
    },
    {
      feature: "Host it anywhere",
      us: "yes",
      usText: "Railway or Docker",
      them: "no",
    },
    {
      feature: "Your own server code on events and schedules",
      us: "yes",
      usText: "Hooks, jobs and routes",
      them: "partly",
      themText: "Automations: 3 on Basic",
    },
    {
      feature: "Agents can edit the site",
      note: "Framer's MCP server is in preview. On WithSeismic Starter, your own agent can change the code as well.",
      us: "yes",
      them: "yes",
    },
  ],
  picks: {
    us: "you sell products, plans, courses or memberships and want them on your own Stripe, build with Claude Code and want the code and the data rather than an account, and want owners who don't code to edit pages in place.",
    them: "the site is mostly design and motion and you want a free-form canvas for it, you want a polished marketing site from $10 a month with nothing to host, or your team branches, stages and edits together on the canvas.",
  },
  session: {
    ask: "Sell my Notion template as a download, with a launch discount code that ends on Friday, and post every sale to our Slack channel.",
    steps: [
      "Read docs/handbook/39-store.md",
      "Call draft_product over MCP: a digital product with its price, left as a draft",
      "Read docs/handbook/42-hooks.md",
      "Edit apps/server/src/app/index.ts: an order.paid hook that posts to Slack",
      "Run pnpm hooks:fire order.paid to send a sample order through it",
      "Run pnpm verify: types, lint and tests pass",
    ],
    result:
      "Done. Add the cover and the PDF in Admin → Store, make the code in Store → Discounts and publish. Stripe's form takes payment on your own checkout page, and only Stripe's webhook marks an order paid.",
  },
  switching: [
    {
      title: "Bring the pages over with your agent",
      text: "Admin → Pages → Import with an agent gives Claude Code a prompt. It reads your Framer site and rebuilds each page from WithSeismic Starter's blocks as an unpublished draft, and lists the images still loading from Framer's image host so you can replace them.",
      icon: "bot",
    },
    {
      title: "Export the CMS",
      text: "Framer's CMS Export plugin writes each collection as a CSV, or your agent pulls it through the Server API. Glossary terms import straight from a Framer CMS export; posts become drafts through the draft_article tool or a script your agent writes.",
      icon: "database",
    },
    {
      title: "Set your look once",
      text: "The design is rebuilt here. Set colours, text styles and fonts in the editor's Styles tab, with Google fonts copied to your own site, then style each page's layers per screen size.",
      icon: "pen",
    },
    {
      title: "Keep your old links",
      text: "Import your redirects as a CSV or add wildcards. An imported page can redirect its old address in one step, and it answers once the page is published.",
      icon: "globe",
    },
    {
      title: "Keep your payments",
      text: "Selling on Framer already ran through your own Stripe or Shopify account, so it moves with you. Connect the same Stripe account to WithSeismic Starter.",
      icon: "card",
    },
  ],
  faqs: [
    {
      question: "Can I get Framer's level of animation?",
      answer:
        "Not in the editor. WithSeismic Starter has hover and press states with springs, and layers that move, scale, turn or fade as they scroll, including parallax. For motion-led sites, Framer is the better pick. Anything more can be written in code, by you or your agent.",
    },
    {
      question: "Do I need to code?",
      answer:
        "Someone comfortable with Claude Code or another agent sets it up and extends it. After that, owners edit pages, styles, forms and media in the editor and publish without a deploy.",
    },
    {
      question: "Framer has an MCP server too. What's different?",
      answer:
        "Both let agents edit the site. Here the agent also works on the code and the database you own, so it can add a feature, test it and ship it, not only change the canvas.",
    },
    {
      question: "What does it cost to run?",
      answer:
        "No plan fee and no cut. You pay Stripe's fees on what you sell, hosting (about $20 a month on Railway for a typical app with its database) and your email provider, straight to each of them. There are no AI credits: you bring your own agent.",
    },
    {
      question: "When is Framer the better choice?",
      answer:
        "When the site is mostly design and motion and you want a free-form canvas for it, when you want a polished marketing site from $10 a month with nothing to host, or when your team branches, stages and edits together on the canvas.",
    },
  ],
  sources: [
    {
      label: "Framer's pricing",
      href: "https://www.framer.com/pricing",
      read,
    },
    {
      label: "Framer on AI credits, simpler plans and lower prices",
      href: "https://www.framer.com/blog/ai-credits-simpler-plans-and-lower-prices/",
      read,
    },
    {
      label: "Framer 3.0",
      href: "https://framer.com/blog/framer-3/",
      read,
    },
    {
      label: "Framer's help on exporting to HTML and self-hosting",
      href: "https://www.framer.com/help/articles/can-i-export-my-website-to-html-and-self-host-it/",
      read,
    },
    {
      label: "Framer's design features",
      href: "https://www.framer.com/design/",
      read,
    },
    {
      label: "Framer's CMS Export plugin",
      href: "https://www.framer.com/marketplace/plugins/cms-export/",
      read,
    },
    {
      label: "Framer's Server API",
      href: "https://www.framer.com/updates/server-api",
      read,
    },
    {
      label: "Stripe Shop for Framer",
      href: "https://www.framer.com/marketplace/plugins/stripe-shop-for-framer/",
      read,
    },
    {
      label: "Cartmango on Framer ecommerce",
      href: "https://cartmango.com/framer-ecommerce/",
      read,
    },
    {
      label: "Siter.io on Framer's pricing",
      href: "https://siter.io/framer-pricing",
      read: "2026-09-03",
    },
  ],
  alternatives: {
    bestFor: "Design and motion, with nothing to host",
    reasons: [
      {
        title: "No members or checkout",
        text: "Framer has no members, store or checkout built in; selling runs through plugins or Shopify.",
      },
      {
        title: "No self-hosting",
        text: "Framer's help centre says self-hosting isn't offered, and sites rely on Framer's rendering.",
      },
      {
        title: "Credits for agent features",
        text: "AI credits came to every plan in June 2026, and agent features stop when they run out.",
      },
    ],
    others: ["webflow", "squarespace", "wix", "wordpress"],
  },
  footer: true,
};
