import type { Context } from "hono";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";

// The editor sends the version it shows (`{ baseUpdatedAt }`) so publishing
// is refused when an agent changed the answer (or a translation, PRD 60)
// since. The body is optional: an empty or missing one publishes whatever
// is saved.
const publishBody = z.object({
  baseUpdatedAt: z.string().datetime({ offset: true }).optional(),
});
export async function publishBase(c: Context) {
  const raw = await c.req.text();
  if (!raw.trim()) return undefined;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    throw new HTTPException(400, { message: "Send JSON" });
  }
  const parsed = publishBody.safeParse(value);
  if (!parsed.success)
    throw new HTTPException(400, {
      message: "baseUpdatedAt must be an ISO date",
    });
  return parsed.data.baseUpdatedAt;
}
