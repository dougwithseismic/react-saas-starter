import { defaultNextStep, type SiteAnswer } from "@repo/contracts";

/**
 * A made-up answer for the page editor when there are no answers yet,
 * when a demo viewer opens the Answer page, or when someone drops an
 * Answer block on another page (PRD 159, part A).
 */
export const sampleAnswer: SiteAnswer = {
  answer: {
    slug: "how-long-should-an-ab-test-run",
    question: "How long should an A/B test run?",
    shortAnswer:
      "Run an A/B test for at least one full business cycle — usually one to two weeks — and until each variant reaches the sample size needed to detect a meaningful lift. Stopping early on a lucky spike turns noise into permanent regressions.",
    body: [
      "## Pick the sample size before you launch",
      "",
      "Decide the smallest improvement worth shipping and calculate how many visitors each variant needs before turning the experiment on. Stopping as soon as a chart crosses 95% confidence inflates false positives.",
      "",
      "## Cover at least one full week",
      "",
      "Weekday and weekend visitors behave differently. Running through at least one or two full seven-day cycles keeps Monday surges and Sunday dips balanced across every variant.",
    ].join("\n"),
    topics: [
      { slug: "experiments", name: "Experiments" },
      { slug: "pricing", name: "Pricing" },
    ],
    author: {
      slug: "sam-rivera",
      name: "Sam Rivera",
      role: "Product Lead",
      photoUrl: "",
      bio: "Writes about subscription growth, pricing experiments and reliable software.",
      links: [],
    },
    publishedAt: "2026-11-12T10:00:00.000Z",
    updatedAt: "2026-11-18T14:30:00.000Z",
    readingMinutes: 3,
    nextStep: { ...defaultNextStep },
    sources: [
      {
        title: "Evan Miller — How Not To Run an A/B Test",
        url: "https://www.evanmiller.org/how-not-to-run-an-ab-test.html",
      },
    ],
    termLinks: true,
    termLinkSkips: [],
  },
  related: [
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
  path: "/answers/how-long-should-an-ab-test-run",
};
