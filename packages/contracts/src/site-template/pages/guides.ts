// The guides page and three guides. Each guide walks through a real change
// in this codebase, naming the files involved; the figures come from the
// code (billing.ts, site.ts, pages.ts) and deploy/RAILWAY.md.
import { templateDownload } from "../../audience.js";
import { pageLimits } from "../../pages.js";
import type { TemplatePage } from "../build.js";
import { homeProps } from "../home.js";
import { railwayTemplate, sitemap } from "../sitemap.js";
import { articleGuideCards } from "./articles.js";
import { facts, img } from "./common.js";

type Card = {
  tag: string;
  image: { src: string; alt: string };
  title: string;
  text: string;
  link: { label: string; href: string };
};

/** The home page's guide cards, without its card for the guides page. */
const cards = ((homeProps("CaseCards").cards ?? []) as Card[]).filter((card) =>
  card.link.href.startsWith(`${sitemap.guides}/`),
);

const texts = (...items: string[]) => items.map((text) => ({ text }));

type Part = {
  title: string;
  paragraphs: string[];
  steps?: string[];
  /** A button under the paragraphs. */
  link?: { label: string; href: string };
  images?: ReturnType<typeof img>[];
};
type Guide = {
  slug: string;
  href: string;
  description: string;
  parts: Part[];
  stats: { value: string; text: string }[];
};

function guidePage(guide: Guide): TemplatePage {
  const card = cards.find((item) => item.link.href === guide.href);
  if (!card) throw new Error(`No guide card links to ${guide.href}`);
  return {
    slug: guide.slug,
    title: card.title,
    description: guide.description,
    nav: "transparent",
    sections: [
      {
        block: "CaseStudy",
        props: {
          tag: card.tag,
          title: card.title,
          image: card.image,
          parts: guide.parts.map((part) => ({
            title: part.title,
            paragraphs: texts(...part.paragraphs),
            steps: texts(...(part.steps ?? [])),
            ...(part.link ? { link: part.link } : {}),
            images: (part.images ?? []).map((image) => ({ image })),
          })),
          stats: guide.stats,
        },
      },
      {
        block: "RelatedCards",
        props: {
          variant: "guides",
          title: "See more\nguides",
          explore: { label: "Explore", href: sitemap.guides },
          cards: cards.filter((item) => item !== card),
          posts: [],
        },
      },
      { block: "LetsTalk", props: homeProps("LetsTalk") },
    ],
  };
}

const guides: Guide[] = [
  {
    slug: "guides/add-a-plan",
    href: sitemap.guide.addAPlan,
    description:
      "Add a paid plan, decide what it includes and connect it to a Stripe price.",
    parts: [
      {
        title: "Overview",
        paragraphs: [
          "Plans are defined once, in packages/contracts/src/billing.ts. The pricing page, the billing page and the API all read the same object, so a plan's name, label and limits change in one place.",
          "Stripe holds the real prices. The server maps each paid plan to one or more Stripe price ids from its environment, and the webhook is the only thing that writes an organisation's subscription.",
        ],
      },
      {
        title: "Describe the plan",
        paragraphs: [
          "Add the plan's id to planIds, and to paidPlanIds if it is charged for. Then give it an entry in plans: a name, a one-line description, the price label shown before Checkout, the trial length and its entitlements.",
          "Entitlements are seats, projects (null means no limit) and a list of features. Server code asks billing.entitlements(organizationId) for them instead of trusting anything the browser sends.",
        ],
        steps: [
          "Add the id to planIds and paidPlanIds",
          "Add the plan to plans with its entitlements",
          "Add any new feature id to featureIds",
        ],
        images: [
          img("step-2", "Two people pointing at a laptop screen"),
          img("tabs", "Two people working late at a laptop"),
        ],
      },
      {
        title: "Connect a Stripe price",
        paragraphs: [
          "In Stripe, create a recurring price for the plan. Add a STRIPE_PRICE_ variable for it to the server's environment schema in apps/server/src/config/env.ts and to the example environment files, then return it from planPrices in apps/server/src/modules/billing/config.ts.",
          "A variable can hold several comma-separated prices. Checkout offers the first; the rest keep existing subscribers on the plan when you change its price.",
        ],
      },
      {
        title: "Check it",
        paragraphs: [
          "Forward the webhook with the Stripe CLI, subscribe from an organisation's billing page with a test card and check the plan once the webhook arrives. Tests never call Stripe: they post signed event fixtures to the webhook instead.",
        ],
      },
    ],
    stats: [
      {
        value: "{plans.count}",
        text: "Plans in the template to start from: Free, Pro and Team.",
      },
      {
        value: String(facts.trialDays),
        text: "Days of free trial on a paid plan, set per plan.",
      },
      {
        value: "8",
        text: "Stripe events the webhook handles, each applied once.",
      },
    ],
  },
  {
    slug: "guides/add-a-page-block",
    href: sitemap.guide.addABlock,
    description:
      "Write a section block, describe its fields for the Style panel and register it.",
    parts: [
      {
        title: "Overview",
        paragraphs: [
          "Every section on this site, from the hero to the footer, is a block in the page editor. A block is a React component whose text, links and images live in its props, so editors can change them without touching code.",
          "The server stores only blocks it knows by name and checks every link and image in their props before it saves a page.",
        ],
      },
      {
        title: "Name it",
        paragraphs: [
          "Add the block's name to siteBlockNames in packages/contracts/src/site.ts. The API refuses a page that uses a name missing from this list.",
        ],
      },
      {
        title: "Write the component",
        paragraphs: [
          "Create the component in apps/web/src/features/site/blocks and wrap it with defineBlock. Render text with EText, links with ELink and images with EImage, each pointing at a prop by its path, and list the fields the Style panel shows for it.",
          "Lay it out with the page container's breakpoints, @max-[1280px]/page and @max-[810px]/page, so it follows the editor's tablet and phone frames as well as the browser.",
        ],
        steps: [
          "Add the name to siteBlockNames",
          "Write the component with defineBlock",
          "Register it in the blocks' index.ts",
          "Give it starting content in a template page",
        ],
        images: [
          img("case-b", "Hands sketching page layouts beside a laptop"),
          img("step-3", "A person arranging sticky notes on a wall"),
        ],
      },
      {
        title: "Register it",
        paragraphs: [
          "Add the block to the index.ts beside it so the editor and the public renderer can resolve it. The Insert tab starts a new block with the content it has in the site template, so add it to a page in packages/contracts/src/site-template as well.",
          "Install the template again from Admin, Pages. Pages you have already edited keep your changes.",
        ],
      },
    ],
    stats: [
      {
        value: "4",
        text: "Places to change: the name, the component, the index and the template.",
      },
      {
        value: "3",
        text: "Frames to check it in: desktop, tablet and phone.",
      },
      {
        value: String(pageLimits.nodes),
        text: "Blocks a single page can hold before the server refuses to save it.",
      },
    ],
  },
  {
    slug: "guides/deploy-to-railway",
    href: sitemap.guide.deploy,
    description:
      "Deploy Postgres, the API and the web proxy to Railway from the template.",
    parts: [
      {
        title: "Overview",
        paragraphs: [
          "The Railway template deploys WithSeismic Starter with no input. It creates three services on one private network: Postgres, the Hono API and Caddy, which serves the app and proxies the API.",
          "Only the web service has a public domain, so the app and the API share one HTTPS origin and the auth cookies stay first-party.",
        ],
      },
      {
        title: "Deploy",
        paragraphs: [
          "Press Deploy on Railway: it's the quickest and recommended way. Railway generates the auth secret, points the API at the database and gives the web service a domain. The API runs its migrations as a pre-deploy step, so the database is up to date before it starts.",
        ],
        link: { label: "Deploy on Railway", href: railwayTemplate },
        steps: [
          "Press Deploy on Railway, then Deploy",
          "Wait for the server to log that it started",
          "Open /health/ready on your domain",
          "Sign up and create an organisation",
        ],
        images: [
          img("step-4", "A person working at a standing desk with two screens"),
          img("corridor", "People walking along a bright corridor"),
        ],
      },
      {
        title: "Add what you need",
        paragraphs: [
          "Email, analytics and billing are off until you add their keys to the server: Resend for email, PostHog for analytics and Stripe for billing. Without them the app still runs, and the billing page says billing is switched off.",
          "To use your own domain, add it to the web service, then set BETTER_AUTH_URL and APP_ORIGIN on the server to the new address and redeploy it.",
        ],
      },
    ],
    stats: [
      {
        value: "3",
        text: "Services on one private network: Postgres, the API and the web proxy.",
      },
      {
        value: "1",
        text: "Public domain, so the app and the API share one origin.",
      },
      {
        value: "0",
        text: "Values to type before the first deploy; the auth secret is generated.",
      },
    ],
  },
];

export const guidePages: TemplatePage[] = guides.map(guidePage);

export const guidesPage: TemplatePage = {
  slug: "guides",
  title: "Guides",
  description:
    "Step-by-step guides to changing and running WithSeismic Starter: plans, page blocks, deploys, writing and getting found.",
  nav: "transparent",
  sections: [
    {
      block: "PageHero",
      props: {
        title: "Guides to the\nWithSeismic Starter",
        text: "Step-by-step walkthroughs for the changes most products make first: plans, page blocks, articles, search and deploying.",
      },
    },
    { block: "CaseGrid", props: { cards: [...cards, ...articleGuideCards] } },
    {
      block: "GatedDownload",
      props: {
        image: img("desk", "A laptop, a notebook and a plant on a desk"),
        badge: "Printable",
        kicker: "Free checklist",
        title: templateDownload.title,
        text: "Everything to check before your first customer signs up, in the order we check it.",
        bullets: texts(
          "Auth: email, passkeys, two-factor and recovery",
          "Billing: plans, webhooks, trials and refunds",
          "Email, analytics, the site and the deploy",
        ),
        download: templateDownload.slug,
        source: `download:${templateDownload.slug}`,
        placeholder: "you@example.com",
        button: "Email me the checklist",
        optIn: "Also send me new guides when they're published",
        note: "We email you a link to the checklist. No spam, ever.",
      },
    },
    { block: "LetsTalk", props: homeProps("LetsTalk") },
  ],
};
