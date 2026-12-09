// Every address in the site template, so sections link to pages that exist.

export const sitemap = {
  home: "/",
  about: "/about",
  features: "/features",
  /** Every feature's demo clip, by group (PRD 104). */
  demos: "/demos",
  feature: {
    authentication: "/features/authentication",
    organisations: "/features/organisations",
    billing: "/features/billing",
    affiliates: "/features/affiliates",
    adminPanel: "/features/admin-panel",
    pageEditor: "/features/page-editor",
    newsletter: "/features/newsletter",
    productFeeds: "/features/product-feeds",
  },
  pricing: "/pricing",
  guides: "/guides",
  guide: {
    addAPlan: "/guides/add-a-plan",
    addABlock: "/guides/add-a-page-block",
    deploy: "/guides/deploy-to-railway",
    writeArticle: "/guides/write-an-article",
    getFound: "/guides/get-found",
  },
  blog: "/blog",
  post: {
    affiliates: "/blog/affiliate-program-built-in",
    adminPanel: "/blog/one-admin-panel",
    pages: "/blog/pages-without-a-deploy",
  },
  partners: "/partners",
  changelog: "/changelog",
  /** Live checks, uptime and incidents (PRD 72). */
  status: "/status",
  /** The app's UI kit, live (PRD 108, part C2). */
  uiKit: "/ui-kit",
  tools: "/tools",
  answers: "/answers",
  glossary: "/glossary",
  docs: "/docs",
  compare: {
    /** Every comparison, by group (PRD 115). */
    hub: "/compare",
    diy: "/compare/starter-vs-building-it-yourself",
    alternatives: "/alternatives",
  },
  customers: { thisSite: "/customers/this-site" },
  // Use-case and integration pages (PRD 55)
  useCases: "/use-cases",
  useCase: {
    pricingTests: "/use-cases/pricing-page-tests",
    affiliateLaunch: "/use-cases/affiliate-launch",
    agentGrowth: "/use-cases/agent-run-growth",
    onboarding: "/use-cases/self-serve-onboarding",
  },
  integrations: "/integrations",
  integration: {
    stripe: "/integrations/stripe",
    slack: "/integrations/slack",
    mcp: "/integrations/mcp-clients",
    railway: "/integrations/railway",
  },
  /** The read-only demo: the sign-in page opens it without a click. */
  demo: "/sign-in?demo=1",
  /** The demo login, going straight into its guided tour (PRD 56). */
  tour: "/sign-in?tour=edit",
  affiliates: "/affiliates",
  contact: "/contact",
  faqs: "/contact#faqs",
  terms: "/legal/terms",
  privacy: "/legal/privacy",
  signUp: "/sign-up",
  /** "What are you building?", then the right pages (PRD 106). */
  getStarted: "/get-started",
  shop: "/shop",
  courses: "/courses",
  community: "/community",
  signIn: "/sign-in",
} as const;

/** A comparison with a named platform (PRD 115): `/compare/starter-vs-<key>`. */
export const versusPath = (key: string) =>
  `${sitemap.compare.hub}/starter-vs-${key}`;

/** A named platform's alternatives (PRD 115, part B): `/alternatives/<key>`. */
export const alternativesPath = (key: string) =>
  `${sitemap.compare.alternatives}/${key}`;

/**
 * The code itself: the public GitHub template this site is built from, for
 * the header's and the footer's Get the code (PRD 133) and Get started's end.
 */
export const starterCode =
  "https://github.com/dougwithseismic/react-saas-starter";

/** The two buttons most pages lead with: the code, then the demo. */
export const codeAndDemo = {
  primary: { label: "Get the code", href: starterCode },
  secondary: { label: "Open the demo", href: sitemap.demo },
};

/**
 * WithSeismic Starter's one-click Railway template. The link carries WithSeismic Starter's
 * Railway referral code, as the deploy docs say.
 */
export const railwayTemplate =
  "https://railway.com/deploy/saas-starter-with-react-hono-and-better-auth--saas-starter-with-react-hono-and-better-?referralCode=dougie";
