// WithSeismic Starter versus WordPress (PRD 115): WordPress.com, and self-hosted
// WordPress with its plugins. The facts are from
// docs/market/sites-commerce.md ("WordPress", researched 2026-12-03); each
// one's source is below.
import type { Competitor } from "./types.js";

const read = "2026-12-03";

export const wordpress: Competitor = {
  key: "wordpress",
  name: "WordPress",
  group: "sites",
  icon: "plug",
  what: "The open-source site builder, on WordPress.com or your own server with plugins.",
  title: "WithSeismic Starter vs WordPress",
  description:
    "WordPress and WithSeismic Starter compared: ownership, plugins, payments, members and fees. Where WordPress wins, and when one owned codebase fits better.",
  hero: {
    title: "Own it like WordPress, without a plugin for every part.",
    text: "Self-hosted WordPress is software you own, extended by plugins. WithSeismic Starter is owned the same way, with the store, courses, members and newsletter built into one typed, tested codebase you extend with Claude Code.",
    stats: [
      {
        value: "38.2%",
        label:
          "of all websites run WordPress, by W3Techs' count on 3 December 2026",
      },
      {
        value: "77,364",
        label: "plugins in WordPress.org's directory",
      },
      {
        value: "1 codebase",
        label: "here for the site, store, courses, members and newsletter",
      },
    ],
  },
  rent: [
    {
      topic: "code",
      them: "Self-hosted WordPress is GPL software you own and can run on any PHP and MySQL host.",
      us: "Your repository under an MIT licence, typed end to end, with tests and a handbook page for every part.",
    },
    {
      topic: "members",
      them: "Memberships and courses come from plugins such as MemberPress and LearnDash, each with a yearly licence.",
      us: "Members, courses, progress and the community in one Postgres database, from one codebase.",
    },
    {
      topic: "payments",
      them: "WordPress.com takes 2% to 10% of payments on plans below Commerce, plus the processor's fee. MemberPress Launch takes 4.9%.",
      us: "Your own Stripe account with no cut. Only Stripe's fees apply.",
    },
    {
      topic: "domain",
      them: "Stop paying on WordPress.com and it reverts to a free site with ads on its .wordpress.com address, and plugins are deleted.",
      us: "Your domain points at your host. The newsletter sends from it, and waits until SPF, DKIM and DMARC pass.",
    },
    {
      topic: "roadmap",
      them: "Automattic's board was replaced and layoffs began in Oct 2026. LearnDash is now sold only in a bundle, from $350 a year.",
      us: "Yours, in one codebase on your schedule. Take new features from WithSeismic Starter when you want them.",
    },
    {
      topic: "leaving",
      them: "A WXR export of posts, pages and comments on any WordPress.com plan. Full-site backups need Business or Commerce.",
    },
  ],
  clips: ["courses", "paywalls", "newsletter"],
  rows: [
    {
      feature: "A plugin and theme directory",
      note: "77,364 plugins and 8,959 themes on WordPress.org.",
      us: "no",
      usText: "Your agent builds it",
      them: "yes",
    },
    {
      feature: "People who already know it",
      note: "WordPress runs 38.2% of all websites, by W3Techs' count.",
      us: "partly",
      usText: "React, Hono and Postgres",
      them: "yes",
    },
    {
      feature: "Lowest price for a managed site",
      us: "partly",
      usText: "About $20 a month to host",
      them: "yes",
      themText: "$4 a month, WordPress.com Personal",
    },
    {
      feature: "In-person card readers",
      us: "no",
      them: "yes",
      themText: "WooPayments",
    },
    {
      feature: "AI providers connected in the admin",
      note: "WordPress 7.0 ships an AI Client and a Connectors screen. WithSeismic Starter runs no model; your own agent does the work.",
      us: "no",
      them: "yes",
    },
    {
      feature: "Run it on any host",
      us: "yes",
      usText: "Railway or Docker",
      them: "yes",
      themText: "Self-hosted",
    },
    {
      feature: "Store, courses, members and newsletter in one codebase",
      us: "yes",
      them: "partly",
      themText: "Separate plugins, many paid",
    },
    {
      feature: "Payments with no platform cut",
      us: "yes",
      them: "partly",
      themText: "0% on WordPress.com Commerce",
    },
    {
      feature: "Keep everything if you stop paying",
      us: "yes",
      them: "partly",
      themText: "Self-hosted yes; WordPress.com drops plugins",
    },
    {
      feature: "Agents can write and publish",
      note: "WordPress.com's MCP server gained write access on 20 Mar 2026.",
      us: "yes",
      them: "yes",
    },
  ],
  picks: {
    us: "you'd rather run one typed, tested codebase than a stack of licensed plugins, build with Claude Code and want every part of the business to be code you can change, and want owners who don't code to edit pages in place.",
    them: "there's a plugin for what you need and you'd rather install it than build it, you want the widest pool of people and hosts who already know the platform, or you sell in person with card readers as well as online.",
  },
  cost: [
    {
      name: "WordPress.com Premium",
      plan: "Premium, billed yearly",
      monthly: 8,
      percent: 6.9,
      perOrder: 0.3,
      note: "WordPress.com's 4% on payments, plus the card fee of 2.9% + 30¢.",
    },
    {
      name: "WordPress.com Commerce",
      plan: "Commerce, billed yearly",
      monthly: 45,
      percent: 2.9,
      perOrder: 0.3,
      note: "No WordPress.com fee on payments, so only the card fee of 2.9% + 30¢.",
    },
    {
      name: "Self-hosted WordPress",
      plan: "Kinsta and MemberPress Launch, billed yearly",
      monthly: 63.25,
      percent: 7.8,
      perOrder: 0.3,
      note: "Kinsta's $30 a month and MemberPress Launch's $399 a year after the first ($33.25 a month), with MemberPress's 4.9% on every payment and the card fee of 2.9% + 30¢.",
    },
  ],
  session: {
    ask: "Give members on the Pro plan 10% off everything in the shop, applied at checkout.",
    steps: [
      "Read docs/handbook/20-billing.md",
      "Read docs/handbook/39-store.md",
      "Edit packages/contracts/src/billing.ts: a member discount feature on the Pro plan",
      "Edit apps/server/src/modules/store/checkout.ts: the discount, worked out on the server",
      "Add cases to apps/server/tests/integration/store-checkout.test.ts, with Stripe faked",
      "Run pnpm verify: types, lint and tests pass",
    ],
    result:
      "Done. Signed-in Pro members see the lower price at checkout, checked on the server against their plan. Everyone else pays the full price, and the tests prove both.",
  },
  switching: [
    {
      title: "Export your content",
      text: "WordPress exports posts, pages and comments as a WXR file on any WordPress.com plan, with media downloaded separately. Self-hosted sites can also dump the database or use the REST API.",
      icon: "database",
    },
    {
      title: "Bring the pages over with your agent",
      text: "Admin → Pages → Import with an agent gives Claude Code a prompt. It reads your WordPress site and rebuilds each page from WithSeismic Starter's blocks as an unpublished draft, listing images that still load from your old site.",
      icon: "bot",
    },
    {
      title: "Bring your posts",
      text: "Admin → Newsletter → Import takes your site's RSS feed saved as a file (its Kit option reads any feed), and Check shows each post before anything is written. A feed lists only your latest posts, ten unless Settings → Reading says more, so raise that first. Your agent drafts anything else with draft_post or draft_article.",
      icon: "newsletter",
    },
    {
      title: "Keep your old links",
      text: "Import your redirects as a CSV, or cover a section with a wildcard such as /blog/* to /newsletter/*. Each redirect counts its visits.",
      icon: "globe",
    },
    {
      title: "Plan members and courses",
      text: "A Stripe account in your name comes with you. Moving members, subscriptions and course progress out of plugins is a script your agent writes, after reading the billing and courses pages in the handbook.",
      icon: "users",
    },
  ],
  faqs: [
    {
      question: "Isn't self-hosted WordPress already something I own?",
      answer:
        "Yes. The difference is shape, not ownership. WordPress is a core plus plugins from different vendors. WithSeismic Starter is one codebase where the store, courses, members, newsletter and billing were built and tested together.",
    },
    {
      question: "Can I install plugins?",
      answer:
        "No, there's no plugin directory. You or your agent add what you need in code, often in apps/server/src/app, where your own hooks, jobs, routes and agent tools live. The handbook explains every part before you change it.",
    },
    {
      question: "Can someone who doesn't code still run the site?",
      answer:
        "Yes. Pages, styles, forms, media, courses and newsletter posts are edited in the admin and published without a deploy.",
    },
    {
      question: "Can I take payments in person?",
      answer:
        "No. WithSeismic Starter sells online, with Stripe's form on your own checkout page. If card readers matter, WordPress with WooPayments is the better fit.",
    },
    {
      question: "When is WordPress the better choice?",
      answer:
        "When there's a plugin for what you need and you'd rather install it than build it, when you want the widest pool of people and hosts who already know the platform, or when you sell in person with card readers as well as online.",
    },
  ],
  sources: [
    {
      label: "WordPress.com's pricing",
      href: "https://wordpress.com/pricing/",
      read,
      fees: true,
    },
    {
      label: "MemberPress's pricing",
      href: "https://www.memberpress.com/pricing/",
      read,
      fees: true,
    },
    {
      label: "Kinsta's pricing",
      href: "https://kinsta.com/pricing/",
      read,
      fees: true,
    },
    {
      label: "WordPress.com's help on exporting a site",
      href: "https://wordpress.com/support/export/",
      read,
    },
    {
      label: "WordPress.com's help on cancelling a purchase",
      href: "https://wordpress.com/support/manage-purchases/cancel-a-purchase/",
      read,
    },
    {
      label: "About WordPress, on WordPress.org",
      href: "https://wordpress.org/about/",
      read,
    },
    {
      label: "WordPress.org's plugins API (plugin and theme counts)",
      href: "https://api.wordpress.org/plugins/info/1.2/?action=query_plugins&request%5Bper_page%5D=1",
      read,
    },
    {
      label: "W3Techs on WordPress's usage",
      href: "https://w3techs.com/technologies/details/cm-wordpress",
      read,
    },
    {
      label: "WooPayments' fees (and card readers)",
      href: "https://woocommerce.com/document/woopayments/fees-and-debits/fees/",
      read,
    },
    {
      label: "Liquid Web on LearnDash",
      href: "https://www.liquidweb.com/software/learndash/",
      read,
    },
    {
      label: "The WordPress 7.0 Field Guide",
      href: "https://make.wordpress.org/core/2026/05/14/wordpress-7-0-field-guide/",
      read,
    },
    {
      label:
        "TechCrunch on WordPress.com letting agents write and publish, 20 March 2026",
      href: "https://www.techcrunch.com/2026/03/20/wordpress-com-now-lets-ai-agents-write-and-publish-posts-and-more/",
      read,
    },
    {
      label: "TechCrunch on Automattic's layoffs, 21 October 2026",
      href: "https://techcrunch.com/2026/10/21/automattic-begins-layoffs-following-board-upheaval-and-executive-departures/",
      read,
    },
  ],
  alternatives: {
    bestFor: "A plugin for everything",
    reasons: [
      {
        title: "A stack of plugin licences",
        text: "Memberships and courses come from plugins such as MemberPress and LearnDash, each with a yearly licence.",
      },
      {
        title: "A cut on the lower plans",
        text: "WordPress.com takes 2% to 10% of payments on plans below Commerce, plus the processor's fee.",
      },
      {
        title: "Change at Automattic",
        text: "Automattic's board was replaced and layoffs began in October 2026.",
      },
    ],
    others: ["squarespace", "wix", "webflow", "ghost"],
  },
  footer: true,
};
