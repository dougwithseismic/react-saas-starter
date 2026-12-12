// WithSeismic Starter versus Gumroad (PRD 115, part B). The facts are from
// docs/market/versus-part-b.md (section 2, read 2026-12-09); each one's source
// is below.
import type { Competitor } from "./types.js";

const read = "2026-12-09";

export const gumroad: Competitor = {
  key: "gumroad",
  name: "Gumroad",
  group: "commerce",
  icon: "bag",
  what: "Sell downloads and memberships, with a marketplace, on Gumroad's platform.",
  title: "WithSeismic Starter vs Gumroad",
  description:
    "Gumroad or WithSeismic Starter for selling downloads and memberships: where Gumroad is ahead, what you own here instead, what each costs as you grow, and how to move your customers over.",
  hero: {
    title:
      "Gumroad handles the checkout and the tax. WithSeismic Starter lets you keep the 10% + 50¢.",
    text: "Both sell downloads and memberships, with Merchant of Record tax handling available on both. Gumroad has no monthly fee, but it takes 10% + 50¢ a sale, plus card fees. Here the store, the customers and the payment account are yours — direct Stripe, Stripe Managed Payments (MoR), Paddle, Lemon Squeezy, or Whop — and you pay for hosting.",
    stats: [
      {
        value: "$16,920",
        label:
          "a year less than Gumroad at $10,000 a month in $10 sales: its 10% + 50¢ a sale, against $20 of hosting and Stripe Billing's 0.7% here",
      },
      {
        value: "30%",
        label: "Gumroad's fee on a sale its Discover marketplace brings you",
      },
      {
        value: "$100",
        label: "in your balance before Gumroad pays you out",
      },
    ],
  },
  rent: [
    {
      topic: "code",
      them: "Gumroad's platform. Its code is public on GitHub under MIT, but your store runs on gumroad.com.",
    },
    {
      topic: "members",
      them: "Your sales and your subscribers, as CSV files.",
    },
    {
      topic: "payments",
      them: "Gumroad is the merchant of record: 10% + 50¢ a sale and 2.9% + 30¢ a card, paid out once you have $100.",
      us: "Your own Stripe account with no platform cut — or built-in Merchant of Record via Stripe Managed Payments, Paddle, Lemon Squeezy, or Whop (with automatic fallback to standard Stripe for physical goods or mixed carts).",
    },
    {
      topic: "domain",
      them: "A custom domain for your profile, but subscribe confirmations go out from Gumroad's sending domain.",
    },
    {
      topic: "roadmap",
      them: "Gumroad's. It became merchant of record for every sale on 1 January 2025, and new Stripe connections ended outside Brazil.",
    },
    {
      topic: "leaving",
      them: "Memberships are Gumroad's subscriptions. Deleting a membership product cancels every member's.",
    },
  ],
  clips: ["store", "paywalls", "affiliates"],
  rows: [
    {
      feature: "Digital downloads",
      us: "yes",
      usText: "With bundles, order bumps and instalments",
      them: "yes",
    },
    {
      feature: "Memberships with tiers and free trials",
      us: "yes",
      them: "yes",
    },
    {
      feature: "An affiliate programme",
      us: "yes",
      them: "yes",
    },
    {
      feature: "A marketplace that sends buyers",
      us: "no",
      usText: "You bring your customers",
      them: "yes",
      themText: "Discover, at 30% a sale",
    },
    {
      feature: "Sales tax and VAT handled for you",
      us: "yes",
      usText:
        "Built-in MoR (Stripe Managed Payments, Paddle, Lemon Squeezy, or Whop); automatic fallback to standard Stripe for physical or mixed carts",
      them: "yes",
      themText: "Merchant of record since 1 January 2025",
    },
    {
      feature: "Free until you sell",
      us: "no",
      usText: "Hosting from day one",
      them: "yes",
      themText: "No monthly fee",
    },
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
    },
    {
      feature: "No cut on sales",
      us: "yes",
      them: "no",
      themText: "10% + 50¢; 30% on Discover",
    },
    {
      feature: "Money in your own Stripe account",
      us: "yes",
      them: "no",
      themText: "Paid out by Gumroad, from a $100 balance",
    },
    {
      feature: "Change how the store works",
      us: "yes",
      usText: "It's your code",
      them: "no",
      themText: "Gumroad's roadmap",
    },
    {
      feature: "Take your customers with you",
      us: "yes",
      usText: "It's your database",
      them: "partly",
      themText: "Sales and subscribers as CSV; members buy again",
    },
  ],
  picks: {
    us: "you sell steadily and would rather pay for hosting than 10% + 50¢ a sale, want the money in your own Stripe account, and want courses, a community and a newsletter beside the store, in code you or your agent can change.",
    them: "you want to start selling today with no monthly fee, want nothing to host or configure yourself, or hope its Discover marketplace brings buyers you don't have yet.",
  },
  cost: [
    {
      plan: "Direct sales, no plan",
      monthly: 0,
      percent: 12.9,
      perOrder: 0.8,
      note: "Gumroad's 10% + 50¢ on sales from your profile or links, plus 2.9% + 30¢ card processing. Discover sales are 30%, and direct sales drop to 5% + 50¢ once a calendar month passes $20,000.",
    },
  ],
  switching: [
    {
      title: "Download your sales and subscribers",
      text: "Gumroad exports your sales and payouts as CSV reports, and the Subscribers dashboard exports your followers.",
      icon: "database",
    },
    {
      title: "Rebuild your products",
      text: "Add each product in Admin → Store with its file as the download (a bundle groups several), and have your agent add each membership as a plan, priced in your own Stripe.",
      icon: "bag",
    },
    {
      title: "Bring your customers",
      text: "There's no Gumroad importer here. Your agent writes a short import from the CSV, or you add customers by hand.",
      icon: "users",
    },
    {
      title: "Move members across",
      text: "Gumroad's memberships can't move. Unpublish the product to stop new sign-ups, invite members to your plan, and cancel each one on Gumroad once they've joined.",
      icon: "card",
    },
  ],
  faqs: [
    {
      question: "Can I bring my Gumroad customers over?",
      answer:
        "As a list. Gumroad exports your sales and payouts as CSV reports, and the Subscribers dashboard exports your followers. There's no Gumroad importer here, so your agent writes a short import, or you add them by hand. Nobody is emailed unless you choose to.",
    },
    {
      question: "What happens to members paying on Gumroad?",
      answer:
        "Gumroad is the merchant of record, so their memberships are Gumroad's and can't move. Open your plans here, invite members across, and cancel theirs on Gumroad once they've joined. Deleting the membership product on Gumroad cancels every member at once, so don't start there.",
    },
    {
      question: "Who handles sales tax?",
      answer:
        "On Gumroad, Gumroad does as merchant of record. Here you choose: enable Merchant of Record out of the box with Stripe Managed Payments, Paddle, Lemon Squeezy, or Whop so global VAT, sales tax, fraud, and disputes are handled for eligible digital goods (with automatic fallback to standard Stripe for physical goods or mixed carts) — or sell directly through standard Stripe with optional Stripe Tax.",
    },
    {
      question: "Gumroad connects to Claude too. What's different?",
      answer:
        "Gumroad's connector lets Claude or ChatGPT read your products and sales, draft a product and edit its details. Here the agent works on your code and your database, so it can change how the store works, not only what's in it.",
    },
    {
      question: "Do I need to be a developer?",
      answer:
        "Someone sets it up and deploys it: a developer, or you with Claude Code or another agent. After that, owners edit pages in the editor and run products, orders and billing in the admin, without code.",
    },
    {
      question: "When is Gumroad the better choice?",
      answer:
        "When you want to start selling today with no monthly fee, want nothing to host or configure yourself, or hope its Discover marketplace brings buyers you don't have yet.",
    },
  ],
  sources: [
    {
      label: "Gumroad's pricing",
      href: "https://gumroad.com/pricing",
      read,
      fees: true,
    },
    {
      label: "Gumroad's fees",
      href: "https://gumroad.com/help/article/66-gumroads-fees",
      read,
      fees: true,
    },
    {
      label: "Gumroad's help on sales tax",
      href: "https://gumroad.com/help/article/121-sales-tax-on-gumroad",
      read,
    },
    {
      label: "Gumroad's help on taxes on Discover sales",
      href: "https://gumroad.com/help/article/325-indirect-taxes-on-sales-via-discover",
      read,
    },
    {
      label: "Gumroad's help on Stripe Connect",
      href: "https://gumroad.com/help/article/330-stripe-connect",
      read,
    },
    {
      label: "Gumroad's help on getting paid",
      href: "https://gumroad.com/help/article/13-getting-paid",
      read,
    },
    {
      label: "Gumroad's help on Discover",
      href: "https://gumroad.com/help/article/79-gumroad-discover",
      read,
    },
    {
      label: "Gumroad's help on memberships",
      href: "https://gumroad.com/help/article/82-membership-products",
      read,
    },
    {
      label: "Gumroad's help on cancelling memberships",
      href: "https://gumroad.com/help/article/139-how-to-cancel-your-customers-subscriptions",
      read,
    },
    {
      label: "Gumroad's help on your audience",
      href: "https://gumroad.com/help/article/170-audience",
      read,
    },
    {
      label: "Gumroad's help on deleting an account",
      href: "https://gumroad.com/help/article/37-how-to-delete-your-gumroad-account",
      read,
    },
    {
      label: "Gumroad's help on AI assistants",
      href: "https://gumroad.com/help/article/355-connect-ai-assistants-to-gumroad",
      read,
    },
    {
      label: "Gumroad's code on GitHub",
      href: "https://github.com/antiwork/gumroad",
      read,
    },
  ],
  alternatives: {
    bestFor: "Selling files with no setup",
    reasons: [
      {
        title: "A cut on every sale",
        text: "Gumroad takes 10% + 50¢ on each direct sale, before 2.9% + 30¢ of card processing.",
      },
      {
        title: "30% on Discover sales",
        text: "A sale Gumroad's Discover marketplace brings you costs a flat 30%.",
      },
      {
        title: "No Stripe of your own",
        text: "Gumroad no longer connects new Stripe accounts outside Brazil, and pays out only from a $100 balance.",
      },
      {
        title: "Members can't move",
        text: "Memberships are Gumroad's subscriptions, and deleting a membership product cancels every member's.",
      },
    ],
    others: ["podia", "shopify", "patreon"],
  },
};
