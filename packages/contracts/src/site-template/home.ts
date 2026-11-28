// The home page of the site template: every section from the hero down to
// the "Let's Talk" call to action. Facts come from the repository (plans in
// billing.ts, affiliate terms in affiliates.ts, the server modules, the site
// blocks and the README), not from invented proof.
import { affiliateTerms } from "../affiliates.js";
import { plans } from "../billing.js";
import type { SiteBlockName } from "../site.js";
import { siteBlockNames } from "../site.js";
import type { BlockSpec, TemplatePage } from "./build.js";
import { sitemap } from "./sitemap.js";

const img = (name: string, alt: string) => ({ src: `/site/${name}.webp`, alt });

const commission = `${affiliateTerms.commissionPercent}%`;
const months = affiliateTerms.commissionMonths ?? 12;
const refundDays = affiliateTerms.refundWindowDays;
const cookieDays = affiliateTerms.cookieDays;
const price = (id: keyof typeof plans) =>
  plans[id].price.replace(" a month", "");
// Counted in this repository.
const serverModules = 10; // apps/server/src/modules
const webhookEvents = 8; // the Stripe events the webhook handles (README)
const homeSectionCount = 18; // the blocks on this page

const sections: BlockSpec[] = [
  {
    block: "HomeHero",
    props: {
      title: "The SaaS Starter With The Hard Parts Done.",
      scrollLabel: "SCROLL DOWN",
      text: "Accounts, organisations, Stripe billing, affiliates, an admin panel and a page editor, wired together in React and Hono and ready to deploy.",
      primary: { label: "Start free", href: sitemap.signUp },
      secondary: { label: "See features", href: sitemap.features },
      image: img(
        "hero",
        "A woman working on a laptop in an armchair by a tall window",
      ),
      cards: [
        {
          title: "Billing included",
          text: "Stripe Checkout, the customer portal and webhooks for Free, Pro and Team plans.",
          image: img("tabs", "Two colleagues looking at a laptop together"),
        },
        {
          title: "Teams from day one",
          text: "Organisations with roles, email invitations and a protected final owner.",
          image: img("lounge", "A quiet room with a desk and a window seat"),
        },
        {
          title: "Edit this page",
          text: "Every section here is a block you can change in the page editor.",
          image: img(
            "case-b",
            "A hand sketching page wireframes beside a laptop",
          ),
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
      lead: "React SaaS Starter is a full-stack codebase: a React app on TanStack Router and Query, a Hono API, Better Auth sessions and a Postgres schema managed with Drizzle, each module wired end to end.",
      text: "Clone it, set a handful of environment variables and you have sign-up, teams, subscriptions and an affiliate program running locally, with tests that cover the flows.",
      primary: { label: "Get started now", href: sitemap.signUp },
      secondary: { label: "Our story", href: sitemap.about },
    },
  },
  {
    block: "FeatureTabs",
    props: {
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
          value: String(plans.pro.trialDays),
          text: "Days of free trial on the Pro and Team plans.",
        },
        {
          value: String(Object.keys(plans).length),
          text: "Plans, from Free to Team, defined in one file.",
        },
      ],
      chartTitle: "Site blocks and home sections, all editable in place.",
      chartIcon: "layers",
      bars: [
        { value: String(siteBlockNames.length), level: 100 },
        { value: String(homeSectionCount), level: 51 },
      ],
    },
  },
  {
    block: "ServicesGrid",
    props: {
      tone: "light",
      kicker: "Everything a launch needs",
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
      ctaText:
        "From a weekend prototype to a paid product, the starter covers accounts, billing and admin so you can spend your time on what makes your app different.",
      cta: { label: "Start for free", href: sitemap.signUp },
      noteValue: "MIT",
      noteText: "Open source, free to change",
    },
  },
  {
    block: "StatsBars",
    props: {
      tone: "dark",
      kicker: "Counted in this repository",
      title:
        "Real numbers from the codebase, not from a pitch deck: this is what ships when you clone it today.",
      items: [
        {
          label: "Server modules",
          value: String(serverModules),
          text: "Auth, organisations, billing, affiliates, admin, pages and more.",
          level: 72,
        },
        {
          label: "Site blocks",
          value: String(siteBlockNames.length),
          text: "Sections you can insert, edit and reorder in the page editor.",
          level: 56,
        },
        {
          label: "Stripe events",
          value: String(webhookEvents),
          text: "Webhook events handled, from checkout to lost chargebacks.",
          level: 72,
        },
        {
          label: "Plans",
          value: String(Object.keys(plans).length),
          text: "Free, Pro and Team, defined once in the contracts package.",
          level: 48,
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
      text: "The starter keeps server routes in modules, shared types in a contracts package and the schema in a database package, so every feature has an obvious home as your product grows.",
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
    block: "ValueMosaic",
    props: {
      kicker: "A built-in affiliate program",
      title: "Grow through referrals that pay out from real invoices.",
      stats: [
        {
          value: commission,
          text: `Commission on each paid invoice for ${months} months.`,
        },
        {
          value: String(cookieDays),
          text: "Days a visit through an affiliate link counts.",
        },
      ],
      image: img("facade", "A glass tower seen from the street below"),
      icon: "handshake",
      statement: `Commissions come only from paid invoices, wait out a ${refundDays}-day refund window and land on a monthly statement.`,
      cta: { label: "How affiliates work", href: sitemap.feature.affiliates },
      image2: img(
        "window-seat",
        "A woman with a laptop in a chair by the window",
      ),
    },
  },
  {
    block: "TeamList",
    props: {
      kicker: "What's inside the starter",
      title:
        "Meet the modules behind every feature, each one documented, tested and yours.",
      image: img("desk", "A laptop, a notebook and a plant on a desk"),
      rows: [
        {
          name: "Authentication",
          text: "Accounts and sessions",
          link: {
            label: "Authentication",
            href: sitemap.feature.authentication,
          },
        },
        {
          name: "Organisations",
          text: "Teams, roles and invitations",
          link: { label: "Organisations", href: sitemap.feature.organisations },
        },
        {
          name: "Billing",
          text: "Stripe plans and entitlements",
          link: { label: "Billing", href: sitemap.feature.billing },
        },
        {
          name: "Affiliates",
          text: "Referrals, commissions and payouts",
          link: { label: "Affiliates", href: sitemap.feature.affiliates },
        },
        {
          name: "Admin panel",
          text: "Users, organisations and roles",
          link: { label: "Admin panel", href: sitemap.feature.adminPanel },
        },
        {
          name: "Page editor",
          text: "Pages built and published in place",
          link: { label: "Page editor", href: sitemap.feature.pageEditor },
        },
        {
          name: "Email & analytics",
          text: "Loops email and PostHog events",
          link: { label: "All features", href: sitemap.features },
        },
      ],
      text: "Each module keeps its routes on the server, its types in the contracts package and its tables in the database package.",
      primary: { label: "All features", href: sitemap.features },
      secondary: { label: "Read the guides", href: sitemap.guides },
    },
  },
  {
    block: "CaseCards",
    props: {
      tone: "dark",
      kicker: "Step-by-step guides",
      title:
        "Make the starter your own with guides that walk through real changes.",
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
          title: "Deploy the starter to Railway in one click",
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
      primary: { label: "Get started", href: sitemap.signUp },
      secondary: { label: "All guides", href: sitemap.guides },
    },
  },
  {
    block: "ProcessSteps",
    props: {
      kicker: "From clone to launch",
      title: "Four steps from a fresh clone to a live product taking payments.",
      steps: [
        {
          title: "Clone and configure",
          text: "Create a private repository from the template, copy the example environment files and start Postgres with Docker Compose.",
          checks: [
            { text: "Generate the auth secret" },
            { text: "Run the database migrations" },
          ],
          image: img("step-1", "A person looking out over a city at dusk"),
        },
        {
          title: "Make it yours",
          text: "Replace the name and branding, apply your design to the UI package and add the features only your product has.",
          checks: [
            { text: "Update tokens and primitives" },
            { text: "Add your own server modules" },
          ],
          image: img("step-2", "Two colleagues pointing at a laptop screen"),
        },
        {
          title: "Turn on billing",
          text: "Create Stripe prices for the paid plans, point the webhook at the API and subscribe with a test card to see a plan turn active.",
          checks: [
            { text: "Set the Stripe keys" },
            { text: "Forward the webhook locally" },
          ],
          image: img("step-3", "A woman arranging notes beside a whiteboard"),
        },
        {
          title: "Deploy and verify",
          text: "Deploy to Railway or your own host, check the health endpoint and repeat the account and billing flows with real test users.",
          checks: [
            { text: "Run the automated checks" },
            { text: "Verify the live flows" },
          ],
          image: img(
            "step-4",
            "A person working at a standing desk with two monitors",
          ),
        },
      ],
      joined: true,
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
      tone: "light",
      anchor: "faqs",
      joined: true,
      title: "Help & FAQs",
      note: "Questions? We've got answers for you",
      intro:
        "Answers to the most common questions about what the starter includes, how it works and what it costs.",
      askLabel: "Still have questions?",
      cta: { label: "Ask a question", href: sitemap.contact },
      items: [
        {
          question: "What do I get when I clone the starter?",
          answer:
            "A React app and a Hono API with accounts, organisations, Stripe billing, an affiliate program, an admin panel and a page editor, plus the schema, migrations and tests.",
        },
        {
          question: "Which plans does billing come with?",
          answer: `Free at ${price("free")}, Pro at ${price("pro")} a month and Team at ${price("team")} a month, as an example. You change their names, prices and limits in one file.`,
        },
        {
          question: "Do I need Stripe to try it?",
          answer:
            "No. Billing stays off, and the billing page says so, until you set the Stripe keys. Accounts, teams and everything else work without them.",
        },
        {
          question: "How does the affiliate program pay out?",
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
    block: "Testimonials",
    props: {
      tone: "light",
      title: "Common questions",
      text: "Straight answers to what people ask before they start building on the starter.",
      items: [
        {
          quote:
            "Yes. The starter is open source under the MIT licence, so you can use it for your own product or client work and change any part of it.",
          question: "Is it free to use?",
          source: "From the licence",
          icon: "code",
        },
        {
          quote:
            "Copy the example environment files, start Postgres with Docker Compose and run the migrations. Sign-up and teams then work on your machine.",
          question: "How long does setup take?",
          source: "From the setup checklist",
          icon: "rocket",
        },
        {
          quote:
            "No. Stripe's webhook is the only writer of subscription state, and the server reads a plan's limits itself instead of trusting the browser.",
          question: "Can a user fake their plan?",
          source: "From the billing module",
          icon: "lock",
        },
      ],
    },
  },
  {
    block: "LogoWall",
    props: {
      title: "Built with a modern stack",
      note: "Open-source tools the starter runs on",
      items: [
        {
          label: "UI",
          name: "React",
          text: "The app's interface, styled with Tailwind CSS.",
        },
        {
          label: "Routing",
          name: "TanStack",
          text: "Router for URLs and Query for remote data.",
        },
        {
          label: "API",
          name: "Hono",
          text: "Server routes in modules, with an OpenAPI spec.",
        },
        {
          label: "Auth",
          name: "Better Auth",
          text: "Accounts, sessions and organisations.",
        },
        {
          label: "ORM",
          name: "Drizzle",
          text: "The schema and reviewed migrations.",
        },
        {
          label: "Database",
          name: "PostgreSQL",
          text: "One database for every module.",
        },
        {
          label: "Billing",
          name: "Stripe",
          text: "Checkout, the customer portal and webhooks.",
        },
        {
          label: "Editor",
          name: "Craft.js",
          text: "The page editor behind this site.",
        },
      ],
      ctaText:
        "Every piece is open source and documented, so nothing in the stack is a black box.",
      cta: { label: "Read the guides", href: sitemap.guides },
      joined: true,
    },
  },
  {
    block: "ConsultForm",
    props: {
      image: img(
        "consult",
        "A team talking around a long table in a bright office",
      ),
      kicker: "Talk to the people who built it",
      title: "Start building your product this week",
      text: "Tell us what you are making and where you are stuck. We will point you at the right module, guide or setting.",
      primary: { label: "Pricing & plans", href: sitemap.pricing },
      secondary: { label: "Contact us", href: sitemap.contact },
      contacts: [
        {
          icon: "mail",
          label: "hello@example.com",
          href: "mailto:hello@example.com",
        },
        { icon: "device", label: "Read the guides", href: sitemap.guides },
        { icon: "document", label: "Help & FAQs", href: sitemap.faqs },
      ],
      formTitle: "Ask about the starter",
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
        { text: "Setting up the starter" },
        { text: "Billing and plans" },
        { text: "The affiliate program" },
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
    block: "PostCards",
    props: {
      title: "Notes from building the starter",
      cta: { label: "Check all posts", href: sitemap.blog },
      posts: [
        {
          image: img(
            "post-a",
            "Two people talking over a laptop at a round table",
          ),
          date: "Nov 1, 2026",
          tags: "Affiliates, Billing",
          title: "The affiliate program is built in",
          text: "How referral links, commissions from paid invoices and monthly statements work out of the box.",
          href: sitemap.post.affiliates,
        },
        {
          image: img("post-b", "Three colleagues gathered around a laptop"),
          date: "Nov 27, 2026",
          tags: "Admin, Product",
          title: "One admin panel for users, organisations and billing",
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
    block: "LetsTalk",
    props: {
      image: img("talk", "A woman pinning shapes to a glass wall"),
      title: "Let's Talk",
      cta: { label: "Get in touch", href: sitemap.contact },
    },
  },
];

export const homePage: TemplatePage = {
  slug: "home",
  title: "React SaaS Starter",
  description:
    "A React and Hono starter with auth, teams, billing, affiliates, an admin panel and a page editor.",
  nav: "transparent",
  sections,
};

/**
 * A copy of a home section's props, for inner pages that reuse a home block
 * and override some keys: `{ ...homeProps("FaqList"), anchor: "faqs" }`.
 * "joined" (which only makes sense between the home page's neighbours) is
 * left out, so a reused block keeps its full padding.
 */
export function homeProps(block: SiteBlockName): Record<string, unknown> {
  const spec = sections.find((section) => section.block === block);
  const props: Record<string, unknown> = structuredClone(spec?.props ?? {});
  Reflect.deleteProperty(props, "joined");
  return props;
}
