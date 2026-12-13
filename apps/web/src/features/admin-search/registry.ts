/**
 * Everything the admin's command bar (PRD 139) can open without asking the
 * server: each screen, tab, setting and action, with the words people use
 * for it. Records (a page, a person, an order) come from the server.
 *
 * To make something findable: a new screen goes in `screens` under its
 * address; a setting goes in `settings` with the key its field carries
 * (`<Field find="site.favicon">`, or `data-find` on any element), so the
 * bar lands on it. The tests check that every admin route and every
 * settings schema has an entry here, and that every `find` key in the
 * code is registered.
 */
import { emailKindLabels } from "@repo/contracts";

export type PlaceKind = "screen" | "tab" | "setting" | "action";

/** One row the bar can open. */
export type Place = {
  id: string;
  kind: PlaceKind;
  label: string;
  /** Where it is, from the sidebar down: "Site settings", "Icons". */
  trail: readonly string[];
  /** Other words for it. */
  words: readonly string[];
  href: string;
  /** The sidebar section it's under, which decides who sees it. */
  section: string;
  /** It makes something: hidden from read-only accounts. */
  writes?: boolean;
};

type Info = { label: string; words?: readonly string[] };

/**
 * Every admin screen without a parameter, by address. Site settings' own
 * pages are one setting each, in `settings` below.
 */
export const screens: Record<string, Info> = {
  "/admin": {
    label: "Overview",
    words: ["dashboard", "home", "admin home", "stats", "summary"],
  },
  "/admin/setup": {
    label: "Setup",
    words: [
      "checklist",
      "getting started",
      "onboarding",
      "configuration",
      "environment variables",
      "env",
      "keys",
    ],
  },
  "/admin/users": {
    label: "Users",
    words: ["people", "accounts", "customers", "members", "roles", "ban"],
  },
  "/admin/organisations": {
    label: "Organisations",
    words: ["organizations", "teams", "companies", "workspaces", "orgs"],
  },
  "/admin/health": {
    label: "Health",
    words: [
      "customer health",
      "churn",
      "churn radar",
      "at risk",
      "expansion",
      "nps",
      "net promoter score",
      "retention",
      "activation",
    ],
  },
  "/admin/subscriptions": {
    label: "Subscriptions",
    words: ["billing", "plans", "stripe", "mrr", "recurring", "paying"],
  },
  "/admin/credits": {
    label: "Credits",
    words: [
      "credit wallet",
      "tokens",
      "top-ups",
      "top ups",
      "prepaid",
      "balance",
      "ledger",
      "allowance",
    ],
  },
  "/admin/gifts": {
    label: "Gifts",
    words: ["gift memberships", "gift cards", "presents"],
  },
  "/admin/pages": {
    label: "Pages",
    words: ["site pages", "cms", "content", "landing pages", "blog", "folders"],
  },
  "/admin/overlays": {
    label: "Overlays",
    words: [
      "popups",
      "pop-ups",
      "modals",
      "banners",
      "exit intent",
      "slide-ins",
    ],
  },
  "/admin/site": {
    label: "Site settings",
    words: ["general", "website settings", "seo", "site name"],
  },
  "/admin/analytics": {
    label: "Analytics",
    words: [
      "traffic",
      "visitors",
      "page views",
      "statistics",
      "reports",
      "conversions",
      "tracking",
    ],
  },
  "/admin/live": {
    label: "Live",
    words: [
      "real time",
      "realtime",
      "who's online",
      "visitors now",
      "active users",
      "right now",
    ],
  },
  "/admin/experiments": {
    label: "Experiments",
    words: ["a/b tests", "ab testing", "split tests", "bandits", "variants"],
  },
  "/admin/docs": {
    label: "Docs",
    words: ["documentation", "help", "handbook", "guides", "manual"],
  },
  "/admin/docs/coverage": {
    label: "Docs coverage",
    words: ["documentation coverage", "undocumented"],
  },
  "/admin/agents": {
    label: "Agents",
    words: ["ai", "mcp", "tools", "proposals", "claude", "assistants"],
  },
  "/admin/agents/analytics": {
    label: "Agent analytics",
    words: ["mcp analytics", "tool calls", "agents usage"],
  },
  "/admin/agents/jobs": {
    label: "Jobs for your agent",
    words: ["agent jobs", "schedules", "run log", "ask your agent", "queue"],
  },
  "/admin/alerts": {
    label: "Alerts",
    words: ["notifications", "slack", "discord", "notify"],
  },
  "/admin/status": {
    label: "Status page",
    words: ["uptime", "incidents", "health checks", "outages", "monitoring"],
  },
  "/admin/automations": {
    label: "Automations",
    words: [
      "reports and notices",
      "weekly report",
      "site audit",
      "workflows",
      "scheduled",
    ],
  },
  "/admin/automations/people": {
    label: "Automations for people",
    words: ["email sequences", "drip", "journeys", "lifecycle", "flows"],
  },
  "/admin/automations/segments": {
    label: "Segments",
    words: ["audiences", "cohorts", "lists", "groups of people"],
  },
  "/admin/media": {
    label: "Media",
    words: ["images", "uploads", "library", "photos", "videos", "assets"],
  },
  "/admin/integrations": {
    label: "Integrations",
    words: [
      "webhooks",
      "outbound webhooks",
      "zapier",
      "make",
      "connect",
      "api",
    ],
  },
  "/admin/developers": {
    label: "Developers",
    words: ["hooks", "jobs", "outbox", "events", "cron", "code"],
  },
  "/admin/flags": {
    label: "Feature flags",
    words: [
      "flags",
      "rollout",
      "gradual rollout",
      "kill switch",
      "targeting",
      "toggles",
    ],
  },
  "/admin/design": {
    label: "Design",
    words: ["design system", "components", "theme", "styles", "brand"],
  },
  "/admin/audit": {
    label: "Audit log",
    words: ["activity", "history", "who changed what", "logs", "security"],
  },
  "/admin/answers": {
    label: "Answers",
    words: ["faq", "questions", "knowledge base", "aeo", "help articles"],
  },
  "/admin/glossary": {
    label: "Glossary",
    words: ["terms", "definitions", "dictionary", "jargon"],
  },
  "/admin/glossary/import": {
    label: "Import glossary terms",
    words: ["csv", "upload terms"],
  },
  "/admin/audience": {
    label: "Audience",
    words: ["subscribers", "leads", "contacts", "email list", "mailing list"],
  },
  "/admin/paywalls": {
    label: "Paywalls",
    words: ["locked content", "premium", "members only", "metered"],
  },
  "/admin/links": {
    label: "Links",
    words: [
      "short links",
      "qr codes",
      "qr code generator",
      "link shortener",
      "utm",
      "campaign links",
      "bitly",
    ],
  },
  "/admin/forms": {
    label: "Forms",
    words: ["surveys", "contact form", "quiz", "lead forms", "typeform"],
  },
  "/admin/store": {
    label: "Store",
    words: ["products", "shop", "ecommerce", "catalogue", "catalog", "merch"],
  },
  "/admin/store/categories": {
    label: "Product categories",
    words: ["collections", "categories"],
  },
  "/admin/store/designs": {
    label: "Product and category page designs",
    words: ["templates", "layouts", "product page", "category page", "designs"],
  },
  "/admin/store/settings": {
    label: "Store settings",
    words: ["currency", "shipping", "tax", "checkout"],
  },
  "/admin/store/discounts": {
    label: "Discounts",
    words: ["coupons", "promo codes", "vouchers", "sales", "promotions"],
  },
  "/admin/store/orders": {
    label: "Orders",
    words: ["sales", "purchases", "transactions", "refunds", "fulfilment"],
  },
  "/admin/store/licenses": {
    label: "License keys",
    words: [
      "licences",
      "serial numbers",
      "product keys",
      "activations",
      "software licensing",
    ],
  },
  "/admin/store/feeds": {
    label: "Product feeds",
    words: [
      "google shopping",
      "merchant center",
      "meta catalogue",
      "catalog feed",
    ],
  },
  "/admin/store/feeds/events": {
    label: "Ad platform events",
    words: ["pixel", "conversions api", "capi", "tracking", "ads"],
  },
  "/admin/courses": {
    label: "Courses",
    words: ["lessons", "lms", "classes", "curriculum", "learning"],
  },
  "/admin/courses/import": {
    label: "Import a course",
    words: ["teachable", "kajabi", "thinkific", "upload course"],
  },
  "/admin/events": {
    label: "Events",
    words: [
      "meetups",
      "workshops",
      "registrations",
      "rsvp",
      "calendar",
      "tickets",
    ],
  },
  "/admin/bookings": {
    label: "Bookings",
    words: [
      "appointments",
      "sessions",
      "one to one",
      "1:1",
      "coaching",
      "consultations",
      "calendly",
      "scheduling",
    ],
  },
  "/admin/community": {
    label: "Community",
    words: ["forum", "spaces", "discussions", "groups", "moderation"],
  },
  "/admin/comments": {
    label: "Comments",
    words: ["moderation queue", "discussion", "replies"],
  },
  "/admin/reviews": {
    label: "Reviews",
    words: ["testimonials", "ratings", "stars", "verified reviews"],
  },
  "/admin/roadmap": {
    label: "Roadmap",
    words: [
      "public roadmap",
      "feature requests",
      "voting",
      "upvotes",
      "mrr",
      "feedback",
      "canny",
    ],
  },
  "/admin/support": {
    label: "Support",
    words: [
      "support chat",
      "live chat",
      "help desk",
      "inbox",
      "conversations",
      "customer messages",
      "tickets",
    ],
  },
  "/admin/support/reports": {
    label: "Support reports",
    words: [
      "support reports",
      "support stats",
      "first response time",
      "response time",
      "resolution time",
      "time to resolve",
      "csat",
      "ratings",
      "satisfaction",
      "csv",
    ],
  },
  "/admin/support/settings": {
    label: "Support settings",
    words: [
      "chat bubble",
      "chat widget",
      "turn off chat",
      "support widget",
      "office hours",
      "chat greeting",
    ],
  },
  "/admin/newsletter": {
    label: "Newsletter",
    words: ["posts", "email newsletter", "broadcasts", "issues"],
  },
  "/admin/newsletter/sending": {
    label: "Newsletter sending",
    words: ["deliverability", "smtp", "sender", "email provider", "dns"],
  },
  "/admin/newsletter/grow": {
    label: "Grow the newsletter",
    words: ["referrals", "welcome emails", "recommendations", "signups"],
  },
  "/admin/newsletter/import": {
    label: "Import subscribers",
    words: ["substack", "beehiiv", "mailchimp", "csv", "migrate"],
  },
  "/admin/newsletter/podcast": {
    label: "Podcast",
    words: ["audio", "episodes", "rss", "apple podcasts", "spotify"],
  },
  "/admin/email": {
    label: "Emails",
    words: [
      "email templates",
      "transactional emails",
      "account emails",
      "password reset email",
      "test email",
      "every email",
    ],
  },
  "/admin/affiliates": {
    label: "Affiliates",
    words: ["partners", "referral program", "influencers", "commissions"],
  },
};

/**
 * Admin addresses with a parameter: a record's own page, found by the
 * records search or opened from its list.
 */
export const recordRoutes: Record<string, string> = {
  "/admin/app/$slug":
    "A buyer's custom Admin screen registered via defineWebApp",
  "/admin/overlays/$overlayId": "An overlay, from Overlays",
  "/admin/experiments/$experimentId": "Experiments in the records search",
  "/admin/experiments/$experimentId/variants/$variantId/edit":
    "A variant, from its experiment",
  "/admin/experiments/$experimentId/compare": "From its experiment",
  "/admin/docs/$slug": "A docs page, from Docs",
  "/admin/automations/people/$flowId": "A flow, from Automations",
  "/admin/automations/people/$flowId/emails/$stepId":
    "An automation's email in the editor, from its flow",
  "/admin/automations/segments/$segmentId": "A segment, from Segments",
  "/admin/design/c/$id": "A component, from Design",
  "/admin/design/compare": "Two sides of a component or page, from Design",
  "/admin/design/frame": "What a component's view draws in its frames",
  "/admin/design/compare/frame": "What Compare draws in each side's frame",
  "/admin/design/boards/$boardId": "A review board, from Design",
  "/admin/store/products/$productId": "Products in the records search",
  "/admin/store/orders/$orderId": "Orders in the records search",
  "/admin/store/licenses/$licenseId": "A license key, from License keys",
  "/admin/store/feeds/$feedId": "A feed, from Product feeds",
  "/admin/courses/$courseId": "Courses in the records search",
  "/admin/events/$eventId": "An event, from Events",
  "/admin/events/$eventId/messages/$messageId":
    "A message to an event's attendees, from its People tab",
  "/admin/newsletter/$postId": "Newsletter posts in the records search",
  "/admin/newsletter/$postId/design":
    "A post designed on the canvas, from its editor",
  "/admin/email/campaigns/$campaignId": "Campaigns in the records search",
  "/admin/email/library/$id": "A saved or starting template, from Templates",
  "/admin/email/templates/$kind": "Each email, in `emails` below",
  "/admin/email/templates": "The list's old address, sent on to Emails",
  "/admin/email/library": "Templates' old address, sent on to Emails' view",
  "/admin/email/campaigns": "Campaigns' old address, sent on to Emails' view",
  "/admin/email/design":
    "The email styles' old address, sent on to Emails: see `emailStyles`",
  "/admin/forms/$formId": "Forms in the records search",
  "/admin/links/$linkId": "A link, from Links",
  "/admin/links/$linkId/stats": "A link's stats, from the link",
  "/admin/pages/$pageId/edit": "Pages in the records search",
  "/admin/answers/$answerId/edit": "An answer, from Answers",
  "/admin/answers/$answerId/translations/$language":
    "An answer's translation, from its editor",
  "/admin/glossary/$termId/edit": "A term, from Glossary",
  "/admin/glossary/$termId/translations/$language":
    "A term's translation, from its editor",
  "/admin/support/$conversationId": "A conversation, from Support's inbox",
};

type TabInfo = Info & { screen: string; search: string };

/** Tabs and views inside a screen, kept in its address. */
export const tabs: readonly TabInfo[] = [
  ...(
    [
      ["overview", "Affiliate overview", []],
      ["applications", "Affiliate applications", ["approve", "pending"]],
      ["affiliates", "All affiliates", ["partners"]],
      ["groups", "Affiliate groups", ["tiers", "rates", "commission rate"]],
      ["invites", "Affiliate invites", ["invite an affiliate"]],
      ["commissions", "Commissions", ["earnings", "referrals"]],
      ["statement", "Affiliate statement", ["monthly statement"]],
      ["payouts", "Affiliate payouts", ["pay affiliates", "paypal", "wise"]],
    ] as const
  ).map(([tab, label, words]) => ({
    screen: "/admin/affiliates",
    search: `tab=${tab}`,
    label,
    words,
  })),
  ...(
    [
      ["content", "Content analytics", ["top pages", "posts read"]],
      [
        "speed",
        "Page speed",
        ["core web vitals", "lighthouse", "performance", "lcp", "inp"],
      ],
      ["revenue", "Revenue analytics", ["money", "sales", "mrr"]],
      ["store", "Store analytics", ["sales", "orders"]],
      [
        "events",
        "Event analytics",
        ["ticket sales", "check-in rate", "no-shows", "event report"],
      ],
      ["ads", "Ads analytics", ["roas", "ad spend", "campaigns"]],
      ["newsletter", "Newsletter analytics", ["opens", "clicks"]],
      ["community", "Community analytics", ["engagement"]],
      ["videos", "Video analytics", ["plays", "watch time"]],
      ["links", "Link analytics", ["short links", "qr scans", "utm"]],
      [
        "ai",
        "AI agents analytics",
        [
          "ai crawlers",
          "gptbot",
          "claudebot",
          "perplexity",
          "llms.txt",
          "bots",
          "ai search",
          "geo",
        ],
      ],
    ] as const
  ).map(([view, label, words]) => ({
    screen: "/admin/analytics",
    search: `view=${view}`,
    label,
    words,
  })),
  ...(
    [
      ["tools", "Agent tools usage", ["mcp tools"]],
      ["clients", "Agent clients", ["harnesses"]],
      ["sessions", "Agent sessions", []],
      ["intents", "Agent intents", ["what agents ask"]],
      ["missing", "Missing agent tools", ["requests"]],
    ] as const
  ).map(([view, label, words]) => ({
    screen: "/admin/agents/analytics",
    search: `view=${view}`,
    label,
    words,
  })),
  ...(
    [
      ["authors", "Answer authors", ["experts", "bylines"]],
      ["topics", "Answer topics", ["categories"]],
    ] as const
  ).map(([tab, label, words]) => ({
    screen: "/admin/answers",
    search: `tab=${tab}`,
    label,
    words,
  })),
  ...(
    [
      ["enquiries", "Enquiries", ["contact requests", "messages", "leads"]],
      ["downloads", "Downloads", ["lead magnets", "files requested"]],
    ] as const
  ).map(([tab, label, words]) => ({
    screen: "/admin/audience",
    search: `tab=${tab}`,
    label,
    words,
  })),
  ...(
    [
      ["components", "Components", ["blocks", "ui kit"]],
      ["map", "Site map", ["sitemap", "page tree"]],
      ["reviews", "Design reviews", ["ship", "approvals"]],
    ] as const
  ).map(([view, label, words]) => ({
    screen: "/admin/design",
    search: `view=${view}`,
    label,
    words,
  })),
  ...(
    [
      [
        "account",
        "Account emails",
        ["account mail", "transactional emails", "receipts"],
      ],
      ["newsletter", "Newsletter emails", ["welcome emails", "posts"]],
      [
        "campaigns",
        "Campaigns",
        [
          "email campaigns",
          "send to a segment",
          "one-off email",
          "promotion email",
          "marketing email",
          "email blast",
        ],
      ],
      ["automations", "Automation emails", ["journey emails", "reports"]],
      [
        "templates",
        "Email templates",
        [
          "newsletter templates",
          "campaign templates",
          "starting templates",
          "saved templates",
          "announcement",
          "product update",
          "digest",
          "event invite",
        ],
      ],
    ] as const
  ).map(([view, label, words]) => ({
    screen: "/admin/email",
    search: `view=${view}`,
    label,
    words,
  })),
  {
    screen: "/admin/bookings",
    search: "tab=types",
    label: "Booking types",
    words: ["session types", "intro call", "meeting link", "price"],
  },
  {
    screen: "/admin/bookings",
    search: "tab=hours",
    label: "Booking hours",
    words: ["availability", "working hours", "time off", "holiday"],
  },
  {
    screen: "/admin/comments",
    search: "view=all",
    label: "All comments",
    words: ["every comment"],
  },
  {
    screen: "/admin/health",
    search: "tab=nps",
    label: "NPS feedback",
    words: ["nps", "net promoter score", "promoters", "detractors", "survey"],
  },
];

type SettingInfo = Info & {
  /** The key its element carries as `data-find`. */
  key: string;
  page: string;
  /** More of the page's address, such as the tab it's on. */
  search?: string;
  /** Where it is on the page: the page's name, its card. */
  trail: readonly string[];
};

/** Every setting the bar lands on, by the key on its field. */
export const settings: readonly SettingInfo[] = [
  // Site settings → General
  ...(
    [
      [
        "site.name",
        "Site name",
        ["Your site"],
        ["title", "brand", "website name"],
      ],
      [
        "site.summary",
        "Site summary",
        ["Your site"],
        ["description", "tagline", "meta description", "llms.txt"],
      ],
      ["site.timeZone", "Time zone", ["Time zone"], ["timezone", "clock"]],
      [
        "site.shareImage",
        "Share image",
        ["Link previews"],
        [
          "og image",
          "open graph",
          "social image",
          "link preview",
          "twitter card",
        ],
      ],
      [
        "site.favicon",
        "Favicon",
        ["Icons"],
        ["tab icon", "browser icon", "bookmark icon", "site icon", "logo"],
      ],
      [
        "site.appIcon",
        "App icon",
        ["Icons"],
        ["apple touch icon", "home screen icon", "pwa", "manifest", "logo"],
      ],
      [
        "site.googleVerification",
        "Google Search Console",
        ["Search engines"],
        ["google verification", "gsc", "verify site", "webmaster", "seo"],
      ],
      [
        "site.robots",
        "robots.txt lines",
        ["Search engines"],
        ["robots", "crawlers", "disallow", "ai crawlers", "bots", "noindex"],
      ],
    ] as const
  ).map(([key, label, trail, words]) => ({
    key,
    label,
    page: "/admin/site",
    trail: ["General", ...trail],
    words,
  })),
  {
    key: "code",
    label: "Custom code",
    page: "/admin/site/code",
    trail: [],
    words: [
      "head code",
      "scripts",
      "tracking code",
      "snippet",
      "javascript",
      "pixel",
      "google tag manager",
      "gtm",
      "analytics script",
    ],
  },
  {
    key: "code.headCode",
    label: "Code in the head",
    page: "/admin/site/code",
    trail: ["Custom code"],
    words: ["<head>", "meta tags", "fonts"],
  },
  {
    key: "code.bodyEndCode",
    label: "Code at the end of the body",
    page: "/admin/site/code",
    trail: ["Custom code"],
    words: ["chat widget", "footer scripts"],
  },
  {
    key: "consent",
    label: "Cookie banner",
    page: "/admin/site/cookies",
    trail: [],
    words: [
      "cookies",
      "gdpr",
      "consent",
      "privacy",
      "eprivacy",
      "ccpa",
      "cookie consent",
      "tracking consent",
    ],
  },
  {
    key: "consent.regional",
    label: "Cookie banner only where the law expects it",
    page: "/admin/site/cookies",
    trail: ["Cookie banner"],
    words: ["eu", "eea", "uk", "regional", "gdpr countries"],
  },
  {
    key: "consent.text",
    label: "Cookie banner text",
    page: "/admin/site/cookies",
    trail: ["Cookie banner"],
    words: ["banner wording", "consent message"],
  },
  {
    key: "consent.policyUrl",
    label: "Cookie policy link",
    page: "/admin/site/cookies",
    trail: ["Cookie banner"],
    words: ["privacy policy", "cookie policy"],
  },
  {
    key: "languages",
    label: "Languages",
    page: "/admin/site/languages",
    trail: [],
    words: ["translations", "locales", "i18n", "multilingual"],
  },
  {
    key: "languages.default",
    label: "Default language",
    page: "/admin/site/languages",
    trail: ["Languages"],
    words: ["main language", "locale"],
  },
  {
    key: "countries",
    label: "Countries",
    page: "/admin/site/countries",
    trail: [],
    words: ["geo", "geolocation", "country targeting", "regions"],
  },
  {
    key: "countries.header",
    label: "Country header",
    page: "/admin/site/countries",
    trail: ["Countries"],
    words: ["cf-ipcountry", "country code"],
  },
  {
    key: "redirects",
    label: "Redirects",
    page: "/admin/site/redirects",
    trail: [],
    words: ["301", "302", "forward", "old urls", "moved pages"],
  },
  {
    key: "redirects.renamed",
    label: "Renamed pages",
    page: "/admin/site/redirects",
    trail: ["Redirects"],
    words: ["old addresses", "slug change", "redirect"],
  },
  {
    key: "headers",
    label: "Response headers",
    page: "/admin/site/headers",
    trail: [],
    words: [
      "http headers",
      "csp",
      "content security policy",
      "x-robots-tag",
      "cors",
      "security headers",
    ],
  },
  {
    key: "files",
    label: "Site files",
    page: "/admin/site/files",
    trail: [],
    words: [
      "ads.txt",
      "security.txt",
      "app-ads.txt",
      "well-known",
      "apple-app-site-association",
      "assetlinks",
      "verification file",
    ],
  },
  {
    key: "status.mode",
    label: "Site status",
    page: "/admin/site/status",
    trail: [],
    words: [
      "maintenance mode",
      "coming soon",
      "under construction",
      "offline",
      "launch",
    ],
  },
  {
    key: "status.preview",
    label: "Who sees the real site",
    page: "/admin/site/status",
    trail: ["Site status"],
    words: ["preview links", "password", "bypass", "share preview"],
  },
  {
    key: "status.open",
    label: "Pages that stay open",
    page: "/admin/site/status",
    trail: ["Site status"],
    words: ["exceptions", "allowed pages"],
  },
  {
    key: "membersHome",
    label: "Members' home",
    page: "/admin/site/members",
    trail: [],
    words: ["member area", "account page", "portal", "my account"],
  },
  {
    key: "membersHome.path",
    label: "Members' home address",
    page: "/admin/site/members",
    trail: ["Members' home"],
    words: ["members url", "path"],
  },
  {
    key: "membersHome.landing",
    label: "Where members land after signing in",
    page: "/admin/site/members",
    trail: ["Members' home"],
    words: ["after login", "landing page", "redirect after sign in"],
  },
  {
    key: "community.path",
    label: "Community address",
    page: "/admin/site/community",
    trail: [],
    words: ["community url", "forum address", "community path"],
  },
  // Everything the site owns as a zip (PRD 134, part B).
  {
    key: "export",
    label: "Export everything",
    page: "/admin/site/export",
    trail: [],
    words: [
      "export",
      "download everything",
      "backup",
      "zip",
      "take my data",
      "move platform",
      "export orders",
      "export customers",
    ],
  },
  // Admin → Community
  ...(
    [
      ["community.spaces", "Community spaces", ["channels", "categories"]],
      [
        "community.moderation",
        "Community moderation",
        ["reports", "hold first posts", "escalate"],
      ],
      ["community.moderators", "Community moderators", ["mods"]],
      [
        "community.levels",
        "Community levels and points",
        ["gamification", "xp"],
      ],
      [
        "community.profileFields",
        "Profile fields",
        ["member profile questions"],
      ],
      [
        "join",
        "Questions before joining",
        ["joining", "application", "approve members", "gated community"],
      ],
    ] as const
  ).map(([key, label, words]) => ({
    key,
    label,
    page: "/admin/community",
    trail: [],
    words,
  })),
  // Store → Settings
  ...(
    [
      ["store.prices", "Store prices", [], ["pricing", "money", "currency"]],
      [
        "store.currency",
        "Store currency",
        ["Prices"],
        ["usd", "eur", "gbp", "money"],
      ],
      [
        "store.pricesIncludeTax",
        "Prices include tax",
        ["Prices"],
        ["tax", "vat", "gst", "tax inclusive"],
      ],
      [
        "store.checkout",
        "Store checkout",
        [],
        ["stripe checkout", "payment form", "buyer details"],
      ],
      [
        "store.shippingZones",
        "Shipping zones",
        ["Checkout"],
        ["shipping", "delivery", "postage", "rates", "free shipping"],
      ],
      [
        "store.taxMode",
        "Stripe Tax",
        ["Checkout"],
        ["tax", "vat", "sales tax", "tax calculation"],
      ],
      [
        "store.promotionCodes",
        "Discount codes at checkout",
        ["Checkout"],
        ["coupons", "promo codes", "vouchers"],
      ],
      [
        "store.collectPhone",
        "Ask for a phone number",
        ["Checkout"],
        ["phone", "telephone", "mobile"],
      ],
      [
        "store.checkoutPreview",
        "Checkout preview while payments are off",
        ["Checkout"],
        ["test checkout", "demo checkout"],
      ],
      [
        "store.invoices",
        "Invoices",
        [],
        ["invoice", "receipt", "vat invoice", "tax invoice"],
      ],
      [
        "store.invoiceName",
        "Seller name on invoices",
        ["Invoices"],
        ["business name", "legal name", "company name"],
      ],
      [
        "store.invoiceAddress",
        "Address on invoices",
        ["Invoices"],
        ["business address", "registered address"],
      ],
      [
        "store.taxNumber",
        "VAT number",
        ["Invoices"],
        ["vat", "tax id", "tax number", "gst number"],
      ],
      [
        "store.invoiceNote",
        "Note on every invoice",
        ["Invoices"],
        ["company number", "reverse charge", "payment terms"],
      ],
      [
        "store.collectTaxIds",
        "Ask for a company and VAT number",
        ["Invoices"],
        ["business buyers", "b2b", "tax id collection", "vat number"],
      ],
      [
        "store.pages",
        "Store pages",
        [],
        ["product page template", "category page template"],
      ],
    ] as const
  ).map(([key, label, trail, words]) => ({
    key,
    label,
    page: "/admin/store/settings",
    trail: ["Settings", ...trail],
    words,
  })),
  // Bookings → Hours (PRD 153, part B)
  {
    key: "booking.calendar",
    label: "Your calendar",
    page: "/admin/bookings",
    search: "tab=hours",
    trail: ["Hours"],
    words: [
      "busy times",
      "ical",
      "ics",
      "google calendar",
      "outlook calendar",
      "calendar sync",
    ],
  },
  // Comments → Settings
  ...(
    [
      ["comment.enabled", "Who comments", ["comments on", "turn off comments"]],
      [
        "comment.moderation",
        "Comment moderation",
        ["hold first comment", "approve comments", "spam"],
      ],
      ["comment.blockedWords", "Blocked words", ["banned words", "profanity"]],
      ["comment.linkHoldDays", "Hold links from new accounts", ["spam links"]],
      [
        "comment.rate",
        "Slow down busy commenters",
        ["rate limit", "flood", "throttle"],
      ],
    ] as const
  ).map(([key, label, words]) => ({
    key,
    label,
    page: "/admin/comments",
    search: "view=settings",
    trail: ["Settings"],
    words,
  })),
  // Support → Settings
  ...(
    [
      [
        "support.siteChat",
        "Chat on the site",
        "Where the chat shows",
        ["chat bubble on the site", "live chat on pages", "chat widget"],
      ],
      [
        "support.appChat",
        "Chat in the app",
        "Where the chat shows",
        ["chat bubble in the app", "in-app chat", "chat widget"],
      ],
      [
        "support.teamFaces",
        "Team faces in the chat",
        "In the panel",
        ["avatars", "team photos", "who answers"],
      ],
      [
        "support.suggestions",
        "Help suggestions in the chat",
        "In the panel",
        ["suggest docs", "suggest answers", "deflection", "self-service"],
      ],
      [
        "support.greeting",
        "Chat greeting",
        "What it says",
        ["welcome message", "first message", "intro text"],
      ],
      [
        "support.replyTime",
        "Chat reply time",
        "What it says",
        ["usually replies", "response time", "expected reply"],
      ],
      [
        "support.hours",
        "Support office hours",
        "Office hours",
        ["business hours", "opening hours", "away", "offline", "availability"],
      ],
      [
        "support.pages",
        "Pages with the chat bubble",
        "Which pages",
        ["hide chat on pages", "show chat only on", "page rules"],
      ],
    ] as const
  ).map(([key, label, card, words]) => ({
    key,
    label,
    page: "/admin/support/settings",
    trail: [card],
    words,
  })),
  // Support → Settings → Agent (PRD 142)
  ...(
    [
      [
        "supportAgent.mode",
        "Agent answers support",
        [
          "ai support",
          "support bot",
          "auto reply",
          "agent replies",
          "approve agent replies",
          "claude support",
        ],
      ],
      [
        "supportAgent.name",
        "The agent's name",
        ["bot name", "assistant name", "support agent name"],
      ],
    ] as const
  ).map(([key, label, words]) => ({
    key,
    label,
    page: "/admin/support/settings",
    trail: ["Agent"],
    words,
  })),
  {
    key: "support.team",
    label: "Who gets new conversations",
    page: "/admin/support/settings",
    trail: ["Team"],
    words: ["round robin", "assignment", "available admins", "waiting email"],
  },
  {
    key: "support.savedReplies",
    label: "Saved replies",
    page: "/admin/support/settings",
    trail: ["Saved replies"],
    words: ["canned responses", "macros", "snippets", "reply templates"],
  },
  // Reviews → Settings
  ...(
    [
      ["review.asking", "Asking for reviews", ["review requests"]],
      [
        "review.askAfterDays",
        "Days after an order to ask for a review",
        ["review email delay"],
      ],
      ["review.community", "Community reviews", []],
      ["review.memberDays", "Days in the community before reviewing it", []],
    ] as const
  ).map(([key, label, words]) => ({
    key,
    label,
    page: "/admin/reviews",
    search: "view=settings",
    trail: ["Settings"],
    words,
  })),
  {
    key: "meter.reads",
    label: "Free reads a month",
    page: "/admin/paywalls",
    trail: [],
    words: ["metered paywall", "free articles", "meter", "article limit"],
  },
  // Newsletter → Sending
  ...(
    [
      [
        "newsletter.provider",
        "Newsletter email provider",
        ["smtp", "esp", "mail provider", "sending service", "resend", "ses"],
      ],
      [
        "newsletter.webhook",
        "Newsletter provider webhook",
        ["bounces", "complaints"],
      ],
      ["newsletter.sender", "Newsletter sender", ["from"]],
      ["newsletter.fromName", "From name", ["sender name"]],
      ["newsletter.domain", "Sending domain", ["mail domain", "email domain"]],
      ["newsletter.fromLocal", "From address", ["sender email", "from email"]],
      ["newsletter.replyTo", "Reply-to address", ["replies"]],
      [
        "newsletter.postalAddress",
        "Postal address",
        ["can-spam", "physical address", "footer address"],
      ],
      ["newsletter.testEmails", "Test list", ["test send", "seed list"]],
      [
        "newsletter.dkimTokens",
        "Domain records",
        ["dkim", "spf", "dmarc", "dns", "domain verification"],
      ],
      [
        "newsletter.accountDomain",
        "Account mail's domain",
        ["domain", "transactional email domain"],
      ],
      [
        "newsletter.warmup",
        "Warm-up",
        ["ip warmup", "daily cap", "sending limit"],
      ],
      [
        "newsletter.suppressed",
        "Suppressed addresses",
        ["bounces", "suppression list", "blocked emails"],
      ],
    ] as const
  ).map(([key, label, words]) => ({
    key,
    label,
    page: "/admin/newsletter/sending",
    trail: ["Sending"],
    words,
  })),
  {
    key: "referral",
    label: "Newsletter referrals",
    page: "/admin/newsletter/grow",
    trail: ["Grow"],
    words: ["refer a friend", "referral program", "milestones", "rewards"],
  },
  {
    key: "newsletter.welcome",
    label: "Welcome emails",
    page: "/admin/newsletter/grow",
    trail: ["Grow"],
    words: ["welcome sequence", "autoresponder", "onboarding email"],
  },
  // Alerts
  {
    key: "alert.webhook",
    label: "Where alerts go",
    page: "/admin/alerts",
    trail: [],
    words: ["webhook", "slack", "discord", "alerts channel"],
  },
  {
    key: "alert.events",
    label: "What alerts send",
    page: "/admin/alerts",
    trail: [],
    words: ["notifications", "alert types"],
  },
  {
    key: "alert.deliveries",
    label: "Recent alerts",
    page: "/admin/alerts",
    trail: [],
    words: ["sent alerts", "delivery log"],
  },
  // Store → Feeds → Events
  {
    key: "meta",
    label: "Meta pixel and Conversions API",
    page: "/admin/store/feeds/events",
    trail: ["Ad platform events"],
    words: [
      "facebook pixel",
      "capi",
      "test event code",
      "limited data use",
      "instagram ads",
    ],
  },
  {
    key: "meta.connection",
    label: "Meta connection",
    page: "/admin/store/feeds/events",
    trail: ["Ad platform events"],
    words: ["facebook", "access token", "pixel id"],
  },
  {
    key: "pinterest",
    label: "Pinterest tag",
    page: "/admin/store/feeds/events",
    trail: ["Ad platform events"],
    words: ["pinterest conversions", "test event code"],
  },
  {
    key: "tiktok",
    label: "TikTok pixel",
    page: "/admin/store/feeds/events",
    trail: ["Ad platform events"],
    words: ["tiktok events api", "test event code"],
  },
  {
    key: "ga4",
    label: "Google Analytics 4 (Measurement Protocol)",
    page: "/admin/store/feeds/events",
    trail: ["Ad platform events"],
    words: ["ga4", "google analytics", "measurement protocol", "debug mode"],
  },
  {
    key: "sgtm",
    label: "Server-Side GTM",
    page: "/admin/store/feeds/events",
    trail: ["Ad platform events"],
    words: ["sgtm", "google tag manager", "server-side", "preview header"],
  },
  {
    key: "tracking.proxy",
    label: "First-party tracking proxy",
    page: "/admin/store/feeds/events",
    trail: ["Ad platform events"],
    words: ["proxy", "datalayer", "posthog", "gtm", "gtag", "first-party"],
  },
  {
    key: "mcpAnalytics",
    label: "Agent analytics settings",
    page: "/admin/agents/analytics",
    trail: ["Agent analytics"],
    words: ["capture arguments", "posthog", "context parameter", "mcp"],
  },
  {
    key: "ship.requireApproval",
    label: "Ship only approved designs",
    page: "/admin/design",
    search: "view=reviews",
    trail: ["Design reviews"],
    words: ["require approval", "design review", "ship"],
  },
  // Setup's checklist: each item's state and how to set it.
  ...(
    [
      [
        "origin",
        "Your address",
        "Basics",
        ["domain", "custom domain", "url", "origin", "hostname"],
      ],
      ["database", "Database", "Basics", ["postgres", "database url"]],
      [
        "passkey",
        "Your passkey",
        "Basics",
        ["webauthn", "security key", "2fa", "password"],
      ],
      [
        "stripe",
        "Stripe",
        "Payments",
        ["payments", "stripe keys", "secret key", "billing"],
      ],
      [
        "stripe-yearly",
        "Yearly prices",
        "Payments",
        ["annual", "stripe prices"],
      ],
      [
        "stripe-webhook",
        "Stripe webhook",
        "Payments",
        ["webhook", "signing secret", "stripe events"],
      ],
      ["store-checkout", "Store checkout", "Payments", ["stripe", "checkout"]],
      [
        "email",
        "Account emails",
        "Email",
        ["smtp", "email provider", "mail server", "transactional email"],
      ],
      [
        "audience-email",
        "Sign-ups, downloads and enquiries",
        "Email",
        ["smtp", "email provider", "lead emails"],
      ],
      [
        "magic-link",
        "Sign-in by emailed link",
        "Email",
        ["magic link", "passwordless", "password"],
      ],
      [
        "social",
        "Google and GitHub sign-in",
        "Sign-in",
        ["oauth", "social login", "login with google"],
      ],
      ["demo", "Public demo login", "Sign-in", ["demo account"]],
      ["site", "Marketing site", "Site", ["website", "public site"]],
      ["media", "Media storage", "Site", ["s3", "r2", "uploads", "bucket"]],
      [
        "search-console",
        "Google Search Console",
        "Site",
        ["gsc", "seo", "verification"],
      ],
      ["country", "Country targeting", "Site", ["geo", "country header"]],
      [
        "analytics",
        "Product analytics",
        "Site",
        ["posthog", "analytics", "tracking"],
      ],
      ["mcp", "MCP address", "Agents", ["mcp", "model context protocol"]],
      ["agent", "Connect an agent", "Agents", ["claude", "ai agent", "mcp"]],
    ] as const
  ).map(([id, label, group, words]) => ({
    key: `setup.${id}`,
    label,
    page: "/admin/setup",
    trail: [group],
    words: [...words, "setup"],
  })),
];

/** Each field of a settings schema, as the setting it's changed under. */
type Fields = Readonly<Record<string, string | readonly string[]>>;

/**
 * Each settings schema's key (as Docs → Coverage names them) and where its
 * settings are found in the admin, or why they aren't there. `fields` names
 * the setting each field of the schema (its input, when it has one) is
 * changed under; `reported` the fields the server only reports, and what
 * they are. A new field needs one or the other: the tests hold it.
 */
export const settingsHomes: Record<
  string,
  | { fields: Fields; reported?: Readonly<Record<string, string>> }
  | { elsewhere: string }
> = {
  alert: {
    fields: { webhook: "alert.webhook", events: "alert.events" },
    reported: {
      deliveries: "The latest deliveries, listed under the settings",
      failed: "How many deliveries gave up, of all time",
    },
  },
  comment: {
    fields: {
      enabled: "comment.enabled",
      posts: "comment.enabled",
      holdFirst: "comment.moderation",
      blockedWords: "comment.blockedWords",
      linkHoldDays: "comment.linkHoldDays",
      rateCount: "comment.rate",
      rateMinutes: "comment.rate",
    },
  },
  community: {
    fields: {
      path: "community.path",
      escalateHours: "community.moderation",
      holdFirstPosts: "community.moderation",
      join: "join",
    },
  },
  "event-platform": {
    fields: { testEventCode: ["pinterest", "tiktok", "ga4", "sgtm"] },
  },
  join: { fields: { on: "join", questions: "join" } },
  "mcp-analytics": {
    fields: {
      captureArguments: "mcpAnalytics",
      sendToPostHog: "mcpAnalytics",
      contextParameter: "mcpAnalytics",
    },
    reported: {
      posthogConfigured: "Whether the server has PostHog's key",
      updatedAt: "When they were last saved",
    },
  },
  "members-home": {
    fields: { path: "membersHome.path", landing: "membersHome.landing" },
  },
  meta: { fields: { testEventCode: "meta", limitedDataUse: "meta" } },
  meter: { fields: { reads: "meter.reads" } },
  newsletter: {
    fields: {
      fromName: "newsletter.fromName",
      fromLocal: "newsletter.fromLocal",
      domain: "newsletter.domain",
      replyTo: "newsletter.replyTo",
      postalAddress: "newsletter.postalAddress",
      testEmails: "newsletter.testEmails",
      warmup: "newsletter.warmup",
      dkimTokens: "newsletter.dkimTokens",
    },
  },
  referral: { fields: { on: "referral" } },
  review: {
    fields: {
      askAfterDays: "review.askAfterDays",
      memberDays: "review.memberDays",
      askByEmail: "review.asking",
    },
  },
  ship: { fields: { requireApproval: "ship.requireApproval" } },
  support: {
    fields: {
      siteChat: "support.siteChat",
      appChat: "support.appChat",
      greeting: "support.greeting",
      replyTime: "support.replyTime",
      hours: "support.hours",
      pages: "support.pages",
      teamFaces: "support.teamFaces",
      suggestions: "support.suggestions",
    },
  },
  "support-agent": {
    fields: { mode: "supportAgent.mode", name: "supportAgent.name" },
  },
  site: {
    fields: {
      name: "site.name",
      summary: "site.summary",
      shareImage: "site.shareImage",
      favicon: "site.favicon",
      appIcon: "site.appIcon",
      robots: "site.robots",
      googleVerification: "site.googleVerification",
      timeZone: "site.timeZone",
    },
  },
  store: {
    fields: {
      currency: "store.currency",
      pricesIncludeTax: "store.pricesIncludeTax",
      shippingZones: "store.shippingZones",
      taxMode: "store.taxMode",
      promotionCodes: "store.promotionCodes",
      collectPhone: "store.collectPhone",
      checkoutPreview: "store.checkoutPreview",
      invoiceName: "store.invoiceName",
      invoiceAddress: "store.invoiceAddress",
      taxNumber: "store.taxNumber",
      invoiceNote: "store.invoiceNote",
      collectTaxIds: "store.collectTaxIds",
    },
  },
  form: { elsewhere: "Each form's own, in its editor's Settings tab" },
  group: { elsewhere: "Each affiliate group's own, under Affiliates → Groups" },
  overlay: { elsewhere: "Each overlay's own, in the page editor" },
  ticket: {
    elsewhere: "Each event's own, under Ticket options on its Tickets tab",
  },
  payout: { elsewhere: "An affiliate's own, on their Refer and earn page" },
  notification: {
    elsewhere: "An affiliate's own, on their Refer and earn page",
  },
  direct: { elsewhere: "A member's own, in the community's messages" },
  "comment-email": { elsewhere: "A member's own email preferences" },
  "community-email": { elsewhere: "A member's own email preferences" },
  "review-email": { elsewhere: "A member's own email preferences" },
  sso: { elsewhere: "An organisation's own, in its settings in the app" },
};

type ActionInfo = Info & { id: string; href: string; section: string };

/** Things to start. Each makes something, so read-only accounts don't see them. */
export const actions: readonly ActionInfo[] = [
  {
    id: "new-page",
    label: "New page",
    href: "/admin/pages?find=new.page",
    section: "/admin/pages",
    words: ["create page", "add page", "landing page"],
  },
  {
    id: "new-product",
    label: "New product",
    href: "/admin/store?find=new.product",
    section: "/admin/store",
    words: ["create product", "add product", "sell"],
  },
  {
    id: "new-experiment",
    label: "New experiment",
    href: "/admin/experiments/new",
    section: "/admin/experiments",
    words: ["create experiment", "a/b test", "split test", "ab test"],
  },
  {
    id: "new-post",
    label: "New newsletter post",
    href: "/admin/newsletter?find=new.post",
    section: "/admin/newsletter",
    words: [
      "new post",
      "write post",
      "create post",
      "draft",
      "newsletter issue",
    ],
  },
  {
    id: "new-link",
    label: "New link",
    href: "/admin/links?find=new.link",
    section: "/admin/links",
    words: ["short link", "qr code", "shorten url", "make a qr code"],
  },
  {
    id: "new-form",
    label: "New form",
    href: "/admin/forms/new",
    section: "/admin/forms",
    words: ["create form", "survey", "quiz"],
  },
  {
    id: "new-overlay",
    label: "New overlay",
    href: "/admin/overlays/new",
    section: "/admin/overlays",
    words: ["create popup", "new popup", "modal"],
  },
];

/**
 * The email styles (PRD 146, part C): there's no sample email, so they open
 * in an email's editor, on its Styles tab: the password reset's.
 */
export const emailStyles = {
  label: "Email styles",
  href: "/admin/email/templates/resetPassword?tab=styles",
  words: [
    "email branding",
    "email logo",
    "email colours",
    "email colors",
    "email fonts",
    "email footer",
    "postal address",
    "social links",
    "dark mode email",
    "email design",
    "email styles",
  ],
};

/** Each account email's words, under Settings → Emails. */
export const emails = Object.entries(emailKindLabels).map(
  ([kind, { label, description }]) => ({
    kind,
    label: `${label} email`,
    words: [description],
  }),
);
