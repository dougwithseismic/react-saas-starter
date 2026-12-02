import { isReadOnly, readOnlyMessage } from "@repo/contracts";
import { createMiddleware } from "hono/factory";
import { HTTPException } from "hono/http-exception";
import type { AppEnv } from "../lib/context.js";
import { requestSession } from "../lib/request-session.js";
import type { Auth } from "../modules/auth/auth.js";

const safeMethods = new Set(["GET", "HEAD", "OPTIONS"]);

// Writes a read-only account may still make. None changes stored data:
// signing in and out, choosing the active organisation (session state),
// experiment assignment and goals (viewers count as admins there, so nothing
// is recorded), analytics events (not stored for them either) and the
// conversion query, which only reads, a coded page's lock check (PRD 94),
// which only reads, and agent tools, which refuse tools that write
// themselves.
// Signing in covers every method: email, magic link and social (sign-in/*),
// a provider's form-post callback, a passkey, and the second factor during
// sign-in. Switching between signed-in accounts touches sessions only.
// Enabling 2FA, adding a passkey and linking an account stay refused: on the
// shared demo login they would lock every other visitor out.
const allowed = [
  /^\/api\/auth\/sign-in\//,
  /^\/api\/auth\/sign-out$/,
  /^\/api\/auth\/callback\/[^/]+$/,
  /^\/api\/auth\/passkey\/verify-authentication$/,
  /^\/api\/auth\/two-factor\/verify-(totp|backup-code|otp)$/,
  /^\/api\/auth\/multi-session\/(set-active|revoke)$/,
  /^\/api\/auth\/organization\/set-active$/,
  /^\/api\/auth\/admin\/stop-impersonating$/,
  /^\/api\/experiments\/(assign|convert)$/,
  /^\/api\/events$/,
  /^\/api\/site\/lock-check$/,
  /^\/api\/admin\/analytics\/conversion$/,
  /^\/api\/mcp$/,
  /^\/api\/agent\/tools\/[^/]+$/,
];

// Reads a read-only account may not make (PRD 114): exports, which carry
// people's details whole, and the files visitors send with a form. Every
// other read masks real people for them instead.
const refusedReads = [
  /^\/api\/.+\/export$/,
  /^\/api\/.+\.csv$/,
  /^\/api\/admin\/forms\/[^/]+\/files\/[^/]+$/,
];

/**
 * Refuses every other write from a read-only account ("viewer"), and the
 * reads above.
 */
export function readOnlyAccounts(auth: Auth) {
  return createMiddleware<AppEnv>(async (c, next) => {
    if (!c.req.header("cookie")) return next();
    const path = c.req.path;
    if (safeMethods.has(c.req.method)) {
      if (!refusedReads.some((pattern) => pattern.test(path))) return next();
    } else if (allowed.some((pattern) => pattern.test(path))) return next();
    const session = await requestSession(c, auth);
    if (!isReadOnly(session?.user.role)) return next();
    // Better Auth's client reads `message` from the top level.
    if (path.startsWith("/api/auth/"))
      return c.json({ code: "READ_ONLY", message: readOnlyMessage }, 403);
    throw new HTTPException(403, { message: readOnlyMessage });
  });
}

/**
 * The shared demo login's signed-in devices (PRD 114): every visitor who
 * uses it adds a session, so the list Better Auth answers with holds other
 * people's addresses and browsers. A read-only account gets only the
 * session it's using. Better Auth still answers; this only narrows what
 * comes back.
 */
export function readOnlySessions(auth: Auth) {
  return createMiddleware<AppEnv>(async (c, next) => {
    await next();
    if (c.req.method !== "GET" || c.res.status !== 200) return;
    const session = await requestSession(c, auth);
    if (!session || !isReadOnly(session.user.role)) return;
    const listed = (await c.res.json()) as { id?: string }[];
    const headers = new Headers(c.res.headers);
    headers.delete("content-length");
    c.res = new Response(
      JSON.stringify(
        Array.isArray(listed)
          ? listed.filter((each) => each.id === session.session.id)
          : [],
      ),
      { status: 200, headers },
    );
  });
}
