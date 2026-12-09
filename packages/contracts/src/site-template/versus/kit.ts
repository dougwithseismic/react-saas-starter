// WithSeismic Starter versus Kit, formerly ConvertKit (PRD 115, part B). The
// facts are from docs/market/versus-part-b.md (section 3, read 2026-12-09);
// each one's source is below. Claims it marks unconfirmed, like when the free
// plan lost its automations, stay off the page.
import type { Competitor } from "./types.js";

const read = "2026-12-09";

export const kit: Competitor = {
  key: "kit",
  name: "Kit",
  group: "newsletters",
  icon: "mail",
  what: "Email for creators: broadcasts, automations and paid newsletters, on Kit's platform.",
  title: "WithSeismic Starter vs Kit",
  description:
    "Kit or WithSeismic Starter for a newsletter that sells: what Kit's free plan and network do better, whose Stripe account takes the money, what each costs, and how to move over.",
  hero: {
    title:
      "Kit runs your email. WithSeismic Starter runs the business around it, in your name.",
    text: "Both send newsletters and sell subscriptions. Kit is free up to 10,000 subscribers and takes 3.5% + 30¢ a sale, through a Stripe account it manages. Here the list, the code and the Stripe account are yours, with courses, a store and a community beside the newsletter.",
    stats: [
      {
        value: "3.5% + 30¢",
        label: "a sale on Kit, card fees included, on every plan",
      },
      {
        value: "Your Stripe",
        label:
          "takes the money here. Kit sells through a Kit-managed Stripe Express account",
      },
      {
        value: "1 codebase",
        label: "for your newsletter, courses, store and community",
      },
    ],
  },
  rent: [
    {
      topic: "code",
      them: "Kit's platform. Its API and MCP reach your data, but you can't change how Kit works.",
    },
    {
      topic: "members",
      them: "Subscribers export as a CSV with their tags, custom fields and where they came from. The link lasts five days.",
      us: "Subscribers, members and their history in your own Postgres. Export them whenever you like.",
    },
    {
      topic: "payments",
      them: "A Kit-managed Stripe Express account, separate from any Stripe you have, at 3.5% + 30¢ a sale.",
    },
    {
      topic: "roadmap",
      them: "Kit's. It raised prices in September 2025, its first rise in 12 years, and its free plan doesn't run automations or sequences.",
    },
    {
      topic: "leaving",
      them: "Paid subscriptions stay on Kit's Stripe account. beehiiv's migration guide says they can't be moved, so readers subscribe again.",
    },
  ],
  clips: ["automations", "courses", "store"],
  rows: [
    {
      feature: "Newsletters by email, with paid subscriptions",
      us: "yes",
      them: "yes",
    },
    {
      feature: "Sending included",
      us: "no",
      usText: "Bring Resend or SES",
      them: "yes",
      themText: "Unlimited broadcasts on every plan",
    },
    {
      feature: "Free to start",
      us: "no",
      usText: "Hosting and email from day one",
      them: "yes",
      themText: "Free up to 10,000 subscribers, selling included",
    },
    {
      feature: "A network that sends you subscribers",
      us: "no",
      usText:
        "Recommend up to twelve newsletters you choose; nothing sends readers back",
      them: "yes",
      themText: "The Creator Network's recommendations",
    },
    {
      feature: "Paid recommendations and sponsorships",
      us: "no",
      usText: "Find your own sponsors",
      them: "yes",
      themText: "On Creator and Pro; 23.5% on paid recommendations",
    },
    {
      feature: "Nothing to host or keep up to date",
      us: "no",
      usText: "You host it, on Railway or anywhere",
      them: "yes",
    },
    {
      feature: "Automations and sequences",
      us: "yes",
      usText: "Emails, waits, tags and branches",
      them: "yes",
      themText: "On Creator and Pro; not on Free",
    },
    {
      feature: "Connect an AI agent over MCP",
      us: "yes",
      usText: "This site's own agent tools",
      them: "yes",
      themText: "Kit MCP, on Creator and Pro",
    },
    {
      feature: "Payments in your own Stripe account",
      us: "yes",
      them: "no",
      themText: "A Kit-managed Stripe Express account",
    },
    {
      feature: "Paying readers move with you",
      us: "yes",
      usText: "Your Stripe and your database",
      them: "no",
      themText: "beehiiv's guide says they can't move",
    },
    {
      feature: "Change how the product works",
      us: "yes",
      usText: "It's your code",
      them: "no",
      themText: "Kit's roadmap",
    },
  ],
  picks: {
    us: "you want the list, the code and the Stripe account in your name, sell courses or run a community beside the newsletter, and build with Claude Code.",
    them: "you want email that's free up to 10,000 subscribers with sending included, automations and sequences without code, and readers and income from the Creator Network and sponsorships.",
  },
  cost: [
    {
      name: "Kit Free",
      plan: "Free, up to 10,000 subscribers",
      monthly: 0,
      percent: 3.5,
      perOrder: 0.3,
      note: "Kit Commerce's 3.5% + 30¢ a sale, card processing included, on every plan. Free doesn't run automations or sequences; Creator adds them for $390 a year at 1,000 subscribers, with the same fees.",
    },
  ],
  switching: [
    {
      title: "Export from Kit",
      text: "Bulk Actions → Export gives your confirmed subscribers as a CSV, with their tags and custom fields. The link lasts five days.",
      icon: "database",
    },
    {
      title: "Bring your readers and posts",
      text: "Admin → Newsletter → Import reads the CSV and Kit's RSS feed, and Check shows every row first. Subscribers join confirmed with their Kit signup date, and nobody is emailed.",
      icon: "newsletter",
    },
    {
      title: "Rebuild your automations",
      text: "Admin → Automations takes people through emails, waits, tags and branches, set off by a signup, a purchase or a finished course.",
      icon: "layers",
    },
    {
      title: "Open paid plans on your Stripe",
      text: "Kit's paid subscriptions can't come over, so paying readers subscribe again here. Tell them, and let the Kit subscriptions end.",
      icon: "card",
    },
  ],
  faqs: [
    {
      question: "Can I bring my Kit list over?",
      answer:
        "Yes. Export your confirmed subscribers from Kit as a CSV, and Admin → Newsletter → Import brings them, with a dry run first. Anyone still subscribed joins confirmed, with their Kit signup date as consent, and nobody is emailed. Anyone who unsubscribed stays off the list. Posts come from Kit's RSS feed.",
    },
    {
      question: "What about my paid subscribers?",
      answer:
        "They subscribe again. Kit sells through a Kit-managed Stripe Express account rather than your own, so WithSeismic Starter can't take over their subscriptions. beehiiv's migration guide says the same about moving to beehiiv. Open your paid plan here, tell paying readers, and let their Kit subscriptions end.",
    },
    {
      question: "Do my automations come over?",
      answer:
        "No. Rebuild them in Admin → Automations, which takes people through emails, waits, tags, plan access and if/otherwise branches, set off by what the product records, like a signup, a purchase or a finished course.",
    },
    {
      question: "Is Kit cheaper?",
      answer:
        "On Kit's free plan, yes, a little: no plan fee and 3.5% + 30¢ a sale with card fees included, against $20 of hosting here and Stripe's 2.9% + 30¢ plus 0.7% on subscriptions. At $10,000 a month in sales that's about $30 a month in Kit's favour, before your email provider. Kit's free plan doesn't run automations or sequences; Creator, which does, is $390 a year at 1,000 subscribers.",
    },
    {
      question: "When is Kit the better choice?",
      answer:
        "When you want email that's free up to 10,000 subscribers with sending included, automations and sequences without code, and readers and income from the Creator Network and sponsorships.",
    },
  ],
  alternatives: {
    bestFor: "Email automations for creators",
    reasons: [
      {
        title: "Prices went up",
        text: "Kit raised prices on 8 September 2025, its first rise in 12 years, for existing accounts from their first bill after 15 October 2025.",
      },
      {
        title: "Paid readers can't move",
        text: "Kit's paid subscriptions run on a Kit-managed Stripe Express account, and beehiiv's migration guide says they can't be moved.",
      },
      {
        title: "No automations on Free",
        text: "On Kit's free plan, automations and sequences don't run; ones you built wait until you upgrade.",
      },
    ],
    others: ["beehiiv", "substack", "ghost"],
  },
  sources: [
    {
      label: "Kit's pricing",
      href: "https://kit.com/pricing",
      read,
      fees: true,
    },
    {
      label: "Kit's Commerce FAQ",
      href: "https://help.kit.com/en/articles/4199324-kit-commerce-overview-faqs",
      read,
      fees: true,
    },
    {
      label: "Kit's help on setting up payments",
      href: "https://help.kit.com/en/articles/4199327-kit-commerce-setting-up-payments",
      read,
    },
    {
      label: "Kit's help on the Free plan",
      href: "https://help.kit.com/en/articles/16627071-the-kit-free-plan",
      read,
    },
    {
      label: "Kit's help on the Creator Network",
      href: "https://help.kit.com/en/articles/7240475-what-is-the-creator-network",
      read,
    },
    {
      label: "Kit's help on paid recommendations",
      href: "https://help.kit.com/en/articles/7973490-paid-recommendations",
      read,
    },
    {
      label: "Kit's help on exporting subscribers",
      href: "https://help.kit.com/en/articles/2502489-how-to-export-subscribers",
      read,
    },
    {
      label: "Kit's letter on its 2025 prices",
      href: "https://kit.com/pricing-updates-2025",
      read,
    },
    {
      label: "Kit's Craft + Commerce 2026 launches",
      href: "https://kit.com/resources/blog/creator-product-launches-craft-commerce-2026",
      read,
    },
    {
      label: "beehiiv's guide to moving from Kit",
      href: "https://www.beehiiv.com/support/article/22435253930519-how-to-migrate-from-kit-to-beehiiv",
      read,
    },
  ],
};
