/*
 * Term of the day and the embed card (PRD 96, part B).
 *
 * `GET /api/glossary-today` picks the day's term on the server, in the
 * site's time zone, so the page's server HTML and its hydration agree. It
 * sits beside /api/glossary-links rather than under /api/glossary/, where
 * a term called "Today" would own the address.
 *
 * `GET /api/embed/glossary/{slug}` is a published term's definition card as
 * a small HTML page with no script, for partners to put in an iframe. It's
 * the one address other sites may frame (app.ts gives it its own secure
 * headers): it has no forms and no session, and its links open the site in
 * a new tab, so framing it can't be used to trick anyone into acting here.
 */
import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  escapeHtml,
  glossaryEmbedHeight,
  glossaryPath,
  glossaryTermUrl,
  glossaryTodayQuerySchema,
  glossaryTodaySchema,
} from "@repo/contracts";
import { z } from "zod";
import type { AppEnv } from "../../lib/context.js";
import { errorResponse, invalidRequest, json } from "../../lib/openapi.js";
import { rateLimit } from "../../middleware/rate-limit.js";
import type { Glossary } from "./service.js";

/** What the embed and the day's term need of the site. */
export type EmbedSite = {
  /** The site's name, in the card's link. */
  name: string;
  /** The site's time zone, for the day's date. */
  timeZone: string;
  /** The site's default language, for the card's `lang`. */
  language: string;
};

/** Requests a minute from one address to the embed card. */
export const embedLimit = { limit: 120, windowMs: 60_000 };

const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/**
 * A glossary term's embed card, exactly: /api/embed/glossary/<slug>. The
 * only address app.ts lets other origins frame.
 */
export const isGlossaryEmbed = (path: string) => {
  const slug = /^\/api\/embed\/glossary\/([^/]{1,100})$/.exec(path)?.[1];
  return slug !== undefined && slugPattern.test(slug);
};

/** The card's policy: no script, nothing loaded, any site may frame it. */
export const embedPolicy =
  "default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:; base-uri 'none'; form-action 'none'; frame-ancestors *";

const embedHeaders = (maxAge: number) => ({
  "Content-Type": "text/html; charset=utf-8",
  "Cache-Control": `public, max-age=${maxAge}`,
  "Content-Security-Policy": embedPolicy,
  "Cross-Origin-Resource-Policy": "cross-origin",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "X-Robots-Tag": "noindex",
});

// Laid out for an iframe 220px tall at any width: the name takes two lines
// at most and the definition three, and the link sits at the bottom.
const styles = `*,*::before,*::after{box-sizing:border-box}
html,body{margin:0;height:100%;background:transparent}
body{font:14px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;color:#18181b;-webkit-font-smoothing:antialiased}
.card{display:flex;flex-direction:column;height:100%;max-height:${glossaryEmbedHeight}px;padding:16px 20px;border:1px solid #e4e4e7;border-radius:12px;background:#fff;overflow:hidden}
.kicker{margin:0;font-size:12px;line-height:16px;letter-spacing:.06em;text-transform:uppercase;color:#71717a;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
h1{margin:6px 0 0;font-size:19px;line-height:24px;font-weight:650;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;line-clamp:2;overflow:hidden;overflow-wrap:anywhere}
.text{margin:6px 0 0;color:#3f3f46;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:3;line-clamp:3;overflow:hidden;overflow-wrap:anywhere}
.more{align-self:flex-start;max-width:100%;margin-top:auto;padding-top:10px;color:#1d4ed8;font-weight:550;text-decoration:none;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.more:hover{text-decoration:underline}
.more:focus-visible{outline:2px solid currentColor;outline-offset:-2px;border-radius:2px}
.dark{color:#f4f4f5}
.dark .card{border-color:#3f3f46;background:#18181b}
.dark .kicker{color:#a1a1aa}
.dark .text{color:#d4d4d8}
.dark .more{color:#93c5fd}
@media (max-width:360px){.card{padding:14px 16px}h1{font-size:17px;line-height:22px}}`;

function embedDocument({
  title,
  heading,
  text,
  link,
  canonical,
  site,
  dark,
}: {
  title: string;
  heading: string;
  text: string;
  link: { href: string; label: string };
  canonical?: string;
  site: EmbedSite;
  dark: boolean;
}) {
  return `<!doctype html>
<html lang="${escapeHtml(site.language || "en")}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex">
<title>${escapeHtml(title)}</title>
${canonical ? `<link rel="canonical" href="${escapeHtml(canonical)}">\n` : ""}<style>${styles}</style>
</head>
<body${dark ? ' class="dark"' : ""}>
<article class="card">
<p class="kicker">Glossary</p>
<h1>${escapeHtml(heading)}</h1>
<p class="text">${escapeHtml(text)}</p>
<a class="more" href="${escapeHtml(link.href)}" target="_blank" rel="noopener">${escapeHtml(link.label)}</a>
</article>
</body>
</html>
`;
}

/** A published term's card, as the embed shows it. */
export function embedCardHtml(
  origin: string,
  term: { slug: string; name: string; shortDefinition: string },
  site: EmbedSite,
  dark = false,
) {
  const href = glossaryTermUrl(origin, term.slug);
  return embedDocument({
    title: `${term.name}: definition | ${site.name}`,
    heading: term.name,
    text: term.shortDefinition,
    link: { href, label: `Read the full definition on ${site.name}` },
    // Search engines credit the term's own page, not the copy in a frame.
    canonical: href,
    site,
    dark,
  });
}

/** What an embed of a draft, removed or unknown term shows. */
export function embedMissingHtml(
  origin: string,
  site: EmbedSite,
  dark = false,
) {
  return embedDocument({
    title: `Definition not found | ${site.name}`,
    heading: "This definition isn't available",
    text: "It may have moved, or been taken down.",
    link: {
      href: new URL(glossaryPath, origin).href,
      label: `Browse the glossary on ${site.name}`,
    },
    site,
    dark,
  });
}

const embedQuerySchema = z.object({
  // "dark" draws the card on a dark background; anything else is light.
  theme: z.string().max(20).optional(),
});
const html = { "text/html": { schema: z.string() } };
const tags = ["Glossary"];

export function glossaryEmbedRoutes(
  glossary: Glossary,
  {
    origin,
    site,
    now = () => new Date(),
    limit = embedLimit,
  }: {
    /** The site's public origin (APP_ORIGIN): the card links back to it. */
    origin: string;
    site: () => Promise<EmbedSite>;
    now?: () => Date;
    /** The embed's limit per address (tests set a small one). */
    limit?: { limit: number; windowMs: number };
  },
) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  app.use("/embed/glossary/*", rateLimit(limit));
  return app
    .openapi(
      createRoute({
        method: "get",
        path: "/glossary-today",
        tags,
        request: { query: glossaryTodayQuerySchema },
        responses: {
          200: {
            description:
              "Term of the day: one published term for today's date in the site's time zone, the same for everyone that day. Consecutive days walk every term (or `topic`'s) before one repeats; `term` is null when none fits. Public; caches may keep it five minutes.",
            content: json(glossaryTodaySchema),
          },
        },
      }),
      async (c) => {
        const { topic } = c.req.valid("query");
        const { timeZone } = await site();
        const today = await glossary.today(now(), timeZone, topic);
        c.header("Cache-Control", "public, max-age=300");
        return c.json(today, 200);
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/embed/glossary/{slug}",
        tags,
        request: {
          params: z.object({ slug: z.string().min(1).max(200) }),
          query: embedQuerySchema,
        },
        responses: {
          200: {
            description:
              "A published term's definition card as a small HTML page with no script, for an iframe on another site (width 100%, height 220). Its name, short definition and a link to the term's page that opens in a new tab. Any site may frame it; nothing else on this origin can be framed. Kept five minutes, never indexed.",
            content: html,
          },
          404: {
            description:
              "A small HTML page saying the definition isn't available: the term is a draft, was removed, or never existed",
            content: html,
          },
          429: errorResponse("Too many requests from this address"),
        },
      }),
      async (c) => {
        const { slug } = c.req.valid("param");
        const dark = c.req.valid("query").theme === "dark";
        const [about, term] = await Promise.all([
          site(),
          slugPattern.test(slug) && slug.length <= 100
            ? glossary.embedCard(slug)
            : null,
        ]);
        if (!term)
          return c.body(
            embedMissingHtml(origin, about, dark),
            404,
            embedHeaders(60),
          );
        return c.body(
          embedCardHtml(origin, term, about, dark),
          200,
          embedHeaders(300),
        );
      },
    );
}
