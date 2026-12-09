// WithSeismic Starter versus Mighty, once Mighty Networks (PRD 115, part B).
// The facts are from docs/market/versus-part-b.md (section 2, read 2026-12-09);
// each one's source is below.
import type { Competitor } from "./types.js";

const read = "2026-12-09";

export const mightyNetworks: Competitor = {
  key: "mighty-networks",
  name: "Mighty",
  group: "creators",
  icon: "users",
  what: "A community with courses, events and its own app, on Mighty's platform.",
  title: "WithSeismic Starter vs Mighty",
  description:
    "Mighty (once Mighty Networks) or WithSeismic Starter for a paid community with courses and events: what you rent and what you own, row by row, what each costs as you grow, and how to move over.",
  hero: {
    title:
      "Mighty puts your community in an app. WithSeismic Starter puts it in code you own.",
    text: "Both run a community, courses and events for paying members. Mighty starts at $79 a month, billed yearly, plus 2% of your sales, and members use Mighty's app. Here the code, the members and the Stripe account are yours, and Claude Code changes anything you need.",
    stats: [
      {
        value: "$2,268",
        label:
          "a year less than Mighty Starter at $10,000 a month in sales: its $79 plan and 2% cut, against $20 of hosting and Stripe Billing's 0.7% here",
      },
      {
        value: "0%",
        label: "taken here, against Mighty's 2% on Starter and 1% on Momentum",
      },
      {
        value: "$209",
        label:
          "a month for Momentum, billed yearly, the first Mighty plan that connects to Claude and ChatGPT",
      },
    ],
  },
  rent: [
    {
      topic: "code",
      them: "Mighty's platform. Its API and MCP start on Momentum, run on monthly credits and pause when the credits run out.",
    },
    {
      topic: "members",
      them: "A spreadsheet of your members, from Starter up.",
    },
    {
      topic: "payments",
      them: "A Stripe account you connect, with Mighty's cut on top: 2% on Starter, 1% on Momentum and Path to Pro.",
    },
    {
      topic: "domain",
      them: "Your own domain from Starter. Email from your own domain only from Path to Pro, $419 a month billed yearly.",
    },
    {
      topic: "roadmap",
      them: "Mighty's. On its current plans the 0.5% cut is only on Mighty Pro, and course videos count toward your storage.",
    },
    {
      topic: "leaving",
      them: "Subscribers stay on the Stripe account they joined on, and switching accounts goes through Mighty's support.",
    },
  ],
  clips: ["community", "events", "courses"],
  rows: [
    {
      feature: "Spaces, a feed and chat",
      note: "Here with threads, mentions, answers, direct messages, points and levels.",
      us: "yes",
      them: "yes",
    },
    {
      feature: "Courses inside the community",
      us: "yes",
      usText: "With quizzes and certificates",
      them: "yes",
      themText: "On every plan",
    },
    {
      feature: "Livestreaming built in",
      us: "partly",
      usText: "Events here; the stream plays from YouTube or Vimeo",
      them: "yes",
      themText: "20 hours a month on Starter",
    },
    {
      feature: "A members' app in the app stores",
      us: "partly",
      usText: "Your site on their home screen, with notifications",
      them: "yes",
      themText: "Mighty's app; your own on Mighty Pro",
    },
    {
      feature: "An AI assistant in the admin",
      us: "partly",
      usText: "Bring your own agent, through MCP",
      them: "yes",
      themText: "Cohost, on every plan",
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
      themText: "Free migration on every plan",
    },
    {
      feature: "No cut on sales",
      us: "yes",
      them: "no",
      themText: "2% on Starter, 1% on Momentum",
    },
    {
      feature: "AI agents through MCP",
      us: "yes",
      usText: "On every site, with writes off until you allow them",
      them: "partly",
      themText: "From Momentum, $209 a month",
    },
    {
      feature: "Email from your own domain",
      us: "yes",
      them: "partly",
      themText: "From Path to Pro, $419 a month",
    },
    {
      feature: "Change how the product works",
      us: "yes",
      usText: "It's your code",
      them: "no",
      themText: "Mighty's roadmap",
    },
    {
      feature: "Take your members and payments with you",
      us: "yes",
      usText: "It's your database",
      them: "partly",
      themText: "Members as a spreadsheet; subscribers stay put",
    },
  ],
  picks: {
    us: "you build with Claude Code or another agent, want no cut on sales and every member and payment in your own database, and want email from your own domain without paying for a higher plan.",
    them: "you want your community in an app members download from the stores, livestreams and an AI cohost built in, and nothing to host or set up yourself.",
  },
  cost: [
    {
      name: "Mighty Starter",
      plan: "Starter, billed yearly",
      monthly: 79,
      percent: 4.9,
      perOrder: 0.3,
      note: "The $79 plan, billed yearly, with Mighty's 2% cut and Stripe's 2.9% + 30¢ on your own Stripe.",
    },
    {
      name: "Mighty Momentum",
      plan: "Momentum, billed yearly",
      monthly: 209,
      percent: 3.9,
      perOrder: 0.3,
      note: "The $209 plan, billed yearly, with a 1% cut, where the API and MCP start, and Stripe's 2.9% + 30¢. It costs less than Starter above $13,000 a month.",
    },
  ],
  switching: [
    {
      title: "Download your members",
      text: "In Mighty, Admin → Members → Member List → Download emails you a spreadsheet of every member, from Starter up.",
      icon: "database",
    },
    {
      title: "Create their accounts",
      text: "There's no Mighty importer here. Save the spreadsheet as CSV and your agent writes a short import, or add members by hand.",
      icon: "users",
    },
    {
      title: "Rebuild spaces and courses",
      text: "Make spaces in Admin → Community. Admin → Courses → Import takes the lessons' video links, pasted one per line.",
      icon: "message",
    },
    {
      title: "Move payments to your Stripe",
      text: "Mighty's subscribers stay on the Stripe account they joined on, and Mighty says to manage plans only in Mighty. Open your plans here and invite members across before they renew.",
      icon: "card",
    },
  ],
  faqs: [
    {
      question: "Can I bring my Mighty members over?",
      answer:
        "As a list. From Starter up, Mighty's Member List downloads as a spreadsheet with each member's name, email and membership type. There's no Mighty importer here: save it as CSV and your agent writes a short import, or you add members by hand. Nobody is emailed unless you choose to.",
    },
    {
      question: "What happens to members paying on Mighty?",
      answer:
        "Mighty takes payments through a Stripe account you connect, and existing subscribers stay on the account where they first subscribed. Mighty says to manage plans only in Mighty, never in Stripe. Open your plans here on your own Stripe and invite members across before they renew.",
    },
    {
      question: "Is there an app like Mighty's?",
      answer:
        "Not in the app stores. Members add your site to their home screen, where it opens like an app and can show their notifications. On Mighty, members use the Mighty app on iOS and Android, and your own branded apps come with Mighty Pro.",
    },
    {
      question: "Mighty connects to Claude too. What's different?",
      answer:
        "Mighty's MCP connection starts on Momentum, $209 a month billed yearly, runs on monthly credits and works on what's in your community. Here the agent works on your code and your database, so it can change how the community works, not only what's in it.",
    },
    {
      question: "Do I need to be a developer?",
      answer:
        "Someone sets it up and deploys it: a developer, or you with Claude Code or another agent. After that, owners edit pages in the editor and run members, spaces, courses and billing in the admin, without code.",
    },
    {
      question: "When is Mighty the better choice?",
      answer:
        "When you want your community in an app members download from the stores, livestreams and an AI cohost built in, and nothing to host or set up yourself.",
    },
  ],
  sources: [
    {
      label: "Mighty's pricing",
      href: "https://www.onmighty.com/pricing",
      read,
      fees: true,
    },
    {
      label: "Mighty's pricing details",
      href: "https://www.onmighty.com/_llms/pricing.md",
      read,
      fees: true,
    },
    {
      label: "Mighty's help on transaction fees",
      href: "https://docs.onmighty.com/for-hosts/payments-and-access/does-mighty-networks-charge-a-transaction-fee",
      read,
      fees: true,
    },
    {
      label: "Mighty's help on connecting Stripe",
      href: "https://docs.onmighty.com/for-hosts/payments-and-access/how-do-i-connect-and-disconnect-stripe-to-my-mighty-network",
      read,
    },
    {
      label: "Mighty's help on member data",
      href: "https://docs.onmighty.com/for-hosts/analytics-and-integrations/can-i-download-my-member-data",
      read,
    },
    {
      label: "Mighty's help on its app",
      href: "https://docs.onmighty.com/for-hosts/setting-up-your-network/does-mighty-networks-have-an-app",
      read,
    },
    {
      label: "Mighty's help on your own domain",
      href: "https://docs.onmighty.com/for-hosts/admin-and-moderation/can-i-use-my-own-web-domain-with-mighty-networks",
      read,
    },
    {
      label: "Mighty's help on downgrading or cancelling",
      href: "https://docs.onmighty.com/for-hosts/admin-and-moderation/how-do-i-downgrade-or-cancel-my-plan",
      read,
    },
    {
      label: "Mighty's agent brief",
      href: "https://www.onmighty.com/agents.md",
      read,
    },
  ],
  alternatives: {
    bestFor: "Communities in their own app",
    reasons: [
      {
        title: "A cut on every sale",
        text: "Mighty takes 2% of sales on Starter and 1% on Momentum and Path to Pro, on top of Stripe's fees.",
      },
      {
        title: "The lowest cut moved up",
        text: "Mighty's 0.5% cut, once on the legacy Growth plan, is now only on Mighty Pro, at custom pricing.",
      },
      {
        title: "Own email costs more",
        text: "Email from your own domain needs Path to Pro, at $419 a month billed yearly.",
      },
      {
        title: "Subscribers stay put",
        text: "Existing subscribers stay on the Stripe account they joined on, and switching accounts goes through Mighty's support.",
      },
    ],
    others: ["circle", "skool", "kajabi", "patreon"],
  },
};
