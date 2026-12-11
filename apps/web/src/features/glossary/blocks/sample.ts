import { defaultNextStep, type SiteTerm } from "@repo/contracts";

/**
 * A made-up glossary term for the page editor when there are no terms yet,
 * when a demo viewer opens the Glossary term page, or when someone drops a
 * Glossary block on another page (PRD 159, part A).
 */
export const sampleTerm: SiteTerm = {
  term: {
    id: "sample-term-mrr",
    slug: "monthly-recurring-revenue",
    name: "Monthly recurring revenue",
    aliases: ["MRR"],
    shortDefinition:
      "The predictable subscription revenue a business earns each month, normalised across monthly and yearly plans.",
    body: [
      "## How MRR is calculated",
      "",
      "Add the monthly fee of every active subscriber, dividing annual plans by twelve. Leave out one-off setup fees and trial accounts that have not yet converted.",
      "",
      "## Why teams track it",
      "",
      "Tracking net new, expansion and churned MRR each month shows whether growth comes from new customers, upgrades or lower cancellations.",
    ].join("\n"),
    topics: [{ slug: "billing", name: "Billing" }],
    author: {
      slug: "sam-rivera",
      name: "Sam Rivera",
      role: "Product Lead",
      photoUrl: "",
      bio: "Writes about subscription growth, pricing experiments and reliable software.",
      links: [],
    },
    publishedAt: "2026-11-10T10:00:00.000Z",
    updatedAt: "2026-11-15T12:00:00.000Z",
    nextStep: { ...defaultNextStep },
    sources: [
      {
        title: "Stripe — Monthly Recurring Revenue guide",
        url: "https://stripe.com/resources/more/monthly-recurring-revenue",
      },
    ],
    linkSkips: [],
  },
  related: [
    {
      slug: "churn-rate",
      name: "Churn rate",
      aliases: ["Logo churn"],
      shortDefinition:
        "The share of active subscribers who cancel during a given period.",
      topics: [{ slug: "billing", name: "Billing" }],
      publishedAt: "2026-11-08T10:00:00.000Z",
      updatedAt: "2026-11-08T10:00:00.000Z",
    },
  ],
  answers: [
    {
      slug: "what-should-a-pricing-page-show",
      question: "What should a pricing page show?",
      shortAnswer:
        "Show clear plan names, monthly and yearly pricing, what changes between tiers, and the answer to the top buyer objection right below the table.",
      topics: [{ slug: "pricing", name: "Pricing" }],
      author: {
        slug: "sam-rivera",
        name: "Sam Rivera",
        role: "Product Lead",
        photoUrl: "",
      },
      publishedAt: "2026-11-05T10:00:00.000Z",
      updatedAt: "2026-11-05T10:00:00.000Z",
      readingMinutes: 2,
    },
  ],
  previous: { slug: "entitlement", name: "Entitlement" },
  next: { slug: "net-revenue-retention", name: "Net revenue retention" },
};
