/*
 * Server-rendered pages (PRD 33). The web app builds a render bundle
 * (`apps/web/src/entry-server.tsx`); this module loads it, renders a public
 * address with it, and writes the result into the web app's own built
 * index.html, fetched from the web service so its asset names always match
 * what that service serves. Anything that goes wrong falls back to the plain
 * app shell, so a render bug never takes a page down.
 */
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  type Head,
  headHtml,
  type SiteCodeInput,
  type SiteConsentInput,
  signedInAttribute,
  siteCodeMarkers,
} from "@repo/contracts";
import type { Logger } from "../../lib/logger.js";

/** What the web bundle's `render` returns (see entry-server.tsx). */
export type RenderResult = {
  status: number;
  html: string;
  head: Head;
  css: string;
  /**
   * The site's published styles (PRD 77, part B), apart from the layers'
   * so the browser can take them over when the editor opens.
   */
  siteCss?: string;
  state: unknown;
  holdMain: boolean;
  /** The page's language tag for `<html lang>` (PRD 54). */
  lang?: string;
  /** The site page's own head code (PRD 80), as published. */
  pageHead?: string;
  /**
   * The system page drawn instead of the site (PRD 92), else "live"; a
   * bundle older than PRD 92 says nothing, which counts as live.
   */
  siteMode?: string;
  /**
   * What it drew depends on who's looking (PRD 94): the page locks
   * something, or a coded page asked about a `<Locked>`. A signed-in
   * visitor gets their own render.
   */
  locks?: boolean;
};
export type RenderFunction = (input: {
  url: string;
  origin: string;
  fetch: (path: string, init?: RequestInit) => Promise<Response>;
}) => Promise<RenderResult>;

type Template = { html: string; css: string[] };
export type RenderedPage = {
  status: number;
  html: string;
  /** What it drew depends on who's looking (PRD 94). */
  locks?: boolean;
};
/**
 * A request the render makes to the API. Only `cookie` carries who's
 * asking: a cookie in `headers` is dropped. `clientIp` is the visitor's
 * address, so the API's per-address limits count their render as theirs.
 * `userAgent` is the visitor's browser, for a page rendered for them alone
 * (PRD 94, part B: a crawler uses no free reads); a shared render sends
 * none.
 */
export type ApiInit = RequestInit & {
  cookie?: string;
  clientIp?: string;
  userAgent?: string;
};

type Options = {
  origin: string;
  /** The web service's address, serving index.html and the manifest. */
  templateUrl?: string;
  /** The render bundle's path, or a render function (tests). */
  entry?: string | RenderFunction;
  /**
   * Serves `/api/...` in-process for the render, with the request's
   * method, body and headers; with a visitor's cookie for a page rendered
   * for them alone (PRD 94).
   */
  fetchApi: (path: string, init?: ApiInit) => Promise<Response>;
  logger?: Pick<Logger, "error" | "warn">;
  load?: typeof fetch;
  now?: () => number;
  /**
   * The site's custom code, for every rendered public page, and its icons,
   * for every page the server sends (PRD 80).
   */
  site?: () => Promise<SiteHtml>;
};

/** What the site's settings add to the HTML (PRD 80). */
export type SiteHtml = SiteCodeInput & {
  favicon?: string;
  appIcon?: string;
  /** The site's Primary, for the phone's toolbar (PRD 102, part D). */
  themeColor?: string;
  consent?: Pick<SiteConsentInput, "mode" | "regional">;
};

const templateTtl = 10_000;
const pageTtl = 60_000;
const maxPages = 300;

/** The bundle above the server's own folder, from source, build or image. */
export function findSsrEntry(given?: string) {
  if (given) return resolve(given);
  const starts = [dirname(fileURLToPath(import.meta.url)), process.cwd()];
  for (const start of starts) {
    let dir = start;
    for (let depth = 0; depth < 8; depth += 1) {
      const candidate = join(dir, "apps", "web", "dist-ssr", "entry-server.js");
      if (existsSync(candidate)) return candidate;
      const parent = dirname(dir);
      if (parent === dir) break;
      dir = parent;
    }
  }
  return null;
}

// Scripts and styles the rendered page carries. `ssr-js` marks a browser
// that runs scripts, so a page with an experiment hides its main content
// until the client has drawn the visitor's arm; without scripts (crawlers)
// it shows the control.
const holdStyle =
  "<style>.ssr-js #root[data-ssr-hold] main{visibility:hidden}</style>" +
  "<script>document.documentElement.classList.add('ssr-js')</script>";

function json(value: unknown) {
  return JSON.stringify(value)
    .replaceAll("<", "\\u003c")
    .replaceAll(" ", "\\u2028")
    .replaceAll(" ", "\\u2029");
}

/** Vite's build manifest: each chunk's stylesheets and the chunks it loads. */
export type Manifest = Record<
  string,
  { css?: string[]; imports?: string[]; dynamicImports?: string[] }
>;

/**
 * Every stylesheet the web build made, the app's own first. A server-rendered
 * page links them all, so it never paints before the site's styles arrive.
 * They're small and scoped to the site; picking a page's own by chunk broke
 * once the bundler merged the site page into a shared chunk, and the page
 * painted unstyled, then snapped to its styles when its script loaded.
 */
export function stylesFor(manifest: Manifest) {
  const css = new Set<string>();
  for (const file of manifest["index.html"]?.css ?? []) css.add(`/${file}`);
  for (const chunk of Object.values(manifest))
    for (const file of chunk.css ?? []) css.add(`/${file}`);
  return [...css];
}

/** The shell's own title and description give way to the page's. */
function withoutDefaultHead(html: string) {
  return html
    .replace(/<title>[\s\S]*?<\/title>/, "")
    .replace(/<meta name="description"[^>]*>/, "");
}

/** The tab and home-screen icons, when the site has them, and its colour. */
function iconLinks(site?: SiteHtml) {
  const links = [
    ...(site?.favicon ? [{ rel: "icon", href: site.favicon }] : []),
    ...(site?.appIcon ? [{ rel: "apple-touch-icon", href: site.appIcon }] : []),
  ];
  const meta = site?.themeColor
    ? [{ name: "theme-color", content: site.themeColor }]
    : [];
  return links.length + meta.length > 0
    ? headHtml({ meta, links }, "data-site-icon")
    : "";
}

/** Custom code between comments, so the browser can find it again. */
const marked = (name: string, html: string | undefined) =>
  html ? `<!--${name}-->${html}<!--/${name}-->` : "";

/**
 * The cookie banner's mode (PRD 80, part D), read by the browser before any
 * analytics starts, on site pages and the app's alike.
 */
function consentMeta(site?: SiteHtml) {
  const consent = site?.consent;
  // "off" is said too: a page without the tag leaves the browser asking.
  if (!consent) return "";
  const content = consent.regional ? `${consent.mode} regional` : consent.mode;
  return `<meta name="site-consent" content="${content}">`;
}

export function composePage(
  template: Template,
  result: RenderResult,
  code?: SiteHtml,
) {
  const links = template.css
    .filter((href) => !template.html.includes(href))
    .map((href) => `<link rel="stylesheet" crossorigin href="${href}">`)
    .join("");
  // With opt-in, custom code waits in the browser for the visitor's yes
  // (see useSiteCode): the same HTML goes to everyone.
  const held = code?.consent?.mode === "opt-in";
  const head =
    headHtml(result.head) +
    iconLinks(code) +
    consentMeta(code) +
    links +
    (result.siteCss
      ? `<style data-site-styles="server">${result.siteCss}</style>`
      : "") +
    (result.css ? `<style data-layers-ssr>${result.css}</style>` : "") +
    (result.holdMain ? holdStyle : "") +
    // Custom code last, so it can rely on what the page already has.
    (held
      ? ""
      : marked(siteCodeMarkers.siteHead, code?.headCode) +
        marked(siteCodeMarkers.pageHead, result.pageHead));
  const root = `<div id="root" data-ssr${result.holdMain ? " data-ssr-hold" : ""}>${result.html}</div>`;
  // The page's own language (PRD 54); tags are letters, digits and hyphens.
  // The template's own stays in data-template-lang, for the app's pages
  // after the visitor leaves the site.
  const lang =
    result.lang && /^[A-Za-z0-9-]{2,20}$/.test(result.lang)
      ? result.lang
      : null;
  const html = lang
    ? template.html.replace(/<html\b([^>]*)>/, (_, attributes: string) => {
        const before = /\slang="([^"]*)"/.exec(attributes)?.[1];
        const rest = attributes.replace(/\slang="[^"]*"/, "");
        const kept =
          before && before !== lang ? ` data-template-lang="${before}"` : "";
        return `<html${rest} lang="${lang}"${kept}>`;
      })
    : template.html;
  // Replacer functions, so a "$" in page text is never read as a pattern.
  return withoutDefaultHead(html)
    .replace("</head>", () => `${head}</head>`)
    .replace(/<div id="boot-loading"[^>]*><\/div>/, "")
    .replace('<div id="root"></div>', () => root)
    .replace(
      "</body>",
      () =>
        `<script id="__SSR__" type="application/json">${json(result.state)}</script>${held ? "" : marked(siteCodeMarkers.siteBodyEnd, code?.bodyEndCode)}</body>`,
    );
}

/**
 * A page rendered for a signed-in visitor says so on `<html>`, so its
 * header shows their button from the first paint (`signedInAttribute`).
 * Never on a shared render: that HTML is everyone's.
 */
export function markSignedIn(html: string) {
  return html.replace(/<html\b([^>]*)>/, (whole, attributes: string) =>
    attributes.includes(signedInAttribute)
      ? whole
      : `<html${attributes} ${signedInAttribute}="">`,
  );
}

/** The plain app shell, for app paths and as the fallback. */
export function composeShell(
  template: Template,
  noindex: boolean,
  site?: SiteHtml,
) {
  const head =
    (noindex ? '<meta name="robots" content="noindex">' : "") +
    iconLinks(site) +
    consentMeta(site);
  return head
    ? template.html.replace("</head>", () => `${head}</head>`)
    : template.html;
}

export function createRenderer(options: Options) {
  const load = options.load ?? fetch;
  const now = options.now ?? Date.now;
  let template: { value: Template; at: number } | null = null;
  let renderFn: Promise<RenderFunction | null> | null = null;
  const cache = new Map<
    string,
    { page: RenderedPage; at: number; until?: number }
  >();

  async function readTemplate(): Promise<Template | null> {
    if (!options.templateUrl) return null;
    if (template && now() - template.at < templateTtl) return template.value;
    const base = options.templateUrl.replace(/\/+$/, "");
    try {
      const [htmlResponse, manifestResponse] = await Promise.all([
        load(`${base}/index.html`),
        load(`${base}/.vite/manifest.json`).catch(() => null),
      ]);
      if (!htmlResponse.ok)
        throw new Error(`index.html: ${htmlResponse.status}`);
      const html = await htmlResponse.text();
      const manifest = manifestResponse?.ok
        ? ((await manifestResponse.json()) as Manifest)
        : {};
      const css = stylesFor(manifest);
      template = { value: { html, css }, at: now() };
    } catch (error) {
      options.logger?.warn(
        { err: error },
        "Couldn't fetch the web app's index.html",
      );
      // Keep serving the last good copy.
      if (template) template.at = now();
    }
    return template?.value ?? null;
  }

  /** The site's settings, or none when they can't be read. */
  async function siteHtml() {
    try {
      return await options.site?.();
    } catch (error) {
      options.logger?.warn({ err: error }, "Couldn't read the site's settings");
      return undefined;
    }
  }

  function renderer() {
    if (!renderFn) {
      const entry = options.entry;
      renderFn =
        typeof entry === "function"
          ? Promise.resolve(entry)
          : (async () => {
              const path = entry ?? findSsrEntry();
              if (!path || !existsSync(path)) return null;
              try {
                const module = (await import(pathToFileURL(path).href)) as {
                  render: RenderFunction;
                };
                return module.render;
              } catch (error) {
                options.logger?.error(
                  { err: error },
                  "Couldn't load the render bundle",
                );
                // Try again on the next request.
                renderFn = null;
                return null;
              }
            })();
    }
    return renderFn;
  }

  return {
    /** Whether pages can be rendered at all (a template address is set). */
    enabled: Boolean(options.templateUrl),
    async shell(noindex: boolean): Promise<string | null> {
      const value = await readTemplate();
      return value ? composeShell(value, noindex, await siteHtml()) : null;
    },
    /**
     * A public address as HTML, or null when there is no template. `key`
     * keeps it apart from the page usually at that address (the coming
     * soon page at / while the site isn't live, PRD 92), so another
     * server's change of status never serves one in place of the other.
     * `mode` is what the caller decided this visitor sees ("live", or the
     * system page's mode): the render reads the status again, and if it
     * changed in between, what it drew is sent once and never kept, so a
     * maintenance page can't stay cached as the live page after reopening.
     */
    async page(
      url: string,
      {
        key = url,
        mode,
        cookie,
        clientIp,
        userAgent,
        until,
      }: {
        key?: string;
        mode?: string;
        // A members-only page for a signed-in visitor (PRD 94): rendered
        // with their cookie, so it shows what they may see, and never kept.
        cookie?: string;
        // The visitor's address, for the API's per-address limits.
        clientIp?: string;
        // The visitor's browser, with their cookie (PRD 94, part B).
        userAgent?: string;
        // When what it draws changes on its own (an early-access lock
        // lifting, PRD 94 part B), in ms: it's kept no longer than that.
        until?: number;
      } = {},
    ): Promise<RenderedPage | null> {
      const value = await readTemplate();
      if (!value) return null;
      const hit = cookie ? undefined : cache.get(key);
      if (
        hit &&
        now() - hit.at < pageTtl &&
        (hit.until === undefined || now() < hit.until)
      )
        return hit.page;
      const [render, site] = await Promise.all([renderer(), siteHtml()]);
      if (!render)
        return { status: 200, html: composeShell(value, false, site) };
      try {
        const result = await render({
          url,
          origin: options.origin,
          fetch: (path, init) =>
            options.fetchApi(path, { ...init, cookie, clientIp, userAgent }),
        });
        const page: RenderedPage = {
          status: result.status,
          html: composePage(value, result, site),
          ...(result.locks ? { locks: true } : {}),
        };
        // Only plain addresses are kept: a search or a calculator's inputs
        // would push the site's pages out.
        const asDecided = !mode || (result.siteMode ?? "live") === mode;
        if (!url.includes("?") && asDecided && !cookie) {
          if (cache.size >= maxPages)
            cache.delete(cache.keys().next().value as string);
          cache.set(key, {
            page,
            at: now(),
            ...(until !== undefined ? { until } : {}),
          });
        }
        return page;
      } catch (error) {
        options.logger?.error({ err: error, url }, "Server render failed");
        return { status: 200, html: composeShell(value, false, site) };
      }
    },
    /** Forget rendered pages (after a publish). */
    clear() {
      cache.clear();
    },
  };
}
export type Renderer = ReturnType<typeof createRenderer>;
