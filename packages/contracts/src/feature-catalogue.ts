// Every feature the product ships that a visitor or an owner can see (PRD
// 91), grouped the way the site sells them: Build (the site), Grow (the
// tools that grow it) and Run (the business underneath). Smaller
// improvements sit in the points of the feature they improve. The home
// page's bands, the /features page and the hero's badges are built from
// this list, and so is the editor's choice of clips.
//
// Each feature has a public docs page and a demo clip of the same key
// (recorded from apps/web/tests/demos/recipes.ts). `pages` are the
// template pages that sell it, each of which carries its clip; the home
// page and /features carry every clip. Tests hold all of that true
// (apps/web/tests/feature-catalogue.test.ts). Add a feature here when it
// ships, never before: still-building work stays out.
import { appEvents } from "./app-events.js";

export const featureGroups = ["build", "grow", "run"] as const;
export type FeatureGroup = (typeof featureGroups)[number];

export const featureGroupInfo: Record<
  FeatureGroup,
  { name: string; title: string; text: string }
> = {
  build: {
    name: "Build",
    title: "Build the site\nyour buyers see",
    text: "Pages, forms, overlays, media and languages, edited in place and published without a deploy.",
  },
  grow: {
    name: "Grow",
    title: "Grow it with tests,\ncontent and referrals",
    text: "A/B tests, analytics, an affiliate programme and pages that search engines and assistants can read.",
  },
  run: {
    name: "Run",
    title: "Run the business\nunderneath",
    text: "Stripe billing, single sign-on, roles and an admin panel, plus an API and MCP tools for your agent.",
  },
};

export type CatalogueFeature = {
  /** Its anchor on /features (/features#forms) and its clip's key. */
  key: string;
  name: string;
  /** What it does, in a line. */
  pitch: string;
  group: FeatureGroup;
  /** Its public docs page, by slug (/docs/<slug>). */
  docs: string;
  /** Its demo clip's key. */
  clip: string;
  /** Its own page on the site, when it has one. */
  page?: string;
  /** The template pages that sell it, by slug; each carries its clip. */
  pages: string[];
  /** Three or four points for /features. */
  points: string[];
  icon: string;
  /** Shown big, with its clip playing, at the head of its band. */
  lead?: boolean;
};

export const featureCatalogue: CatalogueFeature[] = [
  // ---------------------------------------------------------------- Build
  {
    key: "page-editor",
    name: "Page editor",
    pitch:
      "Edit any page in place, from blocks and layers, and publish without a deploy.",
    group: "build",
    docs: "edit-pages-in-place",
    clip: "page-editor",
    page: "/features/page-editor",
    pages: [
      "features/page-editor",
      "guides/add-a-page-block",
      "guides/write-an-article",
      "blog/pages-without-a-deploy",
    ],
    points: [
      "Double-click any text to change it, and style each layer for desktop, tablet and phone.",
      "Nothing goes live until you publish, and every save is checked first.",
      "Folders, page templates and pages behind a password.",
      "Long posts with the Article block, and a header with a mega menu.",
    ],
    icon: "pen",
    lead: true,
  },
  {
    key: "forms",
    name: "Forms",
    pitch:
      "Build forms like pages, put them anywhere and send the answers where you work.",
    group: "build",
    docs: "forms",
    clip: "forms",
    pages: [],
    points: [
      "Questions, images, columns and text between them, laid out on the editor's canvas.",
      "Design your own Thank you, Error and Closed screens.",
      "Take files, like CVs and screenshots, with each answer.",
      "Send answers to email, Slack, your newsletter or any app with a webhook.",
    ],
    icon: "database",
    lead: true,
  },
  {
    key: "overlays",
    name: "Overlays",
    pitch:
      "Show sign-ups, offers and notices as a modal, slide-in, banner, full screen or corner.",
    group: "build",
    docs: "overlays",
    clip: "overlays",
    pages: [],
    points: [
      "Build each one in the page editor, from text, images, buttons and forms.",
      "Start from one of 16, like a newsletter sign-up, an exit offer or a launch bar, or a blank one.",
      "Open one from any button's link, or let it show itself.",
    ],
    icon: "layers",
  },
  {
    key: "media",
    name: "Media library",
    pitch:
      "Upload images, PDFs and videos once, and every page shows the right size.",
    group: "build",
    docs: "the-media-library",
    clip: "media",
    pages: [],
    points: [
      "Smaller copies of every image for phones and laptops, with a blurred preview while it loads.",
      "Alt text written once and used on every page, and a focal point that stays in view when a layout crops the image.",
      "Your own videos with posters and captions, played from your own storage.",
      "Replace a file and every page shows the new one.",
    ],
    icon: "image",
  },
  {
    key: "embeds",
    name: "Videos, maps, tabs and slideshows",
    pitch: "Add videos, maps, tabs, FAQ accordions and slideshows to any page.",
    group: "build",
    docs: "embeds-tabs-and-slideshows",
    clip: "embeds",
    pages: [],
    points: [
      "YouTube, Vimeo and Loom videos whose player loads only when they're played.",
      "Maps and your own HTML, which wait for cookie consent.",
      "Tabs, FAQ accordions and slideshows that work with the keyboard and a screen reader.",
    ],
    icon: "sparkles",
  },
  {
    key: "effects",
    name: "Hover, press and scroll effects",
    pitch:
      "Give layers hover and press states, and make them move as visitors scroll.",
    group: "build",
    docs: "hover-press-and-scroll-effects",
    clip: "effects",
    pages: [],
    points: [
      "Change fill, colour, shadow, scale or rotation on hover and press.",
      "Make layers move, scale, turn, fade or drift as visitors scroll.",
      "No code on the page, so nothing slows it down.",
    ],
    icon: "pointer",
  },
  {
    key: "page-history",
    name: "Page history",
    pitch: "Look back through every publish and restore any version.",
    group: "build",
    docs: "page-history",
    clip: "page-history",
    pages: [],
    points: [
      "A version for every publish, with who published it and what changed.",
      "Compare any version with your draft, side by side.",
      "Restore one into your draft, then publish when you're ready.",
    ],
    icon: "history",
  },
  {
    key: "preview-and-schedule",
    name: "Preview links and scheduled publishing",
    pitch: "Share a draft with a link and schedule when a page goes live.",
    group: "build",
    docs: "preview-links-and-scheduling",
    clip: "preview-and-schedule",
    pages: [],
    points: [
      "A link to your draft for anyone, no account needed, lasting a day, a week or a month.",
      "Previews stay out of search, analytics and tests.",
      "Publish or unpublish a page at a time you choose.",
    ],
    icon: "calendar",
  },
  {
    key: "comments",
    name: "Comments and presence",
    pitch:
      "Comment on any block, mention a teammate and see who else is editing.",
    group: "build",
    docs: "comments-and-presence",
    clip: "comments",
    pages: [],
    points: [
      "Pin a comment to the block it's about, at the width you were looking at.",
      "Mention a teammate, reply and resolve the thread when it's done.",
      "See who else has the page open, so nobody overwrites anybody.",
    ],
    icon: "message",
  },
  {
    key: "site-search",
    name: "Site search",
    pitch: "Let visitors search every page, answer, guide and tool.",
    group: "build",
    docs: "site-search",
    clip: "site-search",
    pages: [],
    points: [
      "Results as visitors type, with their words highlighted.",
      "A search button in the header, a search section, or both.",
      "Opens with ⌘K or /, and fills the screen on a phone.",
    ],
    icon: "search",
  },
  {
    key: "languages",
    name: "Languages",
    pitch:
      "Serve pages, answers and docs in more languages, translated by you or your agent.",
    group: "build",
    docs: "languages-and-translations",
    clip: "languages",
    pages: [],
    points: [
      "Each language at its own address, like /fr/pricing.",
      "Translate by hand beside the original, or hand it to your agent as a draft.",
      "Language tags for search engines, and a switcher in the footer.",
    ],
    icon: "languages",
  },
  {
    key: "redirects",
    name: "Redirects and custom code",
    pitch:
      "Carry old links over with redirects, and add your own code to every page.",
    group: "build",
    docs: "redirects-and-custom-code",
    clip: "redirects",
    pages: [],
    points: [
      "Permanent or temporary redirects, for one address or a whole section.",
      "See how often each redirect is followed.",
      "Analytics, chat widgets and verification tags on every page, or on one.",
    ],
    icon: "code",
  },
  {
    key: "cookie-banner",
    name: "Cookie banner",
    pitch: "Tell visitors about cookies, or ask before anything tracks them.",
    group: "build",
    docs: "cookie-banner",
    clip: "cookie-banner",
    pages: [],
    points: [
      "Off, a notice, or ask first, with Accept and Decline the same size.",
      "Until a visitor accepts, nothing is tracked and no custom code runs.",
      "In your site's own type and buttons, in a corner of the page.",
    ],
    icon: "cookie",
  },
  {
    key: "headers-and-files",
    name: "Response headers and files",
    pitch:
      "Add response headers, and put files like ads.txt where services look for them.",
    group: "build",
    docs: "headers-and-files",
    clip: "headers-and-files",
    pages: [],
    points: [
      "Secure headers on every page from the start.",
      "Your own headers for the whole site or one section.",
      "Files like ads.txt and security.txt at their fixed addresses.",
    ],
    icon: "server",
  },
  {
    key: "site-status",
    name: "Coming soon and maintenance mode",
    pitch:
      "Show visitors a coming soon page with a waitlist, or a maintenance page, while you work on the real site.",
    group: "build",
    docs: "coming-soon-and-maintenance-mode",
    clip: "site-status",
    pages: [],
    points: [
      "Both pages designed in the editor, like any other.",
      "A launch time that takes the site live by itself, with a countdown.",
      "You, and anyone with a preview link, still see the real site.",
      "Search engines told to come back later, not that the site has gone.",
    ],
    icon: "hourglass",
  },
  // ----------------------------------------------------------------- Grow
  {
    key: "ab-tests",
    name: "A/B and bandit tests",
    pitch:
      "Test any part of a page against a goal, with no third-party script.",
    group: "grow",
    docs: "ab-and-bandit-tests",
    clip: "ab-tests",
    pages: ["use-cases/pricing-page-tests"],
    points: [
      "Build each variant in the page editor, and start from a template.",
      "Bandits that send more visitors to what's winning, or to what earns most.",
      "Results by device and source, by country where your host sends one, and a plain answer on the winner.",
      "Schedule a test, step through it on the live site and download the numbers.",
    ],
    icon: "flask",
    lead: true,
  },
  {
    key: "personalisation",
    name: "Audiences and personalisation",
    pitch:
      "Keep showing a test's winner to the devices or sources it won, and countries where your host sends one.",
    group: "grow",
    docs: "ab-and-bandit-tests",
    clip: "personalisation",
    pages: [],
    points: [
      "One click shows a finished test's winner to just the audience it won.",
      "They get it on first load, with no flicker.",
      "Country targeting too, where your host sends a country header, with no IP lookup.",
    ],
    icon: "target",
  },
  {
    key: "analytics",
    name: "Analytics and speed",
    pitch:
      "First-party analytics in your own database, and how fast pages load for real visitors.",
    group: "grow",
    docs: "analytics-and-the-audience",
    clip: "analytics",
    pages: [],
    points: [
      "Traffic, sources, bounces and conversions, with no third-party account.",
      "A content report and funnel that show which pages bring in customers.",
      "Core Web Vitals from real visitors' browsers, for the site and each page.",
    ],
    icon: "chart",
  },
  {
    key: "audience",
    name: "Audience",
    pitch:
      "Email sign-ups, enquiries and gated downloads, built in, no other tool needed.",
    group: "grow",
    docs: "analytics-and-the-audience",
    clip: "audience",
    pages: [],
    points: [
      "Email sign-ups with double opt-in.",
      "A contact form whose enquiries land in Admin → Audience.",
      "Gated downloads that email the file to whoever asks.",
    ],
    icon: "mail",
  },
  {
    key: "newsletter",
    name: "Newsletter",
    pitch:
      "Write posts once: they're published to your site and emailed to subscribers from your own domain.",
    group: "grow",
    docs: "the-newsletter",
    clip: "newsletter",
    page: "/features/newsletter",
    pages: ["features/newsletter"],
    points: [
      "An archive, post pages and an RSS feed that search engines can read.",
      "Paid posts: free readers see the start, members read the rest.",
      "One-click unsubscribe, and sending held until your domain's DNS checks pass.",
      "Opens and clicks counted honestly, with machine opens shown apart.",
    ],
    icon: "newsletter",
  },
  {
    key: "seo",
    name: "Search engines and assistants",
    pitch:
      "Every page is finished HTML that search engines and AI assistants can read.",
    group: "grow",
    docs: "search-engines-and-assistants",
    clip: "seo",
    pages: ["guides/get-found"],
    points: [
      "Server-rendered pages with titles, descriptions and structured data.",
      "A sitemap, robots and llms files built for you.",
      "A share card for every page, with its own title and description for search results.",
    ],
    icon: "globe",
  },
  {
    key: "answers",
    name: "Answers",
    pitch: "Answer the questions buyers ask, one page each.",
    group: "grow",
    docs: "answers-comparisons-and-free-tools",
    clip: "answers",
    pages: [],
    points: [
      "A short answer first, the part search results and assistants quote.",
      "Topics, authors and search as visitors type.",
      "Answers that translate into your other languages.",
    ],
    icon: "help",
  },
  {
    key: "glossary",
    name: "Glossary",
    pitch:
      "Define the words you use, and link every mention to its definition.",
    group: "grow",
    docs: "the-glossary",
    clip: "glossary",
    pages: [],
    points: [
      "An A–Z glossary with search, and a page for every term.",
      "Mentions across answers, docs and pages link to their term.",
      "A definition card on hover, tap or keyboard focus.",
      "Terms an agent drafts, and the ones visitors searched for.",
    ],
    icon: "glossary",
  },
  {
    key: "comparisons",
    name: "Comparisons and case studies",
    pitch:
      "Compare yourself with the alternatives, and tell a customer's story.",
    group: "grow",
    docs: "answers-comparisons-and-free-tools",
    clip: "comparisons",
    pages: [],
    points: [
      "A comparison of you against them, row by row, that visitors can narrow to where you differ.",
      "A ranked list of alternatives, with your own row highlighted.",
      "Case studies that can't publish until you mark them client-approved.",
    ],
    icon: "compare",
  },
  {
    key: "free-tools",
    name: "Free tools",
    pitch: "Calculators visitors can use, share and email to themselves.",
    group: "grow",
    docs: "answers-comparisons-and-free-tools",
    clip: "free-tools",
    pages: [],
    points: [
      "Calculators at their own addresses, with results in the link.",
      "Visitors can email a result to themselves.",
      "A Book a call section for when they're ready to talk.",
    ],
    icon: "calculator",
  },
  {
    key: "affiliates",
    name: "Affiliate programme",
    pitch:
      "Customers share a link and earn a commission on what their referrals pay.",
    group: "grow",
    docs: "the-affiliate-program",
    clip: "affiliates",
    page: "/features/affiliates",
    pages: [
      "features/affiliates",
      "use-cases/affiliate-launch",
      "partners",
      "blog/affiliate-program-built-in",
    ],
    points: [
      "Commission from paid invoices, held until the refund window closes.",
      "Referral links, short links and coupon codes for places links don't work.",
      "Groups with their own rates, and monthly statements with recorded payouts.",
      "A commissions table with filters, totals and actions.",
    ],
    icon: "handshake",
    lead: true,
  },
  {
    key: "paywalls",
    name: "Members-only content",
    pitch:
      "Lock a page, a folder or a section to a plan, and design its paywall like an overlay.",
    group: "grow",
    docs: "members-only-content",
    clip: "paywalls",
    pages: [],
    points: [
      "Lock pages and folders from Page settings, and any section with the Locked block.",
      "Start a paywall from one of 4 designs, in place or over the page, with your plans and prices.",
      "Visitors sign up and pay without leaving the page, and it opens when they're back.",
      "Locked parts never reach the page, search or assistants, and search engines get the paywall markup.",
    ],
    icon: "lock",
  },
  {
    key: "product-feeds",
    name: "Product feeds for ad platforms",
    pitch:
      "Put the store in Meta, Google, Pinterest and TikTok catalogues, with Meta events that match its rows.",
    group: "grow",
    docs: "product-feeds-and-meta",
    clip: "product-feeds",
    page: "/features/product-feeds",
    pages: ["features/product-feeds"],
    points: [
      "One row per size and colour at a private address, in each platform's own format, with its setup steps.",
      "Rules, title templates and custom labels, and rows a platform would refuse held back with the reason.",
      "The pixel only after a yes, and server events with the same ids, so Meta counts each once.",
      "Purchase sent only when Stripe says the order is paid, and price or stock changes sent within minutes.",
    ],
    icon: "rss",
  },
  // ------------------------------------------------------------------ Run
  {
    key: "sign-in",
    name: "Sign-in and accounts",
    pitch:
      "Passwords, emailed links, passkeys, Google and GitHub, with two-factor.",
    group: "run",
    docs: "sign-in-and-accounts",
    clip: "sign-in",
    page: "/features/authentication",
    pages: ["features/authentication", "use-cases/self-serve-onboarding"],
    points: [
      "Each method turns on when you add its keys.",
      "Two-factor with backup codes, and passkeys people can name.",
      "Several accounts on one browser, and a list of sessions to sign out one by one.",
    ],
    icon: "shield",
  },
  {
    key: "organisations",
    name: "Organisations and roles",
    pitch:
      "Teams with owners, admins and members, invitations and ownership transfers.",
    group: "run",
    docs: "organisations-members-and-roles",
    clip: "organisations",
    page: "/features/organisations",
    pages: ["features/organisations"],
    points: [
      "Invite by email, or share the invitation's link.",
      "Owner, admin and member roles, checked on the server.",
      "An organisation never loses its last owner.",
    ],
    icon: "users",
  },
  {
    key: "organisation-settings",
    name: "Organisation settings",
    pitch:
      "One place for the team: members, roles, invitations, seats, logo, single sign-on and the audit log.",
    group: "run",
    docs: "organisations-members-and-roles",
    clip: "organisation-settings",
    page: "/features/organisations",
    pages: ["features/organisations"],
    points: [
      "A tab for each part, each at its own address you can link to.",
      "Invite a list of addresses at once, and see why any couldn't go.",
      "Upload the team's logo; plain members see the team read-only.",
      "Hand over ownership, leave, or delete with the name typed to confirm.",
    ],
    icon: "building",
  },
  {
    key: "sso",
    name: "Single sign-on and audit log",
    pitch:
      "Teams sign in through Okta, Google Workspace or Entra, and see who changed what.",
    group: "run",
    docs: "single-sign-on-and-the-audit-log",
    clip: "sso",
    pages: [],
    points: [
      "Any OpenID Connect provider, once the team proves it owns its domain.",
      "Require SSO for everyone at the domain, while owners keep every way in.",
      "A team audit log of who changed what, with a CSV export.",
    ],
    icon: "key",
  },
  {
    key: "billing",
    name: "Stripe billing",
    pitch:
      "Plans defined once and paid through Stripe, and only Stripe can change a subscription.",
    group: "run",
    docs: "plans-and-billing",
    clip: "billing",
    page: "/features/billing",
    pages: [
      "features/billing",
      "pricing",
      "guides/add-a-plan",
      "integrations/stripe",
    ],
    points: [
      "Flat or per-seat plans, with limits the server checks.",
      "Checkout and the customer portal from Stripe, with a free trial.",
      "Only Stripe's webhook changes a subscription, and each event is applied once.",
      "Billing stays off, and says so, until you add the keys.",
    ],
    icon: "card",
    lead: true,
  },
  {
    key: "store",
    name: "Store",
    pitch:
      "Sell physical and digital products from your own pages, with Stripe's checkout and orders you run.",
    group: "run",
    docs: "the-store",
    clip: "store",
    pages: [],
    points: [
      "Products with options and stock, and categories, each with its own page.",
      "A cart and Stripe's form on your own checkout page, marked paid only by Stripe.",
      "Fulfil with tracking, cancel or refund, with emails and expiring download links.",
      "Buyers follow their orders in their account, and a funnel shows where visitors drop off.",
    ],
    icon: "bag",
  },
  {
    key: "admin-panel",
    name: "Admin panel",
    pitch: "Users, teams, subscriptions, pages and tests, run from one panel.",
    group: "run",
    docs: "the-admin-panel",
    clip: "admin-panel",
    page: "/features/admin-panel",
    pages: ["features/admin-panel", "blog/one-admin-panel"],
    points: [
      "Search, filters and views you can link to.",
      "Act as a user, ban an account and sign out their sessions.",
      "An audit log of every admin change, and read-only viewers.",
      "A setup checklist of what's left before you can sell.",
    ],
    icon: "dashboard",
  },
  {
    key: "agents",
    name: "Agents and the API",
    pitch:
      "Connect Claude Code or Cursor, and let agents draft and test while you approve.",
    group: "run",
    docs: "agents-and-the-api",
    clip: "agents",
    pages: ["use-cases/agent-run-growth", "integrations/mcp-clients"],
    points: [
      "Tools over MCP for tests, pages, answers, articles, forms and affiliates.",
      "Each tool that writes is off, waits for your approval, or runs.",
      "Bring an existing site over, page by page, as drafts.",
      "An access token per person, and an API reference.",
    ],
    icon: "bot",
    lead: true,
  },
  {
    key: "automations",
    name: "Automations",
    pitch:
      "A weekly report, publish notices and a weekly audit of the whole site.",
    group: "run",
    docs: "automations",
    clip: "automations",
    pages: [],
    points: [
      "Visitors, top pages, form answers, sign-ups and revenue each week, against the week before.",
      "A notice whenever someone publishes a page.",
      "Broken links, missing alt text and pages due a refresh, found each week.",
    ],
    icon: "workflow",
  },
  {
    key: "webhooks",
    name: "Webhooks and alerts",
    pitch:
      "Send sign-ups, first payments and form answers to Zapier, Make or your server, with alerts in Slack.",
    group: "run",
    docs: "webhooks-and-alerts",
    clip: "webhooks",
    pages: ["integrations/slack"],
    points: [
      "Signed webhooks for sign-ups, first payments, finished tests and more.",
      "Retries for about a day, and a log with Redeliver.",
      "A Slack message for a winning test, a new affiliate or a failed payment.",
    ],
    icon: "bell",
  },
  {
    key: "hooks",
    name: "Hooks",
    pitch:
      "Run your own code when someone signs up or pays, on a schedule, or behind your own API routes.",
    group: "run",
    docs: "hooks",
    clip: "hooks",
    page: "/features/hooks",
    pages: [],
    points: [
      `Typed functions for ${Object.keys(appEvents).length} events in one file you own, retried for about a day.`,
      "Guards that can turn away a sign-up or a new organisation.",
      "Scheduled jobs and your own API routes, checked by role or plan.",
      "Every run in the admin, with its error, Retry now and Replay.",
    ],
    icon: "plug",
  },
  {
    key: "email",
    name: "Email",
    pitch:
      "Verification, sign-in links, invitations and form replies, sent through Loops.",
    group: "run",
    docs: "email",
    clip: "email",
    pages: [],
    points: [
      "Templates you publish in Loops, with the variables each one gets.",
      "Account emails never add anyone to a marketing list.",
      "Without the settings, the app still runs and leaves emailed links out.",
    ],
    icon: "send",
  },
  {
    key: "deploy",
    name: "Deploy to Railway",
    pitch:
      "Go live with one click on Railway, or with Docker Compose on any host.",
    group: "run",
    docs: "deploy-to-railway",
    clip: "deploy",
    pages: ["integrations/railway", "guides/deploy-to-railway"],
    points: [
      "Postgres, the API and the web service on one private network.",
      "Migrations run before each release.",
      "Your own domain, and the extras switched on as you need them.",
    ],
    icon: "rocket",
  },
];

/**
 * The montage: the whole product in one clip, for the home page's hero
 * and the pages about the product as a whole, until the main demo video
 * takes its place.
 */
export const montageClip = {
  key: "montage",
  name: "A tour of the starter",
  text: "The site, the tools that grow it and the business underneath, one after another.",
  docs: "whats-in-the-starter",
  pages: [
    "home",
    "features",
    "compare/starter-vs-building-it-yourself",
    "alternatives",
    "customers/this-site",
  ],
} as const;

/** Every clip key the site plays: each feature's, and the montage. */
export const featureClipKeys: string[] = [
  ...featureCatalogue.map((feature) => feature.clip),
  montageClip.key,
];

/** A clip's name, for the editor. */
export function clipName(key: string): string | undefined {
  if (key === montageClip.key) return montageClip.name;
  return featureCatalogue.find((feature) => feature.clip === key)?.name;
}

/** The editor's choice of clips: none, the montage, then each feature's. */
export const clipOptions: [string, string][] = [
  ["__none", "No clip"],
  [montageClip.key, montageClip.name],
  ...featureCatalogue.map((feature): [string, string] => [
    feature.clip,
    feature.name,
  ]),
];

export const featureByKey = (key: string) =>
  featureCatalogue.find((feature) => feature.key === key);

/** Where a feature's section is on /features. */
export const featureAnchor = (key: string) => `/features#${key}`;

/** Where to read more: its own page, else its section on /features. */
export const featureHref = (feature: CatalogueFeature) =>
  feature.page ?? featureAnchor(feature.key);

/**
 * The pricing cards' lines that name a feature, and the feature: each links
 * to its card on /features, where its clip is.
 */
const planLineFeatures: Record<string, string> = {
  "Email and password accounts": "sign-in",
  "Organisations and invitations": "organisations",
  "Plan changes in Stripe's portal": "billing",
  "Audit log": "sso",
};

/** Where a pricing card's line links, when it names a feature. */
export const planLineHref = (text: string | undefined) => {
  const key = text ? planLineFeatures[text.trim()] : undefined;
  return key ? featureAnchor(key) : undefined;
};

export const featureDocsHref = (feature: CatalogueFeature) =>
  `/docs/${feature.docs}`;

export const featuresIn = (group: FeatureGroup) =>
  featureCatalogue.filter((feature) => feature.group === group);
