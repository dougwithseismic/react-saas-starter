import type { TemplatePage } from "./build.js";
import { sitemap } from "./sitemap.js";

const brand = "React SaaS Starter";

const img = (name: string, alt: string) => ({ src: `/site/${name}.webp`, alt });

/*
 * The header. A link with items opens a mega menu: an intro with a link to
 * the section's index page, a grid of items with icons, and a featured card.
 * A link without items is a plain link.
 */
export const navProps = {
  brand,
  links: [
    {
      label: "Product",
      href: sitemap.features,
      kicker: "Product",
      intro:
        "Everything a subscription business needs on day one, already wired together.",
      more: "All features",
      items: [
        {
          label: "Authentication",
          text: "Sign-in, verification and password reset.",
          icon: "shield",
          href: sitemap.feature.authentication,
        },
        {
          label: "Organisations",
          text: "Teams with members, roles and invites.",
          icon: "users",
          href: sitemap.feature.organisations,
        },
        {
          label: "Billing",
          text: "Stripe plans, checkout and the portal.",
          icon: "card",
          href: sitemap.feature.billing,
        },
        {
          label: "Affiliates",
          text: "Referral links, commissions and payouts.",
          icon: "handshake",
          href: sitemap.feature.affiliates,
        },
        {
          label: "Admin panel",
          text: "Users, organisations and subscriptions.",
          icon: "dashboard",
          href: sitemap.feature.adminPanel,
        },
        {
          label: "Page editor",
          text: "Build and publish pages without a deploy.",
          icon: "pen",
          href: sitemap.feature.pageEditor,
        },
      ],
      feature: {
        tag: "Pricing",
        title: "Start free, upgrade when you grow",
        text: "Free, Pro and Team plans, billed through Stripe.",
        image: img("pricing", "A bright workspace with a long table"),
        href: sitemap.pricing,
      },
    },
    {
      label: "Solutions",
      href: sitemap.useCases,
      kicker: "Solutions",
      intro:
        "What teams run on the starter, and the services it connects to, each with a demo to try.",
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
          text: "Notes and updates from building the starter.",
          icon: "book",
          href: sitemap.blog,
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
      intro: "Who builds the starter, who it's for and how to work with us.",
      more: "About us",
      items: [
        {
          label: "About",
          text: "Why the starter exists and how it's made.",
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
        title: "Building something on the starter?",
        text: "Tell us what you're making and how we can help.",
        image: img("talk", "A woman pinning shapes to a glass wall"),
        href: sitemap.contact,
      },
    },
    { label: "Pricing", href: sitemap.pricing },
    { label: "Changelog", href: sitemap.changelog },
  ],
  cta: { label: "Get started", href: sitemap.signUp },
};

export const footerProps = {
  newsletterTitle: "Get the release notes",
  newsletterNote:
    "One email when a new version ships. Nothing else, and you can unsubscribe in one click.",
  newsletterButton: "Subscribe",
  newsletterSource: "footer",
  socials: [
    { label: "GitHub", href: "https://github.com", icon: "github" },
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
        { label: "Compare", href: sitemap.compare.diy },
        { label: "Contact", href: sitemap.contact },
        { label: "Pricing", href: sitemap.pricing },
        { label: "Sign in", href: sitemap.signIn },
      ],
    },
    {
      title: "Features",
      links: [
        { label: "Authentication", href: sitemap.feature.authentication },
        { label: "Organisations", href: sitemap.feature.organisations },
        { label: "Billing", href: sitemap.feature.billing },
        { label: "Affiliates", href: sitemap.feature.affiliates },
        { label: "Admin panel", href: sitemap.feature.adminPanel },
        { label: "Page editor", href: sitemap.feature.pageEditor },
        { label: "Integrations", href: sitemap.integrations },
      ],
    },
    {
      title: "Resources",
      links: [
        { label: "Docs", href: sitemap.docs },
        { label: "Answers", href: sitemap.answers },
        { label: "Glossary", href: sitemap.glossary },
        { label: "Alternatives", href: sitemap.compare.alternatives },
        { label: "Blog", href: sitemap.blog },
        { label: "Changelog", href: sitemap.changelog },
        { label: "Help & FAQs", href: sitemap.faqs },
        { label: "Terms", href: sitemap.terms },
        { label: "Privacy", href: sitemap.privacy },
      ],
    },
  ],
  ticker: "REACT SAAS STARTER",
  copyright: `© ${new Date().getUTCFullYear()} ${brand}. All rights reserved.`,
  credit: "Built with React SaaS Starter",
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
