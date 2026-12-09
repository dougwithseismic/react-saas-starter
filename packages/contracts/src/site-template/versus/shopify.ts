// WithSeismic Starter versus Shopify (PRD 115). Shopify's facts are from
// docs/market/sites-commerce.md ("Shopify", researched 2026-12-03); each
// one's source is below. Shopify's own pricing page showed Czech prices
// when it was read, so its US prices come from two dated third-party
// guides, checked against the plan structure and gateway fees on Shopify's
// page.
import type { Competitor } from "./types.js";

const read = "2026-12-03";

export const shopify: Competitor = {
  key: "shopify",
  name: "Shopify",
  group: "commerce",
  icon: "bag",
  what: "A hosted store with its own checkout, app store and point of sale, on Shopify.",
  title: "WithSeismic Starter vs Shopify",
  description:
    "Shopify and WithSeismic Starter compared: checkout, apps, in-person sales, fees and who owns the store. Where Shopify wins, and when the Starter fits better.",
  hero: {
    title: "Sell from a store you own, beside your courses and members.",
    text: "Shopify leads on checkout, apps and selling in person. WithSeismic Starter is a store, checkout and order desk in your own code and Stripe account, beside courses, members and a newsletter, extended with Claude Code.",
    stats: [
      {
        value: "0%",
        label:
          "taken from your sales here: Stripe's fees and your hosting only",
      },
      {
        value: "2%",
        label:
          "Shopify Basic's fee on every sale when you don't use Shopify Payments",
      },
      {
        value: "16,000+",
        label: "apps in Shopify's App Store",
      },
    ],
  },
  rent: [
    {
      topic: "code",
      them: "Themes download as a .zip without products, pages or posts. Checkout is Shopify's and can't be exported.",
      us: "The whole store is in your repository: products, cart, the checkout page and orders. Stripe's form takes the card.",
    },
    {
      topic: "members",
      them: "Products, customers and orders export as CSV. Pages, blogs and gift cards need apps or the API.",
      us: "Products, orders and customers in your own Postgres database, beside your members and courses.",
    },
    {
      topic: "payments",
      them: "With Shopify Payments, Shopify is the processor. Any other gateway adds 2% on Basic, 1% on Grow and 0.6% on Advanced.",
    },
    {
      topic: "roadmap",
      them: "Shopify's. Scripts stopped running on 30 Jun 2026 in favour of Shopify Functions, and Plus rose from $2,000 to $2,500 a month in 2024.",
      us: "Yours. Your checkout code changes when you change it, and you take new features from WithSeismic Starter when you want them.",
    },
    {
      topic: "leaving",
      them: "Pausing turns checkout off on every channel while apps keep billing. A closed store's data is kept for 2 years.",
    },
  ],
  clips: ["store", "product-feeds", "courses"],
  rows: [
    {
      feature: "Shop Pay and a checkout tuned for conversion",
      note: "Shopify claims more than 100 million Shop Pay users.",
      us: "partly",
      usText: "Stripe's form on your own page",
      them: "yes",
    },
    {
      feature: "An app store",
      us: "no",
      usText: "Your agent builds it",
      them: "yes",
      themText: "16,000+ apps",
    },
    {
      feature: "Point of sale and in-person payments",
      us: "no",
      them: "yes",
      themText: "From 2.4% + 10¢",
    },
    {
      feature: "Products in AI shopping channels",
      note: "Shopify's Agentic Storefronts reach ChatGPT, Perplexity and Copilot.",
      us: "partly",
      usText: "Ad platform feeds",
      them: "yes",
    },
    {
      feature: "Fraud and delivery-promise programmes",
      note: "Shopify Protect with Shopify Payments; Shop Promise for eligible US stores.",
      us: "no",
      them: "yes",
    },
    {
      feature: "Tax worked out at checkout",
      note: "Shopify charges a tax calculation fee after its intro discount. WithSeismic Starter uses Stripe Tax when you turn it on.",
      us: "yes",
      usText: "Stripe Tax",
      them: "yes",
      themText: "0.25% fee, Basic to Advanced",
    },
    {
      feature: "Your store's data as a database",
      us: "yes",
      usText: "Your Postgres",
      them: "partly",
      themText: "CSV exports and the API",
    },
    {
      feature: "Courses sold from the store",
      us: "yes",
      them: "partly",
      themText: "Apps, such as Tevello",
    },
    {
      feature: "Subscriptions and memberships",
      us: "yes",
      usText: "Stripe Billing",
      them: "partly",
      themText: "Apps, free to $149 a month and up",
    },
    {
      feature: "Your own processor with no platform fee",
      us: "yes",
      them: "partly",
      themText: "No fee only on Shopify Payments",
    },
    {
      feature: "Checkout you can change in code",
      us: "yes",
      usText: "Your page, Stripe's card form",
      them: "partly",
      themText: "Shopify Functions",
    },
  ],
  picks: {
    us: "you sell courses, memberships, downloads or a community beside your products, want the store on your own Stripe with no platform fee and checkout in code you control, and build with Claude Code while owners who don't code run products and orders from the admin.",
    them: "you sell physical goods at volume and want Shop Pay and Shopify's checkout, you sell in person as well as online, or you'd rather install an app than build a feature.",
  },
  cost: [
    {
      name: "Shopify Basic",
      plan: "Basic on Shopify Payments, billed yearly",
      monthly: 29,
      percent: 2.9,
      perOrder: 0.3,
      note: "Shopify Payments' online rate of 2.9% + 30¢, from third-party guides. The tax calculation fee and apps aren't counted.",
    },
    {
      name: "Shopify Grow",
      plan: "Grow on Shopify Payments, billed yearly",
      monthly: 79,
      percent: 2.7,
      perOrder: 0.3,
      note: "Shopify Payments' online rate of 2.7% + 30¢, from third-party guides. The tax calculation fee and apps aren't counted.",
    },
    {
      name: "Shopify Basic, own Stripe",
      plan: "Basic with your own Stripe, billed yearly",
      monthly: 29,
      percent: 4.9,
      perOrder: 0.3,
      note: "Shopify's 2% for using another gateway, plus Stripe's 2.9% + 30¢.",
    },
  ],
  session: {
    ask: "Add “Email me when it's back” to sold-out sizes, and email everyone waiting when that size is restocked.",
    steps: [
      "Read docs/handbook/39-store.md",
      "Edit packages/db/src/schema/store.ts: a waiting list per variant, then pnpm db:generate",
      "Edit packages/contracts/src/store.ts: the sign-up's schema",
      "Edit apps/server/src/modules/store/service.ts: send when stock goes from none to some",
      "Edit apps/server/src/modules/auth/email.ts: the back-in-stock email",
      "Edit apps/web/src/features/store/blocks/purchase.tsx: the form on a sold-out option",
      "Add cases to apps/server/tests/integration/store.test.ts",
      "Run pnpm verify: types, lint and tests pass",
    ],
    result:
      "Done. Visitors on a sold-out size leave their email. When an admin restocks it, each gets one email linking back to the product, and the list sits in your own Postgres.",
  },
  switching: [
    {
      title: "Export your data",
      text: "Shopify exports products, customers and orders as CSV. Pages, blogs and gift cards come out through its Admin API or apps.",
      icon: "database",
    },
    {
      title: "Draft your products",
      text: "Your agent reads the products CSV and drafts each product with the draft_product tool: title, description, kind, price and tags. You add images, options and variants in Admin → Store and publish, or your agent writes a script for a large catalogue.",
      icon: "bag",
    },
    {
      title: "Rebuild the look",
      text: "The theme .zip is a design reference only. Set colours, text styles and fonts in the editor's Styles tab, and design the product and category pages once in the editor.",
      icon: "pen",
    },
    {
      title: "Keep your old links",
      text: "Import redirects as a CSV, or map old addresses with wildcards to /products/… and /shop/…. Each redirect counts its visits.",
      icon: "globe",
    },
    {
      title: "Plan your payments",
      text: "On Shopify Payments, Shopify is the processor, so open your own Stripe account. Ask Shopify how saved cards and subscriptions move before you set a date.",
      icon: "card",
    },
  ],
  faqs: [
    {
      question:
        "Ca WithSeismic Starter replace Shopify for a physical-goods store?",
      answer:
        "For a small catalogue, yes: products with up to three options, stock, shipping zones with up to five flat rates each and free shipping over an amount, discount codes, Stripe Tax, orders, fulfilment and refunds. Every price is in one currency, and there are no carrier-calculated rates, no point of sale and no app store. For a large or omnichannel store, Shopify is the better fit.",
    },
    {
      question: "Will I pay less in fees?",
      answer:
        "Not much, if you'd use Shopify Payments. Basic's online rate there is 2.9% + 30¢ (from third-party guides), the same as Stripe's standard card rate, so the gap is Shopify's $29 plan against about $20 of hosting. The chart adds Stripe Billing's 0.7% to our side because it assumes subscriptions; one-off orders don't pay it. With another gateway, Shopify Basic adds 2%. The bigger difference is that the store, its code and the Stripe account are yours.",
    },
    {
      question: "Can I sell courses and memberships too?",
      answer:
        "Yes, from the same store and Stripe account. A course sells as a product, a bundle can include products, downloads, courses and months of a plan, and members find their orders, downloads and courses on their own members' home.",
    },
    {
      question: "Can I list products on Google and Meta?",
      answer:
        "Yes. Admin → Store → Feeds builds catalogue feeds for Meta, Google Merchant Center, Pinterest and TikTok, with Meta's pixel and server events matched to the feed. It doesn't reach AI shopping channels the way Shopify's Agentic Storefronts do.",
    },
    {
      question: "When is Shopify the better choice?",
      answer:
        "When you sell physical goods at volume and want Shop Pay and Shopify's checkout, when you sell in person as well as online, or when you'd rather install an app than build a feature.",
    },
  ],
  sources: [
    {
      label:
        "Shopify's pricing (shown in Czech koruna: plan structure and gateway fees)",
      href: "https://www.shopify.com/pricing",
      read,
      fees: true,
    },
    {
      label:
        "Sherocommerce on Shopify's pricing in US dollars (updated 2 December 2026)",
      href: "https://sherocommerce.com/shopify-pricing/",
      read,
      fees: true,
    },
    {
      label:
        "Website Builder Expert on Shopify's pricing in US dollars (updated 11 May 2026)",
      href: "https://www.websitebuilderexpert.com/shopify-pricing",
      read,
      fees: true,
    },
    {
      label:
        "The Globe and Mail on Shopify raising the Plus price, 9 February 2024",
      href: "https://www.theglobeandmail.com/business/article-shopify-hikes-plus-plan-subscription-by-25-raises-credit-card-fees/",
      read,
    },
    {
      label: "Shopify's checkout (Shop Pay figures)",
      href: "https://www.shopify.com/checkout",
      read,
    },
    {
      label: "Shopify's App Store",
      href: "https://apps.shopify.com/",
      read,
    },
    {
      label: "Shopify's Winter '26 Edition (Agentic Storefronts)",
      href: "https://www.shopify.com/news/winter-26-edition-merchant",
      read,
    },
    {
      label: "Shopify's Fall '26 Edition (Shopify Protect, Shop Promise)",
      href: "https://www.shopify.com/news/fall-26-edition-merchant",
      read,
    },
    {
      label: "Shopify's help on downloading a theme",
      href: "https://help.shopify.com/en/manual/online-store/themes/managing-themes/downloading-themes",
      read,
    },
    {
      label: "Shopify's help on exporting orders",
      href: "https://help.shopify.com/en/manual/fulfillment/managing-orders/exporting-orders",
      read,
    },
    {
      label: "Shopify's help on moving data from Shopify",
      href: "https://help.shopify.com/en/manual/migrating-to-shopify/transfer-data-from-shopify",
      read,
    },
    {
      label: "Shopify's help on pausing or closing a store",
      href: "https://help.shopify.com/en/manual/your-account/pause-close-store",
      read,
    },
    {
      label: "Shopify's developer changelog on the end of Scripts",
      href: "https://shopify.dev/changelog/shopify-scripts-will-be-deprecated-on-june-30-2026",
      read,
    },
    {
      label: "Shopify Subscriptions in the App Store",
      href: "https://apps.shopify.com/shopify-subscriptions",
      read,
    },
    {
      label: "Recharge's pricing",
      href: "https://getrecharge.com/pricing/",
      read,
    },
    {
      label: "Tevello's courses app",
      href: "https://apps.shopify.com/courses-app",
      read,
    },
  ],
  alternatives: {
    bestFor: "Physical goods at volume",
    reasons: [
      {
        title: "A fee for other gateways",
        text: "Any gateway other than Shopify Payments adds 2% on Basic, 1% on Grow and 0.6% on Advanced.",
      },
      {
        title: "A checkout you can't take",
        text: "Checkout is Shopify's and can't be exported, and themes download without products, pages or posts.",
      },
      {
        title: "Apps bill while you pause",
        text: "Pausing turns checkout off on every channel while apps keep billing.",
      },
    ],
    others: ["gumroad", "squarespace", "wix", "wordpress"],
  },
  footer: true,
};
