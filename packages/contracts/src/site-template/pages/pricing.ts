// The pricing page. Each card names its plan, so its price, unit, seat and
// project lines and trial line are filled in from billing.ts whenever the
// page renders (see plan-facts.ts), and the page always says what billing
// charges.
import { type Plan, plans, priceParts } from "../../billing.js";
import { planLines } from "../../plan-facts.js";
import type { TemplatePage } from "../build.js";
import { homeProps } from "../home.js";
import { sitemap, starterCode } from "../sitemap.js";

// A line after billing.ts's description, saying what the plan's limits mean.
const more: Record<string, string> = {
  free: "Every account and organisation feature, with room for a few projects.",
  pro: "More seats and projects, API access and a free trial to start.",
  team: "A price that follows your team's size, no project limit, an audit log and priority support.",
};

function planCard(plan: Plan) {
  const { seats, projects, features, trial } = planLines(plan);
  const lines = [seats, projects, ...features];
  if (trial) lines.push(trial, "Plan changes in Stripe's portal");
  else
    lines.push(
      "Organisations and invitations",
      "Email and password accounts",
      "No card needed",
    );
  return {
    plan: plan.id,
    name: plan.name,
    text: `${plan.description} ${more[plan.id] ?? ""}`.trim(),
    // Kept for a card unlinked from its plan; a linked one shows billing.ts's.
    price: priceParts(plan).amount,
    unit: priceParts(plan).unit,
    cta: {
      label: plan.trialDays > 0 ? "Start free trial" : "Start for free",
      href: sitemap.signUp,
    },
    features: lines.slice(0, 5).map((text) => ({ text })),
  };
}

// WithSeismic Starter is free and its code is on GitHub (DECISIONS, 2026-12-07),
// so the plans are the demo's samples: what a site built on it can charge.
export const pricingPage: TemplatePage = {
  slug: "pricing",
  title: "Pricing",
  description:
    "WithSeismic Starter is free and its code is on GitHub. Free, Pro and Team are the demo's sample plans, billed through Stripe as your own product's would be.",
  nav: "transparent",
  sections: [
    {
      block: "PageHero",
      props: {
        title: "Free.\nThe code is on GitHub",
        text: "WithSeismic Starter costs nothing. The plans below are the demo's samples: billed per organisation through Stripe, the way your own product charges, with their names, prices and limits in one file.",
        cta: { label: "Get the code", href: starterCode },
        cta2: { label: "Open the demo", href: sitemap.demo },
      },
    },
    {
      block: "PricingPlans",
      props: {
        featuredLabel: "Most popular",
        plans: [
          planCard(plans.free),
          planCard(plans.pro),
          planCard(plans.team),
        ],
        ctaTitle:
          "Questions before you pick a plan? Ask the people who build it",
        text: `The trial applies to an organisation's first subscription. Upgrades, downgrades and cancellations happen in Stripe's customer portal.`,
        primary: { label: "Contact us", href: sitemap.contact },
      },
    },
    // Answers library (PRD 34): the questions buyers ask before choosing.
    {
      block: "AnswerCards",
      props: {
        kicker: "Questions buyers ask",
        title: "Straight answers before you choose a plan.",
        topic: "pricing",
        count: 3,
        link: { label: "All answers", href: sitemap.answers },
      },
    },
    { block: "ValueMosaic", props: homeProps("ValueMosaic") },
    { block: "Testimonials", props: homeProps("Testimonials") },
    { block: "FaqList", props: homeProps("FaqList") },
    { block: "LetsTalk", props: homeProps("LetsTalk") },
  ],
};
