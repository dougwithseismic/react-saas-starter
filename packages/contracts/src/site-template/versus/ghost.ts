// WithSeismic Starter versus Ghost (PRD 115). Ghost's facts are from
// docs/market/creators-ai.md (researched 2026-12-03); each one's source is
// below. Claims it marks unconfirmed, like a community beyond comments, stay
// off the page.
import type { Competitor } from "./types.js";

const checked = "2026-12-03";

export const ghost: Competitor = {
  key: "ghost",
  name: "Ghost",
  group: "newsletters",
  icon: "pen",
  what: "An open-source newsletter and membership platform, on Ghost(Pro) or your own server.",
  title: "WithSeismic Starter vs Ghost",
  description:
    "Ghost or WithSeismic Starter for a paid newsletter: both with public code, both 0%. Where Ghost is ahead, what else the Starter runs, what each costs, and how to move over.",
  hero: {
    title:
      "Ghost runs your newsletter. WithSeismic Starter runs the whole business.",
    text: "Both have public code, take 0% and use your own Stripe. Ghost(Pro) hosts and sends for you. WithSeismic Starter also runs courses, a store and a community, in one codebase you extend with Claude Code.",
    stats: [
      {
        value: "1 codebase",
        label: "for your newsletter, courses, store and community",
      },
      {
        value: "Resend or SES",
        label:
          "to send your newsletter here. Self-hosted Ghost sends through Mailgun only",
      },
      {
        value: "$29",
        label:
          "a month for Ghost Publisher, billed yearly, for up to 1,000 members, with hosting and sending included",
      },
    ],
  },
  rent: [
    {
      topic: "code",
      them: "MIT-licensed and on GitHub. On Ghost(Pro) there's no SSH, database access or core changes; those need self-hosting.",
      us: "MIT-licensed too, in your own repo, changed on any host. Typed end to end and tested, built to extend with Claude Code.",
    },
    {
      topic: "members",
      them: "A members CSV with each Stripe customer id, and a JSON export of content. Comments and email analytics stay behind.",
      us: "Members, posts, orders and progress in your own Postgres, with nothing left behind.",
    },
    {
      topic: "payments",
      them: "Your own Stripe account, and Ghost takes 0%.",
      us: "Your own Stripe and 0% here too, selling plans, products, courses and bundles through it.",
    },
    {
      topic: "domain",
      them: "Ghost(Pro) sends your newsletter for you. Self-hosted, Mailgun is the only bulk email provider.",
      us: "Send through Resend or Amazon SES, from your own domain, once SPF, DKIM and DMARC pass.",
    },
    {
      topic: "roadmap",
      them: "Ghost's. In July 2025 its Starter plan went to $15 and lost paid tiers; staff said existing customers keep their old prices.",
    },
    {
      topic: "design",
      them: "Themes. Reviewers say theme and advanced changes need code.",
      us: "Owners edit every page in place, without code. The theme is code you can restyle.",
    },
  ],
  clips: ["store", "courses", "page-editor"],
  rows: [
    {
      feature: "Free and paid posts, on the web and by email",
      us: "yes",
      them: "yes",
    },
    {
      feature: "Newsletter sending included",
      us: "no",
      usText: "Bring Resend or SES",
      them: "yes",
      themText: "Unlimited sends on every Ghost(Pro) plan",
    },
    {
      feature: "Followers on Bluesky, Threads and Mastodon",
      us: "no",
      them: "yes",
      themText: "The social web, on every plan",
    },
    {
      feature: "Import from Substack, paid subscribers included",
      us: "yes",
      usText: "Linked through the same Stripe",
      them: "yes",
      themText: "Reattached through the same Stripe",
    },
    {
      feature: "Gift subscriptions and welcome sequences per tier",
      us: "partly",
      usText: "Welcome emails; no gifts",
      them: "yes",
    },
    {
      feature: "Managed hosting, backups and updates",
      us: "no",
      usText: "You host it, on Railway or anywhere",
      them: "yes",
      themText: "Ghost(Pro)",
    },
    {
      feature: "One-off products and courses",
      us: "yes",
      usText: "A store, bundles and courses",
      them: "no",
      themText: "Ghost points to Gumroad or Shopify",
    },
    {
      feature: "Change the design without code",
      us: "yes",
      usText: "Edit pages in place",
      them: "partly",
      themText: "Themes; reviewers say changes need code",
    },
    {
      feature: "Choice of email provider when you host it",
      us: "yes",
      usText: "Resend or Amazon SES",
      them: "partly",
      themText: "Mailgun only",
    },
    {
      feature: "Public code you can change",
      us: "yes",
      usText: "MIT, in your repo",
      them: "yes",
      themText: "MIT; core changes need self-hosting",
    },
  ],
  picks: {
    us: "you sell courses, products or a community beside the newsletter, want to change the code on any host with Claude Code, and want owners to edit every page in place, without code.",
    them: "the newsletter is the business and you want sending included, want readers on Bluesky, Threads and Mastodon to follow and reply, or want managed hosting from a non-profit: $29 a month, billed yearly, for up to 1,000 members with paid subscriptions.",
  },
  cost: [
    {
      name: "Ghost Publisher, 1,000 members",
      plan: "Publisher, up to 1,000 members, billed yearly",
      monthly: 29,
      percent: 2.9,
      perOrder: 0.3,
      note: "0% from Ghost, plus Stripe's 2.9% + 30¢ in your own account. Members are free and paid together, so it fits only under 1,000 of them. Sending included.",
    },
    {
      name: "Ghost Publisher, 10,000 members",
      plan: "Publisher, up to 10,000 members, billed yearly",
      monthly: 88,
      percent: 2.9,
      perOrder: 0.3,
      note: "0% from Ghost, plus Stripe's 2.9% + 30¢ in your own account. Sending included.",
    },
    {
      name: "Ghost, self-hosted",
      plan: "Free software on your own server",
      monthly: 25,
      percent: 2.9,
      perOrder: 0.3,
      note: "Ghost's own estimate: about $10 a month of hosting, and email delivery from $15 a month. 0% from Ghost, plus Stripe's 2.9% + 30¢.",
    },
  ],
  session: {
    ask: "Add Postmark as an email provider beside Resend and SES.",
    steps: [
      "Read docs/handbook/12-email.md",
      "Read apps/server/src/modules/email/transport.ts: resendTransport and sesTransport",
      "Edit apps/server/src/config/env.ts: EMAIL_PROVIDER=postmark and its token",
      "Edit transport.ts: a Postmark adapter with the same batches and retries",
      "Edit apps/server/src/modules/newsletter/webhooks.ts: Postmark's bounces and spam complaints",
      "Add cases to apps/server/tests/unit/newsletter.test.ts, with a fake fetch",
      "Run pnpm verify: types, lint and tests pass",
      "Update docs/handbook/12-email.md: Set up sending with Postmark",
    ],
    result:
      "Done. Set EMAIL_PROVIDER=postmark and the token, and posts and account emails send through Postmark. Bounces and complaints still suppress, and sending still waits for SPF, DKIM and DMARC.",
  },
  switching: [
    {
      title: "Export from Ghost",
      text: "Download the members CSV, which carries each member's Stripe customer id, and the JSON export of posts, pages, tags, tiers and settings. Comments and email analytics stay behind.",
      icon: "database",
    },
    {
      title: "Bring your posts",
      text: "Admin → Newsletter → Import reads the JSON. Posts keep their dates, members-only and paid posts stay locked, and nothing is emailed. Give your old site's address and Ghost's images come too.",
      icon: "newsletter",
    },
    {
      title: "Keep paid members on your Stripe",
      text: "Their subscriptions are already in your Stripe account. Import the members CSV and each one links to whoever signs in here with that address, at the price they pay now. Nobody is billed twice, and Stripe's webhook records them.",
      icon: "card",
    },
    {
      title: "Bring free members",
      text: "The same CSV brings them. Anyone still subscribed on Ghost joins confirmed, with the day they subscribed there as their consent, and gets no email.",
      icon: "mail",
    },
    {
      title: "Set up sending",
      text: "Add Resend or Amazon SES, save your news. subdomain, and add the SPF, DKIM and DMARC records Admin → Newsletter → Sending lists. Sending opens when they pass.",
      icon: "send",
    },
  ],
  faqs: [
    {
      question: "Ghost's code is public too. Why switch?",
      answer:
        "Stay on Ghost if the newsletter is the business. Switch when you want courses, one-off products, a store or a community in the same place: Ghost says courses and one-off sales aren't natively supported and points to Gumroad or Shopify. WithSeismic Starter does those in one codebase.",
    },
    {
      question: "Do my paid members keep their subscriptions?",
      answer:
        "Yes. They stay in your Stripe account, and Ghost's members CSV carries each one's Stripe customer id. The import checks each against Stripe, says which move and why any can't, then links each to whoever signs in here with that address. Nobody checks out again, and Stripe's webhook stays the only thing that records them.",
    },
    {
      question: "Who sends the newsletter?",
      answer:
        "You choose Resend or Amazon SES, and mail goes from your own domain once SPF, DKIM and DMARC pass. Ghost(Pro) includes unlimited sends; here you pay your provider.",
    },
    {
      question: "Can I bring my posts?",
      answer:
        "Yes. Ghost's JSON export has your posts, pages, tags, tiers and settings, but not comments or email analytics. Admin → Newsletter → Import brings the posts with their dates and locks, and the images from your old site.",
    },
  ],
  sources: [
    {
      label: "Ghost's pricing",
      href: "https://ghost.org/pricing/",
      read: checked,
      fees: true,
    },
    {
      label: "Ghost's price table, in its pricing script",
      href: "https://ghost.org/js/pricing.min.js",
      read: checked,
      fees: true,
    },
    {
      label: "Ghost on transaction fees",
      href: "https://ghost.org/help/are-there-really-no-transaction-fees",
      read: checked,
      fees: true,
    },
    {
      label: "Ghost's docs on hosting",
      href: "https://docs.ghost.org/hosting",
      read: checked,
      fees: true,
    },
    {
      label: "Ghost's help on exports",
      href: "https://ghost.org/help/exports",
      read: checked,
    },
    {
      label: "Ghost's help on selling courses",
      href: "https://ghost.org/help/selling-courses/",
      read: checked,
    },
    {
      label: "Ghost's changelog",
      href: "https://ghost.org/changelog/",
      read: checked,
    },
    {
      label: "About Ghost",
      href: "https://ghost.org/about/",
      read: checked,
    },
    {
      label: "Ghost's guide to moving from Substack",
      href: "https://docs.ghost.org/migration/substack/",
      read: checked,
    },
    {
      label: "Ghost's docs on Mailgun for newsletters",
      href: "https://docs.ghost.org/faq/mailgun-newsletters",
      read: checked,
    },
    {
      label: "Ghost 6.0's announcement",
      href: "https://announcements.ghost.org/ghost-6-0/",
      read: checked,
    },
    {
      label: "TechCrunch on Ghost and the social web",
      href: "https://techcrunch.com/2025/08/05/substack-rival-ghost-connects-to-the-open-social-web-with-its-latest-public-release",
      read: checked,
    },
    {
      label: "Ghost's forum on the July 2025 prices",
      href: "https://forum.ghost.org/t/updated-ghost-pro-pricing-july-2025-15-mo-starter-29-mo-publisher-199-mo-business/59090",
      read: checked,
    },
    {
      label: "Ghost's repository on GitHub",
      href: "https://api.github.com/repos/TryGhost/Ghost",
      read: checked,
    },
    {
      label: "Capterra's reviews of Ghost",
      href: "https://www.capterra.com/p/151947/Ghost/reviews/",
      read: checked,
    },
  ],
  alternatives: {
    bestFor: "A newsletter with sending included",
    reasons: [
      {
        title: "No core changes on Ghost(Pro)",
        text: "On Ghost(Pro) there's no SSH, database access or core changes; those need self-hosting.",
      },
      {
        title: "Design changes need code",
        text: "Reviewers say theme and advanced changes need code.",
      },
      {
        title: "Plans changed in 2025",
        text: "In July 2025 Ghost's Starter plan went to $15 a month and lost paid tiers.",
      },
    ],
    others: ["substack", "beehiiv", "kit", "wordpress"],
  },
  footer: true,
};
