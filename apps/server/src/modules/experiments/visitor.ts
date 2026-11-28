import { parse } from "hono/utils/cookie";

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
