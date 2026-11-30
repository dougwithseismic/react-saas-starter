import type { Context } from "hono";
import { setCookie } from "hono/cookie";
import { parse } from "hono/utils/cookie";
import type { AppEnv } from "../../lib/context.js";

// The anonymous, first-party visitor id experiments assign against. The
// server sets it (HttpOnly) when it is missing; it holds a random id only.
export const visitorCookie = "exp_vid";
export const visitorCookieMaxAge = 60 * 60 * 24 * 365;

const visitorIdPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function visitorId(cookieHeader: string | null | undefined) {
  if (!cookieHeader) return null;
  const value = parse(cookieHeader, visitorCookie)[visitorCookie];
  return value && visitorIdPattern.test(value) ? value : null;
}

// Crawlers, link previews, headless browsers and scripts are shown the
// control and never counted. A request without a user agent counts as one.
const botPattern =
  /bot|crawl|spider|slurp|headless|lighthouse|preview|facebookexternalhit|embedly|pinterest|whatsapp|telegram|discord|skype|curl|wget|python|httpclient|okhttp|axios|node-fetch|go-http|java\/|phantom|puppeteer|playwright|selenium|pingdom|uptime|monitor/i;

export function isBot(userAgent: string | null | undefined) {
  return !userAgent?.trim() || botPattern.test(userAgent);
}

/**
 * The visitor's id from the cookie, set when missing. Bots get none, so
 * nothing about them is stored, and nor does a visitor the cookie banner
 * hasn't cleared (PRD 80, part D: `untracked`).
 */
export function ensureVisitor(c: Context<AppEnv>, secure: boolean) {
  const headers = c.req.raw.headers;
  const bot = isBot(headers.get("user-agent"));
  if (c.get("untracked")) return { id: null, bot };
  let id = visitorId(headers.get("cookie"));
  if (!id && !bot) {
    id = crypto.randomUUID();
    setCookie(c, visitorCookie, id, {
      httpOnly: true,
      sameSite: "Lax",
      secure,
      path: "/",
      maxAge: visitorCookieMaxAge,
    });
  }
  return { id, bot };
}
