/*
 * Cookie consent (PRD 80, part D) on the server. With opt-in on, a visitor
 * who hasn't said yes gets no visitor cookie, no A/B test and no stored
 * events: every API request runs with `untracked` set, so `ensureVisitor`
 * hands out no id, and a visitor id kept from before is dropped from the
 * request and the browser. The browser holds back analytics and custom code
 * too; this is what makes it so whatever the browser does.
 *
 * Marketing tags (Meta, PRD 103) ask more: `marketing` is set only when the
 * banner is in opt-in and the visitor said yes (or the regional banner
 * doesn't ask where they are). Off and notice never give a yes.
 */
import {
  consentAllows,
  consentCookie,
  consentCountries,
  marketingAllows,
  type SiteConsentInput,
} from "@repo/contracts";
import type { Context, MiddlewareHandler } from "hono";
import { deleteCookie, getCookie } from "hono/cookie";
import type { AppEnv } from "../../lib/context.js";
import { type CountryHeader, visitorCountry } from "../experiments/country.js";
import { visitorCookie, visitorId } from "../experiments/visitor.js";

/** The request without one cookie, for code that reads cookies itself. */
function withoutCookie(request: Request, name: string) {
  const headers = new Headers(request.headers);
  const kept = (headers.get("cookie") ?? "")
    .split(";")
    .filter((part) => part.split("=")[0]?.trim() !== name)
    .join(";");
  if (kept.trim()) headers.set("cookie", kept);
  else headers.delete("cookie");
  const body = request.method === "GET" || request.method === "HEAD";
  return new Request(request.url, {
    method: request.method,
    headers,
    body: body ? undefined : request.body,
    // Node's fetch needs this to pass a request body along as a stream.
    duplex: "half",
  } as RequestInit);
}

export function consentGate({
  consent,
  countryHeader,
}: {
  /** The saved banner settings. */
  consent: () => Promise<SiteConsentInput>;
  countryHeader?: CountryHeader;
}) {
  /**
   * Whether the banner asks this visitor: everyone, or with `regional`, those
   * in a country where the law expects it, and anyone whose country isn't known.
   */
  async function required(c: Context<AppEnv>, saved: SiteConsentInput) {
    if (saved.mode === "off") return false;
    if (!saved.regional) return true;
    const country = await visitorCountry(c.req.raw.headers, countryHeader);
    return country === null || consentCountries.includes(country);
  }
  /**
   * What this request may do: be tracked (analytics, tests, the visitor id),
   * and run marketing tags, which need a yes the banner asked for.
   */
  async function decide(c: Context<AppEnv>) {
    const saved = await consent();
    if (saved.mode === "off") return { tracked: true, marketing: false };
    const choice = getCookie(c, consentCookie) ?? null;
    // Only an unanswered opt-in visitor's country matters.
    const asks = saved.mode === "opt-in" && choice !== "yes" && choice !== "no";
    const needed = asks ? await required(c, saved) : null;
    return {
      tracked: consentAllows(saved.mode, choice, needed),
      marketing: marketingAllows(saved.mode, choice, needed),
    };
  }
  /** Whether this request may be tracked: analytics, tests, the visitor id. */
  async function tracks(c: Context<AppEnv>) {
    return (await decide(c)).tracked;
  }
  return {
    /** The banner's mode and whether it asks this visitor. */
    async ask(c: Context<AppEnv>) {
      const saved = await consent();
      return {
        mode: saved.mode,
        regional: saved.regional,
        required: await required(c, saved),
      };
    },
    tracks,
    /**
     * Marks the request untracked unless the visitor may be tracked, and
     * then forgets any visitor id it carries: sign-up hooks, forms and
     * vitals read the cookie straight from the request.
     */
    middleware(): MiddlewareHandler<AppEnv> {
      return async (c, next) => {
        // Unreadable settings track nothing, but leave the cookie alone.
        const decided = await decide(c).catch(() => null);
        const allowed = decided ? decided.tracked : null;
        c.set("untracked", allowed !== true);
        c.set("marketing", decided?.marketing === true);
        if (allowed === false && visitorId(c.req.header("cookie"))) {
          c.req.raw = withoutCookie(c.req.raw, visitorCookie);
          deleteCookie(c, visitorCookie, { path: "/" });
        }
        await next();
      };
    },
  };
}
export type ConsentGate = ReturnType<typeof consentGate>;
