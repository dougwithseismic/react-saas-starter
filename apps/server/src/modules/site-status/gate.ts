/*
 * Who sees the real site while it isn't live (PRD 92), and what everyone
 * else sees instead. Signed-in admins see the real site, from their Better
 * Auth session; so does anyone holding a live whole-site preview link's
 * cookie. Not the read-only demo: anyone can sign in as it from the
 * sign-in page. Adding `?view=visitor` to an address shows an admin what
 * visitors see. Legal pages and pages kept open show as they are to
 * everyone.
 */
import {
  type ClosedMode,
  homeSlug,
  modePageSlug,
  type PublicPage,
  retryAfterSeconds,
  roleSeesRealSite,
  type SitePage,
  shareCardPath,
  siteTemplate,
  templateContent,
  withSampleComponents,
} from "@repo/contracts";
import { getSessionCookie } from "better-auth/cookies";
import type { Context, MiddlewareHandler } from "hono";
import { getCookie, setCookie } from "hono/cookie";
import type { AppEnv } from "../../lib/context.js";
import { requestSession } from "../../lib/request-session.js";
import type { Auth } from "../auth/auth.js";
import type { SiteState, SiteStatusService } from "./service.js";

/** The whole-site preview link's cookie: the token, HttpOnly. */
export const sitePreviewCookie = "site_preview";

/** What a request for a site address gets while the site isn't live. */
export type SiteView =
  | { kind: "live" }
  /** A legal page or one kept open: shown as it is. */
  | { kind: "open"; state: SiteState }
  /** An admin or a preview link's holder: the real site. */
  | { kind: "real"; state: SiteState }
  /** Everyone else: the coming soon or maintenance page. */
  | {
      kind: "closed";
      state: SiteState & { mode: ClosedMode };
      /** The site's time zone, for the page's times. */
      timeZone: string;
    };

/** Where a public address points: its page's slug, or null when none could. */
type Address = (
  path: string,
) => Promise<{ slug: string; language: string | null } | null>;

export function siteGate({
  status,
  auth,
  address,
  secure,
}: {
  status: SiteStatusService;
  auth: Auth;
  address: Address;
  /** Sends the preview cookie over HTTPS only (production). */
  secure: boolean;
}) {
  /** Whether this request sees the real site while it isn't live. */
  async function seesRealSite(c: Context<AppEnv>) {
    if (c.req.query("view") === "visitor") return false;
    if (await status.previewOpens(getCookie(c, sitePreviewCookie))) return true;
    // No session cookie, no lookup: most visitors cost nothing.
    if (getSessionCookie(c.req.raw.headers) === null) return false;
    const session = await requestSession(c, auth);
    return roleSeesRealSite(session?.user.role);
  }

  /** What this request gets at a page's slug. */
  async function viewOf(c: Context<AppEnv>, slug: string | null) {
    const state = await status.current();
    if (state.mode === "live") return { kind: "live" } as SiteView;
    if (slug && (await status.isOpen(slug)))
      return { kind: "open", state } as SiteView;
    if (await seesRealSite(c)) return { kind: "real", state } as SiteView;
    return {
      kind: "closed",
      state: state as SiteState & { mode: ClosedMode },
      timeZone: await status.timeZone(),
    } as SiteView;
  }

  return {
    seesRealSite,
    /** What this request gets at a page's slug (the pages API). */
    viewOf,
    /** What this request gets at a public address (the server's renderer). */
    async viewAt(c: Context<AppEnv>, path: string) {
      if ((await status.current()).mode === "live")
        return { kind: "live" } as SiteView;
      const found = await address(path);
      return viewOf(c, found?.slug ?? null);
    },
    /**
     * Before the site's RSS feeds (PRD 92): public addresses, not the API,
     * so while the site isn't live a visitor gets what its pages give.
     * Maintenance answers 503 with when to come back, coming soon 404 (the
     * feed isn't out yet), and nothing is kept. An admin or a preview
     * link's holder gets the feed, kept by no one.
     */
    feed: (async (c, next) => {
      const view = await viewOf(c, null);
      if (view.kind === "live") return next();
      if (view.kind !== "closed") {
        await next();
        c.header("Cache-Control", "private, no-store");
        return;
      }
      const headers = {
        "Content-Type": "text/plain; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Robots-Tag": "noindex",
      };
      return view.state.mode === "maintenance"
        ? c.body("Down for maintenance", 503, {
            ...headers,
            "Retry-After": String(retryAfterSeconds(view.state.backBy)),
          })
        : c.body("Not found", 404, headers);
    }) satisfies MiddlewareHandler<AppEnv>,
    /** Lets this visitor see the whole site until the link expires. */
    admit(c: Context, token: string, expires: Date) {
      setCookie(c, sitePreviewCookie, token, {
        httpOnly: true,
        sameSite: "Lax",
        secure,
        path: "/",
        expires,
      });
    },
  };
}
export type SiteGate = ReturnType<typeof siteGate>;

/**
 * The system page for a mode as the pages API answers it: the published
 * page, else the template's, with no header, footer, tests, audiences or
 * overlays. Search engines may list only coming soon's home page.
 */
export async function modePageAnswer(
  read: (slug: string) => Promise<SitePage>,
  { state, timeZone }: Extract<SiteView, { kind: "closed" }>,
  /** The address asked for; null when no page has it. */
  at: { slug: string; language: string | null } | null,
  /** The site's share image (Site settings), when it has one. */
  siteShareImage = "",
): Promise<SitePage> {
  const slug = modePageSlug(state.mode);
  let answer: SitePage;
  try {
    answer = await read(slug);
  } catch {
    // Unpublished or deleted: the template's copy, so visitors never get
    // an error page instead. It reads no components, so any of the
    // template's sample ones it holds are drawn as plain layers.
    const template = siteTemplate.find((page) => page.slug === slug);
    if (!template) throw new Error(`No template page for ${slug}`);
    const page: PublicPage = {
      slug,
      title: template.title,
      description: template.description,
      content: withSampleComponents(templateContent(template), new Set()),
      publishedAt: new Date(0).toISOString(),
    };
    answer = { page, header: null, footer: null };
  }
  const listed =
    state.mode === "coming-soon" && at?.slug === homeSlug && !at.language;
  // The address stays as typed: no other language's, nor the page's own.
  const {
    overlays: _overlays,
    alternates: _alternates,
    locked: _locked,
    path: _path,
    ...rest
  } = answer;
  return {
    ...rest,
    page: {
      ...answer.page,
      noindex: !listed || !!answer.page.noindex,
      // Shared, it shows its own image, the site's or the home card: never
      // the card for the address asked for, drawn from the real page there.
      shareImage:
        answer.page.shareImage || siteShareImage || shareCardPath("/"),
    },
    header: null,
    footer: null,
    experiments: [],
    personalised: false,
    siteStatus: {
      mode: state.mode,
      launchAt: state.launchAt?.toISOString() ?? null,
      backBy: state.backBy?.toISOString() ?? null,
      timeZone,
    },
  };
}
