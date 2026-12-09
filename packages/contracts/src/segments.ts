import { z } from "zod";
import { planIdSchema } from "./billing.js";

/*
 * Segments of people (PRD 123, part B): saved rules about someone (their
 * plan, their tags, what they bought, whether they subscribe), all or any
 * of them. A newsletter send can go to one, and an automation can check one
 * as a condition or a branch. Admin → Automations → Segments edits them.
 * They're people by address; the newsletter's own `Segment` (an audience
 * and topics) narrows a send before this does. See
 * docs/handbook/38-automations.md.
 */

export const segmentLimits = {
  nameMax: 80,
  descriptionMax: 300,
  conditions: 10,
  tagMax: 40,
  /** "Bought in the last N days": the longest N. */
  boughtDays: 3650,
} as const;

/** A tag: lower-case letters, digits and dashes, like `paid-customer`. */
export const personTagSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(1, "Name the tag")
  .max(segmentLimits.tagMax)
  .regex(
    /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
    "Use lower-case letters, numbers and dashes, like paid-customer",
  );

const boughtFields = {
  /** A store product's slug; null for anything. */
  product: z.string().min(1).max(200).nullable(),
  /** Within the last this many days; null for ever. */
  days: z.number().int().min(1).max(segmentLimits.boughtDays).nullable(),
};

/**
 * What can be true of a person, by their address, with or without an
 * account. Automations' conditions add more about the run itself.
 */
export const personConditionOptions = [
  /** Their best plan, across their organisations, is one of these. */
  z.object({
    type: z.literal("plan"),
    plans: z.array(planIdSchema).min(1, "Pick at least one plan"),
  }),
  z.object({ type: z.literal("has_tag"), tag: personTagSchema }),
  z.object({ type: z.literal("lacks_tag"), tag: personTagSchema }),
  /** A confirmed newsletter subscriber. */
  z.object({ type: z.literal("subscribed") }),
  /** A paid store order to their address, not refunded. */
  z.object({ type: z.literal("bought"), ...boughtFields }),
  z.object({ type: z.literal("not_bought"), ...boughtFields }),
] as const;

export const personConditionSchema = z.discriminatedUnion(
  "type",
  personConditionOptions,
);
export type PersonCondition = z.infer<typeof personConditionSchema>;
export type PersonConditionType = PersonCondition["type"];

export const personConditionLabels: Record<PersonConditionType, string> = {
  plan: "Their plan is",
  has_tag: "They have the tag",
  lacks_tag: "They don't have the tag",
  subscribed: "They subscribe to the newsletter",
  bought: "They bought",
  not_bought: "They haven't bought",
};

export const segmentMatches = ["all", "any"] as const;
export type SegmentMatch = (typeof segmentMatches)[number];

export const peopleSegmentRulesSchema = z.object({
  match: z.enum(segmentMatches),
  conditions: z
    .array(personConditionSchema)
    .min(1, "Add a rule")
    .max(segmentLimits.conditions),
});
export type PeopleSegmentRules = z.infer<typeof peopleSegmentRulesSchema>;

export const peopleSegmentInputSchema = z.object({
  name: z.string().trim().min(1, "Name the segment").max(segmentLimits.nameMax),
  description: z.string().trim().max(segmentLimits.descriptionMax).default(""),
  rules: peopleSegmentRulesSchema,
  /** The `updatedAt` the admin saw; a save since then is refused. */
  baseUpdatedAt: z.string().optional(),
});
export type PeopleSegmentInput = z.infer<typeof peopleSegmentInputSchema>;

const usedBySchema = z.object({
  automations: z.array(z.object({ id: z.string(), name: z.string() })),
  /** Posts not sent yet. */
  posts: z.array(z.object({ id: z.string(), title: z.string() })),
  /** Campaigns not sent yet (PRD 145, part C). */
  campaigns: z.array(z.object({ id: z.string(), title: z.string() })),
});

export const peopleSegmentSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string(),
  rules: peopleSegmentRulesSchema,
  /** An admin, by name; null once they're gone. */
  updatedBy: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
  /** What uses it; while anything does, it can't be deleted. */
  usedBy: usedBySchema,
});
export type PeopleSegment = z.infer<typeof peopleSegmentSchema>;

export const peopleSegmentOptionsSchema = z.object({
  plans: z.array(z.object({ id: planIdSchema, name: z.string() })),
  products: z.array(z.object({ slug: z.string(), title: z.string() })),
  /** Tags in use, by automations or on people. */
  tags: z.array(z.string()),
});
export type PeopleSegmentOptions = z.infer<typeof peopleSegmentOptionsSchema>;

export const peopleSegmentListSchema = z.object({
  segments: z.array(peopleSegmentSchema),
  options: peopleSegmentOptionsSchema,
});
export type PeopleSegmentList = z.infer<typeof peopleSegmentListSchema>;

/** Who a segment's rules match now. */
export const peopleSegmentCountSchema = z.object({
  /** Confirmed newsletter subscribers, and how many of them match. */
  subscribers: z.number().int(),
  subscribersMatching: z.number().int(),
  /** Accounts with a confirmed address, and how many match. */
  accounts: z.number().int(),
  accountsMatching: z.number().int(),
});
export type PeopleSegmentCount = z.infer<typeof peopleSegmentCountSchema>;

/** A rule in words: "Their plan is Pro or Team", "They bought anything". */
export function personConditionText(
  condition: PersonCondition,
  names: {
    plan: (id: string) => string;
    product: (slug: string) => string;
  },
) {
  const label = personConditionLabels[condition.type];
  switch (condition.type) {
    case "plan":
      return `${label} ${condition.plans.map(names.plan).join(" or ")}`;
    case "has_tag":
    case "lacks_tag":
      return `${label} ${condition.tag}`;
    case "bought":
    case "not_bought": {
      const what = condition.product
        ? names.product(condition.product)
        : "anything";
      const when = condition.days
        ? ` in the last ${condition.days} day${condition.days === 1 ? "" : "s"}`
        : "";
      return `${label} ${what}${when}`;
    }
    default:
      return label;
  }
}
