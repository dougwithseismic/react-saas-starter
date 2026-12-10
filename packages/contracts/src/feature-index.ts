// Every feature as the site links to it (PRD 104): its name, a few words
// for the Features menu, its group, its page and docs addresses and its
// clip. The header's menu, the editor's choice of clips and every link to a
// feature read this. What each feature's page and card say about it (its
// pitch, points, steps and where to try it) is in feature-catalogue.ts,
// which the site template reads, so a page that shows the menu doesn't
// carry every feature's copy. The two hold the same features in the same
// order: the catalogue refuses a feature that's missing from either.

export const featureGroups = ["build", "grow", "sell", "teach", "run"] as const;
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
  sell: {
    name: "Sell",
    title: "Sell from\nyour own site",
    text: "A shop with a page for every product, feeds that put it on Meta, Google, Pinterest and TikTok, and pages for members behind a paywall you design.",
  },
  teach: {
    name: "Teach and community",
    title: "Teach what\nyou know",
    text: "Courses of lessons made in the page editor, a newsletter that posts on your site and sends by email, and a community for your members.",
  },
  run: {
    name: "Run",
    title: "Run the business\nunderneath",
    text: "Stripe billing, single sign-on, roles and an admin panel, plus an API and MCP tools for your agent.",
  },
};

/** A feature as the menu, the clip picker and a link to it know it. */
export type FeatureSummary = {
  /** Its anchor on /features (/features#forms) and its clip's key. */
  key: string;
  name: string;
  /** A few words under its name in the Features menu. */
  short: string;
  group: FeatureGroup;
  /** Its page's address, /features/<slug>, when that isn't its key. */
  slug?: string;
  /** Still being built: no page, menu entry or band card until it ships. */
  status?: "building";
  icon: string;
  /** Shown big, with its clip playing, at the head of its band. */
  lead?: boolean;
  /** Its public docs page, by slug (/docs/<slug>). */
  docs: string;
  /** Its demo clip's key. */
  clip: string;
};

export const featureIndex: FeatureSummary[] = [
  // ---------------------------------------------------------------- Build
  {
    key: "page-editor",
    name: "Page editor",
    short: "Edit any page in place, no deploy",
    group: "build",
    icon: "pen",
    lead: true,
    docs: "edit-pages-in-place",
    clip: "page-editor",
  },
  {
    key: "forms",
    name: "Forms",
    short: "Forms you lay out like pages",
    group: "build",
    icon: "database",
    lead: true,
    docs: "forms",
    clip: "forms",
  },
  {
    key: "components",
    name: "Reusable components",
    short: "Edit once, and every copy follows",
    group: "build",
    icon: "component",
    docs: "reusable-components",
    clip: "components",
  },
  {
    key: "overlays",
    name: "Overlays",
    short: "Modals, slide-ins, banners and more",
    group: "build",
    icon: "layers",
    docs: "overlays",
    clip: "overlays",
  },
  {
    key: "media",
    name: "Media library",
    short: "Every image at the right size",
    group: "build",
    icon: "image",
    docs: "the-media-library",
    clip: "media",
  },
  {
    key: "embeds",
    name: "Videos, maps, tabs and slideshows",
    short: "YouTube, Loom, maps and FAQ accordions",
    group: "build",
    icon: "sparkles",
    docs: "embeds-tabs-and-slideshows",
    clip: "embeds",
  },
  {
    key: "effects",
    name: "Hover, press and scroll effects",
    short: "Motion with no code on the page",
    group: "build",
    icon: "pointer",
    docs: "hover-press-and-scroll-effects",
    clip: "effects",
  },
  {
    key: "page-history",
    name: "Page history",
    short: "Every publish kept, any one restored",
    group: "build",
    icon: "history",
    docs: "page-history",
    clip: "page-history",
  },
  {
    key: "preview-and-schedule",
    name: "Preview links and scheduled publishing",
    short: "Share drafts, publish on a timer",
    group: "build",
    icon: "calendar",
    docs: "preview-links-and-scheduling",
    clip: "preview-and-schedule",
  },
  {
    key: "comments",
    name: "Comments and presence",
    short: "Comments on blocks, and who's editing",
    group: "build",
    icon: "message",
    docs: "comments-and-presence",
    clip: "comments",
  },
  {
    key: "site-search",
    name: "Site search",
    short: "Search every page, answer and tool",
    group: "build",
    icon: "search",
    docs: "site-search",
    clip: "site-search",
  },
  {
    key: "languages",
    name: "Languages",
    short: "Pages in more than one language",
    group: "build",
    icon: "languages",
    docs: "languages-and-translations",
    clip: "languages",
  },
  {
    key: "redirects",
    name: "Redirects and custom code",
    short: "Keep old links, add tags and widgets",
    group: "build",
    icon: "code",
    docs: "redirects-and-custom-code",
    clip: "redirects",
  },
  {
    key: "cookie-banner",
    name: "Cookie banner",
    short: "Ask before anything tracks",
    group: "build",
    icon: "cookie",
    docs: "cookie-banner",
    clip: "cookie-banner",
  },
  {
    key: "headers-and-files",
    name: "Response headers and files",
    short: "Headers, ads.txt and security.txt",
    group: "build",
    icon: "server",
    docs: "headers-and-files",
    clip: "headers-and-files",
  },
  {
    key: "site-status",
    name: "Coming soon and maintenance mode",
    short: "A waitlist page and a launch countdown",
    group: "build",
    icon: "hourglass",
    docs: "coming-soon-and-maintenance-mode",
    clip: "site-status",
  },
  {
    key: "rich-text",
    name: "Formatted text",
    short: "Write long text as it will look",
    group: "build",
    icon: "type",
    docs: "writing-formatted-text",
    clip: "rich-text",
  },
  // ----------------------------------------------------------------- Grow
  {
    key: "ab-tests",
    name: "A/B and bandit tests",
    short: "Test any part of a page",
    group: "grow",
    icon: "flask",
    lead: true,
    docs: "ab-and-bandit-tests",
    clip: "ab-tests",
  },
  {
    key: "personalisation",
    name: "Audiences and personalisation",
    short: "Show each audience what won",
    group: "grow",
    icon: "target",
    docs: "ab-and-bandit-tests",
    clip: "personalisation",
  },
  {
    key: "analytics",
    name: "Analytics and speed",
    short: "Your own analytics and page speed",
    group: "grow",
    icon: "chart",
    docs: "analytics-and-the-audience",
    clip: "analytics",
  },
  {
    key: "audience",
    name: "Audience",
    short: "Sign-ups, enquiries and downloads",
    group: "grow",
    icon: "mail",
    docs: "analytics-and-the-audience",
    clip: "audience",
  },
  {
    key: "seo",
    name: "Search engines and assistants",
    short: "Pages search engines can read",
    group: "grow",
    icon: "globe",
    docs: "search-engines-and-assistants",
    clip: "seo",
  },
  {
    key: "answers",
    name: "Answers",
    short: "A page for each buyer question",
    group: "grow",
    icon: "help",
    docs: "answers-comparisons-and-free-tools",
    clip: "answers",
  },
  {
    key: "glossary",
    name: "Glossary",
    short: "Define your words, link every mention",
    group: "grow",
    icon: "glossary",
    docs: "the-glossary",
    clip: "glossary",
  },
  {
    key: "comparisons",
    name: "Comparisons and case studies",
    short: "You against the alternatives",
    group: "grow",
    icon: "compare",
    docs: "answers-comparisons-and-free-tools",
    clip: "comparisons",
  },
  {
    key: "free-tools",
    name: "Free tools",
    short: "Calculators visitors can share",
    group: "grow",
    icon: "calculator",
    docs: "answers-comparisons-and-free-tools",
    clip: "free-tools",
  },
  {
    key: "affiliates",
    name: "Affiliate programme",
    short: "Customers earn for referrals",
    group: "grow",
    icon: "handshake",
    lead: true,
    docs: "the-affiliate-program",
    clip: "affiliates",
  },
  {
    key: "short-links",
    name: "Short links and QR codes",
    short: "Change where they go after printing",
    group: "grow",
    status: "building",
    icon: "qr",
    docs: "short-links-and-qr-codes",
    clip: "short-links",
  },
  // ----------------------------------------------------------------- Sell
  {
    key: "store",
    name: "Store",
    short: "Products, options and categories",
    group: "sell",
    icon: "bag",
    lead: true,
    docs: "the-store",
    clip: "store",
  },
  {
    key: "product-feeds",
    name: "Product feeds for ad platforms",
    short: "Meta, Google, Pinterest and TikTok feeds",
    group: "sell",
    icon: "rss",
    lead: true,
    docs: "product-feeds-and-meta",
    clip: "product-feeds",
  },
  {
    key: "paywalls",
    name: "Members-only content",
    short: "Pages and sections for members",
    group: "sell",
    icon: "lock",
    lead: true,
    docs: "members-only-content",
    clip: "paywalls",
  },
  {
    key: "bookings",
    name: "Bookings",
    short: "Paid one-to-one sessions",
    group: "sell",
    status: "building",
    icon: "bookings",
    docs: "bookings",
    clip: "bookings",
  },
  // ---------------------------------------------------- Teach and community
  {
    key: "courses",
    name: "Courses",
    short: "Lessons, free previews and progress",
    group: "teach",
    icon: "graduation",
    lead: true,
    docs: "courses",
    clip: "courses",
  },
  {
    key: "newsletter",
    name: "Newsletter",
    short: "Posts on your site and by email",
    group: "teach",
    icon: "newsletter",
    lead: true,
    docs: "the-newsletter",
    clip: "newsletter",
  },
  {
    key: "community",
    name: "Community",
    short: "Spaces, threads and a digest by email",
    group: "teach",
    icon: "community",
    docs: "the-community",
    clip: "community",
  },
  {
    key: "events",
    name: "Events",
    short: "Calls and meetups with RSVPs and replays",
    group: "teach",
    icon: "events",
    docs: "events",
    clip: "events",
  },
  {
    key: "members-home",
    name: "Members' home",
    short: "Each member's own page on your site",
    group: "teach",
    icon: "home",
    docs: "members-home",
    clip: "members-home",
  },
  // ------------------------------------------------------------------ Run
  {
    key: "sign-in",
    name: "Sign-in and accounts",
    short: "Passwords, links, passkeys and Google",
    group: "run",
    slug: "authentication",
    icon: "shield",
    docs: "sign-in-and-accounts",
    clip: "sign-in",
  },
  {
    key: "organisations",
    name: "Organisations and roles",
    short: "Teams with roles and invitations",
    group: "run",
    icon: "users",
    docs: "organisations-members-and-roles",
    clip: "organisations",
  },
  {
    key: "organisation-settings",
    name: "Organisation settings",
    short: "Members, seats, logo and SSO",
    group: "run",
    icon: "building",
    docs: "organisations-members-and-roles",
    clip: "organisation-settings",
  },
  {
    key: "sso",
    name: "Single sign-on and audit log",
    short: "Okta, Google Workspace and Entra",
    group: "run",
    icon: "key",
    docs: "single-sign-on-and-the-audit-log",
    clip: "sso",
  },
  {
    key: "billing",
    name: "Stripe billing",
    short: "Plans and payments through Stripe",
    group: "run",
    icon: "card",
    lead: true,
    docs: "plans-and-billing",
    clip: "billing",
  },
  {
    key: "admin-panel",
    name: "Admin panel",
    short: "Users, teams, pages and tests",
    group: "run",
    icon: "dashboard",
    docs: "the-admin-panel",
    clip: "admin-panel",
  },
  {
    key: "agents",
    name: "Agents and the API",
    short: "Claude Code and Cursor over MCP",
    group: "run",
    icon: "bot",
    lead: true,
    docs: "agents-and-the-api",
    clip: "agents",
  },
  {
    key: "mcp-analytics",
    name: "MCP analytics",
    short: "Which agents call your tools, and how",
    group: "run",
    icon: "activity",
    docs: "mcp-analytics",
    clip: "mcp-analytics",
  },
  {
    key: "automations",
    name: "Automations",
    short: "Weekly reports and site audits",
    group: "run",
    icon: "workflow",
    docs: "automations",
    clip: "automations",
  },
  {
    key: "webhooks",
    name: "Webhooks and alerts",
    short: "Signed webhooks and Slack alerts",
    group: "run",
    icon: "bell",
    docs: "webhooks-and-alerts",
    clip: "webhooks",
  },
  {
    key: "hooks",
    name: "Hooks",
    short: "Your own code on events and schedules",
    group: "run",
    icon: "plug",
    docs: "hooks",
    clip: "hooks",
  },
  {
    key: "email",
    name: "Email",
    short: "Account emails sent through Resend",
    group: "run",
    icon: "send",
    docs: "email",
    clip: "email",
  },
  {
    key: "support",
    name: "Support chat",
    short: "Chat with visitors and customers",
    group: "run",
    icon: "support",
    docs: "support-chat",
    clip: "support",
  },
  {
    key: "deploy",
    name: "Deploy to Railway",
    short: "One click on Railway, or Docker",
    group: "run",
    icon: "rocket",
    docs: "deploy-to-railway",
    clip: "deploy",
  },
];

/**
 * The montage: the whole product in one clip, for the home page's hero
 * and the pages about the product as a whole. It's the main demo video
 * (PRD 89 part C, the user's call on 2026-12-06).
 */
export const montageClip = {
  key: "montage",
  name: "A tour of the WithSeismic Starter",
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
  ...featureIndex.map((feature) => feature.clip),
  montageClip.key,
];

/** A clip's name, for the editor. */
export function clipName(key: string): string | undefined {
  if (key === montageClip.key) return montageClip.name;
  return featureIndex.find((feature) => feature.clip === key)?.name;
}

/** The editor's choice of clips: none, the montage, then each feature's. */
export const clipOptions: [string, string][] = [
  ["__none", "No clip"],
  [montageClip.key, montageClip.name],
  ...featureIndex.map((feature): [string, string] => [
    feature.clip,
    feature.name,
  ]),
];

/** Shipped, so it's on the menu, the home page, /features and its own page. */
export const isLive = (feature: Pick<FeatureSummary, "status">) =>
  feature.status !== "building";

/** Every shipped feature, in order. */
export const liveSummaries = featureIndex.filter(isLive);

/**
 * A shipped feature by its key, or undefined: one still being built, or
 * not in the catalogue yet. What waits for a feature (a Built with mark, a
 * header link, PRD 106) shows once this finds it.
 */
const liveByKey = new Map(
  liveSummaries.map((feature) => [feature.key, feature]),
);
export const liveSummary = (key: string | undefined) =>
  key === undefined ? undefined : liveByKey.get(key);

/** A group's shipped features, in order. */
export const summariesIn = (group: FeatureGroup) =>
  liveSummaries.filter((feature) => feature.group === group);

/** The groups with a shipped feature: a group shows only once it has one. */
export const liveGroups = featureGroups.filter(
  (group) => summariesIn(group).length > 0,
);

/** Where a feature's section is on /features. */
export const featureAnchor = (key: string) => `/features#${key}`;

/** A feature's own page: /features/<slug>, a template page of that slug. */
export const featurePageSlug = (
  feature: Pick<FeatureSummary, "key" | "slug">,
) => `features/${feature.slug ?? feature.key}`;

/** Where to read more: its own page once it ships, else /features. */
export const featureHref = (
  feature: Pick<FeatureSummary, "key" | "slug" | "status">,
) => (isLive(feature) ? `/${featurePageSlug(feature)}` : "/features");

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

export const featureDocsHref = (feature: Pick<FeatureSummary, "docs">) =>
  `/docs/${feature.docs}`;
