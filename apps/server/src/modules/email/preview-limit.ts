import type { Context } from "hono";
import { HTTPException } from "hono/http-exception";
import { fixedWindow } from "../../middleware/rate-limit.js";

/**
 * Drawing an email on the server costs a render, and the demo login may
 * ask too, so each person gets so many a minute across the email previews
 * (Admin → Emails → Design's and the post editor's). The editors ask once
 * the typing settles, well inside it.
 */
export const emailPreviewLimit = { limit: 60, windowMs: 60_000 } as const;

const budget = fixedWindow(emailPreviewLimit);

/** Counts one preview for the person; past the limit, a 429 with Retry-After. */
export function spendEmailPreview(c: Context, userId: string) {
  const taken = budget.take(userId);
  if (taken.ok) return;
  c.header("Retry-After", String(taken.retryAfter));
  throw new HTTPException(429, {
    message: "That's a lot of previews at once. Wait a minute and try again.",
  });
}
