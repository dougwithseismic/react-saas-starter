import {
  contentEditorCode,
  contentEditorMessage,
  isContentEditor,
} from "@repo/contracts";
import { createMiddleware } from "hono/factory";
import type { AppEnv } from "../lib/context.js";
import { requestSession } from "../lib/request-session.js";
import type { Auth } from "../modules/auth/auth.js";

/*
 * What a content editor may do in Admin (PRD 83, part B): open the pages
 * and change their words and pictures, upload pictures to the media
 * library, and publish when an admin let them. Every other admin route is
 * refused, whatever it is, so a route added later stays closed until it's
 * listed here. Outside Admin a content editor is a signed-in member like
 * any other.
 *
 * The routes themselves check the rest: a page save is held to the
 * content allow-list (`contentEditorSaveIssue`, in the pages service) and
 * a publish to the user's `canPublish`.
 */
const page = "/api/admin/pages/[^/]+";
const routes: [methods: string[], path: RegExp][] = [
  // Pages: the list, one page, saving its draft and publishing it.
  [["GET"], /^\/api\/admin\/pages$/],
  [["GET", "PATCH"], new RegExp(`^${page}$`)],
  [["POST"], new RegExp(`^${page}/publish$`)],
  // Who else is in the editor (soft lock and avatars), and comments,
  // which a content editor reads like the read-only account does.
  [["GET", "POST", "DELETE"], new RegExp(`^${page}/presence(/[^/]+)?$`)],
  [["GET"], /^\/api\/admin\/page-presence$/],
  [["GET"], new RegExp(`^${page}/comments$`)],
  [["POST"], new RegExp(`^${page}/comments/read$`)],
  [["GET"], /^\/api\/admin\/page-comment-people$/],
  // The command bar's records search, which finds them pages only.
  [["GET"], /^\/api\/admin\/search$/],
  // The media library: choosing a picture, and uploading one. Not a
  // file's original (its route is an admin's: originals keep metadata
  // such as where a photo was taken).
  [["GET", "POST"], /^\/api\/admin\/media$/],
  [["GET"], /^\/api\/admin\/media\/(ids|manifest)$/],
  [["GET"], /^\/api\/admin\/media\/[^/]+$/],
  // What the canvas draws a page with: its components, forms and the
  // site's styles, read only.
  [["GET"], /^\/api\/admin\/components(\/[^/]+)?$/],
  [["GET"], /^\/api\/admin\/forms(\/[^/]+)?$/],
  [["GET"], /^\/api\/admin\/site\/(styles|settings)$/],
];

/** Whether a content editor may make this request to an admin route. */
export function contentEditorMay(method: string, path: string): boolean {
  const verb = method === "HEAD" ? "GET" : method;
  return routes.some(
    ([methods, pattern]) => methods.includes(verb) && pattern.test(path),
  );
}

// The parts of the API that are an admin's: Admin's routes and Better
// Auth's admin endpoints. A buyer's own routes (PRD 105) guard themselves
// with their `requireAdmin`, which a content editor doesn't pass.
const adminArea = /^\/api\/(admin|auth\/admin)(\/|$)/;
const stopImpersonating = "/api/auth/admin/stop-impersonating";

/** Whether this request is to a part of the API that's an admin's. */
export function isAdminArea(path: string) {
  return adminArea.test(path);
}

/**
 * Refuses a content editor anything in the admin area that isn't listed
 * above, before any route runs. `requireAdmin` asks the same question, so
 * an admin route mounted somewhere else is closed too.
 */
export function contentEditorGuard(auth: Auth) {
  return createMiddleware<AppEnv>(async (c, next) => {
    const path = c.req.path;
    if (!isAdminArea(path) || c.req.method === "OPTIONS") return next();
    const session = await requestSession(c, auth);
    if (!isContentEditor(session?.user.role)) return next();
    if (contentEditorMay(c.req.method, path)) return next();
    // An admin impersonating a content editor goes back to being themself.
    if (
      session?.session.impersonatedBy &&
      c.req.method === "POST" &&
      path === stopImpersonating
    )
      return next();
    if (path.startsWith("/api/auth/"))
      return c.json(
        { code: contentEditorCode, message: contentEditorMessage },
        403,
      );
    return c.json(
      {
        error: {
          code: contentEditorCode,
          message: contentEditorMessage,
          requestId: c.get("requestId"),
        },
      },
      403,
    );
  });
}
