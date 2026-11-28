import type { TemplatePage } from "./build.js";
import { sitemap } from "./sitemap.js";

const brand = "React SaaS Starter";

export const navProps = {
  brand,
  // The logo links home, which leaves room for the changelog.
  links: [
    { label: "About", href: sitemap.about },
    { label: "Features", href: sitemap.features },
    { label: "Guides", href: sitemap.guides },
    { label: "Blog", href: sitemap.blog },
    { label: "Pricing", href: sitemap.pricing },
    { label: "Changelog", href: sitemap.changelog },
  ],
  cta: { label: "Get started", href: sitemap.signUp },
};

export const footerProps = {
  newsletterTitle: "Get the release notes",
  newsletterNote: "One email when a new version ships. Nothing else.",
  newsletterEmail: "hello@example.com",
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
      ],
    },
    {
      title: "Resources",
      links: [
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
