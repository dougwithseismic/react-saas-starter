import {
  adminSecurityCodes,
  adminSecurityMessages,
  adminStepUpMinutes,
} from "@repo/contracts";
import { count, type Database, eq, schema } from "@repo/db";
import type { Context } from "hono";
import { createMiddleware } from "hono/factory";
import type { Environment } from "../config/env.js";
import type { AppEnv, Session } from "../lib/context.js";
import { requestSession } from "../lib/request-session.js";
import type { Auth } from "../modules/auth/auth.js";

const safeMethods = new Set(["GET", "HEAD", "OPTIONS"]);

// Admin writes that need a recent passkey sign-in. The conversion query only
// reads; stopping an impersonation must always work; has-permission reads.
const adminWrite = /^\/api\/(auth\/)?admin\//;
const notAdminChanges = [
  /^\/api\/admin\/analytics\/conversion$/,
  // The email editor's cards (PRD 146), a read sent as POST: the canvas
  // looks them up as it opens.
  /^\/api\/admin\/email\/cards$/,
  // A message to an event's attendees (PRD 147, part C2): who it would
  // reach, counted as its audience changes, and its design drawn. Neither
  // writes.
  /^\/api\/admin\/events\/[^/]+\/messages\/(reach|preview)$/,
  // A course import's dry run (PRD 99, part C2) writes nothing.
  /^\/api\/admin\/course-imports\/check$/,
  /^\/api\/auth\/admin\/stop-impersonating$/,
  /^\/api\/auth\/admin\/has-permission$/,
  // The page editor's heartbeat and unread marks (PRD 83) change nothing.
  /^\/api\/admin\/pages\/[^/]+\/presence(\/[^/]+)?$/,
  /^\/api\/admin\/pages\/[^/]+\/comments\/read$/,
  // Unread marks on notes (PRD 111), as on page comments.
  /^\/api\/admin\/design\/annotations\/read$/,
  // Read marks and typing signals in Admin → Support (PRD 140).
  /^\/api\/admin\/support\/conversations\/[^/]+\/(read|typing)$/,
  // An admin's open admin saying so, for the bubble (PRD 141, part B).
  /^\/api\/admin\/support\/here$/,
  // A component's soft lock (PRD 78), as a page's.
  /^\/api\/admin\/components\/[^/]+\/presence(\/[^/]+)?$/,
];
// Passkey management an admin needs a recent passkey for, so a stolen session
// can't swap in its own passkey. An admin's first passkey is the exception:
// Better Auth already asks for a fresh session to register one.
const passkeyChanges =
  /^\/api\/auth\/passkey\/(verify-registration|delete-passkey)$/;

/** True when an admin change at this path needs the passkey step-up. */
export function needsStepUp(method: string, path: string): boolean {
  if (safeMethods.has(method)) return false;
  if (passkeyChanges.test(path)) return true;
  return adminWrite.test(path) && !notAdminChanges.some((p) => p.test(path));
}

/** Whether the session was opened by a passkey within the step-up window. */
export function steppedUp(session: Session, now = Date.now()): boolean {
  const at = session.session.passkeyVerifiedAt;
  if (!at) return false;
  return now - new Date(at).getTime() < adminStepUpMinutes * 60_000;
}

// Better Auth's client reads `code` and `message` from the top level; the
// app's own routes answer the usual error envelope.
function refuse(
  c: Context<AppEnv>,
  key: keyof typeof adminSecurityCodes,
): Response {
  const code = adminSecurityCodes[key];
  const message = adminSecurityMessages[key];
  if (c.req.path.startsWith("/api/auth/"))
    return c.json({ code, message }, 403);
  return c.json(
    { error: { code, message, requestId: c.get("requestId") } },
    403,
  );
}

/**
 * The refusal for an admin's change without a passkey sign-in in the last
 * `adminStepUpMinutes`, or null when it may go ahead (the check is off, or
 * the session isn't an admin's, or it stepped up). Shared by the admin
 * routes' middleware below and the buyer's `requireAdmin` (PRD 105), so
 * both refuse the same way.
 */
export async function stepUpRefusal(
  c: Context<AppEnv>,
  db: Database,
  env: Pick<Environment, "ADMIN_PASSKEY_STEP_UP">,
  session: Session | null,
): Promise<Response | null> {
  if (env.ADMIN_PASSKEY_STEP_UP === "off") return null;
  if (session?.user.role !== "admin") return null;
  if (steppedUp(session)) return null;
  const [row] = await db
    .select({ n: count() })
    .from(schema.passkey)
    .where(eq(schema.passkey.userId, session.user.id));
  const passkeys = row?.n ?? 0;
  if (passkeys > 0) return refuse(c, "passkeyRequired");
  // Registering the first passkey is how an admin gets one.
  if (passkeyChanges.test(c.req.path)) return null;
  return refuse(c, "passkeySetupRequired");
}

/**
 * Refuses an admin's change unless a passkey opened their session in the last
 * `adminStepUpMinutes`. The web app catches the code, asks for the passkey
 * and retries. Signed-out requests and non-admins pass through to the
 * route's own 401 or 403.
 */
export function requirePasskeyStepUp(
  auth: Auth,
  db: Database,
  env: Pick<Environment, "ADMIN_PASSKEY_STEP_UP">,
) {
  return createMiddleware<AppEnv>(async (c, next) => {
    if (env.ADMIN_PASSKEY_STEP_UP === "off") return next();
    // Scoped Admin API keys (PRD 172) enforce domain + destructive scopes and
    // IP allowlists instead of an interactive browser passkey prompt.
    if (c.get("adminApiKey")) return next();
    if (!needsStepUp(c.req.method, c.req.path)) return next();
    const refusal = await stepUpRefusal(
      c,
      db,
      env,
      await requestSession(c, auth),
    );
    return refusal ?? next();
  });
}

// What an admin acting as someone may not do: change how the person signs in,
// delete their account or organisations, touch billing and payouts, or take
// a copy of their data.
const blockedWhileImpersonating = [
  /^\/api\/auth\/change-(password|email)$/,
  /^\/api\/auth\/set-password$/,
  /^\/api\/auth\/delete-user$/,
  /^\/api\/auth\/two-factor\/(enable|disable|generate-backup-codes)$/,
  /^\/api\/auth\/passkey\/(verify-registration|delete-passkey|update-passkey)$/,
  /^\/api\/auth\/(link-social|unlink-account)$/,
  // Access tokens sign in as the person and would outlive the impersonation.
  /^\/api\/auth\/api-key\/(create|update|delete)$/,
  /^\/api\/admin\/api-keys(\/|$)/,
  /^\/api\/auth\/revoke-(session|sessions|other-sessions)$/,
  /^\/api\/auth\/organization\/delete$/,
  /^\/api\/organizations\/[^/]+\/billing\//,
  // Single sign-on decides how the organisation's people sign in.
  /^\/api\/organizations\/[^/]+\/sso(\/|$)/,
  /^\/api\/affiliates\/me\/payout$/,
  // A copy of everything held about the person or their organisation.
  /^\/api\/account\/data-export$/,
  /^\/api\/organizations\/[^/]+\/data-export$/,
];

// What an admin acting as someone may not read either: a copy of their
// data, and their direct messages (PRD 118: admins don't read members'
// messages), in the inbox, live, or pushed to a device. A push
// subscription made while impersonating would keep bringing the member's
// message previews to the admin's device after it ends. The message agent
// tools refuse an impersonation themselves (agent-tools/message-tools.ts).
const readsBlockedWhileImpersonating = [
  /^\/api\/data-exports\/[^/]+\/download$/,
  /^\/api\/community\/messages(\/|$)/,
  /^\/api\/realtime$/,
  /^\/api\/community\/push\/subscriptions$/,
];

/** True when an impersonation session may not make this request. */
export function blockedForImpersonation(method: string, path: string) {
  if (readsBlockedWhileImpersonating.some((pattern) => pattern.test(path)))
    return true;
  if (safeMethods.has(method)) return false;
  return blockedWhileImpersonating.some((pattern) => pattern.test(path));
}

/** Refuses sign-in, billing and deletion changes, and reading messages, from an impersonation. */
export function impersonationGuard(auth: Auth) {
  return createMiddleware<AppEnv>(async (c, next) => {
    if (!blockedForImpersonation(c.req.method, c.req.path)) return next();
    const session = await requestSession(c, auth);
    if (!session?.session.impersonatedBy) return next();
    return refuse(c, "impersonating");
  });
}
