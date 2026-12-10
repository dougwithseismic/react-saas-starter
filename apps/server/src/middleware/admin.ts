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
// POSTs that only read, their query too big for an address: a viewer runs
// them too, as the read-only guard lets it (middleware/read-only.ts). The
// experiment form's measured baseline, in the demo tour, is one. The email
// design's preview and the post editor's email (PRD 145) only draw.
export const adminReadPosts = [
  /^\/api\/admin\/analytics\/conversion$/,
  /^\/api\/admin\/email\/design\/preview$/,
  /^\/api\/admin\/newsletter\/email-preview$/,
  // An automation email's preview in Design (PRD 146), which only draws.
  /^\/api\/admin\/automations\/email-preview$/,
  // The email editor's cards (PRD 146), looked up to draw them.
  /^\/api\/admin\/email\/cards$/,
  // An account email's draft drawn on the canvas (PRD 146, part C).
  /^\/api\/admin\/email\/templates\/[^/]+\/design\/preview$/,
  // A message to an event's attendees (PRD 147, part C2): who it would
  // reach, and its design drawn on the canvas.
  /^\/api\/admin\/events\/[^/]+\/messages\/(reach|preview)$/,
];
const reads = (method: string, path: string) =>
  readMethods.has(method) ||
  (method === "POST" && adminReadPosts.some((read) => read.test(path)));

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
      if (session.user.role !== "admin" && !reads(c.req.method, c.req.path))
        throw new HTTPException(403, { message: readOnlyMessage });
    }
    c.set("session", session);
    await next();
  });
}
