import { createMiddleware } from "hono/factory";
import { HTTPException } from "hono/http-exception";
import type { AppEnv } from "../lib/context.js";
import type { Auth } from "../modules/auth/auth.js";

// Admin routes need a signed-in user whose role is "admin". The role is only
// ever granted in the database or by another admin, never from a request.
export function requireAdmin(auth: Auth) {
  return createMiddleware<AppEnv>(async (c, next) => {
    const session = await auth.api.getSession({ headers: c.req.raw.headers });
    if (!session)
      throw new HTTPException(401, { message: "Sign in to continue" });
    if (session.user.role !== "admin")
      throw new HTTPException(403, {
        message: "Only admins can open the admin panel",
      });
    c.set("session", session);
    await next();
  });
}
