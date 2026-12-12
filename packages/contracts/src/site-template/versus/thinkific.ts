// WithSeismic Starter versus Thinkific (PRD 115, part B). The facts are from
// docs/market/versus-part-b.md (section 1, read 2026-12-09); each one's source
// is below. Its pricing page shows euros outside the US, so the USD prices are
// from its help article on the 2026 update and a US copy of the pricing page
// from 2026-12-08.
import type { Competitor } from "./types.js";

const read = "2026-12-09";

export const thinkific: Competitor = {
  key: "thinkific",
  name: "Thinkific",
  group: "creators",
  icon: "layers",
  what: "Courses, communities and memberships, on Thinkific's platform.",
  title: "WithSeismic Starter vs Thinkific",
  description:
    "Thinkific or WithSeismic Starter for courses, communities and memberships: what you rent and what you own, row by row, what each costs as you grow, and how to move over.",
  hero: {
    title:
      "Thinkific if you want a hosted school. WithSeismic Starter if you want to own all of it.",
    text: "Both run courses, communities and memberships. On Thinkific you pay from $82 a month, billed yearly, and percentages on top of card fees. Here the code, the members and the Stripe account are yours, and Claude Code changes anything you need.",
    stats: [
      {
        value: "$1,344",
        label:
          "a year less than Thinkific Start at $10,000 a month in sales: its $82 and 4.1% against $20 of hosting and 3.6% here",
      },
      {
        value: "10%",
        label:
          "Thinkific's price rise on Start and Grow from 13 August 2026, its first since 2022",
      },
      {
        value: "2%",
        label:
          "more on every sale on Start if you take payments through your own Stripe",
      },
    ],
  },
  rent: [
    {
      topic: "code",
      them: "Thinkific's platform. You build inside what it offers, and the API and webhooks start on Grow.",
    },
    {
      topic: "members",
      them: "Users, orders and progress reports as CSV. Community posts and quiz questions don't export.",
    },
    {
      topic: "payments",
      them: "Thinkific Payments: 2.9% + 30¢ a card, plus 0.7% on subscriptions and 0.5% on US sales for sales tax.",
    },
    {
      topic: "roadmap",
      them: "Thinkific's. It raised Start and Grow by about 10% from 13 August 2026.",
    },
    {
      topic: "leaving",
      them: "No course export as a file. Students keep being charged after you cancel unless you stop their subscriptions.",
    },
  ],
  clips: ["courses", "community"],
  rows: [
    {
      feature: "Courses with quizzes and certificates",
      note: "Lessons, free previews, progress, drip and a certificate for finishing.",
      us: "yes",
      them: "yes",
      themText: "From Start",
    },
    {
      feature: "A community with live events",
      us: "yes",
      usText: "Spaces, events, levels and a leaderboard",
      them: "yes",
      themText: "One community on Start, three on Grow",
    },
    {
      feature: "A students' app in the app stores",
      us: "partly",
      usText: "Your site on their home screen, with notifications",
      them: "yes",
      themText: "Thinkific's app from Start; your own brand for $199 a month",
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
      feature: "US sales tax remitted for you",
      us: "yes",
      usText:
        "Global MoR built in (Stripe Managed Payments, Paddle, Lemon Squeezy, or Whop), with automatic fallback to standard Stripe for physical or mixed carts",
      them: "yes",
      themText: "US and Canada, on Thinkific Payments, for 0.5%",
    },
    {
      feature: "No monthly platform fee",
      note: "Card fees apply on both: here they're Stripe's, in your own account.",
      us: "yes",
      usText: "Hosting and email only",
      them: "no",
      themText: "From $82 a month, billed yearly",
    },
    {
      feature: "Your own Stripe at no extra cost",
      us: "yes",
      usText: "Stripe's fees only",
      them: "partly",
      themText: "2% more on Start, 1% on Grow",
    },
    {
      feature: "Change anything in the product",
      us: "yes",
      usText: "It's your code",
      them: "no",
      themText: "Thinkific's roadmap",
    },
    {
      feature: "Take your courses and members with you",
      us: "yes",
      usText: "It's your database",
      them: "partly",
      themText: "Users and orders as CSV; no course or community export",
    },
  ],
  picks: {
    us: "you build with Claude Code or another agent, want the code, the members and the Stripe account in your name, and would rather pay for hosting than a plan fee and extra percentages.",
    them: "you want a hosted school with courses, communities and live events, your students on an app in the app stores, and no code or hosting to look after.",
  },
  cost: [
    {
      plan: "Start, billed yearly",
      monthly: 82,
      percent: 4.1,
      perOrder: 0.3,
      note: "Thinkific Payments: 2.9% + 30¢ a US card, plus 0.7% on subscriptions and 0.5% on US sales for sales tax. Taking payments through your own Stripe instead adds 2% on Start.",
    },
  ],
  switching: [
    {
      title: "Export from Thinkific",
      text: "Export users from the Users report and orders from their table, as CSV files. Lesson files download one by one, and text lessons copy across by hand.",
      icon: "database",
    },
    {
      title: "Import your courses",
      text: "Admin → Courses → Import takes each lesson's video link, or a sheet of sections and lessons. Check shows what it would add, and nothing's written until you import.",
      icon: "graduation",
    },
    {
      title: "Bring your students",
      text: "Lay your users export out with the importer's columns and import it into a course. Each student gets an account and an enrolment, and nobody's emailed unless you choose to.",
      icon: "users",
    },
    {
      title: "Take payments on your Stripe",
      text: "New members subscribe through your own Stripe account. Cancel the Thinkific subscriptions before you end your plan, as Thinkific advises.",
      icon: "card",
    },
  ],
  faqs: [
    {
      question: "Can I bring my Thinkific courses over?",
      answer:
        "Yes, by video links or a sheet: Thinkific can't export a course as a file. Paste each lesson's video link, one per line, into Admin → Courses → Import, or fill a sheet with each lesson's section, title, text and video link, and a dry run shows what it would add first. YouTube, Vimeo and Loom videos play in the lesson; other videos come over as links, so upload those again.",
    },
    {
      question: "And my students?",
      answer:
        "Export your users from Thinkific's Users report as a CSV. The importer reads columns by name, so lay the file out with its columns and import it into a course: each student gets an account and an enrolment. Nobody is emailed unless you tick Invite them by email.",
    },
    {
      question: "What happens to students paying on Thinkific?",
      answer:
        "Their subscriptions keep charging after you cancel unless you stop them, and you can't edit them once your plan has ended. Thinkific's advice is to cancel them before you go. Then invite those students to subscribe here through your own Stripe account.",
    },
    {
      question: "Do I need to be a developer?",
      answer:
        "Someone sets it up and deploys it: a developer, or you with Claude Code or another agent. After that, owners edit pages in the editor and run members, courses and billing in the admin, without code.",
    },
    {
      question: "What does it cost next to Thinkific?",
      answer:
        "Thinkific Start is $82 a month, billed yearly, and Thinkific Payments charges 2.9% + 30¢ a card, plus 0.7% on subscriptions and 0.5% on US sales for sales tax. At $10,000 a month in $10 memberships that's $792 a month against $680 here, or $1,344 a year less.",
    },
    {
      question: "When is Thinkific the better choice?",
      answer:
        "When you never want to look after code or hosting, want your students on an app in the app stores, or want setup without a developer or agent.",
    },
  ],
  sources: [
    {
      label: "Thinkific's pricing",
      href: "https://www.thinkific.com/pricing/",
      read,
      fees: true,
    },
    {
      label: "Thinkific's pricing, a US copy from 8 December 2026",
      href: "https://web.archive.org/web/20261208224411/https://www.thinkific.com/pricing/",
      read,
      fees: true,
    },
    {
      label: "Thinkific's 2026 plan pricing update",
      href: "https://support.thinkific.com/hc/en-us/articles/41582716364567",
      read,
      fees: true,
    },
    {
      label: "Thinkific Payments fees",
      href: "https://support.thinkific.com/hc/en-us/articles/1500012376321",
      read,
      fees: true,
    },
    {
      label: "Thinkific's help on sales tax",
      href: "https://support.thinkific.com/hc/en-us/articles/13769059862551",
      read,
    },
    {
      label: "Thinkific's third-party payment gateway fee",
      href: "https://support.thinkific.com/hc/en-us/articles/22383950439575",
      read,
      fees: true,
    },
    {
      label: "Thinkific's help on exporting your content",
      href: "https://support.thinkific.com/hc/en-us/articles/360056548394",
      read,
    },
    {
      label: "Thinkific's help on cancelling your subscription",
      href: "https://support.thinkific.com/hc/en-us/articles/360030721453",
      read,
    },
    {
      label: "Thinkific's help on its mobile app",
      href: "https://support.thinkific.com/hc/en-us/articles/10664253689367",
      read,
    },
  ],
  alternatives: {
    bestFor: "Courses and communities, hosted",
    reasons: [
      {
        title: "Prices went up",
        text: "Thinkific raised Start and Grow by about 10% from 13 August 2026, its first rise since 2022.",
      },
      {
        title: "Percentages on top",
        text: "Thinkific Payments adds 0.7% on subscriptions and 0.5% on US sales for sales tax, on top of 2.9% + 30¢ a card.",
      },
      {
        title: "Own Stripe costs extra",
        text: "Taking payments through your own Stripe instead of Thinkific Payments adds 2% on Start and 1% on Grow.",
      },
      {
        title: "No course export",
        text: "Thinkific can't export a course as a file, and community posts and quiz questions don't export at all.",
      },
    ],
    others: ["teachable", "kajabi", "podia", "circle"],
  },
};
