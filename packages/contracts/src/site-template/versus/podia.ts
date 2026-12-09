// WithSeismic Starter versus Podia (PRD 115, part B). The facts are from
// docs/market/versus-part-b.md (section 1, read 2026-12-09); each one's source
// is below.
import type { Competitor } from "./types.js";

const read = "2026-12-09";

export const podia: Competitor = {
  key: "podia",
  name: "Podia",
  group: "creators",
  icon: "bag",
  what: "Courses, downloads, a community and email, on Podia's platform.",
  title: "WithSeismic Starter vs Podia",
  description:
    "Podia or WithSeismic Starter for selling courses, downloads and a community: what you rent and what you own, row by row, what each costs as you grow, and how to move over.",
  hero: {
    title:
      "Podia if you want it all in one place with nothing to host. WithSeismic Starter if you want to own all of it.",
    text: "Both sell courses, downloads and a community. On Podia you pay $42 a month, billed yearly, and 5% of every sale, or $84 a month with no cut. Here the code, the members and the Stripe account are yours, and Claude Code changes anything you need.",
    stats: [
      {
        value: "5%",
        label:
          "of every sale on Mover, Podia's cheapest plan, on top of card fees",
      },
      {
        value: "$33 → $42",
        label:
          "Mover's price a month on yearly billing, from March to December 2026",
      },
      {
        value: "At once",
        label:
          "your Podia site goes offline when you cancel, and customers lose what they bought",
      },
    ],
  },
  rent: [
    {
      topic: "code",
      them: "Podia's platform. You build inside what it offers.",
    },
    {
      topic: "members",
      them: "Your contacts and each product's customers as CSV, without their tags.",
    },
    {
      topic: "payments",
      them: "Your own Stripe or PayPal, plus Podia's 5% on Mover. Its subscriptions can't move to another Stripe account.",
    },
    {
      topic: "roadmap",
      them: "Podia's. Mover went from $33 to $42 a month in 2026 and from unlimited products to 50.",
    },
    {
      topic: "leaving",
      them: "Your site goes offline when you cancel, and after 180 days your data can't be recovered.",
    },
  ],
  clips: ["courses", "store", "agents"],
  rows: [
    {
      feature: "Courses with quizzes and certificates",
      note: "Lessons, free previews, progress, drip and a certificate for finishing.",
      us: "yes",
      them: "yes",
      themText: "Drip, quizzes and certificates on every plan",
    },
    {
      feature: "A community with events",
      us: "yes",
      usText: "Spaces, events, levels and a leaderboard",
      them: "yes",
      themText: "Spaces, and live or in-person events",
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
      feature: "Your content moved over for you",
      us: "no",
      usText: "You move it: video links or a sheet in Admin → Courses → Import",
      them: "yes",
      themText: "Up to 50 products on Mover, 150 above",
    },
    {
      feature: "An AI assistant in the dashboard",
      us: "partly",
      usText: "Your own agent, through the MCP tools",
      them: "yes",
      themText: "Podia Agent built in, and MCP on every plan",
    },
    {
      feature: "No cut on your sales, on any plan",
      note: "Card fees apply on both: here they're Stripe's, in your own account.",
      us: "yes",
      usText: "Stripe's fees only",
      them: "partly",
      themText: "5% on Mover; none from Shaker, $84 a month",
    },
    {
      feature: "Change anything in the product",
      us: "yes",
      usText: "It's your code",
      them: "no",
      themText: "Podia's roadmap",
    },
    {
      feature: "Take your courses and members with you",
      us: "yes",
      usText: "It's your database",
      them: "partly",
      themText: "Contacts and sales as CSV, before you cancel",
    },
  ],
  picks: {
    us: "you build with Claude Code or another agent, want the code, the members and the Stripe account in your name, and would rather pay for hosting than a plan fee or a cut.",
    them: "you want courses, downloads, a community and email in one place, with someone to move your content over and nothing to host, and you'd rather not touch code.",
  },
  cost: [
    {
      name: "Podia Mover",
      plan: "Mover, billed yearly",
      monthly: 42,
      percent: 7.9,
      perOrder: 0.3,
      note: "Podia's 5% on Mover, plus 2.9% + 30¢ a card on your own Stripe or PayPal.",
    },
    {
      name: "Podia Shaker",
      plan: "Shaker, billed yearly",
      monthly: 84,
      percent: 2.9,
      perOrder: 0.3,
      note: "No cut from Shaker up, plus 2.9% + 30¢ a card on your own Stripe or PayPal.",
    },
  ],
  session: {
    ask: "Draft a five-lesson course from my workshop notes.",
    steps: [
      "Read docs/handbook/40-courses.md",
      "Read apps/server/src/modules/agent-tools/course-tools.ts",
      "Call create_course: a draft course with two modules",
      "Call add_lesson five times, each lesson a draft page",
      "Write each lesson's page with the page tools",
    ],
    result:
      "Done. Five draft lessons wait in Admin → Courses for you to read and publish from the editor.",
  },
  switching: [
    {
      title: "Export from Podia",
      text: "Export your contacts from Audience and your sales from the invoices page, as CSV files. Do it before you cancel: the dashboard closes when you do.",
      icon: "database",
    },
    {
      title: "Import your courses",
      text: "Admin → Courses → Import takes each lesson's video link, or a sheet of sections and lessons. Check shows what it would add, and nothing's written until you import.",
      icon: "graduation",
    },
    {
      title: "Bring your customers",
      text: "Lay a product's customers file out with the importer's columns and import it into the course. Other lists come over by hand.",
      icon: "users",
    },
    {
      title: "Take payments on your Stripe",
      text: "New members subscribe through your own Stripe account. Podia's subscriptions stop at the end of your Podia billing period when you cancel.",
      icon: "card",
    },
  ],
  faqs: [
    {
      question: "Can I bring my Podia courses over?",
      answer:
        "Yes, by video links or a sheet: Admin → Courses → Import reads Kajabi and Teachable files, not Podia's. Paste each lesson's video link, one per line, or fill a sheet with each lesson's section, title, text and video link, and a dry run shows what it would add first. YouTube, Vimeo and Loom videos play in the lesson; files come over by hand.",
    },
    {
      question: "And my customers?",
      answer:
        "Export each product's customers from Podia as a CSV. The importer reads columns by name, so lay the file out with its columns and import it into the course: each customer gets an account and an enrolment. Nobody is emailed unless you tick Invite them by email.",
    },
    {
      question: "What happens to members paying on Podia?",
      answer:
        "Their subscriptions sit in your own Stripe account but run through Podia, and Podia says they can't move to another Stripe account. When you cancel Podia, the charges stop at the end of your billing period. Invite those members to subscribe here before then.",
    },
    {
      question: "Do I need to be a developer?",
      answer:
        "Someone sets it up and deploys it: a developer, or you with Claude Code or another agent. After that, owners edit pages in the editor and run members, courses and the store in the admin, without code.",
    },
    {
      question: "Is Podia ever cheaper?",
      answer:
        "On Shaker, at higher sales. At $84 a month billed yearly with no cut, Shaker costs less than $20 of hosting plus Stripe's fees here once you sell more than about $9,100 a month. Mover's 5% cut makes it dearer than WithSeismic Starter at any level of sales.",
    },
    {
      question: "When is Podia the better choice?",
      answer:
        "When you never want to look after code or hosting, want Podia to move your content over for you, or want an AI assistant built into the dashboard.",
    },
  ],
  sources: [
    {
      label: "Podia's pricing",
      href: "https://www.podia.com/pricing",
      read,
      fees: true,
    },
    {
      label: "Podia's pricing, a copy from 16 March 2026",
      href: "https://web.archive.org/web/20260316153152/https://www.podia.com/pricing",
      read,
    },
    {
      label: "Podia's help on transaction fees",
      href: "https://help.podia.com/en/articles/11371138-understanding-podia-transaction-fees",
      read,
      fees: true,
    },
    {
      label: "Podia's help on disconnecting Stripe",
      href: "https://help.podia.com/en/articles/11370303",
      read,
    },
    {
      label: "Podia's help on exporting contacts",
      href: "https://help.podia.com/en/articles/11370285-exporting-your-contacts",
      read,
    },
    {
      label: "Podia's help on cancelling",
      href: "https://help.podia.com/en/articles/11370476-what-happens-when-i-cancel-my-account",
      read,
    },
    {
      label: "Podia's help on Podia Agent",
      href: "https://help.podia.com/en/articles/17358217",
      read,
    },
    {
      label: "Podia's help on its MCP",
      href: "https://help.podia.com/en/articles/16665832",
      read,
    },
    {
      label: "Podia on removing its free plan",
      href: "https://www.podia.com/articles/why-podia-is-removing-our-free-plan",
      read,
    },
  ],
  alternatives: {
    bestFor: "Courses, downloads and community",
    reasons: [
      {
        title: "A cut on Mover",
        text: "Podia's cheapest plan, Mover, takes 5% of every sale.",
      },
      {
        title: "Prices went up",
        text: "Mover went from $33 to $42 a month on yearly billing during 2026, and now stops at 50 products.",
      },
      {
        title: "Offline the day you cancel",
        text: "Cancelling takes your Podia site offline at once, and customers lose access to what they bought.",
      },
      {
        title: "No free plan",
        text: "Podia removed its free plan in October 2024 and offers a 14-day trial instead.",
      },
    ],
    others: ["teachable", "thinkific", "kajabi", "gumroad"],
  },
};
