import {
  contentEditorCode,
  contentEditorMessage,
  isContentEditor,
  opensAdmin,
  readOnlyMessage,
} from "@repo/contracts";
import { createMiddleware } from "hono/factory";
import { HTTPException } from "hono/http-exception";
import type { AppEnv } from "../lib/context.js";
import { requestSession } from "../lib/request-session.js";
import type { Auth } from "../modules/auth/auth.js";
import { contentEditorMay } from "./content-editor.js";

// Admin routes need a signed-in user whose role is "admin", or "viewer" for
// reads, or "content-editor" for the few routes listed in content-editor.ts.
// The role is only ever granted in the database or by another admin, never
// from a request.
const readMethods = new Set(["GET", "HEAD"]);

export function requireAdmin(auth: Auth) {
  return createMiddleware<AppEnv>(async (c, next) => {
    const session = await requestSession(c, auth);
    if (!session)
      throw new HTTPException(401, { message: "Sign in to continue" });
    if (isContentEditor(session.user.role)) {
      if (!contentEditorMay(c.req.method, c.req.path))
        throw new HTTPException(403, {
          message: contentEditorMessage,
          cause: { code: contentEditorCode },
        });
    } else {
      if (!opensAdmin(session.user.role))
        throw new HTTPException(403, {
          message: "Only admins can open the admin panel",
        });
      if (session.user.role !== "admin" && !readMethods.has(c.req.method))
        throw new HTTPException(403, { message: readOnlyMessage });
    }
    c.set("session", session);
    await next();
  });
}
