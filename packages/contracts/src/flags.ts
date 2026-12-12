import { z } from "zod";
import { type PlanId, planIdSchema } from "./billing.js";

/**
 * Runtime feature flags & gradual rollouts (PRD 166).
 *
 * Keys are lowercase slugs used directly in code (`useFlag("new_editor")`,
 * `isFlagEnabled("billing.v2")`, `requireFlag("beta-api")`).
 */
export const flagKeyPattern = /^[a-z0-9][a-z0-9._-]{1,63}$/;

export const flagKeySchema = z
  .string()
  .trim()
  .regex(
    flagKeyPattern,
    "Use 2–64 lowercase letters, digits, dots, underscores or hyphens, starting with a letter or digit",
  );

const flagTargetIdListSchema = z
  .array(z.string().trim().min(1).max(128))
  .max(500);

export const featureFlagSchema = z.object({
  id: z.string(),
  key: flagKeySchema,
  name: z.string().trim().min(1).max(120),
  description: z.string().max(500),
  enabled: z.boolean(),
  rolloutPercent: z.number().int().min(0).max(100),
  plans: z.array(planIdSchema),
  allowOrganizations: z.array(z.string()),
  denyOrganizations: z.array(z.string()),
  allowUsers: z.array(z.string()),
  denyUsers: z.array(z.string()),
  updatedBy: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type FeatureFlag = z.infer<typeof featureFlagSchema>;

export const featureFlagInputSchema = z.object({
  key: flagKeySchema,
  name: z.string().trim().min(1, "Enter a name").max(120),
  description: z.string().trim().max(500).default(""),
  enabled: z.boolean().default(false),
  rolloutPercent: z.number().int().min(0).max(100).default(100),
  plans: z.array(planIdSchema).max(20).default([]),
  allowOrganizations: flagTargetIdListSchema.default([]),
  denyOrganizations: flagTargetIdListSchema.default([]),
  allowUsers: flagTargetIdListSchema.default([]),
  denyUsers: flagTargetIdListSchema.default([]),
});
export type FeatureFlagInput = z.infer<typeof featureFlagInputSchema>;

export const featureFlagUpdateSchema = z.object({
  name: z.string().trim().min(1, "Enter a name").max(120).optional(),
  description: z.string().trim().max(500).optional(),
  enabled: z.boolean().optional(),
  rolloutPercent: z.number().int().min(0).max(100).optional(),
  plans: z.array(planIdSchema).max(20).optional(),
  allowOrganizations: flagTargetIdListSchema.optional(),
  denyOrganizations: flagTargetIdListSchema.optional(),
  allowUsers: flagTargetIdListSchema.optional(),
  denyUsers: flagTargetIdListSchema.optional(),
});
export type FeatureFlagUpdate = z.infer<typeof featureFlagUpdateSchema>;

export const featureFlagListSchema = z.object({
  flags: z.array(featureFlagSchema),
});
export type FeatureFlagList = z.infer<typeof featureFlagListSchema>;

export const evaluatedFlagsSchema = z.object({
  flags: z.record(z.string(), z.boolean()),
});
export type EvaluatedFlags = z.infer<typeof evaluatedFlagsSchema>;

export type FlagEvaluationTarget = Pick<
  FeatureFlag,
  | "key"
  | "enabled"
  | "rolloutPercent"
  | "plans"
  | "allowOrganizations"
  | "denyOrganizations"
  | "allowUsers"
  | "denyUsers"
>;

export type FlagEvaluationContext = {
  userId?: string | null;
  organizationId?: string | null;
  plan?: PlanId | null;
};

/**
 * Deterministic rollout bucket (`0..99`) for a flag key and subject id.
 * Uses 32-bit FNV-1a with a Murmur3 avalanche finalizer so sequential IDs
 * (`org-1`, `org-2`, …) spread uniformly across all 100 buckets.
 */
export function flagRolloutBucket(key: string, subject: string): number {
  const input = `${key}:${subject}`;
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  hash ^= hash >>> 16;
  hash = Math.imul(hash, 0x85ebca6b);
  hash ^= hash >>> 13;
  hash = Math.imul(hash, 0xc2b2ae35);
  hash ^= hash >>> 16;
  return (hash >>> 0) % 100;
}

/**
 * Pure, deterministic evaluation for a runtime feature flag.
 *
 * Precedence:
 * 1. Kill switch: `!flag.enabled` -> `false`
 * 2. Explicit deny: `userId` in `denyUsers` or `organizationId` in `denyOrganizations` -> `false`
 * 3. Explicit allow: `userId` in `allowUsers` or `organizationId` in `allowOrganizations` -> `true`
 * 4. Plan targeting: non-empty `flag.plans` requires matching `context.plan`
 * 5. Rollout bounds: `>= 100` -> `true`, `<= 0` -> `false`
 * 6. Deterministic percentage bucket `0..99` of `${flag.key}:${organizationId ?? userId ?? "anon"}` < `rolloutPercent`
 */
export function evaluateFlag(
  flag: FlagEvaluationTarget,
  context: FlagEvaluationContext = {},
): boolean {
  if (!flag.enabled) return false;
  const userId = context.userId ?? null;
  const organizationId = context.organizationId ?? null;
  if (userId && flag.denyUsers.includes(userId)) return false;
  if (organizationId && flag.denyOrganizations.includes(organizationId))
    return false;
  if (userId && flag.allowUsers.includes(userId)) return true;
  if (organizationId && flag.allowOrganizations.includes(organizationId))
    return true;
  if (flag.plans.length > 0) {
    if (!context.plan || !flag.plans.includes(context.plan)) return false;
  }
  if (flag.rolloutPercent >= 100) return true;
  if (flag.rolloutPercent <= 0) return false;
  const subject = organizationId ?? userId ?? "anon";
  return flagRolloutBucket(flag.key, subject) < flag.rolloutPercent;
}

/** Evaluates a set of flags into a `{ [key]: boolean }` map. */
export function evaluateFlags(
  flags: readonly FlagEvaluationTarget[],
  context: FlagEvaluationContext = {},
): Record<string, boolean> {
  const result: Record<string, boolean> = {};
  for (const flag of flags) result[flag.key] = evaluateFlag(flag, context);
  return result;
}
