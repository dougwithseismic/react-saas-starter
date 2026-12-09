import { liveFeatures } from "../feature-catalogue.js";
import { featureHref } from "../feature-index.js";
import { newsletterPath } from "../newsletter-site.js";
import type { TemplatePage } from "./build.js";
import { sitemap, starterCode, versusPath } from "./sitemap.js";
import { competitors } from "./versus/competitors.js";

const brand = "WithSeismic Starter";

const img = (name: string, alt: string) => ({ src: `/site/${name}.webp`, alt });

/*
 * The header. A link with items opens a mega menu: an intro with a link to
 * the section's index page, a grid of items with icons, and a featured card.
 * The Features link's menu lists the catalogue's features instead. A link
 * without either is a plain link.
 */
export const navProps = {
  brand,
  links: [
    {
      // Every live feature by group, from the catalogue as the page renders
      // (PRD 104), so a feature that ships joins it with no edit here.
      label: "Features",
      href: sitemap.features,
      features: true,
      kicker: "Features",
      intro: "Every feature has its own page and a short demo.",
      more: "All features",
      demos: { label: "Watch the demos", href: sitemap.demos },
    },
    {
      label: "Solutions",
      href: sitemap.useCases,
      kicker: "Solutions",
      intro:
        "What teams run on the WithSeismic Starter, and the services it connects to, each with a demo to try.",
      more: "All use cases",
      items: [
        {
          label: "Pricing page tests",
          text: "Split and bandit tests, scored on revenue.",
          icon: "chart",
          href: sitemap.useCase.pricingTests,
        },
        {
          label: "Affiliate launch",
          text: "Commissions paid from Stripe invoices.",
          icon: "handshake",
          href: sitemap.useCase.affiliateLaunch,
        },
        {
          label: "Agent-run growth",
          text: "Your agent runs tests; you approve.",
          icon: "bot",
          href: sitemap.useCase.agentGrowth,
        },
        {
          label: "Self-serve onboarding",
          text: "From sign-up to first payment.",
          icon: "users",
          href: sitemap.useCase.onboarding,
        },
        {
          label: "Stripe",
          text: "Checkout, the portal and the webhook.",
          icon: "card",
          href: sitemap.integration.stripe,
        },
        {
          label: "Slack",
          text: "Alerts when something needs you.",
          icon: "bell",
          href: sitemap.integration.slack,
        },
        {
          label: "Claude Code and MCP",
          text: "Connect your agent in one command.",
          icon: "terminal",
          href: sitemap.integration.mcp,
        },
        {
          label: "Railway",
          text: "The whole product in one click.",
          icon: "server",
          href: sitemap.integration.railway,
        },
      ],
      feature: {
        tag: "Integrations",
        title: "The services it connects to",
        text: "Stripe, Slack, MCP clients and Railway, already wired.",
        image: img("step-4", "A person working at a standing desk"),
        href: sitemap.integrations,
      },
    },
    // The site's own store and course (PRD 106), and its community, which
    // shows once the catalogue lists it as live.
    { label: "Shop", href: sitemap.shop },
    { label: "Courses", href: sitemap.courses },
    { label: "Community", href: sitemap.community, whenLive: "community" },
    {
      label: "Resources",
      href: sitemap.guides,
      kicker: "Resources",
      intro:
        "Step-by-step guides, straight answers, notes from the build and what shipped lately.",
      more: "All guides",
      items: [
        {
          label: "Add a plan",
          text: "Describe a plan and connect a Stripe price.",
          icon: "layers",
          href: sitemap.guide.addAPlan,
        },
        {
          label: "Add a page block",
          text: "Give the editor a new section type.",
          icon: "code",
          href: sitemap.guide.addABlock,
        },
        {
          label: "Deploy to Railway",
          text: "From a fresh clone to a live URL.",
          icon: "rocket",
          href: sitemap.guide.deploy,
        },
        {
          label: "Free tools",
          text: "Calculators for pricing, revenue and test sizes.",
          icon: "zap",
          href: sitemap.tools,
        },
        {
          label: "Docs",
          text: "How every part works, readable without signing in.",
          icon: "layers",
          href: sitemap.docs,
        },
        {
          label: "Blog",
          text: "Notes and updates from building the WithSeismic Starter.",
          icon: "book",
          href: sitemap.blog,
        },
        // The site's own newsletter (PRD 106, part B).
        {
          label: "Newsletter",
          text: "Every issue on the web, and the next one by email.",
          icon: "newsletter",
          href: newsletterPath,
        },
        {
          label: "Changelog",
          text: "Every user-visible change, newest first.",
          icon: "sparkles",
          href: sitemap.changelog,
        },
        {
          label: "Answers",
          text: "Straight answers to the questions buyers ask.",
          icon: "help",
          href: sitemap.answers,
        },
        {
          label: "Glossary",
          text: "The terms on this site, defined in plain English.",
          icon: "glossary",
          href: sitemap.glossary,
        },
      ],
      feature: {
        tag: "From the blog",
        title: "Publish pages without a deploy",
        text: "Build pages from blocks and edit text in place.",
        image: img("post-c", "Two colleagues in conversation at a high table"),
        href: sitemap.post.pages,
      },
    },
    {
      label: "Company",
      href: sitemap.about,
      kicker: "Company",
      intro:
        "Who builds the WithSeismic Starter, who it's for and how to work with us.",
      more: "About us",
      items: [
        {
          label: "About",
          text: "Why the WithSeismic Starter exists and how it's made.",
          icon: "globe",
          href: sitemap.about,
        },
        {
          label: "Partner programme",
          text: "Earn on every payment your referrals make.",
          icon: "handshake",
          href: sitemap.partners,
        },
        {
          label: "Contact",
          text: "Questions, quotes and support.",
          icon: "mail",
          href: sitemap.contact,
        },
        {
          label: "Terms & privacy",
          text: "How we handle your account and data.",
          icon: "lock",
          href: sitemap.terms,
        },
      ],
      feature: {
        tag: "Let's talk",
        title: "Building something on the WithSeismic Starter?",
        text: "Tell us what you're making and how we can help.",
        image: img("talk", "A woman pinning shapes to a glass wall"),
        href: sitemap.contact,
      },
    },
    { label: "Pricing", href: sitemap.pricing },
    // The read-only demo, beside the button (PRD 133).
    { label: "Open the demo", href: sitemap.demo },
  ],
  // WithSeismic Starter is free and its code is the public template on GitHub
  // (docs/DECISIONS.md, 2026-12-07): the code is the site's main next step.
  cta: { label: "Get the code", href: starterCode },
};

export const footerProps = {
  newsletterTitle: "Get the release notes",
  newsletterNote:
    "One email when a new version ships. Nothing else, and you can unsubscribe in one click.",
  newsletterButton: "Subscribe",
  newsletterSource: "footer",
  socials: [
    { label: "GitHub", href: starterCode, icon: "github" },
    { label: "X", href: "https://x.com", icon: "x" },
    { label: "LinkedIn", href: "https://linkedin.com", icon: "linkedin" },
  ],
  columns: [
    {
      title: "About",
      links: [
        { label: "About", href: sitemap.about },
        { label: "Guides", href: sitemap.guides },
        { label: "Customers", href: sitemap.customers.thisSite },
        { label: "Use cases", href: sitemap.useCases },
        { label: "Integrations", href: sitemap.integrations },
        { label: "Contact", href: sitemap.contact },
        { label: "Pricing", href: sitemap.pricing },
        { label: "Get the code", href: starterCode },
        { label: "Sign in", href: sitemap.signIn },
      ],
    },
    {
      // Every lead feature, group by group, so each group has a link, then
      // every feature and every clip.
      title: "Features",
      links: [
        ...liveFeatures
          .filter((feature) => feature.lead)
          .map((feature) => ({
            label: feature.name,
            href: featureHref(feature),
          })),
        { label: "All features", href: sitemap.features },
        { label: "Demos", href: sitemap.demos },
      ],
    },
    {
      title: "Resources",
      links: [
        { label: "Docs", href: sitemap.docs },
        { label: "Answers", href: sitemap.answers },
        { label: "Glossary", href: sitemap.glossary },
        { label: "Blog", href: sitemap.blog },
        // The site's own newsletter (PRD 106, part B).
        { label: "Newsletter", href: newsletterPath },
        { label: "Changelog", href: sitemap.changelog },
        // The status page (PRD 72): the footer shows a dot beside it while
        // something is degraded.
        { label: "Status", href: sitemap.status },
        { label: "Help & FAQs", href: sitemap.faqs },
        { label: "Terms", href: sitemap.terms },
        { label: "Privacy", href: sitemap.privacy },
      ],
    },
    {
      // The hub, then the comparisons marked `footer` (PRD 115): the hub
      // lists the rest.
      title: "Compare",
      links: [
        { label: "All comparisons", href: sitemap.compare.hub },
        ...competitors
          .filter((entry) => entry.footer)
          .map((entry) => ({
            label: `vs ${entry.name}`,
            href: versusPath(entry.key),
          })),
        { label: "vs building it yourself", href: sitemap.compare.diy },
        { label: "Alternatives", href: sitemap.compare.alternatives },
      ],
    },
  ],
  ticker: "WithSeismic Starter",
  copyright: `© ${new Date().getUTCFullYear()} ${brand}. All rights reserved.`,
  credit: "Built with the WithSeismic Starter",
  // Feature spotting's switch (PRD 106): every feature on the page, named.
  spotting: true,
};

export const globalParts: TemplatePage[] = [
  {
    slug: "site-header",
    title: "Header",
    description: "The navigation every page shares.",
    sections: [{ block: "SiteNav", props: navProps }],
  },
  {
    slug: "site-footer",
    title: "Footer",
    description: "The footer every page shares.",
    sections: [{ block: "SiteFooter", props: footerProps }],
  },
];
