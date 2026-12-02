import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  countryHeaderHosts,
  normaliseCountry,
  pageRedirectListSchema,
  type SiteCountry,
  siteCodeInputSchema,
  siteCodeSchema,
  siteConsentInputSchema,
  siteConsentSchema,
  siteCountryInputSchema,
  siteCountrySchema,
  siteLanguage,
  siteLanguagesInputSchema,
  siteLanguagesSchema,
  siteSettingsInputSchema,
  siteSettingsSchema,
} from "@repo/contracts";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import type { AppEnv } from "../../lib/context.js";
import {
  errorResponse,
  invalidRequest,
  json,
  signedIn,
} from "../../lib/openapi.js";
import { requireAdmin } from "../../middleware/admin.js";
import type { Auth } from "../auth/auth.js";
import type { Pages } from "../pages/service.js";
import type { SiteSettingsStore, StoredSettings } from "./settings.js";
import type { SiteInfo } from "./sources.js";

const adminErrors = {
  401: errorResponse("Sign in to continue"),
  403: errorResponse("Only admins can open the admin panel"),
};
const tags = ["Site settings"];

export function siteSettingsRoutes(
  auth: Auth,
  settings: SiteSettingsStore,
  site: Pick<SiteInfo, "defaults">,
  pages: Pick<Pages, "redirects" | "removeRedirect" | "pageUnder">,
  // Old addresses that answer 301 (pages' and answers'), which a new
  // language's prefix would otherwise hide.
  redirectSources: Pick<Pages, "redirectMap">[] = [],
) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  app.use("/admin/site/*", requireAdmin(auth));
  const answer = async ({
    updatedAt,
    defaultLanguage: _default,
    languages: _languages,
    countryHeader: _countryHeader,
    code: _code,
    consent: _consent,
    headers: _headers,
    overlayRules: _overlayRules,
    membersHome: _membersHome,
    ...saved
  }: StoredSettings) => ({
    ...saved,
    updatedAt: updatedAt?.toISOString() ?? null,
    defaults: await site.defaults(),
  });
  const languages = ({
    defaultLanguage,
    languages,
    updatedAt,
  }: StoredSettings) => ({
    defaultLanguage,
    languages,
    updatedAt: updatedAt?.toISOString() ?? null,
  });
  const code = (saved: StoredSettings) => ({
    ...saved.code,
    updatedAt: saved.updatedAt?.toISOString() ?? null,
  });
  const consent = (saved: StoredSettings) => ({
    ...saved.consent,
    updatedAt: saved.updatedAt?.toISOString() ?? null,
    countryKnown: saved.countryHeader !== "",
  });
  // The header, and what the admin's own request carries, so the card can
  // say whether it works before any visitor is counted.
  const country = (saved: StoredSettings, headers: Headers): SiteCountry => {
    const read = (name: string) => {
      try {
        return normaliseCountry(headers.get(name));
      } catch {
        return null;
      }
    };
    return {
      header: saved.countryHeader,
      updatedAt: saved.updatedAt?.toISOString() ?? null,
      yours: {
        country: saved.countryHeader ? read(saved.countryHeader) : null,
        present: countryHeaderHosts
          .map((host) => host.header)
          .filter((name) => headers.has(name)),
      },
    };
  };
  return app
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/site/settings",
        tags,
        security: signedIn,
        responses: {
          200: {
            description:
              "The site's name, summary, default share image, icons, extra robots lines and Search Console token, with the defaults empty fields fall back to",
            content: json(siteSettingsSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) => c.json(await answer(await settings.current()), 200),
    )
    .openapi(
      createRoute({
        method: "put",
        path: "/admin/site/settings",
        tags,
        security: signedIn,
        request: {
          body: { required: true, content: json(siteSettingsInputSchema) },
        },
        responses: {
          200: {
            description:
              "Saves the site settings; public pages show them at once",
            content: json(siteSettingsSchema),
          },
          400: errorResponse("A setting is not valid"),
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(
          await answer(
            await settings.save(c.get("session").user.id, c.req.valid("json")),
          ),
          200,
        ),
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/site/languages",
        tags,
        security: signedIn,
        responses: {
          200: {
            description:
              "The language the site's addresses are in, and its other languages, each served under its own prefix such as /fr",
            content: json(siteLanguagesSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) => c.json(languages(await settings.current()), 200),
    )
    .openapi(
      createRoute({
        method: "put",
        path: "/admin/site/languages",
        tags,
        security: signedIn,
        request: {
          body: { required: true, content: json(siteLanguagesInputSchema) },
        },
        responses: {
          200: {
            description:
              "Saves the site's languages. Published translations in a removed language stop being served and come back if it's added again.",
            content: json(siteLanguagesSchema),
          },
          400: errorResponse("A language is not one the site can offer"),
          409: errorResponse("A page's address already starts with that code"),
          ...adminErrors,
        },
      }),
      async (c) => {
        const input = c.req.valid("json");
        const before = await settings.current();
        // A new prefix can't hide a page or a redirect whose address already
        // starts with it.
        const added = input.languages.filter(
          (code) => !before.languages.includes(code),
        );
        const name = (code: string) => siteLanguage(code)?.name ?? code;
        const [page, maps] = await Promise.all([
          pages.pageUnder(added),
          added.length === 0
            ? []
            : Promise.all(
                redirectSources.map((source) => source.redirectMap()),
              ),
        ]);
        if (page) {
          const code = page.slug.split("/")[0] ?? page.slug;
          throw new HTTPException(409, {
            message: `"${page.title}" lives at /${page.slug}, so /${code} can't be the ${name(code)} pages' address. Change that page's address first.`,
          });
        }
        for (const map of maps)
          for (const from of map.keys()) {
            const code = added.find(
              (prefix) =>
                from === `/${prefix}` || from.startsWith(`/${prefix}/`),
            );
            if (code)
              throw new HTTPException(409, {
                message: `The old address ${from} redirects to ${map.get(from)}, so /${code} can't be the ${name(code)} pages' address. Remove that redirect in Site settings first.`,
              });
          }
        return c.json(
          languages(
            await settings.saveLanguages(c.get("session").user.id, input),
          ),
          200,
        );
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/site/country",
        tags,
        security: signedIn,
        responses: {
          200: {
            description:
              "The request header the site's proxy puts the visitor's country in (empty is off), and what the admin's own request carries",
            content: json(siteCountrySchema),
          },
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(country(await settings.current(), c.req.raw.headers), 200),
    )
    .openapi(
      createRoute({
        method: "put",
        path: "/admin/site/country",
        tags,
        security: signedIn,
        request: {
          body: { required: true, content: json(siteCountryInputSchema) },
        },
        responses: {
          200: {
            description:
              "Saves the country header. New assignments record the country from it, and tests and audience rules can use it; empty turns it off.",
            content: json(siteCountrySchema),
          },
          400: errorResponse("Not a header name"),
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(
          country(
            await settings.saveCountry(
              c.get("session").user.id,
              c.req.valid("json"),
            ),
            c.req.raw.headers,
          ),
          200,
        ),
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/site/code",
        tags,
        security: signedIn,
        responses: {
          200: {
            description:
              "Custom code added to every live site page's head and the end of its body (PRD 80)",
            content: json(siteCodeSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) => c.json(code(await settings.current()), 200),
    )
    .openapi(
      createRoute({
        method: "put",
        path: "/admin/site/code",
        tags,
        security: signedIn,
        request: {
          body: { required: true, content: json(siteCodeInputSchema) },
        },
        responses: {
          200: {
            description:
              "Saves the custom code. Live pages carry it at once; the app, the editor and previews never do.",
            content: json(siteCodeSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(
          code(
            await settings.saveCode(
              c.get("session").user.id,
              c.req.valid("json"),
            ),
          ),
          200,
        ),
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/site/consent",
        tags,
        security: signedIn,
        responses: {
          200: {
            description:
              "The site's cookie banner (PRD 80, part D): off, a notice, or opt-in, which holds back analytics, A/B tests and custom code until the visitor agrees",
            content: json(siteConsentSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) => c.json(consent(await settings.current()), 200),
    )
    .openapi(
      createRoute({
        method: "put",
        path: "/admin/site/consent",
        tags,
        security: signedIn,
        request: {
          body: { required: true, content: json(siteConsentInputSchema) },
        },
        responses: {
          200: {
            description:
              "Saves the cookie banner. Live pages show it at once; visitors who already answered keep their answer.",
            content: json(siteConsentSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(
          consent(
            await settings.saveConsent(
              c.get("session").user.id,
              c.req.valid("json"),
            ),
          ),
          200,
        ),
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/site/redirects",
        tags,
        security: signedIn,
        responses: {
          200: {
            description:
              "Old addresses of renamed pages, newest first, each answering 301 to the page's current address",
            content: json(pageRedirectListSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) => c.json(await pages.redirects(), 200),
    )
    .openapi(
      createRoute({
        method: "delete",
        path: "/admin/site/redirects",
        tags,
        security: signedIn,
        request: { query: z.object({ from: z.string().min(1).max(300) }) },
        responses: {
          204: { description: "The old address no longer redirects" },
          404: errorResponse("No redirect from that address"),
          ...adminErrors,
        },
      }),
      async (c) => {
        await pages.removeRedirect(c.req.valid("query").from);
        return c.body(null, 204);
      },
    );
}
