import { type FlagEvaluationContext, flagKeySchema } from "@repo/contracts";
import { and, type Database, eq, schema } from "@repo/db";
import type { Context } from "hono";
import { createMiddleware } from "hono/factory";
import { HTTPException } from "hono/http-exception";
import type { AppEnv } from "../../lib/context.js";
import { requestSession } from "../../lib/request-session.js";
import type { Auth } from "../auth/auth.js";
import { organizationSubscriptions } from "../billing/queries.js";
import type { Flags } from "./service.js";

/**
 * Resolves the caller's flag evaluation context (userId, active verified
 * organizationId, and that organisation's live plan via billing).
 * Safe for public/unauthenticated routes: returns all nulls when signed out.
 */
export async function resolveFlagContext(
  c: Context,
  auth: Auth,
  db: Database,
): Promise<FlagEvaluationContext> {
  const session = await requestSession(c as unknown as Context<AppEnv>, auth);
  if (!session) {
    return { userId: null, organizationId: null, plan: null };
  }
  const userId = session.user.id;
  const activeOrgId = session.session.activeOrganizationId ?? null;
  if (!activeOrgId) {
    return { userId, organizationId: null, plan: null };
  }
  const [membership] = await db
    .select({ id: schema.member.id })
    .from(schema.member)
    .where(
      and(
        eq(schema.member.organizationId, activeOrgId),
        eq(schema.member.userId, userId),
      ),
    )
    .limit(1);
  if (!membership) {
    return { userId, organizationId: null, plan: null };
  }
  const { plan } = await organizationSubscriptions(db, activeOrgId);
  return { userId, organizationId: activeOrgId, plan };
}

/**
 * Server helper to check whether a runtime feature flag is enabled for the
 * current HTTP request's session, active organisation, and billing plan.
 */
export async function isFlagEnabled(
  c: Context,
  flags: Pick<Flags, "isEnabled">,
  auth: Auth,
  db: Database,
  key: string,
): Promise<boolean> {
  const ctx = await resolveFlagContext(c, auth, db);
  return flags.isEnabled(key, ctx);
}

export type RequireFlagOptions = {
  /** HTTP status returned when the flag is disabled (404 by default, or 403). */
  status?: 403 | 404;
  message?: string;
};

/**
 * Hono middleware that gates any server route behind a runtime feature flag.
 * Returns 404 (or 403 if configured) with `FEATURE_DISABLED` when off.
 */
export function requireFlag(
  flags: Pick<Flags, "isEnabled">,
  auth: Auth,
  db: Database,
  key: string,
  options: RequireFlagOptions = {},
) {
  const parsed = flagKeySchema.safeParse(key);
  if (!parsed.success) {
    throw new Error(
      `requireFlag: "${key}" is not a valid flag key (${parsed.error.issues[0]?.message ?? "invalid format"})`,
    );
  }
  const status = options.status ?? 404;
  const message = options.message ?? "This feature is not enabled";
  return createMiddleware<AppEnv>(async (c, next) => {
    const enabled = await isFlagEnabled(c, flags, auth, db, parsed.data);
    if (!enabled) {
      throw new HTTPException(status, {
        message,
        cause: { code: "FEATURE_DISABLED" },
      });
    }
    await next();
  });
}
