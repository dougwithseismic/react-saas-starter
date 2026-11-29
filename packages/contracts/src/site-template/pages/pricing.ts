// The pricing page. Each card names its plan, so its price, unit, seat and
// project lines and trial line are filled in from billing.ts whenever the
// page renders (see plan-facts.ts), and the page always says what billing
// charges. Plans are billed monthly only, so the reference's monthly/yearly
// toggle becomes two pills stating the billing period and the trial on paid
// plans.
import { type Plan, plans, priceParts } from "../../billing.js";
import { planLines } from "../../plan-facts.js";
import type { TemplatePage } from "../build.js";
import { homeProps } from "../home.js";
import { sitemap } from "../sitemap.js";
import { facts, img } from "./common.js";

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

export const pricingPage: TemplatePage = {
  slug: "pricing",
  title: "Pricing",
  description:
    "The Free, Pro and Team plans that come with the starter's Stripe billing.",
  nav: "transparent",
  sections: [
    {
      block: "PageHero",
      props: {
        variant: "split",
        image: img("pricing", "A man by a tall window over the city"),
        title: "Pricing Plans",
        text: "Three plans billed per organisation through Stripe. Change their names, prices and limits in one file.",
        note: "Prices come straight from billing.ts",
      },
    },
    {
      block: "PricingPlans",
      props: {
        kicker: "Billed through Stripe",
        title:
          "Simple monthly plans, with limits the server checks on every request.",
        period: "Monthly",
        pill: "Paid plans",
        chip: `${facts.trialDays}-day free trial`,
        featuredLabel: "Most popular",
        plans: [
          planCard(plans.free),
          planCard(plans.pro),
          planCard(plans.team),
        ],
        text: `The trial applies to an organisation's first subscription. Upgrades, downgrades and cancellations happen in Stripe's customer portal.`,
        primary: { label: "Contact us", href: sitemap.contact },
        secondary: {
          label: "How billing works",
          href: sitemap.feature.billing,
        },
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
