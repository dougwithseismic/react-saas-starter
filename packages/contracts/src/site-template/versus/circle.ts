// WithSeismic Starter versus Circle (PRD 115). Circle's facts are from docs/MARKET.md
// ("Creator platforms", researched 2026-12-01) and docs/market/creators-ai.md
// (checked again 2026-12-03); each one's source is below.
import type { Competitor } from "./types.js";

const read = "2026-12-01";
const checked = "2026-12-03";

export const circle: Competitor = {
  key: "circle",
  name: "Circle",
  group: "creators",
  icon: "message",
  what: "A members' community with events, chat, courses and apps, on Circle's platform.",
  title: "WithSeismic Starter vs Circle",
  description:
    "Circle or WithSeismic Starter for a members' community: where Circle is ahead today, what you own here instead, what each costs as you grow, and how to move over.",
  hero: {
    title:
      "Circle has more community tools. WithSeismic Starter gives you the code.",
    text: "Circle runs chat, breakout rooms and apps for members today. WithSeismic Starter's community is spaces, threads, chat, moderators, events and direct messages, beside courses, a newsletter and a store, in code you own.",
    stats: [
      {
        value: "$2,616",
        label:
          "a year less than Circle Professional at $10,000 a month in sales: its $89 plan, $19 Email Hub and 2% cut, against $20 of hosting and Stripe Billing's 0.7% here",
      },
      {
        value: "0%",
        label: "taken here, against Circle's 2% on Professional",
      },
      {
        value: "$199",
        label: "a month for Circle Business, the plan where Circle MCP starts",
      },
    ],
  },
  rent: [
    {
      topic: "code",
      them: "Circle's platform. Circle MCP starts on Business, and since May 2026 its calls count against Admin API limits.",
      us: "Your own repo, typed end to end, tested, with a handbook page per part. Your agent can change how the community works.",
    },
    {
      topic: "members",
      them: "A members CSV, and the Admin and Data APIs.",
      us: "Members, posts, progress and orders in your own Postgres.",
    },
    {
      topic: "payments",
      them: "A Stripe account you create, with Circle's cut on top: 2% on Professional, 1% on Business, 0.5% on Plus.",
      us: "Your own Stripe at Stripe's price, with no cut on top.",
    },
    {
      topic: "domain",
      them: "Newsletter email is the Email Hub add-on: free to 100 contacts, $19 a month for 101 to 1,000, $439 at 100,000.",
      us: "The newsletter is built in and sends from your own domain through Resend or Amazon SES, with no per-contact price from us.",
    },
    {
      topic: "roadmap",
      them: "Circle's. Its Eclipse release became the default for every customer on 1 October 2026.",
    },
    {
      topic: "leaving",
      them: "To disconnect your Stripe you must first cancel every active member subscription, and only support can do it.",
    },
  ],
  clips: ["courses", "newsletter", "paywalls"],
  rows: [
    {
      feature: "Spaces, threads and moderators",
      note: "Here with mentions, answers, reactions, search, edit history and a 30-day restore.",
      us: "yes",
      them: "yes",
    },
    {
      feature: "Live events with RSVPs and replays",
      note: "Here with a waitlist, reminders, calendar files and a feed, a live room with the stream, a chat and a Q&A, and the recording made a course lesson.",
      us: "yes",
      usText: "Your stream, with live chat and Q&A",
      them: "yes",
      themText: "Breakout rooms, transcripts, recurring RSVPs",
    },
    {
      feature: "Chat",
      us: "yes",
      usText: "Chat spaces with threads, and direct messages, live",
      them: "yes",
    },
    {
      feature: "Points, levels and a member map",
      us: "partly",
      usText: "Points, levels and a directory; no map",
      them: "yes",
    },
    {
      feature: "Member apps for iOS, Android and desktop",
      us: "partly",
      usText: "Your site on their home screen, with notifications",
      them: "yes",
      themText: "From Professional; branded on Plus",
    },
    {
      feature: "AI agents that answer members",
      us: "no",
      them: "yes",
      themText: "On Business and above",
    },
    {
      feature: "A marketplace that sends members",
      us: "no",
      usText: "You bring your members",
      them: "yes",
      themText: "Discover 2.0, opt-in",
    },
    {
      feature: "Courses with quizzes and certificates",
      us: "yes",
      them: "partly",
      themText: "Quizzes, drip and cohorts; no native certificates",
    },
    {
      feature: "A newsletter included",
      us: "yes",
      usText: "Sent from your own domain",
      them: "partly",
      themText: "Email Hub, $19 a month from 101 contacts",
    },
    {
      feature: "No cut on sales",
      us: "yes",
      them: "no",
      themText: "2% on Professional, down to 0.5% on Plus",
    },
    {
      feature: "Change how the product works",
      us: "yes",
      usText: "It's your code",
      them: "no",
      themText: "Circle's roadmap",
    },
  ],
  picks: {
    us: "you want no cut on sales and every member, post and payment in your own database, want courses with certificates, a newsletter from your own domain and a store in the same codebase, and build with Claude Code and want to change how the community works.",
    them: "your members gather for live events and chat today, you want member apps or AI agents answering members without building them, or you'd like Circle's own team to design and run the programme through Circle Studios.",
  },
  cost: [
    {
      name: "Circle Professional",
      plan: "Professional with Email Hub",
      monthly: 108,
      percent: 4.9,
      perOrder: 0.3,
      note: "The $89 plan, billed yearly, with Circle's 2% cut, $19 of Email Hub for 101 to 1,000 contacts, and Stripe's 2.9% + 30¢ on your own Stripe.",
    },
    {
      name: "Circle Business",
      plan: "Business with Email Hub",
      monthly: 218,
      percent: 3.9,
      perOrder: 0.3,
      note: "The $199 plan, billed yearly, with a 1% cut, where Circle MCP and AI agents start, plus $19 of Email Hub and Stripe's 2.9% + 30¢.",
    },
  ],
  session: {
    ask: "Give my agent a tool that lists this week's community questions nobody has answered, with links.",
    steps: [
      "Read docs/handbook/42-hooks.md: agent tools",
      "Read docs/handbook/45-community.md",
      "Read packages/db/src/schema/community.ts: question and answer_id",
      "Edit apps/server/src/app/index.ts: app_unanswered_questions, read-only, for admins, leaving out hidden and deleted posts",
      "Add a case to apps/server/tests/integration/app-tools.test.ts",
      "Run pnpm verify: types, lint and tests pass",
    ],
    result:
      "Done. Ask Claude “what went unanswered this week?” and it answers from your own database, with a link to each thread. The tool lives in your own folder, and Admin → Developers lists it.",
  },
  switching: [
    {
      title: "Export your members",
      text: "Download your members from Circle as a CSV file.",
      icon: "database",
    },
    {
      title: "Create their accounts",
      text: "Your agent writes a short import with Better Auth, the way the course import does it: each member gets an account with no password and signs in with a sign-in link.",
      icon: "users",
    },
    {
      title: "Rebuild your spaces",
      text: "Make spaces and groups in Admin → Community, each readable by everyone signed in, some plans or a course's students, and name moderators by email.",
      icon: "message",
    },
    {
      title: "Bring your courses",
      text: "Admin → Courses → Import takes the lessons' video links, pasted one per line. YouTube, Vimeo and Loom videos play in the lesson.",
      icon: "graduation",
    },
    {
      title: "Move payments to your Stripe",
      text: "Circle connects to a Stripe account you created, but every active member subscription must be cancelled before its support disconnects it. Open your plans here and move members over first.",
      icon: "card",
    },
  ],
  faqs: [
    {
      question: "Does WithSeismic Starter have events, chat and apps?",
      answer:
        "Events, yes: members answer going, maybe or can't go, with a waitlist, reminders and calendar files, and a recording becomes a course lesson. The meeting runs on your own link (Zoom, Meet or any). Points, levels, a leaderboard and a member directory are here too. Members can add your site to their home screen, where it opens like an app with a tab bar and can show their notifications. Members message each other one to one, live, with an inbox, and talk in chat spaces, with a thread on any message.",
    },
    {
      question: "What happens to my Stripe account?",
      answer:
        "Circle connects to a Stripe account you create with your own details and bank. To disconnect it you must first cancel every active member subscription and payment plan, and Circle's support does the disconnect. New plans here go on your own Stripe account.",
    },
    {
      question: "Circle has an MCP server too. What's different?",
      answer:
        "Circle MCP is on Business and above, and its calls count against Circle's Admin API limits. Here the agent works on your code and your database, so it can change how the community works, not only what's in it.",
    },
    {
      question: "Do I need to be a developer?",
      answer:
        "Someone sets it up and deploys it: a developer, or you with Claude Code or another agent. After that, owners edit pages in the editor and run spaces, moderators, courses and billing in the admin, without code.",
    },
    {
      question: "When is Circle the better choice?",
      answer:
        "When your members gather for live events and chat today, you want member apps or AI agents answering members without building them, or you'd like Circle's own team to design and run the programme through Circle Studios.",
    },
  ],
  sources: [
    {
      label: "Circle's pricing",
      href: "https://circle.so/_llms/pricing.md",
      read: checked,
      fees: true,
    },
    {
      label: "Circle's help on connecting Stripe",
      href: "https://help.circle.so/p/payments/paywall-setup/connect-a-stripe-account-for-paywalls",
      read: checked,
    },
    {
      label: "Circle's April 2026 release",
      href: "https://circle.so/product-updates/april-2026-release",
      read: checked,
    },
    {
      label: "Circle's August 2026 release",
      href: "https://circle.so/product-updates/august-2026-release",
      read: checked,
    },
    {
      label: "Circle's September 2026 release",
      href: "https://circle.so/product-updates/september-2026-release",
      read: checked,
    },
    {
      label: "Circle's Eclipse release",
      href: "https://circle.so/eclipse-release",
      read: checked,
    },
    {
      label: "Circle's API",
      href: "https://api.circle.so/",
      read: checked,
    },
    {
      label: "Circle's product overview",
      href: "https://circle.so/_llms/product.md",
      read,
    },
    {
      label: "Circle's comparison with Thinkific",
      href: "https://circle.so/de/compare/vs-thinkific",
      read,
    },
  ],
  alternatives: {
    bestFor: "Live events and member apps",
    reasons: [
      {
        title: "A cut on top of Stripe",
        text: "Circle takes 2% of sales on Professional, 1% on Business and 0.5% on Plus, on top of Stripe's fees.",
      },
      {
        title: "Email costs extra",
        text: "The newsletter is the Email Hub add-on: $19 a month for 101 to 1,000 contacts, and $439 at 100,000.",
      },
      {
        title: "Hard to leave with paying members",
        text: "To disconnect your Stripe account you must first cancel every active member subscription, and only support can do it.",
      },
    ],
    others: ["mighty-networks", "skool", "kajabi", "podia"],
  },
  footer: true,
};
