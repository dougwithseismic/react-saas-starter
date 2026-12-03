// The starter versus Skool (PRD 115). Skool's facts are from docs/MARKET.md
// ("Creator platforms", researched 2026-12-01) and docs/market/creators-ai.md
// (checked again 2026-12-03); each one's source is below.
import type { Competitor } from "./types.js";

const read = "2026-12-01";
const checked = "2026-12-03";

export const skool: Competitor = {
  key: "skool",
  name: "Skool",
  group: "creators",
  icon: "users",
  what: "A paid community with courses and live calls, on Skool's platform and billing.",
  title: "The starter vs Skool",
  description:
    "Skool or the starter for a paid community with courses: what each does better, who holds the billing, what each costs as you grow, and how to move your members.",
  hero: {
    title:
      "Skool brings members to you. The starter puts all of it in your name.",
    text: "Both run a paid community with courses. Skool bills your members on its own Stripe, and every Skool community looks alike. Here the community, the courses, the newsletter and the Stripe account are yours, on your own site.",
    stats: [
      {
        value: "10%",
        label: "of every sale, plus 30¢, on Skool Hobby",
      },
      {
        value: "0%",
        label: "taken here. You pay Stripe and your host directly",
      },
      {
        value: "1 codebase",
        label: "for your community, courses, newsletter and store",
      },
    ],
  },
  rent: [
    {
      topic: "code",
      them: "Skool's platform. There's no API, and no export for posts or courses.",
      us: "Every line in your own repo, with an API you control. Typed end to end, tested, with a handbook page per part.",
    },
    {
      topic: "members",
      them: "The Members export may hold only the answers to membership questions, not emails, so check it or ask support.",
      us: "Members, emails, posts and progress in your own Postgres. Export them whenever you like.",
    },
    {
      topic: "payments",
      them: "Skool bills on its own Stripe as merchant of record, so you can't bring your own account. USD only.",
      us: "Your own Stripe account, in your name, with no cut on top. You're the seller, so sales tax is yours to file.",
    },
    {
      topic: "roadmap",
      them: "Skool's. Points and levels are fixed: a point per like, and owners can't change the values.",
      us: "Yours. Have your agent add the rules you want, like points for answers, and take new features from the starter when you want them.",
    },
    {
      topic: "design",
      them: "Every Skool community looks alike, and members use one Skool app for every group they join.",
      us: "Your own site and look. Owners edit every page in place, without code.",
    },
    {
      topic: "leaving",
      them: "After the paid period the group is archived read-only, and archived groups get no payout, so collect it first.",
    },
  ],
  clips: ["courses", "paywalls", "newsletter"],
  rows: [
    {
      feature: "Spaces, posts and threads",
      note: "Here with replies, quotes, mentions, answers, reactions and search.",
      us: "yes",
      them: "yes",
    },
    {
      feature: "An audience that finds your group",
      us: "no",
      usText: "You bring your members",
      them: "yes",
      themText: "Discovery ranks groups by growth and engagement",
    },
    {
      feature: "Sales tax and VAT handled for you",
      us: "partly",
      usText: "You're the seller; the store can use Stripe Tax",
      them: "yes",
      themText: "Skool is merchant of record",
    },
    {
      feature: "Live calls built in",
      us: "no",
      usText: "Not built yet",
      them: "yes",
      themText: "Go live and record in the app or browser",
    },
    {
      feature: "Points and levels",
      us: "no",
      usText: "Not built yet",
      them: "yes",
      themText: "Built in, with fixed values",
    },
    {
      feature: "Courses with quizzes and certificates",
      us: "yes",
      usText: "Plus drip by date or cohort",
      them: "no",
      themText: "Drip by days since joining only",
    },
    {
      feature: "Your own Stripe account",
      us: "yes",
      them: "no",
      themText: "Skool's own Stripe",
    },
    {
      feature: "A newsletter from your own domain",
      us: "yes",
      them: "partly",
      themText: "Broadcasts only",
    },
    {
      feature: "An affiliate programme",
      note: "Here 20% for 12 months by default, held for the 30-day refund window.",
      us: "yes",
      them: "yes",
      themText: "In the $99 plan",
    },
    {
      feature: "Export posts, courses and members",
      us: "yes",
      usText: "It's your database",
      them: "no",
      themText: "No export for posts, comments or videos",
    },
    {
      feature: "Change how the product works",
      us: "yes",
      usText: "It's your code",
      them: "no",
      themText: "Skool's roadmap",
    },
  ],
  picks: {
    us: "you want your own site, domain and Stripe account with members you can export, want courses with quizzes and certificates, a newsletter and a store beside the community, and build with Claude Code to set your own rules, like points for answers.",
    them: "you want Discovery to bring members to your group, want live calls and points and levels built in today, or would rather Skool handled sales tax and VAT as merchant of record.",
  },
  cost: [
    {
      name: "Skool Hobby",
      plan: "Hobby, $9 a month",
      monthly: 9,
      percent: 10,
      perOrder: 0.3,
      note: "10% + 30¢ on every sale, card processing included. Skool is merchant of record.",
    },
    {
      name: "Skool Pro",
      plan: "Pro, $99 a month",
      monthly: 99,
      percent: 2.9,
      perOrder: 0.3,
      note: "2.9% + 30¢ on charges up to $899 and 3.9% + 30¢ above, card processing included. Skool is merchant of record.",
    },
  ],
  session: {
    ask: "Give members 10 points for each reply marked as the answer, and open the Pro Tips space at 50 points.",
    steps: [
      "Read docs/handbook/45-community.md: Add a way to open a space",
      "Read packages/db/src/schema/community.ts: question and answer_id on posts",
      "Edit packages/contracts/src/community.ts: a points rule in spaceAccessSchema, spaceOpens and spaceLockText",
      "Edit apps/server/src/modules/community/service.ts: scopeFor counts a member's accepted answers",
      "Edit apps/web/src/features/community/admin/page.tsx: Members with at least N points",
      "Add cases to apps/server/tests/integration/community.test.ts: a member below 50 sees the lock and no posts",
      "Run pnpm verify: types, lint and tests pass",
      "Update docs/handbook/45-community.md",
    ],
    result:
      "Done. Points come only from replies the question's author or a moderator marked as the answer, so likes earn nothing. Members below 50 see what opens the space, and none of its posts.",
  },
  switching: [
    {
      title: "Export your members",
      text: "Skool's Members export may hold only the answers to your membership questions, not emails, so check the file or ask Skool's support.",
      icon: "users",
    },
    {
      title: "Rebuild your courses",
      text: "Skool has no course export. Admin → Courses → Import also takes the lessons' video links, pasted one per line, and YouTube, Vimeo and Loom videos play in the lesson.",
      icon: "graduation",
    },
    {
      title: "Open your spaces",
      text: "Make spaces in Admin → Community, each readable by everyone signed in, some plans or a course's students, and name moderators by email.",
      icon: "message",
    },
    {
      title: "Ask members to join again",
      text: "Skool holds the billing, so members subscribe again here, on your own Stripe. Send them the link while the group is still open.",
      icon: "mail",
    },
    {
      title: "Collect your payout",
      text: "Archived groups get no payout, so take yours before the paid period ends and the group is archived.",
      icon: "card",
    },
  ],
  faqs: [
    {
      question: "Can my members come over with their subscriptions?",
      answer:
        "No. Skool holds the billing on its own Stripe, so members subscribe again here, on yours. Collect your payout before the group is archived, because archived groups get no payout.",
    },
    {
      question: "Will I lose Skool's Discovery?",
      answer:
        "Yes. Discovery ranks groups by growth, engagement and retention, and penalises taking payments off Skool. Here members find you through your own site, search engines, the newsletter and affiliates.",
    },
    {
      question: "Does the community have points, levels and live calls?",
      answer:
        "Not yet. Events, then levels and a member directory, are later parts of the community. Today it's spaces, threads, mentions, reactions, answers, search and moderators. It's your code, so your agent can add points on your own rules, as in the example above.",
    },
    {
      question: "Who handles sales tax?",
      answer:
        "You do, as the seller: you register and file. The store can have Stripe Tax work the tax out at checkout. On Skool, Skool is merchant of record and collects and remits sales tax and VAT for you.",
    },
    {
      question: "Do I need to be a developer?",
      answer:
        "Someone sets it up and deploys it: a developer, or you with Claude Code or another agent. After that, owners edit pages in the editor and run members, spaces and courses in the admin, without code.",
    },
    {
      question: "When is Skool the better choice?",
      answer:
        "When you want Discovery to bring members to your group, want live calls and points and levels built in today, or would rather Skool handled sales tax and VAT as merchant of record.",
    },
  ],
  sources: [
    {
      label: "Skool's pricing",
      href: "https://www.skool.com/pricing",
      read: checked,
      fees: true,
    },
    {
      label: "Skool's payments FAQ",
      href: "https://help.skool.com/article/86-payments-faq",
      read: checked,
      fees: true,
    },
    {
      label: "Skool's Discovery FAQs",
      href: "https://help.skool.com/article/153-discovery-faqs",
      read: checked,
    },
    {
      label: "Skool's help on going live",
      href: "https://help.skool.com/article/210-how-to-go-live-on-skool",
      read: checked,
    },
    {
      label: "Skool's help on points and levelling",
      href: "https://help.skool.com/article/31-points-and-leveling",
      read: checked,
    },
    {
      label: "Ruzuku on cancelling Skool",
      href: "https://www.ruzuku.com/learn/articles/how-to-cancel-skool",
      read: checked,
    },
    {
      label: "Ruzuku on whether Skool is any good",
      href: "https://www.ruzuku.com/learn/articles/is-skool-any-good",
      read,
    },
    {
      label: "SkoolPrep's review of the Skool app",
      href: "https://skoolprep.com/skool-app-review",
      read,
    },
    {
      label: "SchoolMaker on moving from Skool",
      href: "https://schoolmaker.com/blog/skool-migration",
      read,
    },
  ],
};
