// WithSeismic Starter versus Teachable (PRD 115, part B). The facts are from
// docs/market/versus-part-b.md (section 1, read 2026-12-09); each one's source
// is below.
import type { Competitor } from "./types.js";

const read = "2026-12-09";

export const teachable: Competitor = {
  key: "teachable",
  name: "Teachable",
  group: "creators",
  icon: "graduation",
  what: "Courses, memberships and student apps, on Teachable's platform.",
  title: "WithSeismic Starter vs Teachable",
  description:
    "Teachable or WithSeismic Starter for selling courses: what you rent and what you own, row by row, what each costs as you grow, and how to move your courses and students over.",
  hero: {
    title:
      "Teachable if you want courses with nothing to host. WithSeismic Starter if you want to own all of it.",
    text: "Both sell courses and memberships. On Teachable you pay $29 a month, billed yearly, and 7.5% of every sale, or $69 a month with no cut, and build inside it. Here the code, the students and the Stripe account are yours, and Claude Code changes anything you need.",
    stats: [
      {
        value: "7.5%",
        label:
          "of every sale on Starter, Teachable's cheapest plan, before card fees",
      },
      {
        value: "$0.50",
        label:
          "a month for each student above 100 who didn't buy at checkout, imported ones included",
      },
      {
        value: "One by one",
        label:
          "how a course leaves Teachable: there's no course export, so files download singly",
      },
    ],
  },
  rent: [
    {
      topic: "code",
      them: "Teachable's platform. You build inside what it offers, and the API and webhooks start on Growth.",
    },
    {
      topic: "members",
      them: "Your users as a CSV, emailed to the school owner. Students who didn't buy at checkout cost $0.50 a month each above 100.",
    },
    {
      topic: "payments",
      them: "Teachable Payments: 2.9% + 30¢ a US card and 3.9% + 30¢ an international one, plus 7.5% on Starter.",
    },
    {
      topic: "roadmap",
      them: "Teachable's. It retired its old plans in June 2025, and from September 2026 charges for students who don't buy at checkout.",
    },
    {
      topic: "leaving",
      them: "No course export. Videos and files come out one at a time, and lesson text by copy and paste.",
    },
  ],
  clips: ["courses", "billing"],
  rows: [
    {
      feature: "Courses with quizzes and certificates",
      note: "Lessons, free previews, progress, drip and a certificate for finishing.",
      us: "yes",
      them: "partly",
      themText: "Quizzes on every plan; certificates from Growth, $139 a month",
    },
    {
      feature: "A students' app in the app stores",
      us: "partly",
      usText: "Your site on their home screen, with notifications",
      them: "yes",
      themText: "iOS and Android, with offline viewing, on every plan",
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
      feature: "Sales tax and VAT remitted for you",
      us: "yes",
      usText:
        "Built-in MoR (Stripe Managed Payments, Paddle, Lemon Squeezy, or Whop), with standard Stripe fallback for physical or mixed carts",
      them: "yes",
      themText: "US sales tax, EU VAT and Canadian GST, on teachable:pay",
    },
    {
      feature: "A course drafted for you by AI",
      us: "partly",
      usText: "Your agent drafts it through the course tools",
      them: "yes",
      themText: "Course Starter, on every plan",
    },
    {
      feature: "No cut on your sales, on any plan",
      note: "Card fees apply on both: here they're Stripe's, in your own account.",
      us: "yes",
      usText: "Stripe's fees only",
      them: "partly",
      themText: "7.5% on Starter; none from Builder, $69 a month",
    },
    {
      feature: "Bring students in without a fee per head",
      us: "yes",
      usText: "No fee per student",
      them: "partly",
      themText: "$0.50 a month each above 100, unless they bought",
    },
    {
      feature: "Change anything in the product",
      us: "yes",
      usText: "It's your code",
      them: "no",
      themText: "Teachable's roadmap",
    },
    {
      feature: "Take your courses and students with you",
      us: "yes",
      usText: "It's your database",
      them: "partly",
      themText: "Users and sales as CSV; no course export",
    },
  ],
  picks: {
    us: "you build with Claude Code or another agent, want the code, the students and the Stripe account in your name, and want certificates and student imports without a higher plan or a fee per head.",
    them: "you want to sell courses without looking after code or hosting, want your students on a native app in the app stores, and want setup without a developer or agent.",
  },
  cost: [
    {
      name: "Teachable Starter",
      plan: "Starter, billed yearly",
      monthly: 29,
      percent: 10.4,
      perOrder: 0.3,
      note: "Teachable's 7.5% on Starter, plus Teachable Payments' 2.9% + 30¢ a US card.",
    },
    {
      name: "Teachable Builder",
      plan: "Builder, billed yearly",
      monthly: 69,
      percent: 2.9,
      perOrder: 0.3,
      note: "No cut from Builder up, on Teachable Payments at 2.9% + 30¢ a US card. International cards are 3.9% + 30¢.",
    },
  ],
  session: {
    ask: "Check my Teachable students file before I import it.",
    steps: [
      "Read docs/handbook/40-courses.md",
      "Read packages/contracts/src/course-import.ts",
      "Call check_course_import with the file: a dry run that writes nothing",
      "List the rows it can't use, by line and why",
      "Leave the import itself to you in Admin → Courses → Import",
    ],
    result:
      "Done. The rows it can't use are listed by line. Fix those, then import the file from Admin → Courses → Import.",
  },
  switching: [
    {
      title: "Export from Teachable",
      text: "Download your users and transactions as CSV files. Videos and files come out one at a time, and lesson text by copy and paste.",
      icon: "database",
    },
    {
      title: "Import your courses",
      text: "Admin → Courses → Import takes each lesson's video link, or a sheet of sections and lectures. Check shows what it would add, and nothing's written until you import.",
      icon: "graduation",
    },
    {
      title: "Bring your students",
      text: "Import a students file into a course. Each student gets an account and an enrolment, and nobody's emailed unless you choose to.",
      icon: "users",
    },
    {
      title: "Take payments on your Stripe",
      text: "New students subscribe through your own Stripe account. Cancel the Teachable subscriptions from its Sales page when you move.",
      icon: "card",
    },
  ],
  faqs: [
    {
      question: "Can I bring my Teachable courses over?",
      answer:
        "Yes, though Teachable has no course export to start from. Paste each lesson's video link, one per line, into Admin → Courses → Import, or fill a sheet with each lecture's section, title, text and video link, and a dry run shows what it would add first. YouTube, Vimeo and Loom videos play in the lesson. Videos hosted on Teachable download one at a time from its curriculum editor, so upload those again.",
    },
    {
      question: "And my students?",
      answer:
        "Export your users from Teachable as a CSV and import them into a course. The importer reads columns by name, so a sheet laid out by hand works too. Each student gets an account and an enrolment, and the lessons they'd finished where the file has their progress. Nobody is emailed unless you tick Invite them by email.",
    },
    {
      question: "What happens to students paying on Teachable?",
      answer:
        "When you cancel your Teachable plan, the school goes offline and their subscriptions can keep charging for up to 30 days. Cancel them from Teachable's Sales page, and invite those students to subscribe here through your own Stripe account.",
    },
    {
      question: "Do I need to be a developer?",
      answer:
        "Someone sets it up and deploys it: a developer, or you with Claude Code or another agent. After that, owners edit pages in the editor and run students, courses and billing in the admin, without code.",
    },
    {
      question: "Is Teachable ever cheaper?",
      answer:
        "Yes, at higher sales. Builder, at $69 a month billed yearly, takes no cut, so with Teachable Payments' 2.9% + 30¢ it costs less than $20 of hosting plus Stripe's fees here once you sell more than about $7,000 a month. Below that, and on Starter with its 7.5% cut, WithSeismic Starter costs less.",
    },
    {
      question: "When is Teachable the better choice?",
      answer:
        "When you never want to look after code or hosting, want your students on a native app in the app stores, or want setup without a developer or agent.",
    },
  ],
  sources: [
    {
      label: "Teachable's pricing",
      href: "https://teachable.com/pricing",
      read,
      fees: true,
    },
    {
      label: "Teachable's usage fees",
      href: "https://teachable.com/legal/usage-fees",
      read,
      fees: true,
    },
    {
      label: "Teachable's mobile app",
      href: "https://teachable.com/mobile-app",
      read,
    },
    {
      label: "Teachable's AI hub",
      href: "https://teachable.com/ai-hub",
      read,
    },
    {
      label: "Teachable's help on its 2025 plans",
      href: "https://intercom.help/teachableknowledgebase/en/articles/11682410",
      read,
    },
    {
      label: "Teachable's help on exporting users",
      href: "https://intercom.help/teachableknowledgebase/en/articles/11682398-users",
      read,
    },
    {
      label: "Teachable's help on exporting school content and data",
      href: "https://intercom.help/teachableknowledgebase/en/articles/12053250",
      read,
    },
    {
      label: "Teachable's help on cancelling a school plan",
      href: "https://intercom.help/teachableknowledgebase/en/articles/11682421-cancel-your-paid-school-plan",
      read,
    },
  ],
  alternatives: {
    bestFor: "Courses with student apps",
    reasons: [
      {
        title: "A cut on Starter",
        text: "Teachable's $29 Starter plan takes 7.5% of every sale on top of card fees.",
      },
      {
        title: "A fee per student",
        text: "Schools started since September 2026 pay $0.50 a month for each student above 100 who didn't buy at checkout, and older schools follow from April 2027.",
      },
      {
        title: "No course export",
        text: "Teachable can't export a course as one unit, so videos and files download one at a time.",
      },
      {
        title: "Plans were retired",
        text: "Teachable retired its Basic, Pro and Pro+ plans in June 2025 and moved schools to new prices at renewal.",
      },
    ],
    others: ["thinkific", "kajabi", "podia", "skool"],
  },
};
