import { createMiddleware } from "hono/factory";
import type { AppEnv } from "../lib/context.js";
import type { Logger } from "../lib/logger.js";

// A preview link's token is its whole secret (PRD 81, part B): the shell
// Caddy forwards (/preview/<token>) and the draft it loads
// (/api/preview/<token>) are logged without it.
const previewToken = /^(\/api)?\/preview\/[^/]+/;

/** The path as it's logged: a preview link's token left out. */
export const loggedPath = (path: string) =>
  path.replace(previewToken, (_, api = "") => `${api}/preview/:token`);

export function requestLog(logger: Logger) {
  return createMiddleware<AppEnv>(async (c, next) => {
    const start = performance.now();
    await next();
    logger.info(
      {
        requestId: c.get("requestId"),
        method: c.req.method,
        path: loggedPath(c.req.path),
        status: c.res.status,
        durationMs: Math.round(performance.now() - start),
      },
      "request completed",
    );
  });
}
