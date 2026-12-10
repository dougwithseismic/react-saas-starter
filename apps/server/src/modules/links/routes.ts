import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  analyticsWindowSchema,
  browserOf,
  createShortLinkSchema,
  createSwapSchema,
  deviceClass,
  hasOwnPreview,
  isOnSite,
  linkDestinationListSchema,
  linkDetailSchema,
  linkDeviceOf,
  linkImportResultSchema,
  linkImportSchema,
  linkKeySchema,
  linkLimits,
  linkStatRanges,
  linkStatsSchema,
  linkSubjectSchema,
  linksReportSchema,
  linkToolFetchResultSchema,
  linkToolFetchSchema,
  linkVariantResultsSchema,
  pickWinnerSchema,
  qrDesignSchema,
  qrPngSizes,
  qrPreviewSchema,
  qrSheetSizeIds,
  randomLinkKey,
  rotationResultsSchema,
  setShortDomainSchema,
  shareCardPath,
  shareLinkSchema,
  shortDomainStatusSchema,
  shortLinkKeySchema,
  shortLinkKinds,
  shortLinkListSchema,
  shortLinkUrl,
  systemOf,
  updateShortLinkSchema,
  variantLinksRequestSchema,
  variantLinksSchema,
} from "@repo/contracts";
import { getSessionCookie } from "better-auth/cookies";
import type { Context, MiddlewareHandler } from "hono";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import { CLIENT_IP_HEADER } from "../../lib/client-ip.js";
import type { AppEnv } from "../../lib/context.js";
import { privacyOf } from "../../lib/demo-privacy.js";
import {
  errorResponse,
  invalidRequest,
  json,
  signedIn,
} from "../../lib/openapi.js";
import { requireAdmin } from "../../middleware/admin.js";
import { fixedWindow } from "../../middleware/rate-limit.js";
import { isBot } from "../affiliates/links.js";
import { referrerHost } from "../analytics/store.js";
import type { Auth } from "../auth/auth.js";
import { type CountryHeader, visitorCountry } from "../experiments/country.js";
import { ensureVisitor } from "../experiments/visitor.js";
import type { LinkBulk } from "./bulk.js";
import type { QrCodes } from "./codes.js";
import type { ShortDomainService } from "./domain.js";
import { qrPng, qrSheet, sized } from "./qr.js";
import {
  type ClickKind,
  isPreviewBot,
  isScan,
  locationOf,
  previewPage,
  type ResolvedLink,
  routeFor,
  visitorKey,
} from "./redirect.js";
import type { Links } from "./service.js";
import type { LinkSwitch } from "./switch.js";
import { signLinkToken } from "./token.js";

const tags = ["Short links"];
const adminTags = ["Short links admin"];
const adminErrors = {
  401: errorResponse("Sign in to continue"),
  403: errorResponse("Only admins can open the admin panel"),
};
const notFound = { 404: errorResponse("Link not found") };
const linkParam = z.object({ linkId: z.string().min(1).max(200) });
const binary = (type: string) => ({
  [type]: { schema: z.string().openapi({ format: "binary" }) },
});

/** Who made the change, for the link's history. */
const actor = (c: Context<AppEnv>) => c.get("session")?.user.id ?? null;

/** A drawn QR code, never cached: the design can change. */
const fileHeaders = (type: string, filename: string, attachment = true) => ({
  "Content-Type": type,
  "Cache-Control": "private, no-store",
  "Content-Disposition": `${attachment ? "attachment" : "inline"}; filename="${filename}"`,
});

const missingPage = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Link not found</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;font-family:system-ui,-apple-system,sans-serif;color:#141b33;background:#fff}main{padding:24px;text-align:center;max-width:32rem}h1{font-size:1.5rem;margin:0 0 .5rem}a{color:#2f6bff}</style></head><body><main><h1>This link doesn't go anywhere</h1><p>Check the address, or <a href="/">go to the home page</a>.</p></main></body></html>`;

export type GoOptions = {
  origin: string;
  secret: string;
  secure: boolean;
  /** Consent: with opt-in on, no visitor id until the visitor says yes. */
  tracking?: MiddlewareHandler<AppEnv>;
  countryHeader?: CountryHeader;
  /** Clicks one address can record a window; the redirect never waits. */
  recordLimit?: { limit: number; windowMs: number };
  /** The site's name, for share cards. */
  siteName?: () => Promise<string>;
  /** The live short domain (part C), for a share card's address. */
  shortHost?: () => Promise<string | null>;
};

/**
 * A link's share card for social apps: its own fields, and for the empty
 * ones the destination's own when it's a page of the site (its title,
 * description and share card image). An address elsewhere has no defaults
 * here, so its card falls back to the link's name.
 */
async function cardFor(
  link: ResolvedLink & { title?: string },
  links: Links,
  options: GoOptions,
  destination: string,
  location: string,
) {
  const preview = link.preview ?? { title: "", description: "", image: "" };
  const onSite = isOnSite(destination);
  const entry = onSite ? await links.siteEntry(destination) : null;
  const absolute = (value: string) =>
    value ? new URL(value, options.origin).toString() : "";
  const path = new URL(destination, options.origin).pathname;
  const siteName = (await options.siteName?.().catch(() => "")) ?? "";
  const shortHost = (await options.shortHost?.().catch(() => null)) ?? null;
  return previewPage({
    title: preview.title || entry?.title || siteName || `/go/${link.key}`,
    description: preview.description || entry?.description || "",
    image: absolute(preview.image || (onSite ? shareCardPath(path) : "")),
    url: shortLinkUrl(options.origin, link.key, shortHost),
    location: new URL(location, options.origin).toString(),
    siteName,
  });
}

/** A visit through a link as its redirect saw it, for `visitKeeper`. */
type SeenVisit = {
  kind: ClickKind;
  at: Date;
  visitorId: string | null;
  visitorKey: string;
  /** The rotating arm it went to, if it was rotating. */
  arm?: string | null;
};

/**
 * Keeps clicks and scans in the background, so the redirect never waits:
 * at most the record limit from one address a window, and not a signed-in
 * admin's or an impersonation's (Analytics doesn't count them); members'
 * are, for attribution. /go/ and affiliates' /r/ (part C2) share it.
 */
function visitKeeper(auth: Auth, links: Links, options: GoOptions) {
  const records = fixedWindow(
    options.recordLimit ?? {
      limit: linkLimits.recordsPerMinute,
      windowMs: 60_000,
    },
  );
  const ownHost = new URL(options.origin).hostname.replace(/^www\./, "");
  return (
    c: Context<AppEnv>,
    /** The link, found (or made) once the answer has gone. */
    linkId: () => Promise<string | null>,
    visit: SeenVisit,
  ) => {
    const headers = c.req.raw.headers;
    const userAgent = headers.get("user-agent") ?? undefined;
    const untracked = Boolean(c.get("untracked"));
    if (!records.take(headers.get(CLIENT_IP_HEADER) ?? "unknown").ok) return;
    void (async () => {
      // Signed-in admins and impersonations aren't counted, as Analytics
      // doesn't count them; members are, for attribution.
      const session =
        !untracked && getSessionCookie(headers) !== null
          ? await auth.api.getSession({ headers }).catch(() => null)
          : null;
      if (session?.user.role === "admin" || session?.session.impersonatedBy)
        return;
      const id = await linkId();
      if (!id) return;
      await links.record(id, {
        kind: visit.kind,
        at: visit.at,
        referrer: referrerHost(headers.get("referer") ?? undefined, ownHost),
        country: await visitorCountry(headers, options.countryHeader),
        device: deviceClass(userAgent),
        system: systemOf(userAgent),
        browser: browserOf(userAgent),
        visitorId: visit.visitorId,
        visitorKey: visit.visitorKey,
        userId: session?.user.id ?? null,
        arm: visit.arm,
      });
    })().catch((error) =>
      links.logger?.warn(
        { errorName: error instanceof Error ? error.name : "Error" },
        "A short link's click wasn't kept",
      ),
    );
  };
}

/**
 * Affiliates' links (part C2). /r/<key> stays the affiliates' route: it
 * counts the visit for the affiliate, sets the referral cookie and sends
 * people on, as before. Once it has answered, a visit through an
 * affiliate's link that works (not the demo seed's) is kept as that link's
 * click or scan by /go/'s rules: bots and link previews aren't counted,
 * nor signed-in admins or impersonations, and the visitor id follows the
 * consent rules. Its only mark on the answer is that visitor cookie, set
 * after the referral cookie.
 */
export function affiliateLinkVisits(
  auth: Auth,
  links: Links,
  options: GoOptions,
): MiddlewareHandler<AppEnv> {
  const keep = visitKeeper(auth, links, options);
  return async (c, next) => {
    await next();
    if (c.req.method !== "GET" || c.res.status !== 302) return;
    const parsed = linkKeySchema.safeParse(
      /^\/r\/([^/]{1,200})\/?$/.exec(c.req.path)?.[1] ?? "",
    );
    if (!parsed.success) return;
    const key = parsed.data;
    const headers = c.req.raw.headers;
    const userAgent = headers.get("user-agent") ?? undefined;
    if (isBot(userAgent)) return;
    const target = await links.affiliateTarget(key).catch(() => null);
    if (!target?.live) return;
    // The consent rules as /go/ has them, then the visitor's id.
    if (options.tracking) await options.tracking(c, async () => {});
    const visitor = ensureVisitor(c, options.secure);
    const now = new Date();
    keep(
      c,
      async () => {
        if (target.linkId) return target.linkId;
        // Made or approved since the last sync: its link is made now.
        await links.syncAffiliates(now);
        return (await links.affiliateTarget(key)).linkId;
      },
      {
        kind: isScan(c.req.query()) ? "scan" : "click",
        at: now,
        visitorId: visitor.id,
        visitorKey: visitorKey({
          visitorId: visitor.id,
          ip: headers.get(CLIENT_IP_HEADER),
          userAgent,
          secret: options.secret,
          now,
        }),
      },
    );
  };
}

/**
 * /go/<key>: a 302 (never a 301, which browsers keep) with no-store, so a
 * new destination takes effect at once. Bots and link previews are sent on
 * without being counted (the affiliates' rule); everyone else's click or
 * scan is kept in the background.
 */
export function goRoutes(auth: Auth, links: Links, options: GoOptions) {
  const app = new OpenAPIHono<AppEnv>();
  if (options.tracking) app.use("/go/*", options.tracking);
  const keep = visitKeeper(auth, links, options);
  return app.openapi(
    createRoute({
      method: "get",
      path: "/go/{key}",
      tags,
      request: {
        params: z.object({ key: z.string().max(200) }),
        query: z.object({
          qr: z.string().optional().openapi({
            description:
              "Present on a QR code's address: the visit counts as a scan.",
          }),
        }),
      },
      responses: {
        200: {
          description:
            "For a social app or chat drawing a card (Facebook, X, LinkedIn, Slack, Discord, WhatsApp and the like) when the link has a share card of its own: a page of Open Graph tags that refreshes on to the destination. Search engines get the redirect.",
        },
        302: {
          description:
            "Sent on to the link's destination with its UTM tags (a page of the site also gets the link as its source, and a person sent there gets `lt`, a signed token good for a day naming the link and any variant of the page's test it opens, which the site hands to `POST /api/experiments/assign`): a device's own destination (iPhone and iPad, Android, computers) if it has one, else a rotating link's destination for this visitor (by weight, or a bandit's shares), or its fallback once it has expired. A link made with the Share button follows its page, post, product, course or event to a new address. `Cache-Control: no-store`. Public.",
        },
        404: { description: "No link has this key: a page saying so." },
      },
    }),
    async (c) => {
      const now = new Date();
      c.header("Cache-Control", "no-store");
      const link = await links.resolve(c.req.valid("param").key);
      if (!link) return c.html(missingPage, 404);
      const kind = isScan(c.req.query()) ? "scan" : "click";
      const headers = c.req.raw.headers;
      const userAgent = headers.get("user-agent") ?? undefined;
      const bot = isBot(userAgent);
      const ip = headers.get(CLIENT_IP_HEADER);
      const visitor = bot ? null : ensureVisitor(c, options.secure);
      const key = visitorKey({
        visitorId: visitor?.id ?? null,
        ip,
        userAgent,
        secret: options.secret,
        now,
      });
      // A device's own destination, a rotation's arm (the same one for the
      // same visitor), or where the link goes.
      const route = routeFor(
        link,
        { device: linkDeviceOf(userAgent), seed: key },
        now,
      );
      // A person sent to a page of the site carries the link token, so the
      // page's test knows the link and any variant it pins (PRD 149).
      const location = locationOf(
        link,
        route.destination,
        kind,
        options.origin,
        !bot && isOnSite(route.destination)
          ? signLinkToken(
              { linkId: link.id, pin: route.pin },
              options.secret,
              now,
            )
          : undefined,
      );
      // The thing it follows moved: the link goes there from now on.
      if (link.movedFrom)
        void links
          .follow(link.id, link.movedFrom, link.destination)
          .catch(() => undefined);
      // Social apps drawing a card get the link's own, if it has one.
      if (
        isPreviewBot(userAgent) &&
        link.preview &&
        hasOwnPreview(link.preview)
      )
        return c.html(
          await cardFor(link, links, options, route.destination, location),
          200,
        );
      if (!bot && visitor)
        keep(c, async () => link.id, {
          kind,
          at: now,
          visitorId: visitor.id,
          visitorKey: key,
          arm: route.arm,
        });
      c.header("Referrer-Policy", "no-referrer-when-downgrade");
      return c.redirect(location, 302);
    },
  );
}

/** Admin → Links, and Analytics → Links. Viewers read; admins change. */
export function linkAdminRoutes(
  auth: Auth,
  links: Links,
  codes: QrCodes,
  {
    bulk,
    domain,
    switcher,
  }: { bulk: LinkBulk; domain: ShortDomainService; switcher: LinkSwitch },
) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  app.use("/admin/links", requireAdmin(auth));
  app.use("/admin/links/*", requireAdmin(auth));
  app.use("/admin/analytics/links", requireAdmin(auth));

  /**
   * Which affiliates' links (part C2) the caller sees: all of them, but a
   * read-only account sees the demo seed's alone, as an affiliate's key
   * carries their name (PRD 114). Undefined for all.
   */
  const showsOf = (c: Context<AppEnv>) => {
    const privacy = privacyOf(c);
    return privacy.masks ? (id: string) => privacy.shows(id) : undefined;
  };
  // A link another way (its page, stats or QR code) is no different.
  app.use("/admin/links/*", async (c, next) => {
    const shows = showsOf(c);
    const linkId = /\/admin\/links\/([^/]+)/.exec(c.req.path)?.[1];
    if (shows && linkId) {
      const owner = await links.affiliateOf(linkId).catch(() => null);
      if (owner && !shows(owner.id))
        throw new HTTPException(404, { message: "Link not found" });
    }
    await next();
  });

  const adminRoute = <P extends string>(
    method: "get" | "post" | "put" | "patch" | "delete",
    path: P,
  ) => ({ method, path, tags: adminTags, security: signedIn }) as const;

  /** A design that won't scan isn't saved: refused with why. */
  async function assertScans(key: string, design: unknown) {
    const parsed = qrDesignSchema.parse(design);
    const { problems } = await codes.draw(key, parsed);
    if (problems.length > 0)
      throw new HTTPException(422, {
        message: `That QR design won't scan: ${problems.join(" ")}`,
      });
  }

  async function designed(linkId: string) {
    const link = await links.design(linkId);
    // Files read go-<key>, or r-<key> for an affiliate's link (part C2).
    const stem = `${link.prefix.replaceAll("/", "")}-${link.key}`;
    return {
      link,
      stem,
      ...(await codes.draw(link.key, link.qr, link.prefix)),
    };
  }

  const masked = <T extends { by: { name: string; email: string } | null }>(
    privacy: ReturnType<typeof privacyOf>,
    entries: T[],
  ) => entries.map((entry) => ({ ...entry, by: privacy.person(entry.by) }));

  return app
    .openapi(
      createRoute({
        ...adminRoute("get", "/admin/links"),
        request: {
          query: z.object({
            q: z.string().max(200).optional(),
            tag: z.string().max(64).optional(),
            archived: z
              .enum(["true", "false"])
              .optional()
              .transform((value) => value === "true"),
            kind: z.enum(shortLinkKinds).optional().openapi({
              description:
                "The site's own links (`links`) or affiliates' (`affiliates`); both without it.",
            }),
          }),
        },
        responses: {
          200: {
            description:
              "Short links, newest first, each with its clicks, scans and revenue over the last 30 days; every tag in use; and how many are live and archived. Affiliates' links are among them (part C2: each one's main link `/r/<code>` and named links `/r/<key>`, with `affiliate` saying whose), read-only here; a read-only account sees only the demo's sample affiliate's.",
            content: json(shortLinkListSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(
          await links.list(c.req.valid("query"), new Date(), showsOf(c)),
          200,
        ),
    )
    .openapi(
      createRoute({
        ...adminRoute("post", "/admin/links"),
        request: {
          body: { required: true, content: json(createShortLinkSchema) },
        },
        responses: {
          201: {
            description:
              "The link, made. Without a key, a random six-character one. Keys are unique across short links and affiliate links. A destination that's a page of the site with a test on it can open one variant of that test (`pin`, `targetPins` for device destinations, and each rotation arm's `pin`): the test's id and the variant's key. People a pin sends are kept out of the test's results.",
            content: json(linkDetailSchema),
          },
          409: errorResponse("The key is taken"),
          422: errorResponse(
            "The QR design won't scan, or a pin names a test that isn't on its destination's page, has ended, or has no such variant",
          ),
          ...adminErrors,
        },
      }),
      async (c) => {
        const input = c.req.valid("json");
        // A random key is as long as any other, so a stand-in checks it.
        await assertScans(input.key || randomLinkKey(), input.qr ?? {});
        return c.json(await links.create(input, actor(c)), 201);
      },
    )
    .openapi(
      createRoute({
        ...adminRoute("post", "/admin/links/import"),
        request: {
          body: { required: true, content: json(linkImportSchema) },
        },
        responses: {
          200: {
            description:
              "Makes the links in a CSV: a header row naming the columns (Destination, or URL, at least; Key, Title, Tags and the five UTM tags are read too), then a link a row. A blank key gets a random one. Rows it can't use (a bad destination, a key that's taken or used twice) are listed with their line and why; the rest are made together. The export's file has the same columns. A file exported from Bitly, Rebrandly, Short.io or Dub (or read with `POST /api/admin/links/import/fetch`) is read too: each link keeps its old key where it can (a taken one gets a new key, counted in `newKeys`), and its old address is kept on the link.",
            content: json(linkImportResultSchema),
          },
          400: errorResponse(
            "No Destination column, or more than 1,000 links in the file",
          ),
          409: errorResponse(
            "Another link took one of the file's keys meanwhile: none were made",
          ),
          ...adminErrors,
        },
      }),
      async (c) => {
        const done = await bulk.import(c.req.valid("json").csv, actor(c));
        // Counts only: never a row's contents.
        c.set("auditDetails", {
          added: done.added,
          refused: done.refused.length,
          newKeys: done.newKeys ?? 0,
        });
        return c.json(done, 200);
      },
    )
    .openapi(
      createRoute({
        ...adminRoute("post", "/admin/links/import/fetch"),
        request: {
          body: { required: true, content: json(linkToolFetchSchema) },
        },
        responses: {
          200: {
            description:
              "Reads an account's links from Bitly, Rebrandly, Short.io or Dub with an API key pasted for this request (never stored or logged): up to 1,000, as a CSV the import reads (Old short link, Destination, Title, Tags), saying whether there were more. Nothing is made: send the CSV to `POST /api/admin/links/import`. A link on the tool's shared domain (bit.ly, rebrand.ly, dub.sh…) can't keep working after the move; one on the buyer's own branded domain can, once that domain is the short domain here.",
            content: json(linkToolFetchResultSchema),
          },
          400: errorResponse("The tool didn't accept the key"),
          502: errorResponse(
            "The tool couldn't be reached, asked to slow down, or answered in a way the import doesn't read",
          ),
          ...adminErrors,
        },
      }),
      async (c) => {
        const { tool, apiKey } = c.req.valid("json");
        const read = await switcher.read(tool, apiKey);
        // The tool and a count: never the key or a link.
        c.set("auditDetails", { tool, links: read.links, more: read.more });
        return c.json(read, 200);
      },
    )
    .openapi(
      createRoute({
        ...adminRoute("get", "/admin/links/domain"),
        responses: {
          200: {
            description:
              "The short domain (part C), if one is set: its host, waiting or live, the DNS records to add (with whether each is in place) and why the last check didn't pass; whether this site adds it at the host itself (Railway's API) or the buyer does; and the site's own host. Short links and QR codes use it once it's live.",
            content: json(shortDomainStatusSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) => c.json(await domain.status(), 200),
    )
    .openapi(
      createRoute({
        ...adminRoute("put", "/admin/links/domain"),
        request: {
          body: { required: true, content: json(setShortDomainSchema) },
        },
        responses: {
          200: {
            description:
              "Sets the short domain, replacing any other: added at the host (Railway's API when it's connected), saved as waiting with the DNS records to add, and checked once. It's live once https://<host>/.well-known/short-link-domain answers as this site; then `/<key>` there opens the link as `/go/<key>` does.",
            content: json(shortDomainStatusSchema),
          },
          422: errorResponse("That's the site's own domain"),
          502: errorResponse("The host refused or didn't answer"),
          ...adminErrors,
        },
      }),
      async (c) => {
        const { host } = c.req.valid("json");
        const status = await domain.set(host, actor(c));
        c.set("auditDetails", { host, state: status.domain?.state ?? null });
        return c.json(status, 200);
      },
    )
    .openapi(
      createRoute({
        ...adminRoute("post", "/admin/links/domain/check"),
        responses: {
          200: {
            description:
              "Checks the short domain again: the records as the host sees them, and whether it answers as this site over HTTPS. Live when it does; waiting, with why, when it doesn't.",
            content: json(shortDomainStatusSchema),
          },
          404: errorResponse("No short domain is set"),
          ...adminErrors,
        },
      }),
      async (c) => {
        const status = await domain.check();
        c.set("auditDetails", {
          host: status.domain?.host ?? null,
          state: status.domain?.state ?? null,
        });
        return c.json(status, 200);
      },
    )
    .openapi(
      createRoute({
        ...adminRoute("delete", "/admin/links/domain"),
        responses: {
          200: {
            description:
              "Stops using the short domain: it's taken off the host, and links and QR codes go back to /go/ on the site. Codes already printed with it stop working once its DNS goes.",
            content: json(shortDomainStatusSchema),
          },
          502: errorResponse("The host refused or didn't answer"),
          ...adminErrors,
        },
      }),
      async (c) => {
        const before = (await domain.status()).domain?.host ?? null;
        const status = await domain.remove();
        c.set("auditDetails", { host: before });
        return c.json(status, 200);
      },
    )
    .openapi(
      createRoute({
        ...adminRoute("get", "/admin/links/export.csv"),
        responses: {
          200: {
            description:
              "Every link, live then archived, as CSV: the import's columns (Key, Destination, Title, Tags, UTM source, medium, campaign, term and content), then its short link, clicks, scans and revenue over the last 30 days, clicks and scans ever, health, whether it's archived and the day it was made. Values a spreadsheet would run as formulas start with '.",
            content: { "text/csv": { schema: z.string() } },
          },
          ...adminErrors,
        },
      }),
      async (c) => {
        const day = new Date().toISOString().slice(0, 10);
        return c.body(
          await bulk.csv(),
          200,
          fileHeaders("text/csv; charset=utf-8", `links-${day}.csv`),
        ) as never;
      },
    )
    .openapi(
      createRoute({
        ...adminRoute("get", "/admin/links/destinations"),
        responses: {
          200: {
            description:
              "The site's published pages, posts, products and courses, for the destination picker, with each page's tests that aren't completed and their variants (control first), for the Variant field.",
            content: json(linkDestinationListSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) => c.json(await links.destinations(), 200),
    )
    .openapi(
      createRoute({
        ...adminRoute("get", "/admin/links/share"),
        request: { query: linkSubjectSchema },
        responses: {
          200: {
            description:
              "The Share button's read: the page, post, product, course or event, and the live short link that follows it, or null when it has none yet.",
            content: json(shareLinkSchema),
          },
          422: errorResponse("It has no address of its own"),
          ...notFound,
          ...adminErrors,
        },
      }),
      async (c) => c.json(await links.shareFor(c.req.valid("query")), 200),
    )
    .openapi(
      createRoute({
        ...adminRoute("post", "/admin/links/share"),
        request: {
          body: { required: true, content: json(linkSubjectSchema) },
        },
        responses: {
          200: {
            description: "The thing's short link, which it already had.",
            content: json(shareLinkSchema),
          },
          201: {
            description:
              "A short link made for the thing: its slug as the key when that's free (else a random one), its title as the name and its slug as the campaign tag. The link follows the thing to a new address until it's sent somewhere else.",
            content: json(shareLinkSchema),
          },
          422: errorResponse("It has no address of its own"),
          ...notFound,
          ...adminErrors,
        },
      }),
      async (c) => {
        const { made, ...shared } = await links.share(
          c.req.valid("json"),
          actor(c),
        );
        return made ? c.json(shared, 201) : c.json(shared, 200);
      },
    )
    .openapi(
      createRoute({
        ...adminRoute("get", "/admin/links/variant-links"),
        request: { query: variantLinksRequestSchema },
        responses: {
          200: {
            description:
              "Links for each variant of a page's test (PRD 149): each variant's link, the oldest live one to the test's page that pins it, or null; its clicks and scans over the last 30 days; and the people it sent to the variant and how many reached the goal. `problem` says why links can't be made for this test (a product page's test, or one that has ended).",
            content: json(variantLinksSchema),
          },
          404: errorResponse("No such experiment"),
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(
          await links.variantLinks(c.req.valid("query").experimentId),
          200,
        ),
    )
    .openapi(
      createRoute({
        ...adminRoute("post", "/admin/links/variant-links"),
        request: {
          body: { required: true, content: json(variantLinksRequestSchema) },
        },
        responses: {
          200: {
            description: "Every variant already had its link.",
            content: json(variantLinksSchema),
          },
          201: {
            description:
              "A link made for each variant that had none, pinned to it: the page's slug and the variant's letter as the key when that's free (else a random one), the page and variant as its name, and the page's slug as the campaign tag with `variant-<key>` as content. People a pinned link sends are kept out of the test's results.",
            content: json(variantLinksSchema),
          },
          404: errorResponse("No such experiment"),
          422: errorResponse("The test is on a product's page, or has ended"),
          ...adminErrors,
        },
      }),
      async (c) => {
        const { made, ...found } = await links.makeVariantLinks(
          c.req.valid("json").experimentId,
          actor(c),
        );
        return made > 0 ? c.json(found, 201) : c.json(found, 200);
      },
    )
    .openapi(
      createRoute({
        ...adminRoute("get", "/admin/links/qr-preview"),
        request: {
          query: qrDesignSchema.extend({
            key: z.union([shortLinkKeySchema, z.literal("")]).default(""),
          }),
        },
        responses: {
          200: {
            description:
              "The QR designer's live preview: the code drawn in a design, and why it won't scan if it won't (contrast, a missing image, or a read-back that fails).",
            content: json(qrPreviewSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) => {
        const { key, ...design } = c.req.valid("query");
        const { drawn, problems } = await codes.draw(
          key || "preview",
          qrDesignSchema.parse(design),
        );
        c.header("Cache-Control", "private, no-store");
        return c.json({ svg: drawn.svg, problems }, 200);
      },
    )
    .openapi(
      createRoute({
        ...adminRoute("get", "/admin/links/{linkId}"),
        request: { params: linkParam },
        responses: {
          200: {
            description:
              "A link, with every change of where it went and the swaps waiting.",
            content: json(linkDetailSchema),
          },
          ...notFound,
          ...adminErrors,
        },
      }),
      async (c) => {
        const detail = await links.detail(c.req.valid("param").linkId);
        const privacy = privacyOf(c);
        return c.json(
          {
            ...detail,
            history: masked(privacy, detail.history),
            swaps: masked(privacy, detail.swaps),
          },
          200,
        );
      },
    )
    .openapi(
      createRoute({
        ...adminRoute("patch", "/admin/links/{linkId}"),
        request: {
          params: linkParam,
          body: { required: true, content: json(updateShortLinkSchema) },
        },
        responses: {
          200: {
            description:
              "The link, changed. A new destination is kept in its history; the key changes only while nothing has used the link; `archived` hides it from the list without stopping it. A new `pin` (or device or arm pin) is checked against its destination's page; one kept from before is dropped once its destination opens another page, and stays (flagged by `pinProblem`) once its test ends.",
            content: json(linkDetailSchema),
          },
          409: errorResponse(
            "The key is taken or fixed by use, or it's an affiliate's link (part C2), which changes in Admin → Affiliates",
          ),
          422: errorResponse(
            "The QR design won't scan, or a new pin doesn't fit its destination",
          ),
          ...notFound,
          ...adminErrors,
        },
      }),
      async (c) => {
        const { linkId } = c.req.valid("param");
        const patch = c.req.valid("json");
        // A new key makes a denser code, so the design is checked again.
        if (patch.qr || patch.key) {
          const current = await links.design(linkId);
          await assertScans(patch.key ?? current.key, patch.qr ?? current.qr);
        }
        return c.json(await links.update(linkId, patch, actor(c)), 200);
      },
    )
    .openapi(
      createRoute({
        ...adminRoute(
          "post",
          "/admin/links/{linkId}/history/{changeId}/restore",
        ),
        request: {
          params: linkParam.extend({ changeId: z.string().min(1).max(200) }),
        },
        responses: {
          200: {
            description:
              "The link sent back to where that change sent it, kept as a change of its own.",
            content: json(linkDetailSchema),
          },
          ...notFound,
          ...adminErrors,
        },
      }),
      async (c) => {
        const { linkId, changeId } = c.req.valid("param");
        return c.json(await links.restore(linkId, changeId, actor(c)), 200);
      },
    )
    .openapi(
      createRoute({
        ...adminRoute("post", "/admin/links/{linkId}/swaps"),
        request: {
          params: linkParam,
          body: { required: true, content: json(createSwapSchema) },
        },
        responses: {
          201: {
            description:
              "A swap set: at that time the link starts going to the new destination (checked every minute), opening the variant `pin` names, or whatever the page's test shows without one.",
            content: json(linkDetailSchema),
          },
          422: errorResponse(
            "The time has passed, too many swaps wait, or the pin doesn't fit the destination",
          ),
          ...notFound,
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(
          await links.addSwap(
            c.req.valid("param").linkId,
            c.req.valid("json"),
            actor(c),
          ),
          201,
        ),
    )
    .openapi(
      createRoute({
        ...adminRoute("delete", "/admin/links/{linkId}/swaps/{swapId}"),
        request: {
          params: linkParam.extend({ swapId: z.string().min(1).max(200) }),
        },
        responses: {
          200: {
            description: "The swap, removed before its time.",
            content: json(linkDetailSchema),
          },
          ...notFound,
          ...adminErrors,
        },
      }),
      async (c) => {
        const { linkId, swapId } = c.req.valid("param");
        return c.json(await links.removeSwap(linkId, swapId), 200);
      },
    )
    .openapi(
      createRoute({
        ...adminRoute("get", "/admin/links/{linkId}/stats"),
        request: {
          params: linkParam,
          query: z.object({
            range: z.enum(linkStatRanges).default("30d"),
          }),
        },
        responses: {
          200: {
            description:
              "A link's clicks and scans over 7 days, 30 days, 12 months or all time; unique visitors; top referrers, countries, devices, systems and browsers; and the sign-ups, subscriptions, orders and revenue (net of tax and refunds) it led to within 30 days of a click (last click wins). Signed-in admins aren't counted.",
            content: json(linkStatsSchema),
          },
          ...notFound,
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(
          await links.stats(
            c.req.valid("param").linkId,
            c.req.valid("query").range,
          ),
          200,
        ),
    )
    .openapi(
      createRoute({
        ...adminRoute("get", "/admin/links/{linkId}/rotation"),
        request: { params: linkParam },
        responses: {
          200: {
            description:
              "A rotating link's destinations in this run: the people each sent, those who reached the goal afterwards (registered events), the sales and revenue each led to (last click, net of tax and refunds, in the currency most of it came in), each one's chance to be best by the goal or by revenue, its share of new visitors, and the winner once one is clearly best with enough people through every destination.",
            content: json(rotationResultsSchema),
          },
          ...notFound,
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(await links.rotation(c.req.valid("param").linkId), 200),
    )
    .openapi(
      createRoute({
        ...adminRoute("get", "/admin/links/{linkId}/variants"),
        request: { params: linkParam },
        responses: {
          200: {
            description:
              "The tests on the link's pages, by variant (PRD 149): every test it brought people into and any test on its pages that isn't completed, with the people it brought to each variant, how many converted, how many it pinned (kept out of the test's results), and which variant it pins now, if any.",
            content: json(linkVariantResultsSchema),
          },
          ...notFound,
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(await links.variants(c.req.valid("param").linkId), 200),
    )
    .openapi(
      createRoute({
        ...adminRoute("post", "/admin/links/{linkId}/rotation/winner"),
        request: {
          params: linkParam,
          body: { required: true, content: json(pickWinnerSchema) },
        },
        responses: {
          200: {
            description:
              "Everyone sent to one destination of the rotation: the link goes there (kept in its history), opening the variant that destination pinned, if any, and stops rotating.",
            content: json(linkDetailSchema),
          },
          422: errorResponse("It isn't rotating, or has no such destination"),
          ...notFound,
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(
          await links.pickWinner(
            c.req.valid("param").linkId,
            c.req.valid("json").arm,
            actor(c),
          ),
          200,
        ),
    )
    .openapi(
      createRoute({
        ...adminRoute("get", "/admin/links/{linkId}/qr.svg"),
        request: {
          params: linkParam,
          query: z.object({ download: z.string().optional() }),
        },
        responses: {
          200: {
            description: "The link's QR code as SVG, in its saved design.",
            content: binary("image/svg+xml"),
          },
          ...notFound,
          ...adminErrors,
        },
      }),
      async (c) => {
        const { stem, drawn } = await designed(c.req.valid("param").linkId);
        const download = c.req.valid("query").download !== undefined;
        return c.body(
          sized(drawn, 1024),
          200,
          fileHeaders("image/svg+xml; charset=utf-8", `${stem}.svg`, download),
        ) as never;
      },
    )
    .openapi(
      createRoute({
        ...adminRoute("get", "/admin/links/{linkId}/qr.png"),
        request: {
          params: linkParam,
          query: z.object({
            size: z.coerce
              .number()
              .refine((value) =>
                (qrPngSizes as readonly number[]).includes(value),
              )
              .default(1024),
          }),
        },
        responses: {
          200: {
            description:
              "The link's QR code as a PNG, 512, 1024 or 2048 pixels wide.",
            content: binary("image/png"),
          },
          ...notFound,
          ...adminErrors,
        },
      }),
      async (c) => {
        const { stem, drawn } = await designed(c.req.valid("param").linkId);
        const size = c.req.valid("query").size;
        return c.body(
          new Uint8Array(await qrPng(drawn, size)),
          200,
          fileHeaders("image/png", `${stem}-${size}.png`),
        ) as never;
      },
    )
    .openapi(
      createRoute({
        ...adminRoute("get", "/admin/links/{linkId}/qr.pdf"),
        request: {
          params: linkParam,
          query: z.object({ paper: z.enum(qrSheetSizeIds).default("a5") }),
        },
        responses: {
          200: {
            description:
              "A print sheet: the QR code centred on A6, A5 or A4 with the short link under it, at 300 dpi.",
            content: binary("application/pdf"),
          },
          ...notFound,
          ...adminErrors,
        },
      }),
      async (c) => {
        const { link, stem, drawn, color } = await designed(
          c.req.valid("param").linkId,
        );
        const paper = c.req.valid("query").paper;
        const pdf = await qrSheet(drawn, {
          size: paper,
          url: await codes.url(link.key, link.prefix),
          color,
          title: link.title || `${link.prefix}${link.key}`,
        });
        return c.body(
          new Uint8Array(pdf),
          200,
          fileHeaders("application/pdf", `${stem}-${paper}.pdf`),
        ) as never;
      },
    )
    .openapi(
      createRoute({
        ...adminRoute("get", "/admin/analytics/links"),
        request: {
          query: z.object({
            days: z.string().optional().openapi({ example: "30" }),
          }),
        },
        responses: {
          200: {
            description:
              "Analytics → Links: the top short links by clicks and scans and by revenue (last click within 30 days, net of tax and refunds) in the window, with totals.",
            content: json(linksReportSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(
          await links.report(
            analyticsWindowSchema.parse(c.req.valid("query").days),
            new Date(),
            showsOf(c),
          ),
          200,
        ),
    );
}
