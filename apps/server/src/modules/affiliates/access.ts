import { createHash, timingSafeEqual } from "node:crypto";
import { opensAdmin, readOnlyMessage } from "@repo/contracts";
import { createMiddleware } from "hono/factory";
import { HTTPException } from "hono/http-exception";
import type { Auth } from "../auth/auth.js";

// Who is calling an admin route: a signed-in admin, or the read token.
// A viewer is an admin who reads with people masked (PRD 114).
export type AdminActor =
  | { kind: "admin"; userId: string; role: string | null | undefined }
  | { kind: "token" };
export type AdminEnv = {
  Variables: { requestId: string; actor: AdminActor };
};

const digest = (value: string) => createHash("sha256").update(value).digest();

// Constant-time comparison; an unset token matches nothing.
export function tokenMatches(given: string, expected: string | undefined) {
  if (!expected || !given) return false;
  return timingSafeEqual(digest(given), digest(expected));
}

// The token in an `Authorization: Bearer ...` header, or null for any other
// header, such as HTTP Basic auth in front of a staging site.
export function bearerToken(header: string | undefined) {
  const match = header?.match(/^bearer\s+(.*)$/i);
  return match ? (match[1] ?? "").trim() : null;
}

// Admins are users whose role is "admin". Better Auth never takes the role
// from a request, so it is granted in the database (see the README). Routes
// that only read also accept the scoped read token as a bearer token.
export function adminAccess(
  auth: Auth,
  readToken: string | undefined,
  options: { allowReadToken: boolean },
) {
  return createMiddleware<AdminEnv>(async (c, next) => {
    const token = bearerToken(c.req.header("authorization"));
    if (token !== null) {
      if (!tokenMatches(token, readToken))
        throw new HTTPException(401, { message: "The token is not valid" });
      if (!options.allowReadToken)
        throw new HTTPException(403, {
          message: "The read token can only read reports",
        });
      c.set("actor", { kind: "token" });
      return next();
    }
    const session = await auth.api.getSession({ headers: c.req.raw.headers });
    if (!session)
      throw new HTTPException(401, { message: "Sign in to continue" });
    if (!opensAdmin(session.user.role))
      throw new HTTPException(403, {
        message: "Only admins can manage the affiliate program",
      });
    if (
      session.user.role !== "admin" &&
      c.req.method !== "GET" &&
      c.req.method !== "HEAD"
    )
      throw new HTTPException(403, { message: readOnlyMessage });
    c.set("actor", {
      kind: "admin",
      userId: session.user.id,
      role: session.user.role,
    });
    return next();
  });
}
