/*
 * Password-protected pages (PRD 80, part C). A visitor who gives a page's
 * password gets a cookie for that page: an expiry and an HMAC over the page,
 * the expiry and the stored hash, so changing the password signs everyone
 * out. Hashing is Better Auth's (scrypt); nothing here is a sign-in.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { opensAdmin, pagePasswordLimits } from "@repo/contracts";
import { getSessionCookie } from "better-auth/cookies";
import { verifyPassword } from "better-auth/crypto";
import type { Context } from "hono";
import { getCookie, setCookie } from "hono/cookie";
import type { AppEnv } from "../../lib/context.js";
import { requestSession } from "../../lib/request-session.js";
import type { Auth } from "../auth/auth.js";

/** A protected page: its id and its password's hash. */
export type PageGate = { id: string; passwordHash: string };
/** Whether this visitor may see a protected page. */
export type PageAllows = (gate: PageGate) => Promise<boolean>;

export const pagePasswordMatches = (gate: PageGate, password: string) =>
  verifyPassword({ hash: gate.passwordHash, password }).catch(() => false);

/**
 * True when the page asks for a password this visitor hasn't given. With no
 * `allows`, every protected page is locked.
 */
export const locks = async (
  page: { id: string; passwordHash: string | null },
  allows?: PageAllows,
) =>
  page.passwordHash !== null &&
  !(await allows?.({ id: page.id, passwordHash: page.passwordHash }));

// The cookie that lets a visitor back into one page.
const passPrefix = "page_pass_";
const passMaxAge = pagePasswordLimits.days * 86_400;

const signature = (secret: string, gate: PageGate, expires: number) =>
  createHmac("sha256", secret)
    .update(`page-pass:${gate.id}:${expires}:${gate.passwordHash}`)
    .digest("base64url");

// True when the value (`<expires>.<signature>`) was signed for this page and
// password and is current.
function validPass(secret: string, gate: PageGate, value: string | undefined) {
  const [exp, sig] = value?.split(".") ?? [];
  const expires = Number(exp);
  if (!sig || !Number.isInteger(expires)) return false;
  if (expires * 1000 < Date.now()) return false;
  const expected = Buffer.from(signature(secret, gate, expires));
  const given = Buffer.from(sig);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

/**
 * Who may see a protected page: a visitor holding its cookie, and anyone
 * who can open the admin panel (they can read it in the editor anyway).
 */
export function pageAccess({
  auth,
  secret,
  secure,
}: {
  auth: Auth;
  secret: string;
  /** Sends the cookie over HTTPS only (production). */
  secure: boolean;
}) {
  return {
    async allows(c: Context<AppEnv>, gate: PageGate) {
      if (validPass(secret, gate, getCookie(c, passPrefix + gate.id)))
        return true;
      const session = await requestSession(c, auth);
      return opensAdmin(session?.user.role);
    },
    /**
     * False when the request holds nothing that could open any page: no
     * page's cookie and no session. Checks cookies only, so it's free.
     */
    mayAllow(c: Context<AppEnv>) {
      return (
        getSessionCookie(c.req.raw.headers) !== null ||
        Object.keys(getCookie(c)).some((name) => name.startsWith(passPrefix))
      );
    },
    /** Lets this visitor into the page for a week. */
    admit(c: Context, gate: PageGate) {
      const expires = Math.floor(Date.now() / 1000) + passMaxAge;
      setCookie(
        c,
        passPrefix + gate.id,
        `${expires}.${signature(secret, gate, expires)}`,
        {
          httpOnly: true,
          sameSite: "Lax",
          secure,
          path: "/",
          maxAge: passMaxAge,
        },
      );
    },
  };
}
export type PageAccess = ReturnType<typeof pageAccess>;
