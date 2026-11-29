import { z } from "zod";
import { pageRuleSegmentSchema } from "./page-rules.js";

// Growth opportunities (PRD 65): what to test next and why, ranked on the
// server from the site's own traffic and test history. No model runs on the
// server; an agent reads the list (get_growth_opportunities) and drafts the
// test with the existing tools, under each tool's Off / Approval / On mode.
export const opportunityLimits = {
  // Days of page views and sign-ups each page is measured over.
  days: 30,
  // Visitors a page needs in that window before it is suggested.
  minVisitors: 100,
  // A page converting below this share of the site's median is weak.
  weakShare: 0.5,
  // Pages with traffic needed before there is a median to compare with.
  medianPages: 3,
  // Finished tests looked back over for learnings.
  learningDays: 90,
  // Chance to be best a variant needs to count as leading.
  leadChance: 0.8,
  // Items Admin → Experiments shows before "Show all".
  shown: 5,
  // Items the list returns at most.
  max: 50,
} as const;

// ship_winner: a finished test's winner isn't on the page yet.
// leading_variant: a test stopped with a variant clearly ahead, not applied.
// audience: one audience preferred a variant the whole test didn't pick.
// weak_page: a page with traffic converting well below the site's median.
// untested_page: a page with traffic that has never been tested.
// retry_test: a test stopped without a winner on a page that still has
// the traffic for a bolder one.
export const opportunityKindSchema = z.enum([
  "ship_winner",
  "leading_variant",
  "audience",
  "weak_page",
  "untested_page",
  "retry_test",
]);
export type OpportunityKind = z.infer<typeof opportunityKindSchema>;

export const opportunityKindLabel: Record<OpportunityKind, string> = {
  ship_winner: "Ship the winner",
  leading_variant: "Confirm a leader",
  audience: "Show to an audience",
  weak_page: "Weak conversion",
  untested_page: "Never tested",
  retry_test: "Try a bolder test",
};

/**
 * How much each kind weighs in the score, which is the page's visitors in
 * the window (an audience's share of them for `audience`) times the weight.
 * A weak page's weight grows from 1 at `weakShare` of the median to 2 with
 * no sign-ups: 1 + (1 − rate ÷ (weakShare × median)).
 */
export const opportunityWeights = {
  ship_winner: 4,
  leading_variant: 3,
  audience: 2.5,
  weak_page: 1,
  untested_page: 1,
  retry_test: 0.75,
} as const satisfies Record<OpportunityKind, number>;

export const opportunitySchema = z.object({
  // Stable across calls: the kind with the page, test or audience it is about.
  id: z.string(),
  kind: opportunityKindSchema,
  score: z.number(),
  page: z.object({ id: z.string(), title: z.string(), path: z.string() }),
  // The page over the window: unique visitors who viewed it, how many of
  // them signed up afterwards, and that as a rate.
  visitors: z.number().int(),
  conversions: z.number().int(),
  rate: z.number(),
  // The finished test a learning comes from.
  test: z
    .object({
      id: z.string(),
      name: z.string(),
      visitors: z.number().int(),
      conversions: z.number().int(),
      // The winner, the leader, or the audience's leader.
      variant: z
        .object({
          id: z.string(),
          key: z.string(),
          name: z.string(),
          rate: z.number(),
          uplift: z.number().nullable(),
          best: z.number(),
        })
        .nullable(),
      audience: z
        .object({
          segment: pageRuleSegmentSchema,
          value: z.string(),
          // "phones", "search visitors", "visitors in Germany".
          name: z.string(),
          visitors: z.number().int(),
        })
        .nullable(),
    })
    .nullable(),
  // One plain sentence on why it is worth doing.
  reason: z.string(),
  // What to do about it, in a sentence.
  nextStep: z.string(),
  // A ready-to-paste prompt for a connected agent.
  prompt: z.string(),
});
export type Opportunity = z.infer<typeof opportunitySchema>;

export const growthOpportunitiesSchema = z.object({
  days: z.number().int(),
  minVisitors: z.number().int(),
  // The median conversion rate over pages with enough visitors; null with
  // fewer than `medianPages` of them.
  siteRate: z.number().nullable(),
  pagesWithTraffic: z.number().int(),
  // Best first.
  opportunities: z.array(opportunitySchema),
});
export type GrowthOpportunities = z.infer<typeof growthOpportunitiesSchema>;
