// WithSeismic Starter versus Kajabi (PRD 115). Kajabi's facts are from docs/MARKET.md
// ("Creator platforms", researched 2026-12-01) and docs/market/creators-ai.md
// (checked again 2026-12-03); each one's source is below.
import type { Competitor } from "./types.js";

const read = "2026-12-01";
const checked = "2026-12-03";

export const kajabi: Competitor = {
  key: "kajabi",
  name: "Kajabi",
  group: "creators",
  icon: "graduation",
  what: "Courses, memberships and a community, on Kajabi's platform.",
  title: "WithSeismic Starter vs Kajabi",
  description:
    "Kajabi or WithSeismic Starter for courses, memberships and a community: what you rent and what you own, row by row, what each costs as you grow, and how to move over.",
  hero: {
    title:
      "Kajabi if you never want to see code. WithSeismic Starter if you want to own all of it.",
    text: "Both sell courses, memberships and a community. On Kajabi you pay from $143 a month for the platform and build inside it. Here the code, the members and the Stripe account are yours, and Claude Code changes anything you need.",
    stats: [
      {
        value: "$1,476",
        label:
          "a year less than Kajabi Basic: its $143 plan against $20 of hosting here, card fees equal",
      },
      {
        value: "100%",
        label: "of the code, the members and the Stripe account in your name",
      },
      {
        value: "Dry run",
        label: "before your Kajabi courses and students come over",
      },
    ],
  },
  rent: [
    {
      topic: "code",
      them: "Kajabi's platform. You build inside what it offers and can't change how it works.",
    },
    {
      topic: "members",
      them: "Your contacts and each product's customers, as CSV exports.",
    },
    {
      topic: "payments",
      them: "Kajabi Payments: 2.9% + 30¢ a card, and 0.7% more on subscriptions.",
    },
    {
      topic: "roadmap",
      them: "Kajabi's. It raised prices in January 2026 without keeping existing plans on the old price.",
    },
    {
      topic: "leaving",
      them: "Courses copy only to another Kajabi site, and videos come out by hand.",
    },
  ],
  clips: ["courses", "paywalls"],
  rows: [
    {
      feature: "Courses with quizzes and certificates",
      note: "Lessons, free previews, progress, drip and a certificate for finishing.",
      us: "yes",
      them: "yes",
    },
    {
      feature: "A community for your members",
      us: "yes",
      usText: "Spaces, events, levels and a leaderboard",
      them: "yes",
      themText: "Challenges, meetups and a leaderboard",
    },
    {
      feature: "A members' app in the app stores",
      us: "partly",
      usText: "Your site on their home screen, with notifications",
      them: "yes",
      themText: "A shared app; your own brand on Pro",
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
      feature: "No monthly platform fee",
      note: "Card fees apply on both: here they're Stripe's, in your own account.",
      us: "yes",
      usText: "Hosting and email only",
      them: "no",
      themText: "From $143 a month, billed yearly",
    },
    {
      feature: "Change anything in the product",
      us: "yes",
      usText: "It's your code",
      them: "no",
      themText: "Kajabi's roadmap",
    },
    {
      feature: "Take your courses and members with you",
      us: "yes",
      usText: "It's your database",
      them: "partly",
      themText: "Contacts as CSV; courses only to Kajabi",
    },
  ],
  picks: {
    us: "you build with Claude Code or another agent, want the code, the members and the Stripe account in your name, and would rather pay for hosting than a platform fee.",
    them: "you never want to look after code or hosting, want a members' app in the app stores, or need challenges in your community today.",
  },
  cost: [
    {
      plan: "Basic, billed yearly",
      monthly: 143,
      percent: 3.6,
      perOrder: 0.3,
      note: "Kajabi Payments: 2.9% + 30¢ a card, plus 0.7% on subscriptions. Taking payments through your own Stripe instead adds 2% on Basic.",
    },
  ],
  session: {
    ask: "Email students who finish a course an offer for the next one.",
    steps: [
      "Read docs/handbook/40-courses.md",
      "Read apps/server/src/modules/courses/certificates.ts",
      "Read apps/server/src/modules/courses/mail.ts",
      "Edit mail.ts: a “What's next” email when a certificate is issued",
      "Add a test to course-certificates-funnel.test.ts",
      "Run pnpm verify: types, lint and tests pass",
    ],
    result:
      "Done. Finishers get the offer with their certificate, and the handbook page says so.",
  },
  switching: [
    {
      title: "Export from Kajabi",
      text: "Download your contacts and each product's customers as CSV files. Videos come out by hand.",
      icon: "database",
    },
    {
      title: "Import your courses",
      text: "Admin → Courses → Import reads Kajabi's course export. Check shows what it would add, and nothing's written until you import.",
      icon: "graduation",
    },
    {
      title: "Bring your students",
      text: "Each student gets an account, an enrolment and the lessons they'd finished. Nobody's emailed unless you choose to.",
      icon: "users",
    },
    {
      title: "Take payments on your Stripe",
      text: "New members subscribe through your own Stripe account. Let the Kajabi subscriptions run out there.",
      icon: "card",
    },
  ],
  faqs: [
    {
      question: "Can I bring my Kajabi courses over?",
      answer:
        "Yes. Admin → Courses → Import reads Kajabi's course export (a CSV up to 6 MB) or a list of video links, and a dry run shows what it would add first. Courses arrive as drafts with their modules and lessons. YouTube, Vimeo and Loom videos play in the lesson; videos hosted on Kajabi come over as links, so upload those again.",
    },
    {
      question: "And my students?",
      answer:
        "Import Kajabi's customers file into a course. Each student gets an account, an enrolment and the lessons they'd finished. Nobody is emailed unless you tick Invite them by email.",
    },
    {
      question: "What happens to members paying on Kajabi?",
      answer:
        "Their subscriptions stay on Kajabi until they end. New members subscribe through your own Stripe account, so open the new plan here and let the old ones run out.",
    },
    {
      question: "Do I need to be a developer?",
      answer:
        "Someone sets it up and deploys it: a developer, or you with Claude Code or another agent. After that, owners edit pages in the editor and run members, courses and billing in the admin, without code.",
    },
    {
      question: "What does it cost to run?",
      answer:
        "No plan fee and no cut. You pay Stripe's fees on your sales, hosting (about $20 a month on Railway for a typical app with its database) and your email provider, straight to each of them.",
    },
    {
      question: "When is Kajabi the better choice?",
      answer:
        "When you never want to look after code or hosting, want a members' app in the app stores, or need challenges in your community today.",
    },
  ],
  sources: [
    {
      label: "Kajabi's pricing",
      href: "https://kajabi.com/pricing",
      read: checked,
      fees: true,
    },
    {
      label: "Kajabi Payments fees, United States",
      href: "https://help.kajabi.com/en/articles/17174624-kajabi-payments-fees-united-states",
      read,
      fees: true,
    },
    {
      label: "Kajabi's help on its mobile app",
      href: "https://help.kajabi.com/en/articles/17616207-use-a-kajabi-mobile-app",
      read,
    },
    {
      label: "Ruzuku on switching from Kajabi",
      href: "https://www.ruzuku.com/learn/articles/switching-from-kajabi",
      read,
    },
    {
      label: "Learning Revolution's Kajabi review",
      href: "https://www.learningrevolution.net/kajabi-review",
      read,
    },
  ],
  alternatives: {
    bestFor: "Courses with nothing to host",
    reasons: [
      {
        title: "A platform fee every month",
        text: "Kajabi starts at $143 a month on yearly billing, before card fees.",
      },
      {
        title: "Prices rose for everyone",
        text: "Kajabi raised prices in January 2026 without keeping existing plans on the old price.",
      },
      {
        title: "Courses stay on Kajabi",
        text: "Courses copy only to another Kajabi site, and videos come out by hand.",
      },
      {
        title: "A fee on your own Stripe",
        text: "Taking payments through your own Stripe instead of Kajabi Payments adds 2% on Basic.",
      },
    ],
    others: [
      "teachable",
      "thinkific",
      "podia",
      "skool",
      "circle",
      "mighty-networks",
    ],
  },
  footer: true,
};
