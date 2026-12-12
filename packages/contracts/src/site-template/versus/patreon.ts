// WithSeismic Starter versus Patreon (PRD 115, part B). The facts are from
// docs/market/versus-part-b.md (section 2, read 2026-12-09); each one's source
// is below.
import type { Competitor } from "./types.js";

const read = "2026-12-09";

export const patreon: Competitor = {
  key: "patreon",
  name: "Patreon",
  group: "creators",
  icon: "pen",
  what: "Paid memberships for creators, with an app and discovery, on Patreon's platform.",
  title: "WithSeismic Starter vs Patreon",
  description:
    "Patreon or WithSeismic Starter for paid memberships: where Patreon is ahead, what you own here instead, what each costs as you grow, and how to move your members over.",
  hero: {
    title:
      "Patreon finds you fans and runs the payments. WithSeismic Starter lets you keep the 10%.",
    text: "Both sell memberships with members-only posts, chat and a newsletter. Patreon is free to start and takes 10% of what you earn on pages published after 4 August 2025, plus card fees. Here there's no cut: the code, the members and the Stripe account are yours, and you pay for hosting.",
    stats: [
      {
        value: "$10,920",
        label:
          "a year less than Patreon at $10,000 a month in sales: its 10% cut, against $20 of hosting and Stripe Billing's 0.7% here",
      },
      {
        value: "0%",
        label: "taken here, against Patreon's 10% for new creators",
      },
      {
        value: "75 days",
        label: "before money from Patreon's iOS app can be paid out",
      },
    ],
  },
  rent: [
    {
      topic: "code",
      them: "Patreon's platform. Your page can sit on your own domain, but Patreon runs everything behind it.",
    },
    {
      topic: "members",
      them: "Your members' names and emails, as a CSV from the Relationship manager.",
    },
    {
      topic: "payments",
      them: "Patreon's own payments: 10% of what you earn, 2.9% + 30¢ a card, and 2.5% to convert a currency.",
      us: "Your own Stripe account with no platform cut — or built-in Merchant of Record via Stripe Managed Payments, Paddle, Lemon Squeezy, or Whop (falling back automatically to standard Stripe for physical goods or mixed carts).",
    },
    {
      topic: "roadmap",
      them: "Patreon's. Pages published after 4 August 2025 pay 10%, and every creator moved to subscription billing on 1 November 2026.",
    },
    {
      topic: "leaving",
      them: "Members pay Patreon, so they join again on your site. Unpublishing cancels memberships bought in the iOS app, without refunds.",
    },
  ],
  clips: ["paywalls", "newsletter", "community"],
  rows: [
    {
      feature: "Paid tiers and members-only posts",
      us: "yes",
      them: "yes",
    },
    {
      feature: "Chat and direct messages",
      us: "yes",
      usText: "Chat spaces with threads, and direct messages, live",
      them: "yes",
    },
    {
      feature: "Fans who find you on the platform",
      us: "no",
      usText: "You bring your members",
      them: "yes",
      themText: "Explore, Quips and the app's Home feed",
    },
    {
      feature: "A members' app in the app stores",
      us: "partly",
      usText: "Your site on their home screen, with notifications",
      them: "yes",
      themText: "Patreon's app for iOS and Android",
    },
    {
      feature: "Sales tax collected for you",
      us: "yes",
      usText:
        "Built-in MoR (Stripe Managed Payments, Paddle, Lemon Squeezy, or Whop), with standard Stripe fallback for physical or mixed carts",
      them: "yes",
      themText: "Most of it, by Patreon as a marketplace",
    },
    {
      feature: "Free until you earn",
      us: "no",
      usText: "Hosting from day one",
      them: "yes",
      themText: "No monthly fee; 10% once you earn",
    },
    {
      feature: "Nothing to host or keep up to date",
      us: "no",
      usText: "You host it, on Railway or anywhere",
      them: "yes",
    },
    {
      feature: "No cut on what you earn",
      us: "yes",
      them: "no",
      themText: "10% for pages published after 4 August 2025",
    },
    {
      feature: "Your own Stripe account",
      us: "yes",
      them: "no",
      themText: "Patreon takes the payments and pays you out",
    },
    {
      feature: "Your own site, designed your way",
      us: "yes",
      usText: "Every page in the editor",
      them: "partly",
      themText: "Your Patreon page, on your own domain",
    },
    {
      feature: "Change how the product works",
      us: "yes",
      usText: "It's your code",
      them: "no",
      themText: "Patreon's roadmap",
    },
    {
      feature: "Take your members with you",
      us: "yes",
      usText: "It's your database",
      them: "partly",
      themText: "Contacts as CSV; members join again",
    },
  ],
  picks: {
    us: "you want to keep the 10%, take payments in your own Stripe account, and run your own site with a newsletter, courses and a store beside the membership, in code you or your agent can change.",
    them: "you want new fans to find you inside Patreon and follow you in its app, want nothing to host or set up yourself, and want to start free and pay only once you earn.",
  },
  cost: [
    {
      plan: "Standard plan",
      monthly: 0,
      percent: 12.9,
      perOrder: 0.3,
      note: "Patreon's 10% for pages published after 4 August 2025, plus 2.9% + 30¢ a card on USD payouts. Currency conversion (2.5%) and payout fees aren't counted.",
    },
  ],
  switching: [
    {
      title: "Export your members",
      text: "In Patreon's Creator studio → Audience, the Relationship manager downloads your contacts as a CSV file, filtered by paid or free.",
      icon: "database",
    },
    {
      title: "Create their accounts",
      text: "There's no Patreon importer here. Your agent writes a short import from the CSV, or you add members by hand.",
      icon: "users",
    },
    {
      title: "Open your plans",
      text: "Your agent adds each tier as a plan in packages/contracts/src/billing.ts, priced in your own Stripe, and you put members-only posts behind it.",
      icon: "card",
    },
    {
      title: "Invite members across",
      text: "Post on Patreon and email the new link. Unpublishing your Patreon cancels memberships bought in its iOS app, so let members move first.",
      icon: "send",
    },
  ],
  faqs: [
    {
      question: "Can I bring my Patreon members over?",
      answer:
        "As a list. Patreon's Relationship manager downloads your contacts as a CSV, filtered by paid or free and active or cancelled. There's no Patreon importer here, so your agent writes a short import, or you add them by hand. Nobody is charged until they subscribe again.",
    },
    {
      question: "What happens to members paying on Patreon?",
      answer:
        "They pay Patreon, not a Stripe account of yours, so their memberships can't move. Open your plans here and invite them across. If you unpublish your Patreon page, memberships bought through its iOS app are cancelled without automatic refunds, and the others are paused.",
    },
    {
      question: "Patreon brings me fans. What's here instead?",
      answer:
        "No marketplace: you bring your members. Your posts publish to your own site and newsletter, on your own domain, but nobody browses a WithSeismic Starter feed and finds you. If Patreon's Explore tab and Home feed bring you new members today, weigh that.",
    },
    {
      question: "What about sales tax?",
      answer:
        "Patreon collects sales tax or VAT on many payments as a marketplace. Here you can turn on Merchant of Record out of the box — via Stripe Managed Payments, Paddle, Lemon Squeezy, or Whop — so global sales tax, VAT, fraud, and disputes are handled automatically for eligible digital memberships (falling back to standard Stripe for physical goods or mixed carts), or use direct Stripe with Stripe Tax.",
    },
    {
      question: "Do I need to be a developer?",
      answer:
        "Someone sets it up and deploys it: a developer, or you with Claude Code or another agent. After that, owners edit pages in the editor and run members, posts and billing in the admin, without code.",
    },
    {
      question: "When is Patreon the better choice?",
      answer:
        "When you want new fans to find you inside Patreon and follow you in its app, want nothing to host or set up yourself, and want to start free and pay only once you earn.",
    },
  ],
  sources: [
    {
      label: "Patreon's pricing",
      href: "https://www.patreon.com/pricing",
      read,
      fees: true,
    },
    {
      label: "Patreon's creator fees overview",
      href: "https://support.patreon.com/hc/en-us/articles/11111747095181-Creator-fees-overview",
      read,
      fees: true,
    },
    {
      label: "Patreon's standard platform fee for new creators",
      href: "https://support.patreon.com/hc/en-us/articles/36426991446797-A-standard-platform-fee-for-new-creators-effective-after-August-4-2025",
      read,
      fees: true,
    },
    {
      label: "Patreon's help on iOS in-app purchases",
      href: "https://support.patreon.com/hc/en-us/articles/31147260274957-What-to-expect-with-iOS-in-app-purchases",
      read,
    },
    {
      label: "Patreon's help on how fans discover you",
      href: "https://support.patreon.com/hc/en-us/articles/30306733879949-How-can-fans-discover-me-on-Patreon",
      read,
    },
    {
      label: "Patreon's help on its network",
      href: "https://support.patreon.com/hc/en-us/articles/45256719857293-How-Patreon-s-network-works-for-members",
      read,
    },
    {
      label: "Patreon's help on its app",
      href: "https://support.patreon.com/hc/en-us/articles/360060129572-Using-the-Patreon-app",
      read,
    },
    {
      label: "Patreon's help on exporting emails",
      href: "https://support.patreon.com/hc/en-us/articles/34784011795469-Exporting-your-audience-s-emails-from-Patreon",
      read,
    },
    {
      label: "Patreon's help on unpublishing",
      href: "https://support.patreon.com/hc/en-us/articles/115004487843-Stop-accepting-new-members-by-unpublishing-your-page",
      read,
    },
    {
      label: "Patreon's sales tax requirements",
      href: "https://support.patreon.com/hc/en-us/articles/360043054911-Patreon-s-Sales-Tax-Requirements",
      read,
    },
    {
      label: "Patreon's help on custom domains",
      href: "https://support.patreon.com/hc/en-us/articles/40759159136525-Connect-a-custom-domain-to-your-Patreon",
      read,
    },
  ],
  alternatives: {
    bestFor: "Fan memberships with discovery",
    reasons: [
      {
        title: "10% for new creators",
        text: "Pages published after 4 August 2025 pay Patreon 10% of what they earn, plus card fees.",
      },
      {
        title: "Payments stay with Patreon",
        text: "Members pay Patreon rather than a Stripe account of yours, so they have to join again if you move.",
      },
      {
        title: "Apple's cut on iOS",
        text: "Apple takes 30% of eligible purchases in Patreon's iOS app, and that money waits 75 days before payout.",
      },
      {
        title: "Unpublishing costs you",
        text: "Unpublishing your page moves a legacy plan to 10% and cancels memberships bought in the iOS app.",
      },
    ],
    others: ["substack", "ghost", "gumroad", "skool"],
  },
};
