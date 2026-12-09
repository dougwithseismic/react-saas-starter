// WithSeismic Starter versus beehiiv (PRD 115, part B). The facts are from
// docs/market/versus-part-b.md (section 3, read 2026-12-09); each one's source
// is below. Claims it marks unconfirmed, like whether beehiiv sells courses
// yet, stay off the page.
import type { Competitor } from "./types.js";

const read = "2026-12-09";

export const beehiiv: Competitor = {
  key: "beehiiv",
  name: "beehiiv",
  group: "newsletters",
  icon: "send",
  what: "Newsletters with an ad network, recommendations and a website, on beehiiv's platform.",
  title: "WithSeismic Starter vs beehiiv",
  description:
    "beehiiv or WithSeismic Starter for a paid newsletter: both take 0% of subscriptions. Where beehiiv's ads and network win, what each costs as the list grows, and how to move over.",
  hero: {
    title:
      "beehiiv brings ads and readers. WithSeismic Starter puts the whole business in your name.",
    text: "Both take 0% of paid subscriptions, paid into your own Stripe. beehiiv sends for you and brings ad offers to your posts, from $49 a month billed yearly for up to 1,000 subscribers. Here the code and the list are yours too, with courses, a store and a community beside the newsletter.",
    stats: [
      {
        value: "$119",
        label:
          "a month for beehiiv Lite at up to 10,000 subscribers, billed yearly, with sending included",
      },
      {
        value: "1 codebase",
        label: "for your newsletter, courses, store and community",
      },
      {
        value: "Yours",
        label:
          "the code and the database, so Claude Code can change how the newsletter works",
      },
    ],
  },
  rent: [
    {
      topic: "code",
      them: "beehiiv's platform. Its API and MCP reach your data, but you can't change how beehiiv works.",
    },
    {
      topic: "members",
      them: "Posts and subscribers export as CSV files on every plan. The download links last 24 hours.",
      us: "Subscribers, members, posts and their history in your own Postgres. Export them whenever you like.",
    },
    {
      topic: "payments",
      them: "Your own Stripe account, and beehiiv takes 0% of subscriptions. Ad and paid recommendation earnings wait in a beehiiv wallet first.",
      us: "Your own Stripe, with no cut, for plans, products, courses and the store.",
    },
    {
      topic: "domain",
      them: "Custom domains from Lite. beehiiv sends for you and warms your domain, typically over 6–8 weeks, mailing part of the list from its shared domain until then.",
      us: "Mail goes from a news. subdomain of your own domain, through Resend or Amazon SES. Its reputation is yours to build.",
    },
    {
      topic: "roadmap",
      them: "beehiiv's. On 1 October 2026 it renamed and repriced every plan, and monthly customers moved to the new prices at renewals from 1 November.",
    },
    {
      topic: "design",
      them: "Its website builder and templates. beehiiv's branding stays on unless you're on Pro, from $95 a month billed yearly.",
    },
  ],
  clips: ["newsletter", "courses", "store"],
  rows: [
    {
      feature: "Free and paid posts, on the web and by email",
      note: "Here with a paywall break in the post and in the email.",
      us: "yes",
      them: "yes",
    },
    {
      feature: "Sending included",
      us: "no",
      usText: "Bring Resend or SES",
      them: "yes",
      themText:
        "Unlimited sends on every plan; automatic warm-up on paid plans",
    },
    {
      feature: "Free to start",
      us: "no",
      usText: "Hosting and email from day one",
      them: "yes",
      themText: "Free up to 2,500 subscribers; paid subscriptions from Lite",
    },
    {
      feature: "An ad network that pays you",
      us: "no",
      usText: "Find your own sponsors",
      them: "yes",
      themText: "The Ad Network, from Lite",
    },
    {
      feature: "A network that sends you readers",
      us: "no",
      usText:
        "Recommend up to twelve newsletters you choose; nothing sends readers back",
      them: "yes",
      themText: "Free recommendations, and paid ones at a 20% fee",
    },
    {
      feature: "A site built by AI from a prompt",
      us: "no",
      usText: "Pages from the template, edited in place",
      them: "yes",
      themText: "The AI website builder",
    },
    {
      feature: "Nothing to host or keep up to date",
      us: "no",
      usText: "You host it, on Railway or anywhere",
      them: "yes",
    },
    {
      feature: "0% of paid subscriptions, in your own Stripe",
      us: "yes",
      them: "yes",
    },
    {
      feature: "A podcast with its own feed",
      us: "yes",
      usText: "A public feed, and a private one for each paying member",
      them: "yes",
      themText: "Hosting on every plan",
    },
    {
      feature: "Connect an AI agent over MCP",
      us: "yes",
      usText: "This site's own agent tools",
      them: "yes",
      themText: "beehiiv's MCP; changes from Lite",
    },
    {
      feature: "A price that doesn't climb with your list",
      us: "partly",
      usText: "Flat hosting; your email provider bills for what you send",
      them: "no",
      themText: "Lite runs from $49 at 1,000 subscribers to $399 at 100,000",
    },
    {
      feature: "No platform branding",
      us: "yes",
      usText: "Nothing to remove",
      them: "partly",
      themText: "Removed on Pro, from $95 a month billed yearly",
    },
    {
      feature: "Change how the product works",
      us: "yes",
      usText: "It's your code",
      them: "no",
      themText: "beehiiv's roadmap",
    },
  ],
  picks: {
    us: "you sell courses, products or a community beside the newsletter, want the code and the list in your own database, and build with Claude Code to change how sending, paywalls and sponsors work.",
    them: "the newsletter is the business and you want sending included, ad offers from the Ad Network and readers from recommendations, without hosting anything.",
  },
  cost: [
    {
      name: "beehiiv Lite",
      plan: "Lite, up to 1,000 subscribers, billed yearly",
      monthly: 49,
      percent: 3.6,
      perOrder: 0.3,
      note: "0% from beehiiv, plus Stripe's 2.9% + 30¢ and Stripe Billing's 0.7% on subscriptions, in your own Stripe (beehiiv's FAQ quotes only the 2.9% + 30¢). Sending included. Lite climbs with the list: $119 a month at up to 10,000 subscribers.",
    },
  ],
  session: {
    ask: "Sell a sponsor slot in each issue, and show the sponsor their clicks.",
    steps: [
      "Read docs/handbook/41-newsletter.md",
      "Read packages/contracts/src/email-blocks.ts: the blocks a post can hold",
      "Edit email-blocks.ts: a sponsor block with a logo, a line and a link",
      "Edit apps/server/src/modules/newsletter/sending.ts: the sponsor's clicks in the post's results",
      "Add cases to apps/server/tests/unit/newsletter.test.ts",
      "Run pnpm verify: types, lint and tests pass",
      "Update docs/handbook/41-newsletter.md",
    ],
    result:
      "Done. Posts take a sponsor block, and its clicks show in the post's results with scanners left out, ready to send the sponsor.",
  },
  switching: [
    {
      title: "Export from beehiiv",
      text: "Settings → Export Data gives your posts and your subscribers as CSV files, on every plan. Download them within 24 hours.",
      icon: "database",
    },
    {
      title: "Bring your posts and readers",
      text: "Admin → Newsletter → Import reads both. Check shows every row first. Posts keep their dates, paid ones stay locked, and nobody is emailed.",
      icon: "newsletter",
    },
    {
      title: "Keep paid subscribers on your Stripe",
      text: "Use the Stripe account beehiiv connected. Once their old price is added to a plan, the import links each paying reader to whoever signs in here with that address, at the price they pay now, with no new charge.",
      icon: "card",
    },
    {
      title: "Set up sending",
      text: "Add Resend or Amazon SES, save your news. subdomain, and add the records Admin → Newsletter → Sending lists. Sending opens when SPF, DKIM and DMARC pass.",
      icon: "send",
    },
  ],
  faqs: [
    {
      question: "Can I bring my beehiiv posts and subscribers?",
      answer:
        "Yes. Admin → Newsletter → Import reads beehiiv's posts CSV (or any RSS feed) and its subscribers CSV, and Check says what comes over, row by row, before anything is written. Published posts keep their dates, paid posts stay locked at the paywall break, and nobody is emailed.",
    },
    {
      question: "Do paid subscribers keep paying?",
      answer:
        "Yes. beehiiv bills them through your own Stripe account, so their subscriptions are already yours. Point WithSeismic Starter at the Stripe account beehiiv connected, add their old price to a plan, and the import links each one to whoever signs in here with that address, at the same price. Turning paid subscriptions off in beehiiv doesn't cancel them in Stripe, beehiiv's help says.",
    },
    {
      question: "Will my emails reach the inbox?",
      answer:
        "Sending waits until your domain's SPF, DKIM and DMARC pass, a new domain warms up on daily caps, and bounces and complaints suppress addresses for good. It rests on your own domain and your provider, Resend or Amazon SES, and building a reputation takes time. beehiiv runs sending for you and warms a custom domain, typically over 6–8 weeks.",
    },
    {
      question: "Can I earn from ads and recommendations here?",
      answer:
        "Not from a network. There's no ad network or paid recommendations here: you find sponsors yourself and place them in a post. You can recommend up to twelve newsletters, with each one's clicks counted, but no network recommends you back. If beehiiv's Ad Network pays a real share of your income, that's a reason to stay.",
    },
    {
      question: "What does it cost to run?",
      answer:
        "No plan fee and no cut. You pay Stripe's fees, hosting (about $20 a month on Railway for a typical app with its database) and your email provider. beehiiv Lite is $49 a month billed yearly for up to 1,000 subscribers and $119 for up to 10,000, with sending included, plus Stripe's fees.",
    },
    {
      question: "When is beehiiv the better choice?",
      answer:
        "When the newsletter is the business and you want sending included, ad offers from the Ad Network and readers from recommendations, without hosting anything.",
    },
  ],
  alternatives: {
    bestFor: "Newsletters that earn from ads",
    reasons: [
      {
        title: "Prices changed",
        text: "beehiiv renamed and repriced every plan on 1 October 2026, and monthly customers moved to the new prices at renewals from 1 November.",
      },
      {
        title: "The price climbs with the list",
        text: "Lite runs from $49 a month at up to 1,000 subscribers to $399 at up to 100,000, billed yearly.",
      },
      {
        title: "Branding stays below Pro",
        text: "Removing beehiiv's branding needs the Pro plan, from $95 a month billed yearly.",
      },
    ],
    others: ["substack", "kit", "ghost"],
  },
  sources: [
    {
      label: "beehiiv's pricing",
      href: "https://www.beehiiv.com/pricing",
      read,
      fees: true,
    },
    {
      label: "beehiiv on its 2026 pricing",
      href: "https://www.beehiiv.com/blog/beehiiv-pricing-2026",
      read,
    },
    {
      label: "beehiiv's help on the Stripe accounts it uses",
      href: "https://www.beehiiv.com/support/article/30064926230679-types-of-stripe-accounts-used-in-beehiiv",
      read,
      fees: true,
    },
    {
      label: "beehiiv's help on connecting Stripe",
      href: "https://www.beehiiv.com/support/article/12643795789335-how-to-set-up-a-stripe-account-for-premium-subscriptions",
      read,
    },
    {
      label: "beehiiv's help on paid subscription issues",
      href: "https://www.beehiiv.com/support/article/39165102555927-troubleshooting-paid-subscription-issues",
      read,
    },
    {
      label: "beehiiv's help on exports",
      href: "https://www.beehiiv.com/support/article/12258595483543-exporting-post-content-or-subscriber-data-from-beehiiv",
      read,
    },
    {
      label: "beehiiv's Ad Network",
      href: "https://www.beehiiv.com/ad-network",
      read,
    },
    {
      label: "beehiiv's FAQ on paid recommendations",
      href: "https://www.beehiiv.com/support/article/14194737991319-faqs-about-grow-and-monetize-boosts",
      read,
    },
    {
      label: "beehiiv's help on Smart Warming",
      href: "https://www.beehiiv.com/support/article/14976017431319-Smart-Warming-and-how-it-applies-to-you",
      read,
    },
    {
      label: "TechCrunch on beehiiv's AI website builder",
      href: "https://techcrunch.com/2025/11/13/newsletter-platform-beehiiv-adds-ai-website-building-creator-tools-in-major-expansion",
      read,
    },
  ],
};
