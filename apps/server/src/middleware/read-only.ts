import {
  exportsPeople,
  isReadOnly,
  isSampleData,
  readOnlyMessage,
} from "@repo/contracts";
import { createMiddleware } from "hono/factory";
import { HTTPException } from "hono/http-exception";
import type { AppEnv } from "../lib/context.js";
import {
  hiddenInDemo,
  maskEmail,
  type Privacy,
  privacyFor,
} from "../lib/demo-privacy.js";
import { requestSession } from "../lib/request-session.js";
import type { Auth } from "../modules/auth/auth.js";

const safeMethods = new Set(["GET", "HEAD", "OPTIONS"]);
// Requests whose JSON answer a read-only account gets masked.
const answered = new Set(["GET", "POST"]);

// Writes a read-only account may still make. None changes the account's
// data: signing in and out, choosing the active organisation (session
// state), experiment assignment and goals and analytics events (where a
// viewer counts as the signed-out visitor it is on the public site, with
// no account on what's stored: experiments/routes.ts, analytics/routes.ts),
// the conversion query, which only reads, a coded page's lock check (PRD
// 94), which only reads, and agent tools, which refuse tools that write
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
  // Admin → Live's beat (PRD 141): an `engagement` event, as above.
  /^\/api\/events\/beat$/,
  /^\/api\/site\/lock-check$/,
  /^\/api\/admin\/analytics\/conversion$/,
  // The email design's preview and the post editor's email (PRD 145),
  // which only draw an email.
  /^\/api\/admin\/email\/design\/preview$/,
  /^\/api\/admin\/newsletter\/email-preview$/,
  // An automation email's preview in Design (PRD 146), which only draws.
  /^\/api\/admin\/automations\/email-preview$/,
  // The email editor's cards (PRD 146), looked up to draw them.
  /^\/api\/admin\/email\/cards$/,
  // An account email's draft drawn on the canvas (PRD 146, part C).
  /^\/api\/admin\/email\/templates\/[^/]+\/design\/preview$/,
  /^\/api\/mcp$/,
  /^\/api\/agent\/tools\/[^/]+$/,
];

// Reads a read-only account may not make (PRD 114): the exports that carry
// people's details whole (`csvExports.people` in the contracts; an export of
// content, like the glossary, is a read like any other), and the files
// visitors send with a form. Every other read masks real people for them
// instead.
const formFile = /^\/api\/admin\/forms\/[^/]+\/files\/[^/]+$/;
const refusedRead = (path: string) =>
  exportsPeople(path) || formFile.test(path);

// What anyone signed out can do on the public site (PRD 106): send a
// form, join the newsletter, give an email for a members' read or a
// download, fill a basket and check out, unlock a page, answer the cookie
// banner, and the site's own measuring. Someone who opened the read-only
// demo from a feature page's Try it is still a visitor here, so a viewer
// makes these as a signed-out visitor would: the request's session is
// dropped, and nothing lands on the shared account (no account email on an
// answer, no basket or unlock kept against it). None reaches admin data.
// What only an account does (a course's progress, the community, a
// paywall's checkout, the account's own email settings) stays refused.
const visitorWrites = [
  /^\/api\/forms\/[^/]+\/(submissions|files)$/,
  /^\/api\/audience\/(subscribe|confirm|resubscribe|contact|unsubscribe|unsubscribe\/one-click|downloads\/(request|open)|tools\/email)$/,
  // A community email's "turn these off" link: its token says whose.
  /^\/api\/community\/email\/(unsubscribe|unsubscribe\/one-click)$/,
  // A review request's "stop these" link (PRD 129): its token says whose.
  /^\/api\/reviews\/requests(\/one-click)?$/,
  // A newsletter email's poll link (PRD 120): its token says whose vote.
  /^\/api\/newsletter\/poll-votes$/,
  // An automation email's "stop these emails" link (PRD 123): its token
  // says whose.
  /^\/api\/automations\/(unsubscribe|unsubscribe\/one-click)$/,
  /^\/api\/site\/(paywall-email|consent|personalise)$/,
  /^\/api\/pages\/unlock$/,
  /^\/api\/store\/cart\/(items|items\/[^/]+|note|fix|discount)$/,
  /^\/api\/store\/checkout$/,
  /^\/api\/store\/meta\/events$/,
  /^\/api\/affiliates\/visits$/,
  /^\/api\/vitals$/,
  // The support chat (PRD 140): someone in the demo writes as a visitor,
  // with a file if they like, says they're typing, can ask for a person
  // instead of the agent (PRD 142) and rates a resolved conversation
  // (PRD 143).
  /^\/api\/support\/(messages|read|contact|typing|person|attachments|rating)$/,
  // An unlisted tab saying it's open (PRD 141): counted, nothing stored.
  /^\/api\/presence$/,
  // The bubble taking a hello the team said from Live (PRD 141, part B),
  // as a visitor.
  /^\/api\/support\/hello$/,
  // A video's view (PRD 132), kept by the visitor cookie alone.
  /^\/api\/videos\/views$/,
];

/** Whether a write is one anyone signed out can make on the public site. */
export const isVisitorWrite = (path: string) =>
  visitorWrites.some((pattern) => pattern.test(path));

/**
 * Refuses every other write from a read-only account ("viewer"), and the
 * reads above, and makes a viewer's public visitor writes as a signed-out
 * visitor.
 */
export function readOnlyAccounts(auth: Auth) {
  return createMiddleware<AppEnv>(async (c, next) => {
    if (!c.req.header("cookie")) return next();
    const path = c.req.path;
    if (safeMethods.has(c.req.method)) {
      if (!refusedRead(path)) return next();
    } else if (allowed.some((pattern) => pattern.test(path))) return next();
    const session = await requestSession(c, auth);
    if (!isReadOnly(session?.user.role)) return next();
    if (isVisitorWrite(path)) {
      // Every later read of the session (the route's, the audit's) sees
      // none.
      c.set("requestSession", null);
      return next();
    }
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

/**
 * One of Better Auth's organisation or admin answers as a read-only account
 * reads it (PRD 114), masked the way the admin panel masks the same rows:
 * other people's names become initials and their addresses are masked, an
 * organisation that isn't the demo's reads by its initials, and a ban
 * reason or an organisation's metadata is hidden. Sample rows and the
 * viewer itself read whole, and so does an invitation to the viewer's own
 * address.
 */
export function maskedAuthRead(
  value: unknown,
  privacy: Privacy,
  ownEmail: string,
): unknown {
  if (Array.isArray(value))
    return value.map((item) => maskedAuthRead(item, privacy, ownEmail));
  if (typeof value === "string") return privacy.emailsIn(value);
  if (!value || typeof value !== "object") return value;
  const row = value as Record<string, unknown>;
  const id = typeof row.id === "string" ? row.id : null;
  const of = (key: string) =>
    typeof row[key] === "string" ? (row[key] as string) : null;
  const out: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(row)) {
    // Free-form JSON its owner fills: hidden whole, keys and all.
    if (key === "metadata") {
      out[key] =
        item === null || item === undefined || item === "" || privacy.shows(id)
          ? item
          : hiddenInDemo;
      continue;
    }
    if (typeof item !== "string") {
      out[key] = maskedAuthRead(item, privacy, ownEmail);
      continue;
    }
    switch (key) {
      case "email":
        // An invitation's address is the invitee's, not its own id's.
        out[key] =
          "inviterId" in row
            ? isSampleData(id) || item.toLowerCase() === ownEmail.toLowerCase()
              ? item
              : maskEmail(item)
            : privacy.email(item, id);
        break;
      case "name":
        out[key] = privacy.name(item, id);
        break;
      case "slug":
        out[key] = privacy.email(item, id);
        break;
      case "image":
      case "logo":
        out[key] = privacy.shows(id) ? item : null;
        break;
      case "banReason":
        out[key] = privacy.text(item, id);
        break;
      case "inviterEmail":
        out[key] = privacy.email(item, of("inviterId"));
        break;
      case "organizationName":
        out[key] = privacy.name(item, of("organizationId"));
        break;
      case "organizationSlug":
        out[key] = privacy.email(item, of("organizationId"));
        break;
      default:
        out[key] = privacy.emailsIn(item);
    }
  }
  return out;
}

/**
 * Better Auth's organisation and admin answers for a read-only account
 * (PRD 114): its members, invitations and organisations hold real people.
 * Better Auth still answers and decides who may read what; this only masks
 * what comes back. That covers the writes a read-only account may make
 * here too (`allowed` above): choosing the active organisation answers
 * with the organisation.
 */
export function readOnlyAuthReads(auth: Auth) {
  return createMiddleware<AppEnv>(async (c, next) => {
    await next();
    if (!answered.has(c.req.method) || c.res.status !== 200) return;
    if (!c.res.headers.get("content-type")?.includes("application/json"))
      return;
    const session = await requestSession(c, auth);
    if (!session || !isReadOnly(session.user.role)) return;
    const body = await c.res.json();
    const headers = new Headers(c.res.headers);
    headers.delete("content-length");
    c.res = new Response(
      JSON.stringify(
        maskedAuthRead(body, privacyFor(session.user), session.user.email),
      ),
      { status: 200, headers },
    );
  });
}
