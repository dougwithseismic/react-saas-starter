import { createMiddleware } from "hono/factory";
import { HTTPException } from "hono/http-exception";
import { CLIENT_IP_HEADER } from "../lib/client-ip.js";

/**
 * A fixed-window count per key, kept in memory. Each window starts empty,
 * so memory holds one window's keys at most. `take` counts one use and
 * says whether the key is still within its limit, and if not, how many
 * seconds until the window ends.
 */
export function fixedWindow(options: {
  limit: number;
  windowMs: number;
  now?: () => number;
}) {
  const now = options.now ?? Date.now;
  let windowStart = now();
  let counts = new Map<string, number>();
  return {
    take(key: string): { ok: true } | { ok: false; retryAfter: number } {
      const at = now();
      if (at - windowStart >= options.windowMs) {
        windowStart = at;
        counts = new Map();
      }
      const used = (counts.get(key) ?? 0) + 1;
      counts.set(key, used);
      if (used <= options.limit) return { ok: true };
      return {
        ok: false,
        retryAfter: Math.max(
          1,
          Math.ceil((windowStart + options.windowMs - at) / 1000),
        ),
      };
    },
  };
}

/**
 * A fixed-window limit per client address, kept in memory. The address is
 * the one the server resolved from the socket and trusted proxies
 * (withClientIp), never a header the client sent. Requests without one share
 * a bucket. `key` groups addresses (`addressBlock`: an IPv6 /64 as one).
 */
export function rateLimit(options: {
  limit: number;
  windowMs: number;
  now?: () => number;
  key?: (address: string) => string;
}) {
  const counter = fixedWindow(options);
  const key = options.key ?? ((address: string) => address);
  return createMiddleware(async (c, next) => {
    const taken = counter.take(
      key(c.req.header(CLIENT_IP_HEADER) ?? "unknown"),
    );
    if (!taken.ok) {
      c.header("Retry-After", String(taken.retryAfter));
      throw new HTTPException(429, {
        message: "Too many requests; try again shortly",
      });
    }
    await next();
  });
}
