// The home page of the site template: since 2026-12-05 the Operator Stack
// look's sections (stack-home.ts). Before that it was the hero, a band for
// each group of features (PRDs 91 and 104) and the reference's marketplace
// home from the steps down to the questions row, kept below as
// formerSections for the inner pages that reuse them.
// Facts come from the repository (plans in billing.ts, affiliate terms in
// affiliates.ts, the feature catalogue, the server modules, the site blocks
// and the README), not from invented proof. The library below holds the
// props of the home blocks that now live on inner pages, which reuse them
// through homeProps().
import { affiliateTerms } from "../affiliates.js";
import { featureByKey, liveFeatures } from "../feature-catalogue.js";
import {
  type FeatureGroup,
  featureHref,
  montageClip,
} from "../feature-index.js";
import type { SiteBlockName } from "../site.js";
import { siteBlockNames } from "../site.js";
import type { BlockSpec, TemplatePage } from "./build.js";
import { featureBands } from "./features.js";
import { homeShowcases } from "./showcases.js";
import { sitemap } from "./sitemap.js";
import { stackHomeSections } from "./stack-home.js";

const img = (name: string, alt: string) => ({ src: `/site/${name}.webp`, alt });

const commission = `${affiliateTerms.commissionPercent}%`;
const months = affiliateTerms.commissionMonths ?? 12;
const refundDays = affiliateTerms.refundWindowDays;
// Plan facts are tokens filled in from billing.ts when the page renders
// (plan-facts.ts), so the stored page follows a change to a plan.
// Counted in this repository.
const serverModules = 29; // apps/server/src/modules
const webhookEvents = 8; // the Stripe events the webhook handles (README)

const doc = (slug: string) => `${sitemap.docs}/${slug}`;

/**
 * The hero's badges as migration 0054_hero-badges.sql wrote them into
 * stored home pages, word for word (its test reads them here). The template's own come
 * from the feature catalogue (homeHeroBadges).
 */
export const migratedHeroBadges = [
  {
    label: "Sign-in and passkeys",
    href: sitemap.feature.authentication,
    icon: "shield",
  },
  {
    label: "Organisations and roles",
    href: sitemap.feature.organisations,
    icon: "users",
  },
  { label: "Stripe billing", href: sitemap.feature.billing, icon: "card" },
  {
    label: "Affiliate program",
    href: sitemap.feature.affiliates,
    icon: "handshake",
  },
  { label: "Admin panel", href: sitemap.feature.adminPanel, icon: "dashboard" },
  { label: "Page editor", href: sitemap.feature.pageEditor, icon: "pen" },
  { label: "Forms", href: doc("forms"), icon: "database" },
  { label: "Form webhooks", href: doc("connect-forms"), icon: "zap" },
  { label: "Email", href: doc("email"), icon: "mail" },
  {
    label: "A/B and bandit tests",
    href: doc("ab-and-bandit-tests"),
    icon: "flask",
  },
  {
    label: "Analytics",
    href: doc("analytics-and-the-audience"),
    icon: "chart",
  },
  {
    label: "SEO and AI search",
    href: doc("search-engines-and-assistants"),
    icon: "globe",
  },
  { label: "Site search", href: doc("site-search"), icon: "book" },
  {
    label: "Answers and free tools",
    href: doc("answers-comparisons-and-free-tools"),
    icon: "help",
  },
  {
    label: "Embeds and slideshows",
    href: doc("embeds-tabs-and-slideshows"),
    icon: "layers",
  },
  {
    label: "Hover and scroll effects",
    href: doc("hover-press-and-scroll-effects"),
    icon: "sparkles",
  },
  {
    label: "Redirects and custom code",
    href: doc("redirects-and-custom-code"),
    icon: "code",
  },
  { label: "Cookie banner", href: doc("cookie-banner"), icon: "lock" },
  { label: "Agents and the API", href: doc("agents-and-the-api"), icon: "bot" },
  {
    label: "Deploy to Railway",
    href: doc("deploy-to-railway"),
    icon: "rocket",
  },
];

/**
 * The hero's badges (PRD 91): twenty of the catalogue's features across
 * the groups, each linking to its page.
 * Twenty keep the badges to four rows on a laptop and three on a phone.
 */
const heroFeatures = [
  "page-editor",
  "forms",
  "overlays",
  "languages",
  "site-search",
  "ab-tests",
  "analytics",
  "seo",
  "answers",
  "affiliates",
  "store",
  "courses",
  "sign-in",
  "organisation-settings",
  "sso",
  "billing",
  "admin-panel",
  "agents",
  "webhooks",
  "deploy",
];
export const homeHeroBadges = heroFeatures.map((key) => {
  const feature = featureByKey(key);
  if (!feature) throw new Error(`No feature "${key}" for the hero`);
  return {
    label: feature.name,
    href: featureHref(feature),
    icon: feature.icon,
  };
});

// The home page's sections before the Operator Stack look (2026-12-05).
// Inner pages reuse their props through homeProps(), and the Insert tab
// starts from them, so they stay in the library.
const formerSections: BlockSpec[] = [
  {
    block: "HomeHero",
    props: {
      // The home message (docs/DECISIONS.md, 2026-12-03). Competitor names
      // stay off the home page; they're on /compare.
      title: "The platform",
      accent: "you own",
      titleEnd: "down to the code",
      text: "Your site, newsletter, store, courses and community, in one best-practice codebase. Extend it with Claude Code, take new features into it when you want them, and run it all from the editor.",
      badges: homeHeroBadges,
      stats: [
        { value: String(liveFeatures.length), label: "Features" },
        { value: String(siteBlockNames.length), label: "Site blocks" },
        { value: String(serverModules), label: "Server modules" },
        { value: "{plans.count}", label: "Billing plans" },
      ],
      demo: montageClip.key,
      orbit: [
        { icon: "shield", tone: "pink" },
        { icon: "users", tone: "lemon" },
        { icon: "card", tone: "leaf" },
        { icon: "handshake", tone: "cyan" },
        { icon: "dashboard", tone: "peach" },
        { icon: "pen", tone: "sky" },
        { icon: "mail", tone: "mint" },
        { icon: "chart", tone: "lilac" },
      ],
    },
  },
  // Each group's band, then what it shows running here (PRD 106).
  ...featureBands().flatMap((band) => [
    band,
    ...(homeShowcases[band.props?.anchor as FeatureGroup] ?? []),
  ]),
  {
    block: "ProcessSteps",
    props: {
      title: "From a fresh clone\nto a live product",
      text: "How a fresh copy of WithSeismic Starter becomes a product taking payments.",
      stepLabel: "Step",
      steps: [
        {
          title: "Clone and configure",
          text: "Copy the env files, start Postgres, run the migrations.",
          icon: "terminal",
          tone: "pink",
        },
        {
          title: "Make it yours",
          text: "Change the name, tokens and pages, then add your own.",
          icon: "pen",
          tone: "leaf",
        },
        {
          title: "Turn on billing",
          text: "Create Stripe prices and point the webhook at the API.",
          icon: "card",
          tone: "cyan",
        },
        {
          title: "Deploy and verify",
          text: "Ship to Railway or your host and test the key flows.",
          icon: "rocket",
          tone: "apricot",
        },
      ],
    },
  },
  {
    block: "ValueMosaic",
    props: {
      title: "Why build\non the WithSeismic Starter",
      cards: [
        {
          icon: "shield",
          title: "Auth you don't write",
          text: "Sign-up, sessions and teams come built in, so you never write cookie code.",
          tone: "sky",
        },
        {
          icon: "card",
          title: "Billing that can't drift",
          text: "Plans live in one file, and only Stripe's webhook writes a subscription.",
          tone: "mint",
        },
        {
          icon: "lock",
          title: "Checked on the server",
          text: "Protected routes authorise on the server, never in the browser.",
          tone: "rose",
        },
        {
          icon: "book",
          title: "Documented as it works",
          text: "Each part of the product has a handbook page that changes with it.",
          tone: "lemon",
        },
      ],
    },
  },
  {
    block: "LogoWall",
    props: {
      note: "Built with",
      title: "An open-source stack",
      items: [
        { name: "React" },
        { name: "TanStack" },
        { name: "Hono" },
        { name: "PostgreSQL" },
        { name: "Stripe" },
        { name: "Tailwind CSS" },
        { name: "Vite" },
        { name: "Playwright" },
      ],
      cta: { label: "Let's talk", href: sitemap.contact },
      joined: true,
    },
  },
  {
    block: "PostCards",
    props: {
      title: "Notes from building\nWithSeismic Starter",
      explore: { label: "Explore", href: sitemap.blog },
      posts: [
        {
          image: img(
            "post-a",
            "Two people talking over a laptop at a round table",
          ),
          date: "Nov 1, 2026",
          tags: "Affiliates, Billing",
          title: "The affiliate programme is built in",
          text: "How referral links, commissions from paid invoices and monthly statements work out of the box.",
          href: sitemap.post.affiliates,
        },
        {
          image: img("post-b", "Three colleagues gathered around a laptop"),
          date: "Nov 27, 2026",
          tags: "Admin, Product",
          title: "One admin panel for the whole app",
          text: "Search, paging and a details panel for everything an app admin needs to look after.",
          href: sitemap.post.adminPanel,
        },
        {
          image: img(
            "post-c",
            "Two colleagues in conversation at a high table",
          ),
          date: "Nov 27, 2026",
          tags: "Page editor, Content",
          title: "Publish pages without a deploy",
          text: "Build marketing pages from blocks, edit text in place and publish when you are ready.",
          href: sitemap.post.pages,
        },
      ],
    },
  },
  {
    block: "Testimonials",
    props: {
      title: "Asked before\nyou build",
      items: [
        {
          quote: `${liveFeatures.length} features: a page editor, forms and overlays, A/B tests, a shop, courses and an affiliate programme, and accounts, teams, Stripe billing and an admin panel underneath.`,
          question: "What do I get when I clone it?",
          source: "From the features",
          href: sitemap.features,
          icon: "code",
          tone: "sky",
        },
        {
          quote:
            "No. Billing stays off, and the billing page says so, until you set the Stripe keys. Accounts and teams work without them.",
          question: "Do I need Stripe to try it?",
          source: "From the FAQs",
          href: sitemap.faqs,
          icon: "card",
          tone: "rose",
        },
        {
          quote:
            "No. Stripe's webhook is the only writer of a subscription, and the server reads a plan's limits itself.",
          question: "Can a user fake their plan?",
          source: "From the billing feature",
          href: sitemap.feature.billing,
          icon: "lock",
          tone: "mint",
        },
        {
          quote: `Approved affiliates earn ${commission} of paid invoices for ${months} months, after a ${refundDays}-day refund window.`,
          question: "How do affiliates get paid?",
          source: "From the affiliates feature",
          href: sitemap.feature.affiliates,
          icon: "handshake",
          tone: "lemon",
        },
        {
          quote:
            "Railway has a one-click template. Anywhere else, Docker Compose runs Postgres, the API and a Caddy proxy on one origin.",
          question: "Where can I deploy it?",
          source: "From the deploy guide",
          href: sitemap.guide.deploy,
          icon: "rocket",
          tone: "apricot",
        },
      ],
    },
  },
];

const sections: BlockSpec[] = stackHomeSections;

// The home blocks that left the home page for inner pages, with the props
// those pages start from (and the editor's Insert defaults).
const library: BlockSpec[] = [
  ...formerSections,
  // The six-module grid the home page showed before the feature bands
  // (PRD 91); the about page still uses it.
  {
    block: "TeamList",
    props: {
      title: "Meet the modules\ninside WithSeismic Starter",
      explore: { label: "Explore", href: sitemap.features },
      rows: [
        {
          name: "Admin panel",
          text: "Users and teams",
          value: "admin",
          caption: "Folder",
          image: img("home-admin", "The admin panel's list of users"),
          link: { label: "Admin panel", href: sitemap.feature.adminPanel },
        },
        {
          name: "Affiliates",
          text: "Referral payouts",
          value: "affiliates",
          caption: "Folder",
          image: img(
            "home-affiliates",
            "The affiliates screen in the admin panel",
          ),
          link: { label: "Affiliates", href: sitemap.feature.affiliates },
        },
        {
          name: "Page editor",
          text: "Pages in place",
          value: "pages",
          caption: "Folder",
          image: img("home-editor", "A site page open in the page editor"),
          link: { label: "Page editor", href: sitemap.feature.pageEditor },
        },
        {
          name: "Answers",
          text: "Questions answered",
          value: "answers",
          caption: "Folder",
          image: img("home-answers", "The answers library's search page"),
          link: { label: "Answers", href: sitemap.answers },
        },
        {
          name: "Experiments",
          text: "A/B page tests",
          value: "experiments",
          caption: "Folder",
          image: img("home-experiments", "The experiments dashboard"),
          link: { label: "Pricing tests", href: sitemap.useCase.pricingTests },
        },
        {
          name: "Audience",
          text: "Sign-ups and leads",
          value: "audience",
          caption: "Folder",
          image: img(
            "home-audience",
            "The audience screen with email sign-ups",
          ),
          link: { label: "All features", href: sitemap.features },
        },
        {
          name: "Agent tools",
          text: "MCP for agents",
          value: "agent-tools",
          caption: "Folder",
          image: img("home-agents", "The agent tools settings"),
          link: { label: "MCP clients", href: sitemap.integration.mcp },
        },
        {
          name: "Docs",
          text: "The public handbook",
          value: "docs",
          caption: "Folder",
          image: img("home-docs", "The public docs page"),
          link: { label: "Docs", href: sitemap.docs },
        },
      ],
    },
  },
  {
    block: "IntroStatement",
    props: {
      title:
        "We help teams launch a real product sooner by handing them the accounts, billing and admin work every SaaS needs.",
      kicker: "Where a new product starts",
      lead: "The WithSeismic Starter is a full-stack codebase: a React app on TanStack Router and Query, a Hono API, Better Auth sessions and a Postgres schema managed with Drizzle, each module wired end to end.",
      text: "Clone it, set a handful of environment variables and you have sign-up, teams, subscriptions and an affiliate programme running locally, with tests that cover the flows.",
      primary: { label: "Get started now", href: sitemap.signUp },
      secondary: { label: "Our story", href: sitemap.about },
    },
  },
  {
    block: "FeatureTabs",
    props: {
      title: "Wired from\nend to end",
      text: "Three parts of WithSeismic Starter, each working on the day you clone it.",
      tabs: [
        {
          icon: "shield",
          text: "Sign-up, sign-in, email verification, password reset and organisations, all handled by Better Auth.",
          image: img("tabs", "Two colleagues looking at a laptop together"),
          overlay: "checklist",
        },
        {
          icon: "card",
          text: "Stripe subscriptions for Free, Pro and Team plans, with the webhook as the only writer of plan state.",
          image: img("lounge", "A quiet room with a desk and a window seat"),
          overlay: "stats",
        },
        {
          icon: "pen",
          text: "An admin panel for users and organisations, and a page editor that publishes without a deploy.",
          image: img(
            "corridor",
            "People walking along a bright office corridor",
          ),
          overlay: "chart",
        },
      ],
      checks: [
        { text: "Organisations with owners, admins and members" },
        { text: "Invitations by email, with a manual link fallback" },
        { text: "Plans and entitlements kept in one contracts file" },
        { text: "Affiliate links, commissions and monthly statements" },
        { text: "Typed DTOs shared by the API and the app" },
      ],
      stats: [
        {
          value: "{plan.pro.trialDays}",
          text: "Days of free trial on the Pro and Team plans.",
        },
        {
          value: "{plans.count}",
          text: "Plans, from Free to Team, defined in one file.",
        },
      ],
      chartTitle: "Site blocks and home sections, all editable in place.",
      chartIcon: "layers",
      bars: [
        { value: String(siteBlockNames.length), level: 100 },
        { value: String(sections.length), level: 51 },
      ],
    },
  },
  {
    block: "ServicesGrid",
    props: {
      tone: "light",
      kicker: "Everything\na launch needs",
      title:
        "Six modules every SaaS needs, wired together and tested from end to end.",
      cards: [
        {
          icon: "shield",
          title: "Authentication",
          text: "Email and password accounts, verification, recovery and sessions from Better Auth.",
          link: { label: "Read more", href: sitemap.feature.authentication },
        },
        {
          icon: "users",
          title: "Organisations",
          text: "Teams with owner, admin and member roles, invitations and safe ownership transfer.",
          link: { label: "Read more", href: sitemap.feature.organisations },
        },
        {
          icon: "card",
          title: "Billing",
          text: "Stripe subscriptions per organisation, with plans and limits defined in one place.",
          link: { label: "Read more", href: sitemap.feature.billing },
        },
        {
          icon: "handshake",
          title: "Affiliates",
          text: "Referral links, commissions from paid invoices, statements and recorded payouts.",
          link: { label: "Read more", href: sitemap.feature.affiliates },
        },
        {
          icon: "dashboard",
          title: "Admin panel",
          text: "Users, organisations, subscriptions, affiliates and pages, managed in one place.",
          link: { label: "Read more", href: sitemap.feature.adminPanel },
        },
        {
          icon: "pen",
          title: "Page editor",
          text: "A Craft.js editor that builds and publishes marketing pages like this one.",
          link: { label: "Read more", href: sitemap.feature.pageEditor },
        },
      ],
    },
  },
  {
    block: "StatsBars",
    props: {
      tone: "dark",
      title: "Counted in\nthis repository",
      text: "Real numbers from the codebase, not from a pitch deck: this is what ships when you clone it today.",
      items: [
        {
          label: "Server modules",
          value: String(serverModules),
          text: "Auth, organisations, billing, affiliates, admin, pages and more.",
        },
        {
          label: "Site blocks",
          value: String(siteBlockNames.length),
          text: "Sections you can insert, edit and reorder in the page editor.",
        },
        {
          label: "Stripe events",
          value: String(webhookEvents),
          text: "Webhook events handled, from checkout to lost chargebacks.",
        },
        {
          label: "Plans",
          value: "{plans.count}",
          text: "Free, Pro and Team, defined once in the contracts package.",
        },
      ],
      note: "Every figure above comes straight from the source code you get.",
    },
  },
  {
    block: "AboutSplit",
    props: {
      image: img(
        "about",
        "Two colleagues talking as they walk through a bright lobby",
      ),
      title:
        "From an empty repository to a product people can pay for, without the plumbing.",
      text: "WithSeismic Starter keeps server routes in modules, shared types in a contracts package and the schema in a database package, so every feature has an obvious home as your product grows.",
      primary: { label: "See features", href: sitemap.features },
      secondary: { label: "Read guides", href: sitemap.guides },
      checks: [
        { text: "Authorisation checked on the server, never in the browser." },
        { text: "One HTTPS origin for the app and the API." },
        { text: "Database and browser tests for the key flows." },
      ],
      features: [
        {
          icon: "database",
          title: "Typed from end to end",
          text: "Shared DTOs and Drizzle schemas keep the API and the app in step.",
        },
        {
          icon: "rocket",
          title: "Ready to deploy",
          text: "A one-click Railway template, or Docker Compose with Caddy on any host.",
        },
        {
          icon: "chart",
          title: "Observable",
          text: "Structured Pino logs, health checks and PostHog analytics built in.",
        },
      ],
    },
  },
  {
    block: "CaseCards",
    props: {
      tone: "light",
      title: "Guides that walk\nthrough real changes",
      cards: [
        {
          tag: "Billing",
          image: img(
            "case-a",
            "A woman typing on a laptop at a desk by a window",
          ),
          title: "Add a plan and change what each plan includes",
          text: "Edit the plans in the contracts package, create the Stripe price and check the limits on the server.",
          link: { label: "Read guide", href: sitemap.guide.addAPlan },
        },
        {
          tag: "Page editor",
          image: img(
            "case-b",
            "A hand sketching page wireframes beside a laptop",
          ),
          title: "Add a new section block to the page editor",
          text: "Write the component, describe its fields for the Style panel and register it so editors can insert it.",
          link: { label: "Read guide", href: sitemap.guide.addABlock },
        },
        {
          tag: "Deploy",
          image: img("case-c", "A woman on a phone call by an office window"),
          title: "Deploy WithSeismic Starter to Railway in one click",
          text: "Postgres, the API and the web proxy on one private network, with migrations run before each deploy.",
          link: { label: "Read guide", href: sitemap.guide.deploy },
        },
        {
          tag: "Guides",
          image: img("step-3", "A woman arranging notes beside a whiteboard"),
          title: "Browse every guide in one place",
          text: "The guides index lists each walkthrough, written against the current code.",
          link: { label: "All guides", href: sitemap.guides },
        },
      ],
      text: "Each guide points at the exact files to change, so you can follow along in your own copy of the code.",
    },
  },
  {
    block: "BigTicker",
    props: {
      tone: "light",
      text: "SHIP THE PRODUCT, NOT THE PLUMBING. ACCOUNTS, TEAMS, BILLING AND AFFILIATES INCLUDED",
    },
  },
  {
    block: "FaqList",
    props: {
      tone: "dark",
      anchor: "faqs",
      title: "Questions,\nanswered",
      cta: { label: "Ask us", href: sitemap.contact },
      items: [
        {
          question: "What do I get when I clone WithSeismic Starter?",
          answer:
            "A React app and a Hono API with accounts, organisations, Stripe billing, an affiliate programme, an admin panel and a page editor, plus the schema, migrations and tests.",
        },
        {
          question: "Which plans does billing come with?",
          answer:
            "Free at {plan.free.price}, Pro at {plan.pro.price} and Team at {plan.team.price}, as an example. You change their names, prices and limits in one file.",
        },
        {
          question: "Do I need Stripe to try it?",
          answer:
            "No. Billing stays off, and the billing page says so, until you set the Stripe keys. Accounts, teams and everything else work without them.",
        },
        {
          question: "How does the affiliate programme pay out?",
          answer: `Approved affiliates earn ${commission} of paid invoices for ${months} months. Commissions wait out a ${refundDays}-day refund window, then you pay them and record the payout.`,
        },
        {
          question: "Can I change the marketing pages?",
          answer:
            "Yes. Every page is built in the page editor: double-click text to change it, edit lists in the Style panel and publish without a deploy.",
        },
        {
          question: "Where can I deploy it?",
          answer:
            "Railway has a one-click template. Elsewhere, the Docker Compose files run Postgres, the API and a Caddy proxy on one HTTPS origin.",
        },
      ],
    },
  },
  {
    block: "ImageCallout",
    props: {
      image: img("corridor", "People walking along a bright office corridor"),
      icons: [
        { icon: "shield" },
        { icon: "users" },
        { icon: "card" },
        { icon: "handshake" },
      ],
      title:
        "Accounts, teams, billing and referrals working together from the first commit.",
      text: "They share one database and one session, so a new user can join a team, subscribe and refer a friend on their first day.",
      cta: { label: "Create an account", href: sitemap.signUp },
    },
  },
  {
    block: "ConsultForm",
    props: {
      title: "Start building\nthis week",
      text: "Tell us what you are making and where you are stuck. We will point you at the right module, guide or setting.",
      image: img(
        "consult",
        "A team talking around a long table in a bright office",
      ),
      contacts: [
        {
          title: "Say hello",
          label: "hello@example.com",
          href: "mailto:hello@example.com",
        },
        { title: "Read the guides", label: "All guides", href: sitemap.guides },
        { title: "Questions", label: "Help & FAQs", href: sitemap.faqs },
      ],
      nameLabel: "Full name*",
      namePlaceholder: "ex. Sam Taylor",
      emailLabel: "Email address*",
      emailPlaceholder: "sam@example.com",
      companyLabel: "Company",
      companyPlaceholder: "ex. Acme Studio",
      projectLabel: "Website",
      projectPlaceholder: "example.com",
      topicLabel: "What is it about?",
      topics: [
        { text: "Setting up WithSeismic Starter" },
        { text: "Billing and plans" },
        { text: "The affiliate programme" },
        { text: "The page editor" },
        { text: "Something else" },
      ],
      messageLabel: "Message*",
      messagePlaceholder: "Tell us a little about your product...",
      consent: "I accept the terms and conditions",
      termsHref: sitemap.terms,
      submit: "Send message",
      successText: "We read every message and reply within a working day.",
    },
  },
  {
    block: "LetsTalk",
    props: {
      title: "Ready to build your product\non the WithSeismic Starter?",
      cta: { label: "Get in touch", href: sitemap.contact },
      tone: "dark",
    },
  },
];

export const homePage: TemplatePage = {
  slug: "home",
  title: "WithSeismic Starter: the platform you own, down to the code",
  description:
    "Your site, newsletter, store, courses and community in one best-practice codebase. Extend it with Claude Code, take new features when you want and run it from the editor.",
  nav: "transparent",
  sections,
};

/**
 * The home page releases wrote before the Operator Stack look (2026-12-05):
 * the hero with the feature badges and a band per group. Kept for the site
 * patch's tests of new bands and new hero words (PRD 91, PRD 115), which an
 * installed site whose home is still this one can be given.
 */
export const formerHome: TemplatePage = {
  ...homePage,
  title: "React SaaS Starter: the platform you own, down to the code",
  sections: formerSections,
};

/**
 * A copy of a home block's props, for inner pages that reuse it and override
 * some keys: `{ ...homeProps("FaqList"), anchor: "faqs" }`. The home page's
 * sections come first, then the library. "joined" (which only makes sense
 * between the home page's neighbours) is left out, so a reused block keeps
 * its full padding.
 */
export function homeProps(block: SiteBlockName): Record<string, unknown> {
  const spec =
    sections.find((section) => section.block === block) ??
    library.find((section) => section.block === block);
  const props: Record<string, unknown> = structuredClone(spec?.props ?? {});
  Reflect.deleteProperty(props, "joined");
  return props;
}
