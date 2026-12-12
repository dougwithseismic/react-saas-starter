// The home page in the Operator Stack look (2026-12-05): a photo hero with
// the stack's logos, the tour film, the uses picker (what it's for, and the
// platforms each use replaces: 2026-12-06), every feature underneath and
// your design on top (2026-12-08), every feature as a row, biggest
// first (2026-12-06), the shop's cards, the free lesson's film and the
// community, the plans, the agents band, the launch steps, the values, the
// solutions, the screens, the notes and the questions. Every line is the
// template's own or comes from the repository: plans from billing.ts (as
// plan tokens), affiliate terms from affiliates.ts, the features from the
// catalogue. Nothing here is invented proof.
//
// The pictures in /site/home are Unsplash photographs, free under the
// Unsplash licence (hero: Grand Canyon by Iris Yan, 3YegXfTuamo;
// Canyonlands by Kush Dwivedi, HFwgjFuayZU; Antelope Canyon by Ashim
// D'Silva, WeYamle9fDM; Charyn Canyon by Irina Shishkina, oCraqR8vXlc.
// Paths: dunes by Zetong Li, HEf0fKgJA1Q; Monument Valley by Gantavya
// Bhatt, Kdv_L0dPn54; the road to it by Halie West, Hgerap2hcXg), and
// screens of the product.
import { affiliateTerms } from "../affiliates.js";
import { planIds, plans } from "../billing.js";
import { featureByKey } from "../feature-catalogue.js";
import {
  featureGroupInfo,
  featureHref,
  featureIndex,
  isLive,
  montageClip,
} from "../feature-index.js";
import { siteBlockNames } from "../site.js";
import { categoryPath } from "../store.js";
import type { BlockSpec } from "./build.js";
import { canyonSlides, photo } from "./features.js";
import { freeLessonPath } from "./showcases.js";
import { codeAndDemo, sitemap, starterCode, versusPath } from "./sitemap.js";
import { competitors } from "./versus/competitors.js";

const art = (name: string, alt: string) => ({ src: `/site/${name}.webp`, alt });
const live = featureIndex.filter(isLive);
const months = affiliateTerms.commissionMonths ?? 12;

/**
 * Every feature, biggest first (the user, 2026-12-06: running your own
 * Substack, Skool or Kajabi, selling, editing, a team and a SaaS first; hover,
 * press and scroll effects last). A feature the list doesn't name yet goes
 * at the end, so the rows always hold them all.
 */
export const stackFeatureRanking = [
  "newsletter",
  "community",
  "courses",
  "store",
  "page-editor",
  "organisations",
  "billing",
  "sign-in",
  "admin-panel",
  "agents",
  "ab-tests",
  "affiliates",
  "paywalls",
  "analytics",
  "forms",
  "events",
  "members-home",
  "product-feeds",
  "seo",
  "languages",
  "sso",
  "audience",
  "personalisation",
  "overlays",
  "components",
  "media",
  "answers",
  "comparisons",
  "site-search",
  "page-history",
  "preview-and-schedule",
  "comments",
  "webhooks",
  "hooks",
  "automations",
  "email",
  "deploy",
  "organisation-settings",
  "mcp-analytics",
  "glossary",
  "free-tools",
  "embeds",
  "rich-text",
  "effects",
  "redirects",
  "site-status",
  "cookie-banner",
  "headers-and-files",
];

const rankOf = (key: string) => {
  const at = stackFeatureRanking.indexOf(key);
  return at === -1 ? stackFeatureRanking.length : at;
};

/** The live features as rows, biggest first. */
const featureRows = () =>
  [...live]
    .sort((a, b) => rankOf(a.key) - rankOf(b.key))
    .map((feature) => ({
      name: feature.name,
      text: `${feature.short}.`,
      tag: featureGroupInfo[feature.group].name,
      pitch: featureByKey(feature.key)?.pitch ?? `${feature.short}.`,
      href: featureHref(feature),
      demo: feature.clip,
    }));

const shopCard = (slug: string, name: string, text: string, alt: string) => ({
  name,
  tag: "Shop",
  text,
  href: categoryPath(slug),
  image: { src: `/site/store/category-${slug}.webp`, alt },
});

const seats = (id: (typeof planIds)[number]) => {
  const count = plans[id].entitlements.seats;
  return count === 1 ? "1 seat" : `Up to {plan.${id}.seats} seats`;
};
const projects = (id: (typeof planIds)[number]) =>
  plans[id].entitlements.projects === null
    ? "unlimited projects"
    : `{plan.${id}.projects} projects`;

const tile = (
  name: string,
  alt: string,
  aspect: string,
  column: number,
  phone?: [column: number, aspect: string],
) => ({
  image: photo(name, alt),
  aspect,
  column: String(column),
  ...(phone ? { phone: String(phone[0]), phoneAspect: phone[1] } : {}),
});

/**
 * Features as badges, by key: their names, icons and pages, and what each
 * shows when its badge opens it (its pitch, points and clip).
 */
const badges = (...keys: string[]) =>
  keys.flatMap((key) => {
    const feature = featureByKey(key);
    return feature
      ? [
          {
            label: feature.name,
            href: featureHref(feature),
            icon: feature.icon,
            text: feature.pitch,
            points: feature.points.map((text) => ({ text })),
            demo: feature.clip,
          },
        ]
      : [];
  });

/**
 * Every feature underneath, your design on top (the user, 2026-12-08): the
 * look is code you change with Claude Code, not a builder's theme, and the
 * editor is how clients, owners who don't code and bigger teams run it
 * after. On the home page under the uses, and on /features under the tour.
 * The split between the look and the features is AGENTS.md's rule (theme
 * tokens and UI primitives apart from feature behaviour).
 */
export const yourDesignSection: BlockSpec = {
  block: "FeatureSplit",
  props: {
    anchor: "your-design",
    eyebrow: "Your design",
    title: "Every feature underneath.\nYour design on top.",
    text: "The WithSeismic Starter is code, not a theme in someone else's builder. Keep every feature as it is and make the site look exactly how you want it, down to the last pixel.",
    points: [
      "Skin it your way: tokens, type and components sit apart from the features, so a new look doesn't touch sign-in, billing or your data.",
      "Drive it with Claude: describe the site or show Claude Code a reference, and it builds the design in your repo, guided by the handbook and checked by the tests.",
      "Code first, not WYSIWYG first: the design lives in your repository, reviewed and versioned like the rest of the code, not locked in a builder's canvas.",
      "Then hand it over: clients, owners who don't code and the rest of the team edit pages in the browser and publish without a deploy.",
    ].map((text) => ({ text })),
    primary: { label: "Get the code", href: starterCode },
    secondary: {
      label: "The design workspace",
      href: `${sitemap.docs}/the-design-workspace`,
    },
    // A component's variants, restyled: the look changing on its own.
    demo: "components",
    clipTitle: "Reusable components",
  },
};

/** The question a visitor asks about the look, with the section's answer. */
export const yourDesignQuestion = {
  question: "Can I make it look like my own?",
  answer:
    "All of it. The look sits apart from the features in code you own, so you or Claude Code can restyle every page and keep sign-in, billing and the rest as they are. Clients and teammates then edit the pages in the browser.",
};

/** The platforms a use replaces, each linking to its comparison page. */
const instead = (...keys: string[]) =>
  keys.flatMap((key) => {
    const platform = competitors.find((each) => each.key === key);
    return platform ? [{ label: platform.name, href: versusPath(key) }] : [];
  });

export const stackHomeSections: BlockSpec[] = [
  {
    block: "PhotoHero",
    props: {
      // The home message (docs/DECISIONS.md, 2026-12-03). Competitor names
      // stay out of the hero; the uses picker names them (2026-12-06).
      title: "The platform you own,\ndown to the code.",
      text: "Your site, newsletter, store, courses and community, in one best-practice codebase. Extend it with Claude Code, take new features into it when you want them, and run it all from the editor.",
      // WithSeismic Starter is free with the code on GitHub (2026-12-07): the
      // code is the main next step, the demo the second.
      ...codeAndDemo,
      slides: canyonSlides(1),
      film: { label: "Watch the demos", href: sitemap.demos },
      filmImage: photo("page-editor-dark", "The page editor in dark mode"),
      // The tour (PRD 91): the card opens it once it's published.
      demo: montageClip.key,
      stackLabel: "Built with an open-source stack",
      stack: [
        "React",
        "TanStack",
        "Hono",
        "PostgreSQL",
        "Drizzle",
        "Stripe",
        "Paddle",
        "Lemon Squeezy",
        "Whop",
        "Tailwind CSS",
        "Vite",
      ].map((name) => ({ name })),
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
    block: "TourFilm",
    props: {
      anchor: "tour",
      eyebrow: "The tour",
      title: "One codebase runs all of it.",
      text: "The site, tests, a store, courses, a newsletter, a community, affiliates and agents, in quick cuts from the product.",
      more: { label: "All the demos", href: sitemap.demos },
      demo: montageClip.key,
      // Counted from the code.
      stats: [
        { value: String(live.length), label: "Features" },
        { value: String(siteBlockNames.length), label: "Site blocks" },
        { value: "{plans.count}", label: "Billing plans" },
      ],
    },
  },
  {
    block: "UsePicker",
    props: {
      anchor: "for",
      eyebrow: "Who it's for",
      // The old name, kept once as a description (PRD 144).
      lead: "WithSeismic Starter is the operator stack for…",
      allLabel: "Everything",
      hint: "Tick what you're building to see what's in it. Press a feature for more, and try each one on this site.",
      insteadLabel: "Instead of",
      moreLabel: "See more",
      uses: [
        {
          word: "Newsletters",
          icon: "newsletter",
          title: "A newsletter on your own site",
          text: "Write a post once: it's published on your site and emailed from your own domain. Free and paid posts, sign-up forms anywhere, and paid subscribers' payments stay in your Stripe.",
          instead: instead("substack", "ghost"),
          features: badges(
            "newsletter",
            "audience",
            "paywalls",
            "email",
            "analytics",
            "seo",
          ),
          primary: { label: "Read the newsletter", href: "/newsletter" },
          secondary: { label: "How it works", href: "/features/newsletter" },
          demo: "newsletter",
        },
        {
          word: "Communities",
          icon: "community",
          title: "A community on your own domain",
          text: "Spaces, threads, mentions and reactions, events with RSVPs and replays, and a digest by email. Members sign in once for the community, their courses and their orders.",
          instead: instead("skool", "circle"),
          features: badges(
            "community",
            "events",
            "members-home",
            "paywalls",
            "sign-in",
          ),
          primary: {
            label: "Join the community",
            href: `${sitemap.signUp}?redirect=${encodeURIComponent(sitemap.community)}`,
          },
          secondary: { label: "How it works", href: "/features/community" },
          demo: "community",
        },
        {
          word: "Courses",
          icon: "graduation",
          title: "Courses with lessons made like pages",
          text: "Lessons built in the page editor, free previews, progress, quizzes and certificates, sold by plan, payment or bundle.",
          instead: instead("kajabi", "skool"),
          features: badges(
            "courses",
            "paywalls",
            "members-home",
            "billing",
            "affiliates",
            "events",
          ),
          primary: { label: "Start the free lesson", href: freeLessonPath },
          secondary: { label: "How it works", href: "/features/courses" },
          demo: "courses",
        },
        {
          word: "Stores",
          icon: "bag",
          title: "A store on your own Stripe",
          text: "Physical and digital products with options and categories, Stripe's checkout, orders you run from the admin, and feeds for Meta, Google, Pinterest and TikTok catalogues.",
          instead: instead("shopify"),
          features: badges(
            "store",
            "product-feeds",
            "billing",
            "affiliates",
            "analytics",
            "ab-tests",
          ),
          primary: { label: "Visit the shop", href: sitemap.shop },
          secondary: { label: "How it works", href: "/features/store" },
          demo: "store",
        },
        {
          word: "Websites",
          icon: "pen",
          title: "A site designed in code, edited without it",
          text: "Design it your way with Claude Code. Then you, a client or your team edit any page in place, add forms and overlays, translate it, test it and publish without a deploy.",
          instead: instead("webflow", "framer", "wordpress"),
          features: badges(
            "page-editor",
            "forms",
            "overlays",
            "components",
            "languages",
            "seo",
            "ab-tests",
          ),
          primary: { label: "Try the editor", href: sitemap.tour },
          secondary: {
            label: "How it works",
            href: sitemap.feature.pageEditor,
          },
          demo: "page-editor",
        },
        {
          word: "SaaS apps",
          icon: "dashboard",
          title: "A SaaS app with the hard parts done",
          text: "Sign-in, teams and roles, Stripe billing only the webhook can change, an admin panel, single sign-on and an API with MCP tools, in a tested codebase you extend with Claude Code.",
          instead: [
            ...instead("lovable"),
            { label: "building it yourself", href: sitemap.compare.diy },
          ],
          features: badges(
            "sign-in",
            "organisations",
            "billing",
            "admin-panel",
            "sso",
            "agents",
            "webhooks",
            "hooks",
          ),
          primary: { label: "Get the code", href: starterCode },
          secondary: {
            label: "How it works",
            href: sitemap.feature.adminPanel,
          },
          demo: "admin-panel",
        },
      ],
    },
  },
  yourDesignSection,
  {
    block: "FeatureRows",
    props: {
      anchor: "features",
      eyebrow: "Features",
      title: "Every feature, from the biggest down.",
      text: "A newsletter, a community, courses and a store first, then the editor, teams and billing, then the parts that keep it all running. Each has its own page and a short demo.",
      primary: { label: "All features", href: sitemap.features },
      secondary: { label: "All the demos", href: sitemap.demos },
      shown: "10",
      allLabel: "Show all # features",
      fewerLabel: "Show fewer",
      moreLabel: "See more",
      rows: featureRows(),
    },
  },
  {
    block: "CardGroup",
    props: {
      anchor: "shop",
      eyebrow: "Shop",
      title: "From the sample shop",
      // The shop is the demo's: it shows what a buyer's own site can sell
      // (docs/DECISIONS.md, 2026-12-07).
      text: "The sample shop shows what your own site can sell: products, editions and bundles, paid through Stripe and run from the admin.",
      more: { label: "Visit the sample shop", href: sitemap.shop },
      tight: true,
      cards: [
        shopCard(
          "guides",
          "Guides",
          "Practical guides for founders and operators, on growth, pricing, retention and launching.",
          "The shop's guides",
        ),
        shopCard(
          "templates-and-tools",
          "Templates and tools",
          "Plans, models and templates to copy and fill in, each with a short note on how to use it.",
          "The shop's templates and tools",
        ),
        shopCard(
          "merch",
          "Merch",
          "A few things to wear and to keep on the desk, for people who build companies.",
          "The shop's merch",
        ),
        shopCard(
          "desk",
          "Desk",
          "For the desk where the work gets done: a notebook, a mug and the hardback.",
          "The shop's desk things",
        ),
      ],
    },
  },
  {
    block: "FilmSplit",
    props: {
      badge: "Free lesson",
      title: "Zero to One Growth for Challenger Brands",
      text: "The course on this site: three modules of short lessons, each with an exercise. Module one is free to anyone, so you can start now.",
      cta: { label: "Start the free lesson", href: freeLessonPath },
      image: art(
        "step-1",
        "A person at a tall window looking out over a city at dusk",
      ),
      afterBadge: "The community on this site",
      afterTitle: "Ask, share and hear from the team",
      afterText:
        "Spaces for announcements, introductions and questions, with threads, mentions, reactions and events. Create a free account and you're in, with your own members' home beside it.",
      afterPrimary: {
        label: "Join with a free account",
        href: `${sitemap.signUp}?redirect=${encodeURIComponent(sitemap.community)}`,
      },
      afterSecondary: { label: "How it works", href: "/features/community" },
    },
  },
  {
    block: "PlanRates",
    props: {
      anchor: "pricing",
      eyebrow: "Pricing",
      title:
        "Plans live in one file, and your payment provider's webhook writes every subscription.",
      text: "Take payments with direct Stripe, Stripe Managed Payments, Paddle, Lemon Squeezy, or Whop. These are the demo's sample plans: in your copy they are whatever you put in the plans file.",
      primary: { label: "See pricing", href: sitemap.pricing },
      secondary: { label: "How billing works", href: sitemap.feature.billing },
      rows: planIds.map((id) => ({
        name: `{plan.${id}.name}`,
        text: `{plan.${id}.description} ${seats(id)}, ${projects(id)}.`,
        price: `{plan.${id}.price}`,
        note:
          plans[id].yearlyPrice === null
            ? "no card needed"
            : `or {plan.${id}.yearly}`,
      })),
      note: `Affiliates earn ${affiliateTerms.commissionPercent}% of paid invoices for ${months} months, after a ${affiliateTerms.refundWindowDays}-day refund window.`,
    },
  },
  {
    block: "AgentBand",
    props: {
      anchor: "agents",
      eyebrow: "Agents and the API",
      title:
        "Connect Claude Code or Cursor, and let agents draft and test while you approve.",
      text: "Connect your agent in one command. Your agent runs tests; you approve.",
      points: [
        "See which agents call your MCP server and what each session did.",
        "Send sign-ups, first payments and form answers to Zapier, Make or your server.",
        "Run your own code when someone signs up or pays.",
        "Pages, answers and docs translated by you or your agent.",
      ].map((text) => ({ text })),
      primary: { label: "Agents and the API", href: "/features/agents" },
      secondary: {
        label: "Read the docs",
        href: `${sitemap.docs}/agents-and-the-api`,
      },
      codeLabel: "Terminal",
    },
  },
  {
    block: "LaunchBand",
    props: {
      anchor: "launch",
      eyebrow: "Get going",
      title: "From a fresh clone\nto a live product",
      text: "How a fresh copy of the WithSeismic Starter becomes a product taking payments.",
      primary: { label: "Get the code", href: starterCode },
      secondary: { label: "Deploy guide", href: sitemap.guide.deploy },
      stepLabel: "Step",
      steps: [
        {
          name: "Clone and configure",
          text: "Copy the env files, start Postgres, run the migrations.",
        },
        {
          name: "Make it yours",
          text: "Change the name, tokens and pages, then add your own.",
        },
        {
          name: "Turn on billing",
          text: "Create Stripe prices and point the webhook at the API.",
        },
        {
          name: "Deploy and verify",
          text: "Ship to Railway or your host and test the key flows.",
        },
      ],
      tiles: [
        {
          image: photo(
            "admin-overview-dark",
            "The admin overview in dark mode",
          ),
        },
        {
          image: photo(
            "admin-experiment-dark",
            "A test's results in dark mode",
          ),
        },
      ],
      wide: photo(
        "page-editor-dark",
        "The page editor in dark mode, with layers on the left and the page in the middle",
      ),
    },
  },
  {
    block: "CardGroup",
    props: {
      anchor: "why",
      eyebrow: "Why the WithSeismic Starter",
      title: "Why build\non the WithSeismic Starter",
      rows: [
        {
          name: "Auth you don't write",
          text: "Sign-up, sessions and teams come built in, so you never write cookie code.",
        },
        {
          name: "Billing that can't drift",
          text: "Plans live in one file, and only Stripe's webhook writes a subscription.",
        },
        {
          name: "Checked on the server",
          text: "Protected routes authorise on the server, never in the browser.",
        },
        {
          name: "Documented as it works",
          text: "Each part of the product has a handbook page that changes with it.",
        },
      ],
      rowsAcross: "4",
    },
  },
  {
    block: "CardGroup",
    props: {
      anchor: "solutions",
      eyebrow: "Solutions",
      title:
        "What teams run on the WithSeismic Starter, and the services it connects to.",
      text: "Each has its own page with a demo to try.",
      rows: [
        {
          name: "Pricing page tests",
          text: "Split and bandit tests, scored on revenue.",
          href: sitemap.useCase.pricingTests,
        },
        {
          name: "Affiliate launch",
          text: "Commissions paid from Stripe invoices.",
          href: sitemap.useCase.affiliateLaunch,
        },
        {
          name: "Agent-run growth",
          text: "Your agent runs tests; you approve.",
          href: sitemap.useCase.agentGrowth,
        },
        {
          name: "Self-serve onboarding",
          text: "From sign-up to first payment.",
          href: sitemap.useCase.onboarding,
        },
        {
          name: "Stripe",
          text: "Checkout, the portal and the webhook.",
          href: sitemap.integration.stripe,
        },
        {
          name: "Claude Code and MCP",
          text: "Connect your agent in one command.",
          href: sitemap.integration.mcp,
        },
      ],
      tight: true,
    },
  },
  {
    block: "ScreenMosaic",
    props: {
      anchor: "screens",
      title: "Screens from the product",
      text: "The admin panel, the page editor, tests, the affiliate dashboard, answers and the free tools, as they ship.",
      primary: { label: "Open the demo", href: sitemap.demo },
      secondary: { label: "Watch the demos", href: sitemap.demos },
      tiles: [
        tile("admin-overview-light", "The admin overview", "360 / 317", 1, [
          1,
          "314 / 317",
        ]),
        tile(
          "tools-revenue-phone",
          "The revenue calculator on a phone",
          "360 / 507",
          1,
          [1, "314 / 507"],
        ),
        tile("answers-library", "The answers library", "360 / 628", 1),
        tile("answer-page", "An answer's page", "360 / 476", 2, [
          1,
          "314 / 476",
        ]),
        tile("tools-ab-test", "The test size calculator", "360 / 471", 2),
        tile("admin-agents-light", "The agents screen", "360 / 392", 2),
        tile("page-editor-light", "The page editor", "360 / 317", 3, [
          2,
          "314 / 317",
        ]),
        tile(
          "tools-ab-test-phone",
          "The test size calculator on a phone",
          "360 / 507",
          3,
          [2, "314 / 396"],
        ),
        tile("tools-index", "The free tools index", "360 / 560", 3),
        tile(
          "admin-audience-enquiry-phone",
          "An enquiry on a phone",
          "360 / 564",
          4,
          [2, "314 / 507"],
        ),
        tile(
          "affiliate-dashboard-light",
          "The affiliate dashboard",
          "360 / 314",
          4,
        ),
        tile("tools-revenue", "The revenue calculator", "360 / 560", 4),
      ],
    },
  },
  {
    block: "CardGroup",
    props: {
      anchor: "notes",
      eyebrow: "Blog",
      title: "Notes from building the WithSeismic Starter",
      more: { label: "Explore", href: sitemap.blog },
      cards: [
        {
          name: "The affiliate programme is built in",
          tag: "Nov 1, 2026",
          text: "How referral links, commissions from paid invoices and monthly statements work out of the box.",
          href: sitemap.post.affiliates,
          image: art(
            "post-a",
            "Two people talking over a laptop at a round table",
          ),
        },
        {
          name: "One admin panel for the whole app",
          tag: "Nov 27, 2026",
          text: "Search, paging and a details panel for everything an app admin needs to look after.",
          href: sitemap.post.adminPanel,
          image: art("post-b", "Three colleagues gathered around a laptop"),
        },
        {
          name: "Publish pages without a deploy",
          tag: "Nov 27, 2026",
          text: "Build marketing pages from blocks, edit text in place and publish when you are ready.",
          href: sitemap.post.pages,
          image: art(
            "post-c",
            "Two colleagues in conversation at a high table",
          ),
        },
      ],
      tight: true,
    },
  },
  {
    block: "QuestionStack",
    props: {
      anchor: "questions",
      title: "Asked before",
      titleEnd: "you build",
      items: [
        {
          question: "What do I get when I clone it?",
          answer: `${live.length} features: a page editor, forms and overlays, A/B tests, a shop, courses and an affiliate programme, and accounts, teams, Stripe billing and an admin panel underneath.`,
          source: { label: "From the features", href: sitemap.features },
        },
        {
          question: "Do I need Stripe to try it?",
          answer:
            "No. Billing stays off, and the billing page says so, until you set the Stripe keys. Accounts and teams work without them.",
          source: { label: "From the FAQs", href: sitemap.faqs },
        },
        {
          ...yourDesignQuestion,
          source: {
            label: "From the design workspace",
            href: `${sitemap.docs}/the-design-workspace`,
          },
        },
        {
          question: "Can a user fake their plan?",
          answer:
            "No. Stripe's webhook is the only writer of a subscription, and the server reads a plan's limits itself.",
          source: {
            label: "From the billing feature",
            href: sitemap.feature.billing,
          },
        },
        {
          question: "How do affiliates get paid?",
          answer: `Approved affiliates earn ${affiliateTerms.commissionPercent}% of paid invoices for ${months} months, after a ${affiliateTerms.refundWindowDays}-day refund window.`,
          source: {
            label: "From the affiliates feature",
            href: sitemap.feature.affiliates,
          },
        },
        {
          question: "Where can I deploy it?",
          answer:
            "Railway has a one-click template. Anywhere else, Docker Compose runs Postgres, the API and a Caddy proxy on one origin.",
          source: {
            label: "From the deploy guide",
            href: sitemap.guide.deploy,
          },
        },
      ],
    },
  },
];
