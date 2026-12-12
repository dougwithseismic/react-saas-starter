import { randomUUID } from "node:crypto";
import {
  evaluateFlag,
  evaluateFlags,
  type FeatureFlag,
  type FeatureFlagInput,
  type FeatureFlagList,
  type FeatureFlagUpdate,
  type FlagEvaluationContext,
  type PlanId,
  planIdSchema,
} from "@repo/contracts";
import { asc, type Database, eq, schema } from "@repo/db";
import { HTTPException } from "hono/http-exception";

export type FlagServiceOptions = {
  /** Cache TTL in milliseconds (0 disables caching, used in tests). */
  cacheMs?: number;
  now?: () => number;
};

type FlagRow = typeof schema.featureFlags.$inferSelect;

function dedupeStrings(values: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of values) {
    const trimmed = raw.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
  }
  return out;
}

function dedupePlans(values: readonly PlanId[]): PlanId[] {
  const seen = new Set<PlanId>();
  const out: PlanId[] = [];
  for (const value of values) {
    if (seen.has(value)) continue;
    seen.add(value);
    out.push(value);
  }
  return out;
}

function parsePlans(values: readonly string[]): PlanId[] {
  const out: PlanId[] = [];
  for (const raw of values) {
    const parsed = planIdSchema.safeParse(raw);
    if (parsed.success) out.push(parsed.data);
  }
  return out;
}

function toDto(row: FlagRow): FeatureFlag {
  return {
    id: row.id,
    key: row.key,
    name: row.name,
    description: row.description,
    enabled: row.enabled,
    rolloutPercent: row.rolloutPercent,
    plans: parsePlans(row.plans),
    allowOrganizations: [...row.allowOrganizations],
    denyOrganizations: [...row.denyOrganizations],
    allowUsers: [...row.allowUsers],
    denyUsers: [...row.denyUsers],
    updatedBy: row.updatedBy,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function isUniqueViolation(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const code = (error as { code?: unknown }).code;
  if (code === "23505") return true;
  const cause = (error as { cause?: unknown }).cause;
  return Boolean(
    cause &&
      typeof cause === "object" &&
      (cause as { code?: unknown }).code === "23505",
  );
}

/**
 * Runtime feature flags service (PRD 166).
 * Keeps a short in-memory TTL cache of all flags that invalidates immediately
 * on any create, update, or delete.
 */
export function createFlags(db: Database, options: FlagServiceOptions = {}) {
  const cacheMs = options.cacheMs ?? 15_000;
  const now = options.now ?? (() => Date.now());
  let cached: { flags: FeatureFlag[]; expiresAt: number } | null = null;
  let inflight: Promise<FeatureFlag[]> | null = null;

  function forget() {
    cached = null;
  }

  async function loadAll(): Promise<FeatureFlag[]> {
    const currentTime = now();
    if (cacheMs > 0 && cached && currentTime < cached.expiresAt) {
      return cached.flags;
    }
    if (inflight) return inflight;
    inflight = db
      .select()
      .from(schema.featureFlags)
      .orderBy(asc(schema.featureFlags.key))
      .then((rows) => {
        const flags = rows.map(toDto);
        if (cacheMs > 0) {
          cached = { flags, expiresAt: now() + cacheMs };
        }
        return flags;
      })
      .finally(() => {
        inflight = null;
      });
    return inflight;
  }

  async function list(): Promise<FeatureFlagList> {
    return { flags: await loadAll() };
  }

  async function get(key: string): Promise<FeatureFlag | null> {
    const flags = await loadAll();
    return flags.find((flag) => flag.key === key) ?? null;
  }

  async function create(
    input: FeatureFlagInput,
    actorId: string | null = null,
  ): Promise<FeatureFlag> {
    const timestamp = new Date(now());
    try {
      const [row] = await db
        .insert(schema.featureFlags)
        .values({
          id: `flag_${randomUUID()}`,
          key: input.key.trim(),
          name: input.name.trim(),
          description: input.description.trim(),
          enabled: input.enabled,
          rolloutPercent: input.rolloutPercent,
          plans: dedupePlans(input.plans),
          allowOrganizations: dedupeStrings(input.allowOrganizations),
          denyOrganizations: dedupeStrings(input.denyOrganizations),
          allowUsers: dedupeStrings(input.allowUsers),
          denyUsers: dedupeStrings(input.denyUsers),
          updatedBy: actorId,
          createdAt: timestamp,
          updatedAt: timestamp,
        })
        .returning();
      forget();
      if (!row) {
        throw new HTTPException(500, {
          message: "Failed to create feature flag",
        });
      }
      return toDto(row);
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new HTTPException(409, {
          message: `A feature flag with key "${input.key}" already exists`,
          cause: { code: "CONFLICT" },
        });
      }
      throw error;
    }
  }

  async function update(
    key: string,
    input: FeatureFlagUpdate,
    actorId: string | null = null,
  ): Promise<FeatureFlag> {
    const patch: Partial<typeof schema.featureFlags.$inferInsert> = {
      updatedBy: actorId,
      updatedAt: new Date(now()),
    };
    if (input.name !== undefined) patch.name = input.name.trim();
    if (input.description !== undefined)
      patch.description = input.description.trim();
    if (input.enabled !== undefined) patch.enabled = input.enabled;
    if (input.rolloutPercent !== undefined)
      patch.rolloutPercent = input.rolloutPercent;
    if (input.plans !== undefined) patch.plans = dedupePlans(input.plans);
    if (input.allowOrganizations !== undefined)
      patch.allowOrganizations = dedupeStrings(input.allowOrganizations);
    if (input.denyOrganizations !== undefined)
      patch.denyOrganizations = dedupeStrings(input.denyOrganizations);
    if (input.allowUsers !== undefined)
      patch.allowUsers = dedupeStrings(input.allowUsers);
    if (input.denyUsers !== undefined)
      patch.denyUsers = dedupeStrings(input.denyUsers);

    const [row] = await db
      .update(schema.featureFlags)
      .set(patch)
      .where(eq(schema.featureFlags.key, key))
      .returning();
    if (!row) {
      throw new HTTPException(404, { message: "Feature flag not found" });
    }
    forget();
    return toDto(row);
  }

  async function remove(key: string): Promise<{ deleted: true }> {
    const [row] = await db
      .delete(schema.featureFlags)
      .where(eq(schema.featureFlags.key, key))
      .returning({ id: schema.featureFlags.id });
    if (!row) {
      throw new HTTPException(404, { message: "Feature flag not found" });
    }
    forget();
    return { deleted: true };
  }

  async function evaluateAll(
    context: FlagEvaluationContext = {},
  ): Promise<Record<string, boolean>> {
    const flags = await loadAll();
    return evaluateFlags(flags, context);
  }

  async function isEnabled(
    key: string,
    context: FlagEvaluationContext = {},
  ): Promise<boolean> {
    const flags = await loadAll();
    const flag = flags.find((each) => each.key === key);
    if (!flag) return false;
    return evaluateFlag(flag, context);
  }

  return {
    list,
    get,
    create,
    update,
    remove,
    evaluateAll,
    isEnabled,
    forget,
  };
}

export type Flags = ReturnType<typeof createFlags>;
