import { createMiddleware } from "hono/factory";
import type { AppEnv } from "../lib/context.js";
import type { Logger } from "../lib/logger.js";

// A preview link's token is its whole secret (PRD 81, part B): the shell
// Caddy forwards (/preview/<token>) and the draft it loads
// (/api/preview/<token>) are logged without it, as are a compare share
// link's (PRD 110, part B: /preview/compare/<token>). So is a product
// feed's (PRD 103): /feeds/<id>/<token>.xml is logged as
// /feeds/<id>/:token.xml.
const previewToken = /^(\/api)?\/preview\/(compare\/)?[^/]+/;
const feedToken = /^\/feeds\/([^/]+)\/[^/]*?(\.(xml|csv|tsv))?$/;

/** The path as it's logged: a preview link's or a feed's token left out. */
export const loggedPath = (path: string) =>
  path
    .replace(
      previewToken,
      (_, api = "", compare = "") => `${api}/preview/${compare}:token`,
    )
    .replace(
      feedToken,
      (_, id: string, extension = "") => `/feeds/${id}/:token${extension}`,
    );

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
