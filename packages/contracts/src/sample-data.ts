// Sample data for the demo tour (PRD 56). The seed script in
// apps/server/scripts/demo-sample-data.ts writes one finished experiment and
// one pending agent proposal under these ids, so re-running it adds nothing,
// the screens can label them, and the server can keep them out of anything
// that would change the live site.

/** Every row the seed writes has an id that starts with this. */
export const sampleDataPrefix = "sample_";

export const sampleTour = {
  experimentId: "sample_tour_headline_test",
  controlVariantId: "sample_tour_headline_a",
  variantId: "sample_tour_headline_b",
  proposalId: "sample_tour_agent_proposal",
  // PRD 85: the demo account's organisation and its affiliate account.
  organizationId: "sample_demo_org",
  affiliateId: "sample_demo_affiliate",
} as const;

/**
 * The site template's sample components (PRD 78, parts A2 and B3): the
 * about page's feature and stat cards, the Let's talk section most pages
 * end with, and the plain page hero. site-template/components.ts defines
 * them; the site patch, Install site template and site:reset add a missing
 * one once, and never one an admin deleted.
 */
export const sampleComponentIds = {
  featureCard: "sample_component_feature_card",
  statCard: "sample_component_stat_card",
  letsTalk: "sample_component_lets_talk",
  pageHero: "sample_component_page_hero",
} as const;

/** True for a row the sample-data seed wrote. */
export function isSampleData(id: string | null | undefined) {
  return typeof id === "string" && id.startsWith(sampleDataPrefix);
}

export const sampleDataCopy = {
  badge: "Sample data",
  /** Beside a made-up person's name in the community. */
  person:
    "Sample data: the demo seed made this person up to show a community in use. They can't sign in.",
  experiment:
    "Sample data: the demo seed made these numbers up to show how a finished test reads. They are not real visitors.",
  proposal:
    "Sample data: the demo seed wrote this proposal to show what your agent's look like. In your copy, Approve runs the tool as you.",
  organization:
    "Sample data: the demo seed made this organisation and its teammates up to show what a team looks like. They can't sign in.",
  affiliate:
    "Sample data: the demo seed made up these visits, sign-ups, commissions and payouts to show a working affiliate account. Nobody is paid, and visits through this link aren't counted.",
  analytics:
    "Sample data: the demo shows made-up traffic so you can see how the report reads. Your own site counts its real visitors here.",
  refused:
    "This is sample data for the demo tour, so it can't be approved, declined or shown to visitors. Delete it, or remove it with the sample-data script.",
} as const;
