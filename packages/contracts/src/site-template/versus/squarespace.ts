// WithSeismic Starter versus Squarespace (PRD 115, part B). The facts are from
// docs/market/versus-part-b.md (section 4, read 2026-12-09); each one's source
// is below. Prices are Squarespace's US offers.
import type { Competitor } from "./types.js";

const read = "2026-12-09";

export const squarespace: Competitor = {
  key: "squarespace",
  name: "Squarespace",
  group: "sites",
  icon: "image",
  what: "Designer templates with a store, memberships and courses, hosted by Squarespace.",
  title: "WithSeismic Starter vs Squarespace",
  description:
    "Squarespace or WithSeismic Starter for a site that sells memberships and courses: what you rent and what you own, row by row, what each costs as you grow, and how to move over.",
  hero: {
    title:
      "Squarespace for a polished site with nothing to run. WithSeismic Starter to own the business behind it.",
    text: "Both sell memberships and courses on a site you edit in place. On Squarespace you pay from $19 a month, plus up to 7% of those sales depending on the plan. Here the code, the members and the Stripe account are yours, and Claude Code changes anything you need.",
    stats: [
      {
        value: "7%",
        label:
          "Squarespace's cut of membership and course sales on Basic, on top of the card fee",
      },
      {
        value: "0%",
        label: "taken from your sales here, on top of Stripe's own fees",
      },
      {
        value: "1 blog",
        label:
          "exports with your layout and gallery pages. Store pages, styles and custom CSS don't",
      },
    ],
  },
  rent: [
    {
      topic: "code",
      them: "Squarespace's platform. Custom code goes in code blocks and code injection, on Core and above.",
    },
    {
      topic: "members",
      them: "Members export as a CSV, but they can't be imported or added by hand: each one signs up for their own account.",
    },
    {
      topic: "payments",
      them: "Squarespace Payments or your own Stripe. Either way, Squarespace takes 7% of membership and course sales on Basic, 5% on Core, 1% on Plus and none on Advanced.",
    },
    {
      topic: "roadmap",
      them: "Squarespace's. Three of its four plans went up by 18% to 26% in July 2026.",
    },
    {
      topic: "design",
      them: "Designer templates and the Fluid Engine drag-and-drop editor, with a CSS editor on every plan.",
      us: "Layers, stacks and grids styled per screen size, with site-wide colours and text styles. Fewer ready-made designs than Squarespace.",
    },
    {
      topic: "leaving",
      them: "The site exports as a WordPress file: layout pages, one blog and galleries. Store pages, video blocks, styles and custom CSS stay behind.",
    },
  ],
  clips: ["page-editor", "courses", "paywalls"],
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
      themText: "Designer templates",
    },
    {
      feature: "A first draft of the site from a prompt",
      us: "no",
      usText: "Not built in",
      them: "yes",
      themText: "Blueprint AI, since Sep 2024",
    },
    {
      feature: "Sell in person",
      us: "no",
      usText: "Online only",
      them: "yes",
      themText: "Point of sale on every plan",
    },
    {
      feature: "A support team around the clock",
      us: "no",
      usText: "The handbook and your agent",
      them: "yes",
      themText: "24/7 on every plan",
    },
    {
      feature: "Paid memberships and members-only pages",
      us: "yes",
      them: "yes",
      themText: "Up to 500 pricing plans",
    },
    {
      feature: "No cut of membership and course sales",
      note: "Card fees apply on both: here they're Stripe's, in your own account.",
      us: "yes",
      them: "partly",
      themText: "7% on Basic, none on Advanced",
    },
    {
      feature: "Courses with quizzes and certificates",
      note: "Squarespace suggests accordion blocks for quizzes, and sending certificates by email or as a PDF link.",
      us: "yes",
      them: "partly",
      themText: "By workaround",
    },
    {
      feature: "A newsletter included",
      us: "yes",
      them: "partly",
      themText: "Email Campaigns, an add-on",
    },
    {
      feature: "Agents can work on the site",
      note: "On WithSeismic Starter, your own agent can change the code as well.",
      us: "yes",
      them: "partly",
      themText: "Orders and products, not pages",
    },
    {
      feature: "Change anything in the product",
      us: "yes",
      usText: "It's your code",
      them: "partly",
      themText: "Code injection, from Core",
    },
    {
      feature: "Take your site and members with you",
      us: "yes",
      usText: "It's your code and database",
      them: "partly",
      themText: "Members as CSV; one blog exports",
    },
  ],
  picks: {
    us: "you sell memberships or courses and want no cut on top of Stripe's fees, want quizzes, certificates and a newsletter built in, and build with Claude Code and want the code and the members in your name.",
    them: "you want a polished site from a designer template with nothing to host and support around the clock, sell in person as well as online, or sell enough that Advanced's lower card rate pays for the plan.",
  },
  cost: [
    {
      name: "Squarespace Basic",
      plan: "Basic on Squarespace Payments, billed yearly",
      monthly: 19,
      percent: 9.9,
      perOrder: 0.3,
      note: "Squarespace's 7% on memberships and courses on Basic, on top of the card fee of 2.9% + 30¢. Core (5%) and Plus (1%) sit between the two bars.",
    },
    {
      name: "Squarespace Advanced",
      plan: "Advanced on Squarespace Payments, billed yearly",
      monthly: 99,
      percent: 2.5,
      perOrder: 0.3,
      note: "No Squarespace fee on Advanced, and a card fee of 2.5% + 30¢. Above about $7,200 a month in $10 sales, it costs less than WithSeismic Starter on Railway.",
    },
  ],
  switching: [
    {
      title: "Bring the pages over with your agent",
      text: "Admin → Pages → Import with an agent gives Claude Code a prompt. It reads your Squarespace site and rebuilds each page from WithSeismic Starter's blocks as an unpublished draft, and lists the images still loading from Squarespace so you can replace them.",
      icon: "bot",
    },
    {
      title: "Export your members and products",
      text: "Download members from Lists & Segments and products as CSV files. There's no importer for Squarespace's files here, so a script your agent writes brings them in. Download products don't export, so set those up again in Admin → Store. Gift cards have no equivalent here.",
      icon: "database",
    },
    {
      title: "Keep your old links",
      text: "Import your redirects as a CSV, or cover a section with a wildcard such as /blog/* to /articles/*. An imported page can redirect its old address in one step, and it answers once the page is published.",
      icon: "globe",
    },
    {
      title: "Take payments on your Stripe",
      text: "New members subscribe through your own Stripe account. Cancelling the Squarespace site cancels its customer subscriptions, so keep it running until your members have moved.",
      icon: "card",
    },
  ],
  faqs: [
    {
      question: "Can someone who doesn't code still run the site?",
      answer:
        "Yes. Pages, forms, overlays, media and styles are edited in place and published without a deploy, with every page publish kept in history. A developer or an agent is needed only to set it up and to change the code.",
    },
    {
      question: "Can I bring my Squarespace members over?",
      answer:
        "Squarespace exports members as a CSV from Lists & Segments. There's no importer for that file here, so your agent writes a script that adds them, or they sign up again. Their subscriptions stay with Squarespace, and cancelling the Squarespace site cancels them.",
    },
    {
      question: "Can it draft my site from a prompt?",
      answer:
        "No. WithSeismic Starter has no site generator. Your agent builds and edits pages from its blocks, and Import with an agent rebuilds an existing site as drafts. For a first draft from a prompt, Squarespace's Blueprint AI does that.",
    },
    {
      question: "Who hosts it?",
      answer:
        "You do, on Railway with one click or anywhere Docker Compose runs. A typical app with its database costs about $20 a month on Railway. There's no support desk: you have the handbook and your agent.",
    },
    {
      question: "What does it cost to run?",
      answer:
        "No plan fee and no cut. You pay Stripe's fees on your sales, hosting (about $20 a month on Railway for a typical app with its database) and your email provider, straight to each of them. WithSeismic Starter isn't the merchant of record, so sales tax is yours, and Stripe Tax can work it out.",
    },
    {
      question: "When is Squarespace the better choice?",
      answer:
        "When you want a polished site from a designer template with nothing to host and support around the clock, when you sell in person as well as online, or when you sell enough that Advanced's lower card rate pays for the plan.",
    },
  ],
  sources: [
    {
      label: "Squarespace's pricing",
      href: "https://www.squarespace.com/pricing",
      read,
    },
    {
      label: "Squarespace's pricing, with its US prices",
      href: "https://www.squarespace.com/pricing-default",
      read,
      fees: true,
    },
    {
      label:
        "Squarespace's help on transaction fees and payment processing rates",
      href: "https://support.squarespace.com/hc/en-us/articles/27853679334157-Transaction-fees-and-payment-processing-rates",
      read,
      fees: true,
    },
    {
      label: "Squarespace's help on selling on its current plans",
      href: "https://support.squarespace.com/hc/en-us/articles/29215717722637-Selling-on-the-Basic-Core-Plus-and-Advanced-plans",
      read,
      fees: true,
    },
    {
      label: "Squarespace's help on paid access to your content",
      href: "https://support.squarespace.com/hc/en-us/articles/4404628246669-Manage-paid-access-to-your-content",
      read,
    },
    {
      label: "Squarespace's help on building course content",
      href: "https://support.squarespace.com/hc/en-us/articles/31870501206925-Building-your-course-content",
      read,
    },
    {
      label: "Squarespace's help on managing members",
      href: "https://support.squarespace.com/hc/en-us/articles/360050832691-Managing-members",
      read,
    },
    {
      label: "Squarespace's help on exporting your site",
      href: "https://support.squarespace.com/hc/en-us/articles/206566687-Exporting-your-site",
      read,
    },
    {
      label: "Squarespace's help on exporting products",
      href: "https://support.squarespace.com/hc/en-us/articles/360000694948-Export-products-to-a-csv",
      read,
    },
    {
      label: "Squarespace's help on cancelling a website subscription",
      href: "https://support.squarespace.com/hc/en-us/articles/205810508-Cancel-your-website-subscription",
      read,
    },
    {
      label: "Squarespace's Email Campaigns",
      href: "https://www.squarespace.com/email-marketing",
      read,
    },
    {
      label: "Squarespace on Refresh 2024 and Blueprint AI, 24 September 2024",
      href: "https://www.squarespace.com/press-releases/2024/9/24/squarespace-refresh-2024-introducing-a-new-era-for-entrepreneurs",
      read,
    },
    {
      label: "Squarespace's connector for Claude",
      href: "https://claude.com/connectors/squarespace",
      read,
    },
    {
      label: "TechRadar on Squarespace's price rises, 29 July 2026",
      href: "https://techradar.com/pro/im-paying-for-things-i-sincerely-did-not-ask-for-squarespace-users-arent-happy-with-recent-price-hikes",
      read,
    },
    {
      label: "PricingSaaS on Squarespace's pricing page, July 2026",
      href: "https://pricingsaas.com/companies/squarespace/diffs/2026W29",
      read,
    },
  ],
  alternatives: {
    bestFor: "Designer templates, fully managed",
    reasons: [
      {
        title: "Prices rose in 2026",
        text: "Squarespace raised three of its four plans by 18% to 26% in July 2026.",
      },
      {
        title: "A cut of membership sales",
        text: "Squarespace takes 7% of course and membership sales on Basic, 5% on Core and 1% on Plus, on top of card fees.",
      },
      {
        title: "Members can't be imported",
        text: "Squarespace exports members as a CSV but can't import them, so each member signs up for their own account.",
      },
      {
        title: "No quizzes or certificates",
        text: "Squarespace's courses have no built-in quizzes and can't tell when a student finishes, so certificates go out by email or as a PDF link.",
      },
    ],
    others: ["wix", "webflow", "wordpress", "shopify", "framer"],
  },
  footer: true,
};
