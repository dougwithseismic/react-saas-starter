// The free tools at /tools (PRD 36) as plain data: their addresses, titles and
// descriptions. The web app's registry adds the maths and the UI; the server
// lists them in the sitemap and llms files from here.

/** When the tools last changed, for the sitemap's lastmod. */
export const toolsUpdatedAt = "2026-11-28T00:00:00.000Z";

export const toolsIndex = {
  path: "/tools",
  title: "Free tools",
  description:
    "Free calculators for the numbers a SaaS runs on: how long an A/B test takes, and what your MRR will be in a year. Results update as you type and live in the link.",
} as const;

export const toolPages = [
  {
    slug: "ab-test-sample-size",
    title: "A/B test sample size and duration calculator",
    description:
      "How many visitors an A/B test needs to find the lift you care about, and how many weeks your traffic takes to bring them. 95% confidence, 80% power.",
  },
  {
    slug: "saas-revenue-calculator",
    title: "SaaS revenue calculator",
    description:
      "Your price, visitors, conversion rate and churn turned into twelve months of MRR, the ceiling churn levels it off at, and the lever that moves it most.",
  },
] as const;

export type ToolSlug = (typeof toolPages)[number]["slug"];

export const toolPagePath = (slug: string) => `${toolsIndex.path}/${slug}`;

/** A tool's page by slug. */
export function toolPage(slug: ToolSlug) {
  const page = toolPages.find((item) => item.slug === slug);
  if (!page) throw new Error(`No tool ${slug}`);
  return page;
}
