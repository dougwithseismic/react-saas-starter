// Helpers and facts the inner pages share. Every number here is read from
// the code (billing.ts, affiliates.ts, pages.ts, the auth module), never
// invented.
import { affiliateTerms } from "../../affiliates.js";
import { pageLimits } from "../../pages.js";
import { sitemap } from "../sitemap.js";

export const img = (name: string, alt: string) => ({
  src: `/site/${name}.webp`,
  alt,
});

export const facts = {
  commission: `${affiliateTerms.commissionPercent}%`,
  commissionMonths: affiliateTerms.commissionMonths ?? 12,
  cookieDays: affiliateTerms.cookieDays,
  refundDays: affiliateTerms.refundWindowDays,
  // Plan facts are tokens, filled in from billing.ts when the page renders
  // (plan-facts.ts), so stored pages follow a change to a plan.
  trialDays: "{plan.pro.trialDays}",
  maxNodes: pageLimits.nodes,
  /** Better Auth's minPasswordLength in apps/server/src/modules/auth/auth.ts */
  minPassword: 12,
  /** The editor's autosave delay (PRD 20). */
  autosaveMs: 800,
  plans: "{plans.count}",
};

export const email = "hello@example.com";

/** The lime call-to-action card on the detail pages. */
export const ctaCard = {
  icons: [
    { icon: "shield" },
    { icon: "users" },
    { icon: "card" },
    { icon: "pen" },
  ],
  cta: {
    title: "Questions about the starter? Ask the people who build it.",
    text: "Tell us what you are making and where you are stuck. We will point you at the right module, guide or setting.",
    link: { label: "Get in touch", href: sitemap.contact },
  },
};
