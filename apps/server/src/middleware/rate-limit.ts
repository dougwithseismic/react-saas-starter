import { createMiddleware } from "hono/factory";
import { HTTPException } from "hono/http-exception";
import { CLIENT_IP_HEADER } from "../lib/client-ip.js";

/**
 * A fixed-window limit per client address, kept in memory. The address is
 * the one the server resolved from the socket and trusted proxies
 * (withClientIp), never a header the client sent. Requests without one share
 * a bucket. Each window starts empty, so memory holds one window's
 * addresses at most.
 */
export function rateLimit(options: {
  limit: number;
  windowMs: number;
  now?: () => number;
}) {
  const now = options.now ?? Date.now;
  let windowStart = now();
  let counts = new Map<string, number>();
  return createMiddleware(async (c, next) => {
    const at = now();
    if (at - windowStart >= options.windowMs) {
      windowStart = at;
      counts = new Map();
    }
    const key = c.req.header(CLIENT_IP_HEADER) ?? "unknown";
    const used = (counts.get(key) ?? 0) + 1;
    counts.set(key, used);
    if (used > options.limit) {
      c.header(
        "Retry-After",
        String(
          Math.max(1, Math.ceil((windowStart + options.windowMs - at) / 1000)),
        ),
      );
      throw new HTTPException(429, {
        message: "Too many requests; try again shortly",
      });
    }
    await next();
  });
}
