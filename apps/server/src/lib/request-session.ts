import { fillsDrafts } from "@repo/contracts";
import type { Context } from "hono";
import type { Auth } from "../modules/auth/auth.js";
import type { AppEnv, Session } from "./context.js";

/**
 * The request's Better Auth session, read once and kept on the context so the
 * read-only, step-up, impersonation and audit middleware share one lookup.
 * Requests without a cookie have none.
 */
export async function requestSession(
  c: Context<AppEnv>,
  auth: Auth,
): Promise<Session | null> {
  const cached = c.get("requestSession");
  if (cached !== undefined) return cached;
  const session = c.req.header("cookie")
    ? await auth.api.getSession({ headers: c.req.raw.headers })
    : null;
  c.set("requestSession", session);
  return session;
}

/**
 * The drafts rule (`fillsDrafts`, PRD 156) for this request, for every
 * module whose items have pages: a draft's page (kept by no one) and the
 * page editor's Previewing fill drafts for an admin only. A request
 * without a cookie needs no lookup.
 */
export async function seesDrafts(c: Context<AppEnv>, auth: Auth) {
  return fillsDrafts((await requestSession(c, auth))?.user.role);
}
