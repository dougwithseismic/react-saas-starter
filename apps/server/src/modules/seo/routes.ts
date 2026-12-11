import {
  appAliases,
  appPaths,
  backendPath,
  retryAfterSeconds,
  type SiteMode,
  withQuery,
} from "@repo/contracts";
import { type Context, Hono } from "hono";
import { CLIENT_IP_HEADER } from "../../lib/client-ip.js";
import type { AppEnv } from "../../lib/context.js";
import type { Logger } from "../../lib/logger.js";
import { previewHeaders } from "../pages/preview-routes.js";
import {
  collect,
  defaultIdentity,
  listed,
  llmsFullTxt,
  llmsTxt,
  robotsTxt,
  type SeoEntry,
  type SeoSource,
  type SiteIdentity,
  sitemapXml,
} from "./files.js";
import type { WebManifest } from "./manifest.js";
import { cardPath, createShareCards, type ShareCards } from "./og.js";
import type { Redirect } from "./redirects.js";
import { markSignedIn, type Renderer } from "./renderer.js";
import type { ServedFile } from "./site-files.js";

/** What a request at a page's address gets while the site isn't live (PRD 92). */
type SiteStatusView =
  | { kind: "live" }
  | { kind: "open" | "real" }
  | {
      kind: "closed";
      state: { mode: Exclude<SiteMode, "live">; backBy: Date | null };
    };

type Deps = {
  origin: string;
  renderer: Renderer;
  sources: SeoSource[];
  identity?: () => Promise<SiteIdentity>;
  /** The web app manifest (PRD 102, part D), for installing the site. */
  manifest?: () => Promise<WebManifest>;
  /** Share cards; built from the sources and identity when not given. */
  cards?: ShareCards;
  logger?: Pick<Logger, "error">;
  /**
   * Where an old address goes: a redirect an admin added (PRD 80), then a
   * renamed page's (PRD 33).
   */
  redirects?: (path: string) => Promise<Redirect | null>;
  /** A file an admin put at this address (PRD 80, part E), before redirects. */
  files?: (path: string) => Promise<ServedFile | null>;
  /**
   * Whether a published page answers at this address. A page made at /login
   * or /signup before they became `appAliases` keeps answering there.
   */
  published?: (path: string) => Promise<boolean>;
  /**
   * True when the address is a password-protected page (PRD 80, part C) this
   * visitor may see. The renderer reads pages without the visitor's
   * cookies, so it renders them locked: they get the app shell instead.
   */
  opened?: (path: string, c: Context<AppEnv>) => Promise<boolean>;
  /**
   * Whether an address the app keeps (`appPaths`) is drawn from a published
   * system page instead, and renders like any page rather than getting the
   * shell: an open booking type's /book/<slug> once the site has its
   * Booking type page (PRD 156, part D).
   */
  drawn?: (path: string) => Promise<boolean>;
  /**
   * Whether the page at this address is members-only and the visitor is
   * signed in (PRD 94): it's rendered for them alone, with their cookie.
   * `coded` asks for a coded page whose shared render asked about a
   * `<Locked>`. False past the visitor's limit of personal renders: they
   * get the shared render, and the browser asks for theirs. A metered page
   * or answer (part B) is rendered for any visitor who isn't a bot, with
   * the cookie it returns (one with a new reader in it, set on the answer
   * too).
   */
  personal?: (
    path: string,
    c: Context<AppEnv>,
    options?: { coded?: boolean },
  ) => Promise<boolean | { cookie: string }>;
  /**
   * Whether this request is a signed-in visitor's. Asked only for a page
   * rendered for them alone, which then says so on `<html>` so the header
   * shows their button from the first paint. A shared render never does.
   */
  signedIn?: (c: Context<AppEnv>) => Promise<boolean>;
  /**
   * When what's drawn at this address next changes on its own: an
   * early-access lock lifting (PRD 94, part B). Its shared render is kept
   * no longer, so the page opens on time.
   */
  lifts?: (path: string, c: Context<AppEnv>) => Promise<string | null>;
  /**
   * Coming soon and maintenance mode (PRD 92): the site's status, and what
   * this request gets at an address while it isn't live.
   */
  siteStatus?: {
    mode: () => Promise<SiteMode>;
    view: (path: string, c: Context<AppEnv>) => Promise<SiteStatusView>;
  };
};

/**
 * A redirect's address with the request's query carried across, as a header
 * can hold it: characters beyond ASCII (an admin's "/über-uns") are
 * percent-encoded, and escapes already there are kept.
 */
function location(to: string, search: string) {
  return withQuery(to, search).replace(/[^\x21-\x7e]+/g, (run) => {
    try {
      return encodeURIComponent(run);
    } catch {
      return "";
    }
  });
}

// Paths the API and its reference own (`backendPath`) are never rendered as
// pages. The public docs at /docs are pages (PRD 40); only /docs/api is the API's.
const appPath = new RegExp(`^/(${appPaths.join("|")})(/|$)`);
// Preview links (PRD 81, part B), one of the app's own paths.
const previewPath = /^\/preview(\/|$)/;
// Parameters no page reads: campaign tracking, and referral codes the
// browser picks up from the address itself.
const ignoredParam =
  /^(utm_\w+|gclid|gbraid|wbraid|fbclid|msclkid|ttclid|twclid|li_fat_id|mc_cid|mc_eid|_ga|_gl|ref|via)$/i;

/** A page's path and the query it reads, in a stable order. */
export function pageUrl(url: string): string {
  const { pathname, searchParams } = new URL(url);
  const kept = [...searchParams]
    .filter(([name]) => !ignoredParam.test(name))
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return kept.length
    ? `${pathname}?${new URLSearchParams(kept).toString()}`
    : pathname;
}

// Files and anything with an extension other than a page.
const filePath = /\.[a-z0-9]{1,8}$/i;

// Every answer the web service's Caddy gets from here says it came from this
// module. Caddy serves the shell for anything unmarked (a server that predates
// this module) or marked off (not rendering).
const answered = { "X-Render": "on" };
/** How long the text files are kept, in seconds. */
const listMaxAge = 300;
const text = (type: string) => ({
  ...answered,
  "Content-Type": `${type}; charset=utf-8`,
  "Cache-Control": `public, max-age=${listMaxAge}`,
});

export function seoRoutes(deps: Deps) {
  const identity = deps.identity ?? (async () => defaultIdentity);
  const app = new Hono<AppEnv>();
  // While the site is coming soon (PRD 92), crawlers hear of its home page
  // only, where the coming soon page is, without the real page's words or
  // other languages; in maintenance, the list stands and pages answer 503.
  const entries = async (): Promise<SeoEntry[]> => {
    const all = await listed(deps.sources);
    if ((await deps.siteStatus?.mode()) !== "coming-soon") return all;
    const home = all.find((entry) => entry.path === "/");
    return [
      {
        path: "/",
        title: home?.title ?? "Home",
        description: home?.description ?? "",
        lastmod: home?.lastmod ?? new Date().toISOString(),
      },
    ];
  };
  // The lists, kept for 5 minutes while the site is live, or only until
  // the next early-access lock in them lifts (part B), so what it opens is
  // listed on time; never while the site isn't live, so the one-entry
  // coming soon list is gone the moment it launches.
  const listHeaders = async (type: string, list: SeoEntry[]) => {
    if (((await deps.siteStatus?.mode()) ?? "live") !== "live")
      return { ...text(type), "Cache-Control": "no-store" };
    const at = Date.now();
    const next = Math.min(
      ...list
        .map((entry) => (entry.until ? Date.parse(entry.until) : Number.NaN))
        .filter((lift) => lift > at),
    );
    const seconds = Math.ceil((next - at) / 1000);
    return seconds < listMaxAge
      ? { ...text(type), "Cache-Control": `public, max-age=${seconds}` }
      : text(type);
  };
  app.get("/manifest.webmanifest", async (c) => {
    if (!deps.manifest) return c.body("Not found", 404, answered);
    return c.body(JSON.stringify(await deps.manifest()), 200, {
      ...text("application/manifest+json"),
      "Cache-Control": `public, max-age=${listMaxAge}`,
    });
  });
  app.get("/robots.txt", async (c) =>
    c.body(robotsTxt(deps.origin, await identity()), 200, text("text/plain")),
  );
  app.get("/sitemap.xml", async (c) => {
    const list = await entries();
    return c.body(
      sitemapXml(deps.origin, list),
      200,
      await listHeaders("application/xml", list),
    );
  });
  app.get("/llms.txt", async (c) => {
    const list = await entries();
    return c.body(
      llmsTxt(deps.origin, await identity(), list),
      200,
      await listHeaders("text/plain", list),
    );
  });
  app.get("/llms-full.txt", async (c) => {
    const list = await entries();
    return c.body(
      llmsFullTxt(deps.origin, await identity(), list),
      200,
      await listHeaders("text/plain", list),
    );
  });
  const cards =
    deps.cards ??
    createShareCards({
      origin: deps.origin,
      entries: () => collect(deps.sources),
      identity,
    });
  // Share cards named by every page's og:image (headFor in contracts).
  app.get("/og/*", async (c) => {
    const path = cardPath(c.req.path);
    if (!path) return c.body("Not found", 404, answered);
    // While the site isn't live (PRD 92), a card shows nothing of a page
    // this visitor can't open: the home card (what the coming soon and
    // maintenance pages share) is the site's own, any other is missing
    // whether its page exists or not, and none is kept anywhere. Legal and
    // Keep open pages keep their cards.
    const view = (await deps.siteStatus?.view(path, c)) ?? { kind: "live" };
    const closed = view.kind === "closed";
    const kept = view.kind === "live" || view.kind === "open";
    const missing = () =>
      c.body("Not found", 404, {
        ...answered,
        ...(kept ? {} : { "Cache-Control": "no-store" }),
      });
    if (closed && path !== "/") return missing();
    const failed = (error: unknown) => {
      deps.logger?.error({ err: error, path }, "Share card failed");
      return missing();
    };
    try {
      const { png, etag } = await cards.card(path, { siteOnly: closed });
      const headers = {
        ...answered,
        "Content-Type": "image/png",
        ETag: etag,
        // Cards change when a page's words do; a day keeps shares fresh.
        "Cache-Control": kept
          ? "public, max-age=86400, stale-while-revalidate=604800"
          : "no-store",
      };
      if (c.req.header("If-None-Match") === etag) {
        png.catch(() => {});
        return c.body(null, 304, headers);
      }
      return c.body(new Uint8Array(await png), 200, headers);
    } catch (error) {
      return failed(error);
    }
  });
  // Every other page address: rendered on the server (public pages) or the
  // app shell (the app's own paths). Off until WEB_TEMPLATE_URL is set.
  app.get("*", async (c, next) => {
    const path = c.req.path;
    // Only the web service's Caddy asks for pages (see deploy/Caddyfile).
    if (!c.req.header("X-Render-Request") || backendPath.test(path))
      return next();
    // Not rendering here: the web service serves the shell itself.
    const off = () => c.body(null, 200, { "X-Render": "off" });
    // The address without a trailing slash, and with one leading slash so
    // `//host/` can't become a redirect to another site.
    const clean = `/${path.replace(/^\/+|\/+$/g, "")}`;
    const search = new URL(c.req.url).search;
    const redirect = (to: string, status: 301 | 302 = 301) =>
      c.body(null, status, {
        ...answered,
        Location: location(to, search),
        // A temporary redirect is asked about again every time.
        "Cache-Control":
          status === 301 ? "public, max-age=3600" : "no-cache, max-age=0",
      });
    // A preview link (PRD 81, part B): the shell, which loads the draft,
    // kept by no one and never indexed. Before files and redirects, so no
    // redirect an admin made can send the token to another address.
    if (previewPath.test(path)) {
      const shell = deps.renderer.enabled
        ? await deps.renderer.shell(true)
        : null;
      return shell
        ? c.body(shell, 200, {
            ...answered,
            "Content-Type": "text/html; charset=utf-8",
            ...previewHeaders,
          })
        : off();
    }
    // A file an admin put here (/ads.txt, /.well-known/security.txt): its
    // address is fixed by whoever reads it, so nothing moves it.
    const file = await deps.files?.(clean);
    if (file) {
      const headers = {
        ...answered,
        "Content-Type": file.contentType,
        "Cache-Control": "public, max-age=300",
        ETag: file.etag,
        // Read, never run on the site's own origin: HTML and XML can both
        // carry scripts. Services that fetch the file don't read this.
        "Content-Security-Policy": "sandbox",
      };
      if (c.req.header("If-None-Match") === file.etag)
        return c.body(null, 304, headers);
      return c.body(file.content, 200, headers);
    }
    // An old address, before anything renders: first, so an old site's
    // /about.html can go somewhere too.
    const moved = await deps.redirects?.(clean);
    if (moved) return redirect(moved.location, moved.status);
    // /login and /signup: the addresses people guess, sent to the real ones,
    // unless a page the owner published there first still holds one.
    const alias = appAliases[clean.toLowerCase()];
    if (alias && !(await deps.published?.(clean))) return redirect(alias);
    // A file the web build doesn't have is missing, not a page.
    if (filePath.test(path)) return c.body("Not found", 404, answered);
    // One address per page: /pricing/ answers 301 to /pricing (and /fr/ to
    // /fr), never a second copy or an empty shell. The app's own paths
    // are left to the app's router.
    if (path !== clean && !appPath.test(path)) return redirect(clean);
    if (!deps.renderer.enabled) return off();
    const headers: Record<string, string> = {
      ...answered,
      "Content-Type": "text/html; charset=utf-8",
      // The HTML names hashed asset files that change on deploy.
      "Cache-Control": "public, max-age=0, must-revalidate",
    };
    if (appPath.test(path) && !(await deps.drawn?.(clean))) {
      const shell = await deps.renderer.shell(true);
      return shell ? c.body(shell, 200, headers) : off();
    }
    // Coming soon or maintenance (PRD 92): nothing is kept anywhere, as the
    // answer changes when the site goes live and differs by visitor.
    const view = (await deps.siteStatus?.view(clean, c)) ?? { kind: "live" };
    if (view.kind !== "live") {
      headers["Cache-Control"] = "no-store";
      // A service's well-known address that has no file isn't a page.
      if (/^\/\.well-known(\/|$)/i.test(clean))
        return c.body("Not found", 404, { ...answered, ...headers });
      // An admin or a preview link's holder: the shell, which loads the
      // real pages with their cookies.
      if (view.kind === "real") {
        const shell = await deps.renderer.shell(true);
        if (shell)
          return c.body(shell, 200, {
            ...headers,
            "Cache-Control": "private, no-store",
          });
      }
      // Everyone else: the coming soon or maintenance page at this address,
      // which the render gets from the pages API, as it reads without
      // cookies. Maintenance answers 503 with when to come back; coming
      // soon answers 200, and search engines may list only its home page.
      if (view.kind === "closed") {
        const url = pageUrl(c.req.url);
        const page = await deps.renderer.page(url, {
          key: `${view.state.mode}:${url}`,
          mode: view.state.mode,
        });
        if (!page) return off();
        const maintenance = view.state.mode === "maintenance";
        return c.body(page.html, maintenance ? 503 : 200, {
          ...headers,
          ...(maintenance
            ? { "Retry-After": String(retryAfterSeconds(view.state.backBy)) }
            : {}),
          ...(maintenance || clean !== "/"
            ? { "X-Robots-Tag": "noindex" }
            : {}),
        });
      }
    }
    // A protected page this visitor may see: the shell, which loads it with
    // their cookies, kept by no one.
    if (await deps.opened?.(clean, c)) {
      const shell = await deps.renderer.shell(true);
      if (shell)
        return c.body(shell, 200, {
          ...headers,
          "Cache-Control": "private, no-store",
        });
    }
    // A members-only page for a signed-in visitor: what they may see, in
    // the HTML, for them alone. Everyone signed out shares the locked one,
    // which varies by cookie so no cache hands it to a member, or theirs
    // to anyone.
    const url = pageUrl(c.req.url);
    const clientIp = c.req.header(CLIENT_IP_HEADER);
    const personal = async (asked: boolean | { cookie: string }) => {
      const page = await deps.renderer.page(url, {
        mode: "live",
        cookie:
          typeof asked === "object" ? asked.cookie : c.req.header("cookie"),
        clientIp,
        userAgent: c.req.header("user-agent"),
      });
      if (!page) return null;
      // Theirs alone and kept by no one, so it can say who's reading.
      const theirs =
        c.req.header("cookie") && (await deps.signedIn?.(c).catch(() => false));
      return c.body(
        theirs ? markSignedIn(page.html) : page.html,
        page.status as 200,
        {
          ...headers,
          "Cache-Control": "private, no-store",
          Vary: "Cookie",
        },
      );
    };
    const tried = await deps.personal?.(clean, c);
    if (tried) {
      const answer = await personal(tried);
      if (answer) return answer;
    }
    // With the query a page reads (a search, a calculator's inputs), so the
    // first response matches what the browser hydrates. Kept only when it
    // drew the page, not a system page from a status changed meanwhile,
    // and only until an early-access lock on it lifts.
    const lifts = await deps.lifts?.(clean, c);
    const page = await deps.renderer.page(url, {
      mode: "live",
      clientIp,
      ...(lifts ? { until: Date.parse(lifts) } : {}),
    });
    if (!page) return off();
    // What a page locks shows once it's drawn: a coded page's `<Locked>`
    // (PRD 94) too. A signed-in visitor gets theirs.
    if (page.locks) {
      const coded = tried
        ? false
        : await deps.personal?.(clean, c, { coded: true });
      if (coded) {
        const answer = await personal(coded);
        if (answer) return answer;
      }
      headers.Vary = "Cookie";
    }
    return c.body(page.html, page.status as 200, headers);
  });
  return app;
}
