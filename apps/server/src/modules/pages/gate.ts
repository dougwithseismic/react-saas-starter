/*
 * Password-protected pages (PRD 80, parts C and H): the cookies. A page asks
 * for its own password or, without one, for the password of the deepest
 * folder over it (the pages service's `gateFor` says which). A visitor who
 * gives it gets a cookie for that page or that folder: an
 * expiry and an HMAC over the page or folder, the expiry and the stored
 * hash, so changing the password signs everyone out, and a folder's cookie
 * opens only the pages that ask for that folder's password. Hashing is
 * Better Auth's (scrypt); nothing here is a sign-in.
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

/**
 * What a protected page asks for: its own password (`id` is the page's) or
 * its folder's (`id` is the folder, "blog"), with that password's hash.
 */
export type PageGate = {
  scope: "page" | "folder";
  id: string;
  passwordHash: string;
};
/** Whether this visitor may see a protected page. */
export type PageAllows = (gate: PageGate) => Promise<boolean>;

export const pagePasswordMatches = (gate: PageGate, password: string) =>
  verifyPassword({ hash: gate.passwordHash, password }).catch(() => false);

/**
 * True when the page asks for a password this visitor hasn't given. With no
 * `allows`, every protected page is locked.
 */
export const locks = async (gate: PageGate | null, allows?: PageAllows) =>
  gate !== null && !(await allows?.(gate));

// The cookies that let a visitor back into one page or one folder. Both
// start with the same prefix, so `mayAllow` sees either. A folder's slashes
// become dots ("blog/2026" is page_pass_folder.blog.2026): a page id never
// has a dot, and a folder never has a dot of its own.
const passPrefix = "page_pass_";
const passMaxAge = pagePasswordLimits.days * 86_400;
const cookieName = (gate: PageGate) =>
  gate.scope === "page"
    ? passPrefix + gate.id
    : `${passPrefix}folder.${gate.id.replaceAll("/", ".")}`;

// A page's and a folder's are signed apart ("page-pass" or "folder-pass"),
// so one can never stand in for the other.
const signature = (secret: string, gate: PageGate, expires: number) =>
  createHmac("sha256", secret)
    .update(`${gate.scope}-pass:${gate.id}:${expires}:${gate.passwordHash}`)
    .digest("base64url");

// True when the value (`<expires>.<signature>`) was signed for this page or
// folder and its password, and is current.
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
 * Who may see a protected page: a visitor holding the cookie for what it
 * asks for, and anyone who can open the admin panel (they can read it in the
 * editor anyway).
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
      if (validPass(secret, gate, getCookie(c, cookieName(gate)))) return true;
      const session = await requestSession(c, auth);
      return opensAdmin(session?.user.role);
    },
    /**
     * False when the request holds nothing that could open any page: no
     * page's or folder's cookie and no session. Checks cookies only, so
     * it's free.
     */
    mayAllow(c: Context<AppEnv>) {
      return (
        getSessionCookie(c.req.raw.headers) !== null ||
        Object.keys(getCookie(c)).some((name) => name.startsWith(passPrefix))
      );
    },
    /** Lets this visitor into the page, or every page of the folder, for a week. */
    admit(c: Context, gate: PageGate) {
      const expires = Math.floor(Date.now() / 1000) + passMaxAge;
      setCookie(
        c,
        cookieName(gate),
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
