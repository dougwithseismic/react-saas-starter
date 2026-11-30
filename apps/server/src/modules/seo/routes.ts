import { appPaths, backendPath, withQuery } from "@repo/contracts";
import { type Context, Hono } from "hono";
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
  type SeoSource,
  type SiteIdentity,
  sitemapXml,
} from "./files.js";
import { cardPath, createShareCards, type ShareCards } from "./og.js";
import type { Redirect } from "./redirects.js";
import type { Renderer } from "./renderer.js";
import type { ServedFile } from "./site-files.js";

type Deps = {
  origin: string;
  renderer: Renderer;
  sources: SeoSource[];
  identity?: () => Promise<SiteIdentity>;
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
   * True when the address is a password-protected page (PRD 80, part C) this
   * visitor may see. The renderer reads pages without the visitor's
   * cookies, so it renders them locked: they get the app shell instead.
   */
  opened?: (path: string, c: Context<AppEnv>) => Promise<boolean>;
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
const text = (type: string) => ({
  ...answered,
  "Content-Type": `${type}; charset=utf-8`,
  "Cache-Control": "public, max-age=300",
});

export function seoRoutes(deps: Deps) {
  const identity = deps.identity ?? (async () => defaultIdentity);
  const app = new Hono<AppEnv>();
  app.get("/robots.txt", async (c) =>
    c.body(robotsTxt(deps.origin, await identity()), 200, text("text/plain")),
  );
  app.get("/sitemap.xml", async (c) =>
    c.body(
      sitemapXml(deps.origin, await listed(deps.sources)),
      200,
      text("application/xml"),
    ),
  );
  app.get("/llms.txt", async (c) =>
    c.body(
      llmsTxt(deps.origin, await identity(), await listed(deps.sources)),
      200,
      text("text/plain"),
    ),
  );
  app.get("/llms-full.txt", async (c) =>
    c.body(
      llmsFullTxt(deps.origin, await identity(), await listed(deps.sources)),
      200,
      text("text/plain"),
    ),
  );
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
    const failed = (error: unknown) => {
      deps.logger?.error({ err: error, path }, "Share card failed");
      return c.body("Not found", 404, answered);
    };
    try {
      const { png, etag } = await cards.card(path);
      const headers = {
        ...answered,
        "Content-Type": "image/png",
        ETag: etag,
        // Cards change when a page's words do; a day keeps shares fresh.
        "Cache-Control": "public, max-age=86400, stale-while-revalidate=604800",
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
    // A file the web build doesn't have is missing, not a page.
    if (filePath.test(path)) return c.body("Not found", 404, answered);
    // One address per page: /pricing/ answers 301 to /pricing (and /fr/ to
    // /fr), never a second copy or an empty shell. The app's own paths
    // are left to the app's router.
    if (path !== clean && !appPath.test(path)) return redirect(clean);
    if (!deps.renderer.enabled) return off();
    const headers = {
      ...answered,
      "Content-Type": "text/html; charset=utf-8",
      // The HTML names hashed asset files that change on deploy.
      "Cache-Control": "public, max-age=0, must-revalidate",
    };
    if (appPath.test(path)) {
      const shell = await deps.renderer.shell(true);
      return shell ? c.body(shell, 200, headers) : off();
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
    // With the query a page reads (a search, a calculator's inputs), so the
    // first response matches what the browser hydrates.
    const page = await deps.renderer.page(pageUrl(c.req.url));
    if (!page) return off();
    return c.body(page.html, page.status as 200, headers);
  });
  return app;
}
