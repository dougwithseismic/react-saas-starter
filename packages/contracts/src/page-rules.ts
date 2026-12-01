import { z } from "zod";
import { countryCodes, countryName, isCountryCode } from "./countries.js";
import { experimentSegmentLabel } from "./experiments.js";
import { pageContentSchema, sitePaywallSchema } from "./pages.js";

// Personalisation (PRD 49): show a tested variant to one audience without
// running the test. The audiences are the ones the By audience panel reads
// (PRD 44), without "unknown", plus any country (PRD 61), by its code.
export const pageRuleAudiences = {
  device: ["desktop", "phone", "tablet"],
  source: ["search", "social", "direct", "other"],
  country: countryCodes,
} as const;
export const pageRuleSegmentSchema = z.enum(["device", "source", "country"]);
export type PageRuleSegment = z.infer<typeof pageRuleSegmentSchema>;

/** Whether a value is an audience of the segment ("unknown" never is). */
export function isPageRuleAudience(segment: PageRuleSegment, value: string) {
  if (segment === "country") return isCountryCode(value);
  return (pageRuleAudiences[segment] as readonly string[]).includes(value);
}

/** "phones", "search visitors", "visitors in Germany": an audience in a sentence. */
export function pageRuleAudienceName(segment: PageRuleSegment, value: string) {
  if (segment === "device")
    return `${(experimentSegmentLabel[value] ?? value).toLowerCase()}s`;
  if (segment === "country") return `visitors in ${countryName(value)}`;
  return value === "other" ? "visitors from other sites" : `${value} visitors`;
}

export const pageRuleSchema = z.object({
  id: z.string(),
  pageId: z.string(),
  segment: pageRuleSegmentSchema,
  value: z.string(),
  /** The variant's name when the rule was made. */
  label: z.string(),
  experimentId: z.string().nullable(),
  experimentName: z.string().nullable(),
  createdAt: z.string(),
});
export type PageRule = z.infer<typeof pageRuleSchema>;

export const pageRuleListQuerySchema = z.object({
  pageId: z.string().min(1).max(200).optional(),
  experimentId: z.string().min(1).max(200).optional(),
});

export const pageRuleListSchema = z.object({ rules: z.array(pageRuleSchema) });
export type PageRuleList = z.infer<typeof pageRuleListSchema>;

/** Made from a finished page test: this variant, for this audience. */
export const pageRuleCreateSchema = z
  .object({
    experimentId: z.string().min(1).max(200),
    variantId: z.string().min(1).max(200),
    segment: pageRuleSegmentSchema,
    value: z.string().min(1).max(40),
  })
  .refine((input) => isPageRuleAudience(input.segment, input.value), {
    message: "Pick a device, a source or a country",
    path: ["value"],
  });
export type PageRuleCreate = z.infer<typeof pageRuleCreateSchema>;

/** What the browser sends to learn whether a rule matches this visitor. */
export const pagePersonaliseRequestSchema = z.object({
  slug: z.string().max(200),
  /** document.referrer's host, for a first visit with no first touch yet. */
  referrer: z.string().max(253).nullable().optional(),
});
export const pagePersonaliseSchema = z.object({
  ruleId: z.string().nullable(),
  content: pageContentSchema.nullable(),
  // The paywalls its sealed locks show (PRD 94), left out when none.
  paywalls: z.array(sitePaywallSchema).optional(),
});
export type PagePersonalise = z.infer<typeof pagePersonaliseSchema>;
