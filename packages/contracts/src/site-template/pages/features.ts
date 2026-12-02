// The features page, every feature in the catalogue at its own anchor (PRD
// 91), and one detail page per original module. Facts come from the
// README's setup checklist, PRDs 18-21, the server modules and the feature
// catalogue (packages/contracts/src/feature-catalogue.ts).
import { appEvents } from "../../app-events.js";
import { featureCatalogue } from "../../feature-catalogue.js";
import type { BlockSpec, TemplatePage } from "../build.js";
import { featureClip, featureSections } from "../features.js";
import { homeProps } from "../home.js";
import { sitemap } from "../sitemap.js";
import { facts } from "./common.js";

type Detail = {
  slug: string;
  title: string;
  description: string;
  lead: string;
  included: { paragraphs: string[]; checks: string[] };
  how: { paragraphs: string[]; steps: string[] };
};

// What the detail sections show beyond the text below: an icon per card,
// and a title and icon for each of the four points (the "included" then the
// "how" paragraphs, in order).
const extras: Record<string, { icons: string[]; points: [string, string][] }> =
  {
    "features/authentication": {
      icons: ["lock", "mail", "shield", "users", "database"],
      points: [
        ["lock", "Passwords stay in Better Auth"],
        ["mail", "Emails once keys are set"],
        ["shield", "Sign-in that is rate limited"],
        ["users", "Owners are never orphaned"],
      ],
    },
    "features/organisations": {
      icons: ["users", "shield", "mail", "lock", "handshake"],
      points: [
        ["database", "Teams in your own database"],
        ["card", "No charges for deleted teams"],
        ["mail", "Invitations by email or link"],
        ["chart", "Team growth you can measure"],
      ],
    },
    "features/billing": {
      icons: ["card", "dashboard", "zap", "server", "handshake"],
      points: [
        ["sparkles", "A trial on the first plan"],
        ["lock", "Off until Stripe is set"],
        ["zap", "Each event applied once"],
        ["server", "Limits checked on the server"],
      ],
    },
    "features/affiliates": {
      icons: ["shield", "globe", "card", "book", "handshake"],
      points: [
        ["card", "Commission on paid invoices"],
        ["shield", "Paid after the refund window"],
        ["code", "Terms in one file"],
        ["bot", "Read-only reports for scripts"],
      ],
    },
    "features/admin-panel": {
      icons: ["chart", "users", "layers", "card", "handshake"],
      points: [
        ["globe", "Views you can link to"],
        ["lock", "No admin lock-outs"],
        ["dashboard", "Laid out like an editor"],
        ["shield", "One role check on the server"],
      ],
    },
    "features/hooks": {
      icons: ["code", "history", "shield", "calendar", "server"],
      points: [
        ["code", "Your code in your own folder"],
        ["database", "Saved before it runs"],
        ["lock", "A broken gate stays shut"],
        ["terminal", "Run on your machine first"],
      ],
    },
    "features/page-editor": {
      icons: ["pen", "dashboard", "layers", "zap", "globe"],
      points: [
        ["book", "Drafts and published copies"],
        ["shield", "Every save validated"],
        ["globe", "A page at every address"],
        ["sparkles", "A template that keeps your edits"],
      ],
    },
    "features/newsletter": {
      icons: ["globe", "send", "lock", "users", "chart"],
      points: [
        ["shield", "Held until your domain passes"],
        ["mail", "Unsubscribe in one click"],
        ["chart", "Numbers you can trust"],
        ["bot", "Drafts from your agent"],
      ],
    },
    "features/product-feeds": {
      icons: ["rss", "shield", "layers", "cookie", "zap"],
      points: [
        ["shield", "Bad rows held back, not sent"],
        ["layers", "One row per variant"],
        ["cookie", "Nothing before a yes"],
        ["card", "Purchase only once it's paid"],
      ],
    },
  };
const stepIcons = ["code", "terminal", "zap", "rocket"];

function detailPage(detail: Detail): TemplatePage {
  const extra = extras[detail.slug];
  const paragraphs = [...detail.included.paragraphs, ...detail.how.paragraphs];
  const others = (
    (homeProps("ServicesGrid").cards ?? []) as { link?: { href?: string } }[]
  ).filter((card) => card.link?.href !== `/${detail.slug}`);
  const sections: BlockSpec[] = [
    {
      block: "PageHero",
      props: {
        crumbs: [
          { label: "Features", href: sitemap.features },
          { label: "Feature details" },
        ],
        title: detail.title,
      },
    },
    {
      block: "ServiceDetail",
      props: {
        includedTitle: "What's Included",
        lead: detail.lead,
        included: detail.included.checks.map((title, i) => ({
          icon: extra?.icons[i] ?? "layers",
          title,
        })),
        mattersTitle: "Why It Matters",
        matters: paragraphs.map((text, i) => ({
          icon: extra?.points[i]?.[0] ?? "zap",
          title: extra?.points[i]?.[1] ?? "",
          text,
        })),
        stepsTitle: "Try It Yourself",
        stepsText: "Four steps from a fresh clone to seeing it work.",
        steps: detail.how.steps.map((title, i) => ({
          icon: stepIcons[i] ?? "rocket",
          title,
        })),
      },
    },
    {
      block: "ServicesGrid",
      props: {
        ...homeProps("ServicesGrid"),
        kicker: "Part of one codebase",
        title: "See The Other Features",
        cards: others,
      },
    },
    { block: "LetsTalk", props: homeProps("LetsTalk") },
  ];
  return {
    slug: detail.slug,
    title: detail.title,
    description: detail.description,
    nav: "transparent",
    sections,
  };
}

const details: Detail[] = [
  {
    slug: "features/authentication",
    title: "Authentication",
    description:
      "Email and password accounts, verification, recovery and sessions from Better Auth.",
    lead: "Accounts are handled by Better Auth from the first run: sign-up with email and password, verification, recovery, email changes and sessions, stored in your own Postgres database and checked on the server before any protected route answers.",
    included: {
      paragraphs: [
        `Better Auth owns passwords, cookies and sessions, so the app never stores or compares a password itself. Passwords need at least ${facts.minPassword} characters, and cookies are marked secure in production.`,
        "Recovery, verification and email-change messages go out through Loops templates as soon as you set the keys.",
      ],
      checks: [
        "Email and password sign-up and sign-in",
        "Email verification and email changes",
        "Password recovery and password changes",
        "Session list with revocation",
        "Account deletion that protects final owners",
      ],
    },
    how: {
      paragraphs: [
        "The auth routes live under /api/auth on the same origin as the app, and sign-in attempts are rate limited with counters kept in the database.",
        "Deleting an account checks every organisation the user owns first: if they are its only owner, they transfer ownership or delete it before the account can go.",
      ],
      steps: [
        "Copy the example environment files",
        "Generate BETTER_AUTH_SECRET with openssl",
        "Set the Loops keys and templates for email",
        "Check sign-up, recovery and deletion locally",
      ],
    },
  },
  {
    slug: "features/organisations",
    title: "Organisations",
    description:
      "Teams with owner, admin and member roles, invitations and a protected final owner.",
    lead: "Every account can create organisations and invite people into them. Members hold owner, admin or member roles, billing belongs to the organisation rather than a person, and the server checks the role before any change is made.",
    included: {
      paragraphs: [
        "Organisations come from Better Auth's organisation plugin and live in the same database as everything else. An invitation needs a verified email address before it can be accepted.",
        "An organisation with an open subscription can't be deleted until the subscription is cancelled, so Stripe never keeps charging for a team that no longer exists.",
      ],
      checks: [
        "Create, edit and delete organisations",
        "Owner, admin and member roles",
        "Email invitations through Loops",
        "Invitations that need a verified email",
        "Protection for the final owner",
      ],
    },
    how: {
      paragraphs: [
        "Invitation emails go out once the Loops invitation template is set. Without it, the invitation link can still be shared by hand.",
        "Members joining, leaving and changing roles are captured as analytics events, so you can see how teams grow once PostHog is connected.",
      ],
      steps: [
        "Create an organisation after signing up",
        "Invite a teammate by email",
        "Accept the invitation from a verified account",
        "Change roles from the organisation page",
      ],
    },
  },
  {
    slug: "features/billing",
    title: "Billing",
    description:
      "Stripe subscriptions per organisation, with plans and limits defined in one place.",
    lead: "Organisations subscribe to Free, Pro or Team through Stripe Checkout. Plans and their limits are defined once in the contracts package, the webhook is the only thing that writes subscription state, and the server reads a plan's limits itself.",
    included: {
      paragraphs: [
        `Pro and Team start with a ${facts.trialDays}-day free trial on an organisation's first subscription. Upgrades, downgrades, card changes and cancellations happen in Stripe's customer portal.`,
        "Billing stays off, and the billing page says so, until STRIPE_SECRET_KEY and STRIPE_WEBHOOK_SECRET are set, so the rest of the app works without Stripe.",
      ],
      checks: [
        "Stripe Checkout for the paid plans",
        "Customer portal for plan changes",
        "Webhook events applied once each",
        "Entitlements read on the server",
        "Refunds and chargebacks passed to listeners",
      ],
    },
    how: {
      paragraphs: [
        "The webhook handles eight events, from checkout.session.completed to charge.dispute.closed, and records each event id so a retried delivery never applies twice.",
        "Server code asks billing.entitlements(organizationId) for seats, projects and features instead of trusting anything the browser sends.",
      ],
      steps: [
        "Create a recurring Stripe price for each paid plan",
        "Set the Stripe keys and the price ids",
        "Forward the webhook with the Stripe CLI",
        "Subscribe with a test card and check the plan",
      ],
    },
  },
  {
    slug: "features/affiliates",
    title: "Affiliates",
    description:
      "Referral links, commissions from paid invoices, statements and recorded payouts.",
    lead: "Signed-in users can apply to promote your product. Once an admin approves them they get a code and a link, and every paid invoice from the people they refer earns a commission that waits out the refund window before it is paid.",
    included: {
      paragraphs: [
        `Affiliates earn ${facts.commission} of each paid invoice, net of tax, for ${facts.commissionMonths} months. A referral counts for ${facts.cookieDays} days after the visit; the first affiliate link wins and nobody can refer themselves.`,
        `Commissions start pending, turn approved once the ${facts.refundDays}-day refund window passes, and are marked paid when an admin records the payout. Refunds reverse them.`,
      ],
      checks: [
        "Applications approved by an admin",
        "Referral links with a first-party cookie",
        "Commissions from paid invoices only",
        "Monthly statements with a CSV export",
        "Payouts by bank transfer, PayPal or Wise",
      ],
    },
    how: {
      paragraphs: [
        "The terms (rate, months, cookie days, refund window and payout minimums) live in affiliates.ts next to the plans, so you change them in one place.",
        "Scripts and agents can read the reports with a read-only token, which can't see payout details or change anything.",
      ],
      steps: [
        "Make yourself an admin in the database",
        "Approve an application in the admin panel",
        "Follow the affiliate link to a test subscription",
        "Find the pending commission on the statement",
      ],
    },
  },
  {
    slug: "features/admin-panel",
    title: "Admin panel",
    description:
      "Users, organisations, subscriptions, affiliates and pages, managed in one place.",
    lead: "One panel at /admin for everything an operator looks after: users, organisations, subscriptions, affiliates and the site's pages. Every admin route checks the user's role on the server, and the web app only hides what a non-admin can't use.",
    included: {
      paragraphs: [
        "Lists search on the server, page through results and keep the search and the selected row in the address, so a link opens exactly the same view.",
        "Admins can change other people's roles but never their own, so the last admin can't lock everyone out.",
      ],
      checks: [
        "Overview counts across the app",
        "Users with memberships and sessions",
        "Organisations with members and plan",
        "Subscriptions as the webhook wrote them",
        "Affiliates, statements and payouts",
      ],
    },
    how: {
      paragraphs: [
        "The panel follows Framer's editor: a mode menu with keyboard shortcuts, a left panel of sections with counts, tables with keyboard-selectable rows and an inspector on the right.",
        "Signed-out requests get 401 and signed-in users without the role get 403, from one role check shared by the admin and pages modules.",
      ],
      steps: [
        "Grant the admin role in the database",
        "Open /admin and pick a section",
        "Search, then select a row to inspect it",
        "Change a role or open the page editor",
      ],
    },
  },
  {
    slug: "features/page-editor",
    title: "Page editor",
    description:
      "A Craft.js editor that builds and publishes marketing pages like this one.",
    lead: "Marketing pages are built from blocks in a Craft.js editor inside the admin panel. Double-click any text to change it, edit lists, links and images in the Style panel, and publish when you're ready, without a deploy.",
    included: {
      paragraphs: [
        `Each page keeps a draft and a published copy. Visitors only ever see the published one, and the draft saves itself ${facts.autosaveMs} ms after you stop typing.`,
        `The server validates every save: known blocks only, safe links and images at any depth, string lengths, and at most ${facts.maxNodes} blocks on a page.`,
      ],
      checks: [
        "Inline text editing on the canvas",
        "Desktop, tablet and phone frames",
        "Layers, Insert and Style panels",
        "Undo, redo and keyboard shortcuts",
        "One shared header and footer",
      ],
    },
    how: {
      paragraphs: [
        "Pages live at their own address, from the home page to a feature's detail page. An address with no page shows the not-found page, marked noindex.",
        "This site is the template: install it from Admin, Pages, and a second install never overwrites a page you have edited.",
      ],
      steps: [
        "Install the site template from the admin panel",
        "Open a page in the editor",
        "Double-click text to change it",
        "Publish to update the live page",
      ],
    },
  },
  {
    slug: "features/newsletter",
    title: "Newsletter",
    description:
      "Posts published to your site and emailed to subscribers from your own domain, with paid posts, one-click unsubscribe and honest results.",
    lead: "Write a post in the admin panel and publish it once: it goes up in your newsletter archive and out by email to your confirmed subscribers, from your own domain. Members read paid posts in full, and everyone else sees the start and a way to subscribe.",
    included: {
      paragraphs: [
        "Nothing is sent until your sending domain's SPF, DKIM and DMARC records pass, and the admin panel says which record is missing and what to add. New domains warm up with a daily cap that rises over their first two weeks.",
        "Every email carries a one-click unsubscribe and a link to manage preferences. Bounces and spam complaints from the provider suppress the address, and a run of complaints pauses sending until you look.",
      ],
      checks: [
        "An archive, post pages and an RSS feed",
        "Resend or Amazon SES, behind one adapter",
        "Paid posts with a paywall break",
        "Segments for free or paying readers",
        "A pre-send check and a test send",
      ],
    },
    how: {
      paragraphs: [
        "Opens and clicks are counted per post, with opens from Apple Mail's privacy proxy and link scanners shown apart, so a number never looks better than it is.",
        "Agents can draft and update posts and read results through the MCP tools, and a scheduled send waits for an admin to confirm it.",
      ],
      steps: [
        "Set your sending domain and postal address",
        "Add the DNS records it lists, then check them",
        "Write a post and send a test to yourself",
        "Publish it to the site and your subscribers",
      ],
    },
  },
  {
    slug: "features/hooks",
    title: "Hooks",
    description:
      "Your own functions, run when someone signs up or pays, or on a schedule, with your own API routes and a run log.",
    lead: "Write a typed function, register it for an event in one file, and it runs every time that thing happens: a sign-up, a first payment, a form answer, a finished lesson. It runs after the change is saved, it's retried for about a day if it fails, and every run is in the admin panel. Jobs run your code on a schedule, and routes add your own API endpoints beside the app's.",
    included: {
      paragraphs: [
        "Your hooks live in a folder of their own that starter updates never touch, so you pull new releases without merge conflicts in your code. Event names autocomplete and each payload is typed from its schema.",
        "An event is saved in the same transaction as the change that raised it, so a sign-up that fails or a payment that rolls back never runs a hook. Each run gets the event's id to make it safe to repeat.",
      ],
      checks: [
        `${Object.keys(appEvents).length} events, from sign-ups to finished courses`,
        "Retries for about a day, Retry now and Replay",
        "Guards before sign-up and new organisations",
        "Scheduled jobs that run once, however many servers",
        "Your own API routes, checked by role or plan",
      ],
    },
    how: {
      paragraphs: [
        "A guard runs before a sign-up or a new organisation and can turn it away with a message the person sees. If a guard throws or takes longer than 5 seconds, the answer is no: a broken gate stays shut.",
        "Fire an event or run a job against your local database from the terminal, or call the test helper from your own tests, to watch your code run before you deploy it.",
      ],
      steps: [
        "Open the hooks file in the server's app folder",
        "Register a function for user.signed_up",
        "Fire it locally with pnpm hooks:fire",
        "Sign up and open Admin, Developers",
      ],
    },
  },
  {
    slug: "features/product-feeds",
    title: "Product feeds for Meta",
    description:
      "Your store in Meta's catalogue, Google Merchant Center, Pinterest and TikTok, with Meta's pixel and server events matching its rows.",
    lead: "A feed lists every product on sale for Meta, Google, Pinterest or TikTok: one row per size and colour in that platform's format, at a private address it fetches on a schedule. The pixel and the Conversions API send what shoppers do with the same ids as the feed, so catalogue ads, retargeting and return on ad spend can work.",
    included: {
      paragraphs: [
        "Every row is checked against Meta's rules before it goes out. A product with no image or no price is held back with the reason, and the feed still serves every other row. Digital products stay out unless you opt them in.",
        "Rules choose what goes in by category, tag, price and stock. Title templates such as {product}, {colour}, {size} write each row, and five custom labels group products for ad sets, from a tag, a price band or real bestsellers.",
      ],
      checks: [
        "XML and CSV feeds at private addresses",
        "Rows Meta would refuse held back, with why",
        "Rules, title templates and custom labels",
        "A preview of the first rows as Meta reads them",
        "Price and stock changes sent within minutes",
      ],
    },
    how: {
      paragraphs: [
        "The pixel loads only after a visitor agrees to tracking, and never for your own staff. Each event goes to the server first, which works out the products and prices itself and sends its own copy with the same event id, so Meta counts the pair once.",
        "Purchase is sent only when Stripe confirms the order is paid, and only once. Meta's keys stay on the server as environment variables, never in the browser or the admin.",
      ],
      steps: [
        "Make a feed in Admin, Store, Feeds",
        "Paste its address into Commerce Manager",
        "Set the Meta dataset, token and catalogue ids",
        "Check events arrive with a test event code",
      ],
    },
  },
];

export const featurePages: TemplatePage[] = details.map(detailPage);

export const featuresPage: TemplatePage = {
  slug: "features",
  title: "Features",
  description:
    "Every feature in React SaaS Starter: the site builder, the growth tools, and the accounts, billing and admin underneath, each with its docs.",
  nav: "transparent",
  sections: [
    {
      block: "PageHero",
      props: {
        title: "What You Get\nWhen You Clone",
        text: `Every feature in the starter, all ${featureCatalogue.length} of them: the site you sell from, the tools that grow it and the business underneath, in one repo you own.`,
        cta: { label: "Start for free", href: sitemap.signUp },
        cta2: { label: "Read the docs", href: sitemap.docs },
      },
    },
    featureClip("montage"),
    featureSections("build", "light"),
    featureSections("grow", "dark"),
    featureSections("run", "light"),
    { block: "FaqList", props: homeProps("FaqList") },
    { block: "LetsTalk", props: homeProps("LetsTalk") },
  ],
};
