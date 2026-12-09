// WithSeismic Starter versus Substack (PRD 115). Substack's facts are from
// docs/MARKET.md ("Creator platforms", researched 2026-12-01) and
// docs/market/creators-ai.md (checked again 2026-12-03); each one's source is
// below.
import type { Competitor } from "./types.js";

const read = "2026-12-01";
const checked = "2026-12-03";

export const substack: Competitor = {
  key: "substack",
  name: "Substack",
  group: "newsletters",
  icon: "newsletter",
  what: "Free and paid newsletters on Substack's network, for 10% of paid subscriptions.",
  title: "WithSeismic Starter vs Substack",
  description:
    "Substack or WithSeismic Starter for a paid newsletter: the 10% as you grow, who owns the sending reputation, what Substack does better, and how to move over.",
  hero: {
    title:
      "Substack finds you readers. WithSeismic Starter keeps every reader yours.",
    text: "Both publish free and paid posts by email. Substack takes 10% of paid subscriptions and sends from substack.com. Here the list, the Stripe account and the sending domain are yours, with no cut.",
    stats: [
      {
        value: "$11,760",
        label:
          "a year less than Substack at $10,000 a month in sales: its 10% against $20 of hosting here, card fees equal",
      },
      {
        value: "0%",
        label: "taken here from your paid subscriptions",
      },
      {
        value: "Yours",
        label:
          "the sending domain and its reputation: mail goes from your own domain",
      },
    ],
  },
  rent: [
    {
      topic: "members",
      them: "Exports give posts, the subscriber list and stats. iOS subscribers move as email addresses only.",
      us: "Subscribers, members and their history in your own Postgres. Export them whenever you like.",
    },
    {
      topic: "payments",
      them: "Your Stripe, with Substack's 10% on top. iOS readers pay Apple, at a price Substack raises by default to cover Apple's fee.",
      us: "Your own Stripe, with no cut. Readers pay on your site; there's no iOS in-app purchase.",
    },
    {
      topic: "domain",
      them: "A custom domain costs $50 once, but mail still goes from substack.com, so the sender reputation stays with Substack.",
      us: "Mail goes from a news. subdomain of your own domain, so the reputation you build stays yours.",
    },
    {
      topic: "roadmap",
      them: "Substack's. In July 2026 it added AI detection that readers can run on posts, notes and comments.",
      us: "Yours. Change sending, paywalls or the archive with your agent, and take new features from WithSeismic Starter when you want them.",
    },
    {
      topic: "leaving",
      them: "Substack keeps taking its 10% on existing paid subscriptions after you move, Ghost's migration guide warns.",
      us: "Nothing keeps a cut. It's your code, your list and your Stripe account.",
    },
  ],
  clips: ["newsletter", "paywalls", "courses"],
  rows: [
    {
      feature: "Free and paid posts, with an archive",
      note: "Here with a paywall break in the post and in the email.",
      us: "yes",
      them: "yes",
    },
    {
      feature: "Free until you earn",
      us: "no",
      usText: "Hosting and email from day one",
      them: "yes",
      themText: "No monthly fee; 10% of paid only",
    },
    {
      feature: "A network that brings readers",
      us: "no",
      usText: "You bring your readers",
      them: "yes",
      themText: "Notes, the app and recommendations",
    },
    {
      feature: "Readers subscribe in an iOS app",
      us: "no",
      them: "yes",
      themText: "Priced up to cover Apple's fee",
    },
    {
      feature: "Notes, chat and live video",
      us: "partly",
      usText:
        "A members' community with direct messages and chat spaces; no live video",
      them: "yes",
    },
    {
      feature: "Proven inbox placement",
      us: "partly",
      usText: "SPF, DKIM, DMARC and a warm-up; your domain earns its own",
      them: "yes",
      themText: "93.1% to Gmail's Primary tab in one test",
    },
    {
      feature: "Mail from your own domain",
      us: "yes",
      them: "no",
      themText: "From substack.com, even with a custom domain",
    },
    {
      feature: "Welcome emails and referrals",
      note: "Here also referral milestones with rewards, and subject line tests.",
      us: "yes",
      them: "yes",
    },
    {
      feature: "Revenue traced to each post",
      us: "yes",
      usText: "First and last touch",
      them: "partly",
      themText: "Last click",
    },
    {
      feature: "Courses beside the newsletter",
      us: "yes",
      usText: "With quizzes and certificates",
      them: "no",
    },
    {
      feature: "No cut on paid subscriptions",
      us: "yes",
      them: "no",
      themText: "10%, plus Stripe's fees",
    },
    {
      feature: "Change how the product works",
      us: "yes",
      usText: "It's your code",
      them: "no",
      themText: "Substack's roadmap",
    },
  ],
  picks: {
    us: "your list pays enough that 10% is real money and you want it sent from your own domain, you'd sell courses, products or a community beside the newsletter, and you build with Claude Code and want to change how sending and paywalls work.",
    them: "you're starting out and want no costs until readers pay, want Substack's network, Notes and app to find readers for you, or need readers to subscribe inside the iOS app.",
  },
  cost: [
    {
      plan: "Free, 10% of paid subscriptions",
      monthly: 0,
      percent: 13.6,
      perOrder: 0.3,
      note: "Substack's 10%, plus Stripe's 2.9% + 30¢ and Stripe Billing's 0.7% on your own Stripe (Substack's FAQ still quotes 0.5%, from 2022). The one-off $50 custom domain isn't counted.",
    },
  ],
  session: {
    ask: "Email this post only to readers who are enrolled in my course.",
    steps: [
      "Read docs/handbook/41-newsletter.md",
      "Read apps/server/src/modules/newsletter/recipients.ts: recipientsOf",
      "Edit packages/contracts/src/newsletter.ts: a course option in segmentSchema",
      "Edit recipients.ts: keep subscribers whose verified account is enrolled",
      "Edit apps/web/src/features/newsletter/admin/fields.tsx: Students of a course, with the live count",
      "Add cases to apps/server/tests/integration/newsletter.test.ts",
      "Run pnpm verify: types, lint and tests pass",
      "Update docs/handbook/41-newsletter.md",
    ],
    result:
      "Done. The post's audience offers Students of a course and shows the exact count before it goes. Unsubscribes and suppressions still apply, and the paywall break still decides who reads the paid part.",
  },
  switching: [
    {
      title: "Export from Substack",
      text: "Settings → Exports gives you your posts, your subscriber list and your stats.",
      icon: "database",
    },
    {
      title: "Bring your posts",
      text: "Admin → Newsletter → Import reads the export zip. Posts arrive with their own dates, paid ones locked at Substack's paywall break, and nothing is emailed. Check shows every row before anything is written.",
      icon: "newsletter",
    },
    {
      title: "Set up sending",
      text: "Add Resend or Amazon SES, save your news. subdomain, and add the SPF, DKIM and DMARC records Admin → Newsletter → Sending lists. Sending opens when they pass.",
      icon: "send",
    },
    {
      title: "Bring your readers",
      text: "Import the subscriber list too. Anyone still subscribed on Substack joins confirmed, with the day they subscribed there as their consent, and gets no email. Anyone who unsubscribed stays off the list.",
      icon: "mail",
    },
    {
      title: "Move paid subscribers",
      text: "Web subscriptions are already on your own Stripe. The import links each one to whoever signs in here with that address, at the price they pay now, with no new charge. iOS subscribers subscribe again, because Apple doesn't move billing.",
      icon: "card",
    },
  ],
  faqs: [
    {
      question: "Can I import my Substack archive?",
      answer:
        "Yes. Admin → Newsletter → Import reads Substack's export zip, and Check says what comes over, row by row, before anything is written. Published posts keep their dates, paid posts stay paid, and nobody is emailed.",
    },
    {
      question: "Do my subscribers come over?",
      answer:
        "Yes, without asking anyone to confirm again. Anyone still subscribed on Substack joins the list with their Substack signup date as consent, once you confirm they subscribed to your newsletter. Web paid subscriptions already sit in your Stripe account: the import links each to whoever signs in with that address, at the same price, and Stripe charges nobody twice. iOS subscribers move as email addresses only and subscribe again.",
    },
    {
      question: "Will my emails reach the inbox?",
      answer:
        "Sending waits until your domain's SPF, DKIM and DMARC pass, a new domain warms up on daily caps, and bounces and complaints suppress addresses for good. Your domain builds its own reputation, which takes time. Substack's shared one is strong today: 93.1% of tracked mail reached Gmail's Primary tab in one test.",
    },
    {
      question: "Does Substack keep a cut after I leave?",
      answer:
        "Ghost's migration guide warns that Substack keeps taking its 10% on existing paid subscriptions after you move. Plan for it before you move them.",
    },
    {
      question: "When is Substack the better choice?",
      answer:
        "When you're starting out and want no costs until readers pay, want Substack's network, Notes and app to find readers for you, or need readers to subscribe inside the iOS app.",
    },
  ],
  sources: [
    {
      label: "Substack's FAQ on paid subscriptions",
      href: "https://faq.substack.com/p/how-do-paid-subscriptions-on-substack",
      read: checked,
      fees: true,
    },
    {
      label: "Substack's in-app payments FAQ",
      href: "https://on.substack.com/p/in-app-payments-iap-faq",
      read: checked,
    },
    {
      label: "Substack on custom domains",
      href: "https://on.substack.com/p/new-add-a-custom-domain-to-your-substack",
      read: checked,
    },
    {
      label: "Substack's help on exports",
      href: "https://support.substack.com/hc/en-us/articles/360037466012-Getting-started-as-a-Substack-writer",
      read: checked,
    },
    {
      label: "Blog Herald on Substack's growth inside the app",
      href: "https://blogherald.com/blog-platforms-tools/n-substack-reported-32-million-new-subscribers-from-inside-the-app-in-three-months-most-bloggers-are-missing-what-that-means/",
      read: checked,
    },
    {
      label: "EmailToolTester on Substack's deliverability",
      href: "https://www.emailtooltester.com/en/blog/substack-email-deliverability/",
      read: checked,
    },
    {
      label: "Ghost's guide to moving from Substack",
      href: "https://docs.ghost.org/migration/substack/",
      read: checked,
    },
    {
      label: "Axios on Substack's AI detection",
      href: "https://www.axios.com/2026/07/23/substack-subscribers-ai-generated-content-pangram",
      read: checked,
    },
    {
      label: "AlternativeTo on Substack's August 2026 features",
      href: "https://alternativeto.net/news/2026/8/substack-unveils-creator-match-audience-specific-content-global-reply-rules-and-more/",
      read,
    },
    {
      label: "The Publishing Spectrum on Substack's growth sources",
      href: "https://thepublishingspectrum.substack.com/p/substacks-new-growth-sources-feature",
      read,
    },
  ],
  alternatives: {
    bestFor: "A free start and a reader network",
    reasons: [
      {
        title: "10% of every paid subscription",
        text: "Substack takes 10% of paid subscriptions, on top of Stripe's fees.",
      },
      {
        title: "Mail from substack.com",
        text: "Even with a custom domain, mail goes from substack.com, so the sender reputation stays with Substack.",
      },
      {
        title: "The cut follows you out",
        text: "Substack keeps taking its 10% on existing paid subscriptions after you move, Ghost's migration guide warns.",
      },
    ],
    others: ["beehiiv", "ghost", "kit", "patreon"],
  },
  footer: true,
};
