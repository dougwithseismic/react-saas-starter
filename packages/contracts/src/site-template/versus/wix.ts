// WithSeismic Starter versus Wix (PRD 115, part B). The facts are from
// docs/market/versus-part-b.md (section 4, read 2026-12-09); each one's source
// is below. Wix shows its USD prices "for reference only"; Style Factory's
// guide gives the same US prices.
import type { Competitor } from "./types.js";

const read = "2026-12-09";

export const wix: Competitor = {
  key: "wix",
  name: "Wix",
  group: "sites",
  icon: "globe",
  what: "A drag-and-drop and AI site builder with bookings, a store and paid plans, hosted by Wix.",
  title: "WithSeismic Starter vs Wix",
  description:
    "Wix or WithSeismic Starter for a site that sells memberships: what you rent and what you own, row by row, what each costs as you grow, and how to move over.",
  hero: {
    title:
      "Wix to build it yourself with nothing to host. WithSeismic Starter to own every line.",
    text: "Both give you pages, members and paid plans, edited in place. On Wix the site runs only on Wix's servers, and paid plans carry a Wix fee of up to 4% on top of the card fee. Here the code, the members and the Stripe account are yours, on any host.",
    stats: [
      {
        value: "4%",
        label:
          "Wix's cut of every paid plan payment on Core, on top of the card fee",
      },
      {
        value: "0%",
        label: "taken from your sales here, on top of Stripe's own fees",
      },
      {
        value: "No export",
        label:
          "of a Wix site's code: Wix's help says it must run on Wix's servers",
      },
    ],
  },
  rent: [
    {
      topic: "code",
      them: "None to take away. Wix's help says a site must be hosted and run on Wix's servers.",
    },
    {
      topic: "members",
      them: "Contacts export as a CSV, up to 50,000 at a time and only by the site owner. Orders, paid plans included, export as a CSV too.",
    },
    {
      topic: "payments",
      them: "Wix Payments or your own Stripe or PayPal. Wix takes 4% of every paid plan payment on Core, 2% on Business and none on Business Elite.",
    },
    {
      topic: "domain",
      them: "Cancel the plan and the site moves to a free Wix address, with Wix ads.",
    },
    {
      topic: "roadmap",
      them: "Wix's. It folded its older plans into Light, Core and Business, and said some plans' prices would rise at renewal.",
    },
    {
      topic: "leaving",
      them: "Contacts and orders export as CSV files. The site itself doesn't export, so it's rebuilt elsewhere.",
    },
  ],
  clips: ["page-editor", "paywalls", "members-home"],
  rows: [
    {
      feature: "Nothing to host or keep up to date",
      us: "no",
      usText: "You host it, on Railway or anywhere",
      them: "yes",
    },
    {
      feature: "Set up without a developer",
      us: "partly",
      usText: "Setup takes a developer or an agent",
      them: "yes",
      themText: "2,000+ templates",
    },
    {
      feature: "A site from a prompt",
      us: "no",
      usText: "Not built in",
      them: "yes",
      themText: "Wix Harmony, since Jan 2026",
    },
    {
      feature: "A members' app in the app stores",
      us: "partly",
      usText: "Your site on their home screen, with notifications",
      them: "yes",
      themText: "Spaces by Wix, free",
    },
    {
      feature: "Bookings and appointments",
      us: "partly",
      usText: "A Cal.com booking block",
      them: "yes",
      themText: "From Core",
    },
    {
      feature: "A support team around the clock",
      us: "no",
      usText: "The handbook and your agent",
      them: "yes",
      themText: "24/7 on every plan",
    },
    {
      feature: "Agents can work on the site",
      note: "On WithSeismic Starter, your own agent can change the code as well.",
      us: "yes",
      them: "yes",
      themText: "MCP server, since May 2025",
    },
    {
      feature: "No cut of membership sales",
      note: "Card fees apply on both: here they're Stripe's, in your own account.",
      us: "yes",
      them: "partly",
      themText: "4% on Core, none on Business Elite",
    },
    {
      feature: "Take payments on the cheapest plan",
      us: "yes",
      usText: "No plan fee at all",
      them: "partly",
      themText: "From Core; Light can't",
    },
    {
      feature: "Host it anywhere",
      us: "yes",
      usText: "Railway or Docker",
      them: "no",
      themText: "Wix's servers only",
    },
    {
      feature: "Take your site and members with you",
      us: "yes",
      usText: "It's your code and database",
      them: "partly",
      themText: "Contacts and orders as CSV",
    },
  ],
  picks: {
    us: "you sell memberships and want no cut on top of Stripe's fees, want code you can host anywhere and take with you, and build with Claude Code or another agent.",
    them: "you want to build the site yourself from a template or a prompt with nothing to host, take bookings and appointments, or want members on a free app from the app stores.",
  },
  cost: [
    {
      name: "Wix Core",
      plan: "Core on Wix Payments, billed yearly",
      monthly: 29,
      percent: 6.9,
      perOrder: 0.3,
      note: "Wix's 4% on every Pricing Plans payment on Core, on top of the card fee of 2.9% + 30¢. Light, at $17, can't take payments.",
    },
    {
      name: "Wix Business Elite",
      plan: "Business Elite on Wix Payments, billed yearly",
      monthly: 159,
      percent: 2.9,
      perOrder: 0.3,
      note: "No Wix fee on Business Elite, so only the card fee of 2.9% + 30¢. Business, at $39 with a 2% fee, costs less than either bar between about $500 and $6,000 a month in sales.",
    },
  ],
  switching: [
    {
      title: "Bring the pages over with your agent",
      text: "Admin → Pages → Import with an agent gives Claude Code a prompt. It reads your Wix site and rebuilds each page from WithSeismic Starter's blocks as an unpublished draft, and lists the images still loading from Wix so you can replace them.",
      icon: "bot",
    },
    {
      title: "Export your contacts and orders",
      text: "Download contacts as a CSV, up to 50,000 at a time, and orders, paid plans included, as another. There's no importer for Wix's files here, so a script your agent writes brings them in.",
      icon: "database",
    },
    {
      title: "Keep your old links",
      text: "Import your redirects as a CSV, or cover a section with a wildcard such as /blog/* to /articles/*. An imported page can redirect its old address in one step, and it answers once the page is published.",
      icon: "globe",
    },
    {
      title: "Take payments on your Stripe",
      text: "New members subscribe through your own Stripe account. Let their Wix paid plans run out there.",
      icon: "card",
    },
  ],
  faqs: [
    {
      question: "Can I export my Wix site and bring it here?",
      answer:
        "Not as code: Wix's help says a site must be hosted and run on Wix's servers. Admin → Pages → Import with an agent gives Claude Code a prompt that reads your live Wix site and rebuilds each page from WithSeismic Starter's blocks as a draft.",
    },
    {
      question: "Is there an app for members?",
      answer:
        "Not in the app stores. Members add your site to their home screen as an app, with a tab bar, an offline page and notifications pushed to the phone. If an app-store app matters more, Spaces by Wix is free to download.",
    },
    {
      question: "Can it build a site from a prompt?",
      answer:
        "No. WithSeismic Starter has no site generator. Your agent builds and edits pages from its blocks, and Import with an agent rebuilds an existing site as drafts. For a site from a prompt, Wix Harmony does that.",
    },
    {
      question: "Do I need to be a developer?",
      answer:
        "Someone sets it up and deploys it: a developer, or you with Claude Code or another agent. After that, owners edit pages in the editor and run members and billing in the admin, without code. It brings no audience of its own: visitors come from your own links, search and newsletter.",
    },
    {
      question: "What does it cost to run?",
      answer:
        "No plan fee and no cut. You pay Stripe's fees on your sales, hosting (about $20 a month on Railway for a typical app with its database) and your email provider, straight to each of them. WithSeismic Starter isn't the merchant of record, so sales tax is yours, and Stripe Tax can work it out.",
    },
    {
      question: "When is Wix the better choice?",
      answer:
        "When you want to build the site yourself from a template or a prompt with nothing to host, when you take bookings and appointments, or when you want members on a free app from the app stores.",
    },
  ],
  sources: [
    {
      label: "Wix's plans",
      href: "https://www.wix.com/plans",
      read,
      fees: true,
    },
    {
      label: "Wix's help on the Pricing Plans transaction fee",
      href: "https://support.wix.com/en/article/pricing-plans-about-the-transaction-fee",
      read,
      fees: true,
    },
    {
      label: "Wix Payments service fees",
      href: "https://support.wix.com/en/article/wix-payments-service-fees",
      read,
      fees: true,
    },
    {
      label: "Style Factory's guide to Wix pricing",
      href: "https://www.stylefactoryproductions.com/wix-pricing",
      read,
      fees: true,
    },
    {
      label: "Wix's help on its new Premium plans",
      href: "https://support.wix.com/en/article/introducing-new-premium-plans-for-the-wix-editor-5324449",
      read,
    },
    {
      label: "Wix's help on changes to Premium plan pricing",
      href: "https://support.wix.com/en/article/upcoming-changes-to-wix-premium-plan-pricing",
      read,
    },
    {
      label: "Wix's help on accepting recurring payments",
      href: "https://support.wix.com/en/article/accepting-recurring-payments",
      read,
    },
    {
      label: "Wix's help on exporting or embedding a site elsewhere",
      href: "https://support.wix.com/en/article/exporting-or-embedding-your-wix-site-elsewhere",
      read,
    },
    {
      label: "Wix's help on exporting contacts",
      href: "https://support.wix.com/en/article/exporting-your-contacts",
      read,
    },
    {
      label: "Wix's help on exporting orders",
      href: "https://support.wix.com/en/article/exporting-orders-3126323",
      read,
    },
    {
      label: "Wix's help on cancelling a Premium plan",
      href: "https://support.wix.com/en/article/canceling-a-wix-premium-or-studio-plan",
      read,
    },
    {
      label: "Wix's help on its mobile apps",
      href: "https://support.wix.com/en/article/about-the-wix-mobile-apps",
      read,
    },
    {
      label: "Wix on its MCP server, 7 May 2025",
      href: "https://www.wix.com/press-room/home/post/introducing-the-wix-model-context-protocol-mcp-server-for-seamless-ai-driven-web-app-development",
      read,
    },
    {
      label: "Wix on Wix Harmony",
      href: "https://www.wix.com/press-room/home/post/wix-launches-wix-harmony-the-ai-website-builder-that-merges-human-and-artificial-intelligence-rein",
      read,
    },
    {
      label: "CMSWire on Wix Harmony, 21 January 2026",
      href: "https://www.cmswire.com/the-wire/wix-launches-wix-harmony-the-ai-website-builder-that-merges-human-and-ai-reinventing-web-creation",
      read,
    },
  ],
  alternatives: {
    bestFor: "Do-it-yourself sites and bookings",
    reasons: [
      {
        title: "No way to export",
        text: "Wix's help says a site must be hosted and run on Wix's servers, so it can't move to another host.",
      },
      {
        title: "A fee on paid plans",
        text: "Wix takes 4% of every Pricing Plans payment on Core and 2% on Business, on top of the card fee.",
      },
      {
        title: "Light can't take payments",
        text: "Wix's $17 Light plan can't accept payments, so selling starts on Core at $29 a month, billed yearly.",
      },
      {
        title: "Prices rising at renewal",
        text: "Wix folded its older plans into Light, Core and Business, and said some plans' prices would rise at renewal.",
      },
    ],
    others: ["squarespace", "webflow", "wordpress", "shopify", "framer"],
  },
  footer: true,
};
