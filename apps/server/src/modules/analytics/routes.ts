import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  type AiAgentsQuery,
  adminLiveSchema,
  aiAgentsReportSchema,
  aiCrawlerIntentSchema,
  aiCrawlerProviderSchema,
  analyticsContentSchema,
  analyticsConversionQuerySchema,
  analyticsConversionSchema,
  analyticsIngestSchema,
  analyticsOverviewSchema,
  analyticsWindowSchema,
  consentCookie,
  contentQuerySchema,
  deviceClass,
  experimentSpeedSchema,
  firstTouchQuerySchema,
  firstTouchResponseSchema,
  isReadOnly,
  isSitePath,
  liveBeatAnswerSchema,
  liveBeatSchema,
  presenceSchema,
  revenueQuerySchema,
  revenueReportSchema,
  revenueWindowSchema,
  speedQuerySchema,
  speedSummarySchema,
  speedWindowSchema,
  storeFunnelSchema,
  vitalsIngestSchema,
} from "@repo/contracts";
import type { Context } from "hono";
import { getCookie } from "hono/cookie";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import type { Environment } from "../../config/env.js";
import { addressBlock, CLIENT_IP_HEADER } from "../../lib/client-ip.js";
import type { AppEnv } from "../../lib/context.js";
import { privacyOf } from "../../lib/demo-privacy.js";
import {
  errorResponse,
  invalidRequest,
  json,
  signedIn,
} from "../../lib/openapi.js";
import { requireAdmin } from "../../middleware/admin.js";
import { rateLimit } from "../../middleware/rate-limit.js";
import type { Auth } from "../auth/auth.js";
import { type CountryHeader, visitorCountry } from "../experiments/country.js";
import { ensureVisitor, isBot, visitorId } from "../experiments/visitor.js";
import { type AiCrawlerTracker, sampleAiAgentsReport } from "./ai-crawlers.js";
import type { Attribution } from "./attribution.js";
import { createPresence, type LiveChat, type LivePresence } from "./live.js";
import type { Metrics } from "./metrics.js";
import { sampleOverview } from "./sample-overview.js";
import { sampleRevenueReport } from "./sample-revenue.js";
import type { Speed } from "./speed.js";
import { cleanPath, clientEvents, type EventStore } from "./store.js";

const tags = ["Analytics"];
const adminErrors = {
  401: errorResponse("Sign in to continue"),
  403: errorResponse("Only admins can open the admin panel"),
};

// A browser flushes every few seconds while a page is open.
export const ingestLimit = { limit: 120, windowMs: 60_000 };
/**
 * Admin → Live's beats and tabs (PRD 141): one a minute from each visible
 * tab, so a budget of their own per address block (an IPv6 /64 as one),
 * apart from the events', which they'd otherwise starve behind one NAT.
 */
export const liveLimit = { limit: 300, windowMs: 60_000 };

export function analyticsRoutes(
  auth: Auth,
  store: EventStore,
  metrics: Metrics,
  env: Pick<Environment, "NODE_ENV" | "APP_ORIGIN" | "DEMO_EMAIL">,
  attribution: Pick<Attribution, "forUser" | "forOrganization">,
  speed: Pick<Speed, "record" | "assignments" | "summary" | "experiment">,
  live: {
    /** Who's here that only this server's memory knows (PRD 141). */
    presence?: LivePresence;
    /** Country targeting's header (PRD 61), for Admin → Live's country. */
    countryHeader?: CountryHeader;
    /** Support's part (part B): open chats, Say hi and hellos waiting. */
    chat?: LiveChat;
    /** Server-side AI crawler & agent tracking (PRD 185). */
    aiCrawlers?: AiCrawlerTracker;
    /** Active robots.txt text, for live allowed/blocked bot posture (PRD 185). */
    robotsText?: () => Promise<string>;
  } = {},
  limits = ingestLimit,
  beats = liveLimit,
) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  const presence = live.presence ?? createPresence();
  app.use("/events", rateLimit(limits));
  app.use("/vitals", rateLimit(limits));
  app.use("/events/beat", rateLimit({ ...beats, key: addressBlock }));
  app.use("/presence", rateLimit({ ...beats, key: addressBlock }));

  /**
   * Who's counted: a customer by their account, a visitor by the cookie
   * alone. Admins, and admins acting as someone, aren't counted. A
   * read-only account (the shared demo anyone opens from a feature page,
   * PRD 106) is the signed-out visitor it is on the public site: counted
   * with no account, and only on site pages (`siteOnly`), not on the admin
   * screens it looks around.
   */
  async function customer(c: Context) {
    const headers = c.req.raw.headers;
    const session = /session_token/.test(headers.get("cookie") ?? "")
      ? await auth.api.getSession({ headers })
      : null;
    if (session?.user.role === "admin" || session?.session.impersonatedBy)
      return null;
    if (isReadOnly(session?.user.role)) return { userId: null, siteOnly: true };
    return { userId: session?.user.id ?? null, siteOnly: false };
  }
  app.use("/admin/analytics/*", requireAdmin(auth));
  app.use("/admin/live", requireAdmin(auth));

  return app
    .openapi(
      createRoute({
        method: "post",
        path: "/events",
        tags,
        request: {
          body: { required: true, content: json(analyticsIngestSchema) },
        },
        responses: {
          204: {
            description:
              "Stored in the background. Unregistered events and properties are dropped; bots, signed-in admins and impersonations are not stored. A read-only account's are stored as a signed-out visitor's, on site pages only. Sets the exp_vid cookie when missing. Public.",
          },
          400: errorResponse("The request is not valid"),
          429: errorResponse("Too many requests from this address"),
        },
      }),
      async (c) => {
        const input = c.req.valid("json");
        const { id, bot } = ensureVisitor(c, env.NODE_ENV === "production");
        if (bot || !id || !input.events.length) return c.body(null, 204);
        const visitor = await customer(c);
        if (!visitor) return c.body(null, 204);
        const events = input.events.filter((event) => {
          // Beats come on their own (`/events/beat`), with their budget.
          if (event.name === "engagement") return false;
          if (!visitor.siteOnly) return true;
          const path = cleanPath(event.path);
          return !!path && isSitePath(path);
        });
        if (!events.length) return c.body(null, 204);
        void store.enqueue(
          clientEvents(
            { ...input, events },
            { visitorId: id, userId: visitor.userId },
            env.APP_ORIGIN,
          ),
        );
        // Admin → Live's country and device: kept in memory for 5 minutes,
        // never stored with the events (PRD 141).
        const headers = c.req.raw.headers;
        const kind = deviceClass(headers.get("user-agent"));
        void visitorCountry(headers, live.countryHeader)
          .catch(() => null)
          .then((country) => presence.seen(id, { country, device: kind }));
        return c.body(null, 204);
      },
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/events/beat",
        tags,
        request: {
          body: { required: true, content: json(liveBeatSchema) },
        },
        responses: {
          200: {
            description:
              "Stored as below, and the team said hi to this browser from Admin → Live (part B): its chat bubble takes the hello with `POST /api/support/hello`.",
            content: json(liveBeatAnswerSchema),
          },
          204: {
            description:
              "The beat (PRD 141): a page stayed visible another minute, stored as an `engagement` event in the visit the browser names, so Admin → Live keeps a reader on one page. Taken only from a visitor analytics already counts (the exp_vid cookie and, with the opt-in banner, a yes); it never sets the cookie. Bots, signed-in admins and impersonations are ignored; a read-only account's count on site pages only. Its own budget per address, apart from /events. Public.",
          },
          400: errorResponse("The request is not valid"),
          429: errorResponse("Too many requests from this address"),
        },
      }),
      async (c) => {
        const { sessionId, path: sent } = c.req.valid("json");
        const headers = c.req.raw.headers;
        // A beat never makes a visitor: only one analytics already counts.
        const id = c.get("untracked") ? null : visitorId(headers.get("cookie"));
        if (!id || isBot(headers.get("user-agent"))) return c.body(null, 204);
        const visitor = await customer(c);
        const path = cleanPath(sent);
        if (!visitor || !path) return c.body(null, 204);
        if (visitor.siteOnly && !isSitePath(path)) return c.body(null, 204);
        void store.enqueue(
          clientEvents(
            { events: [{ name: "engagement", sessionId, path }] },
            { visitorId: id, userId: visitor.userId },
            env.APP_ORIGIN,
          ),
        );
        const kind = deviceClass(headers.get("user-agent"));
        void visitorCountry(headers, live.countryHeader)
          .catch(() => null)
          .then((country) => presence.seen(id, { country, device: kind }));
        // Said hi to from Live (part B): the bubble asks for it.
        const hello = await live.chat
          ?.beat(c, id, visitor.userId)
          .catch(() => false);
        if (hello) return c.json({ hello: true }, 200);
        return c.body(null, 204);
      },
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/presence",
        tags,
        request: {
          body: { required: true, content: json(presenceSchema) },
        },
        responses: {
          204: {
            description:
              "A tab whose visitor hasn't answered the opt-in cookie banner is open, or (`left`) closed (PRD 141): counted as a tab in Admin → Live, apart from its visitors, and never listed. Only the tab's random id, made when the page loaded and kept in its memory, is taken; it's held in this server's memory for 5 minutes and nothing is stored, 20 tabs from one address at most. Ignored after a no, from visitors analytics already counts, bots, signed-in admins and impersonations, and from a read-only account off the site's pages (`site`). Sets no cookie. Its own budget per address. Public.",
          },
          400: errorResponse("The request is not valid"),
          429: errorResponse("Too many requests from this address"),
        },
      }),
      async (c) => {
        const { tab, left, site } = c.req.valid("json");
        // Gone, whoever asks: an answer takes the tab off the count.
        if (left) {
          presence.left(tab);
          return c.body(null, 204);
        }
        // A visitor analytics may count is listed from their events; one
        // who said no isn't counted at all.
        if (
          !c.get("untracked") ||
          getCookie(c, consentCookie) === "no" ||
          isBot(c.req.header("user-agent"))
        )
          return c.body(null, 204);
        const visitor = await customer(c);
        if (!visitor) return c.body(null, 204);
        // The read-only demo counts on the site's pages only.
        if (visitor.siteOnly && !site) {
          presence.left(tab);
          return c.body(null, 204);
        }
        presence.here(
          tab,
          addressBlock(c.req.header(CLIENT_IP_HEADER) ?? "unknown"),
        );
        return c.body(null, 204);
      },
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/vitals",
        tags,
        request: {
          body: { required: true, content: json(vitalsIngestSchema) },
        },
        responses: {
          204: {
            description:
              "One sampled page load's Core Web Vitals (PRD 69). Only the path and the numbers are taken from the browser: the device comes from the user agent and each variant from the visitor's stored assignment. Paths of the app's own screens, bots, signed-in admins and impersonations are not stored; a read-only account counts as a signed-out visitor. Sets no cookie. Public.",
          },
          400: errorResponse("The request is not valid"),
          429: errorResponse("Too many requests from this address"),
        },
      }),
      async (c) => {
        const input = c.req.valid("json");
        const headers = c.req.raw.headers;
        const agent = headers.get("user-agent");
        const path = cleanPath(input.path);
        if (isBot(agent) || !path || !isSitePath(path))
          return c.body(null, 204);
        if (!(await customer(c))) return c.body(null, 204);
        const visitor = visitorId(headers.get("cookie"));
        // Without the variants the numbers still count for the page.
        const experiments = visitor
          ? await speed
              .assignments(visitor, input.experimentIds)
              .catch(() => ({}))
          : {};
        const device = deviceClass(agent) === "desktop" ? "desktop" : "mobile";
        // A beacon waits on nobody, so the write is done before answering.
        await speed.record(
          input.metrics.map((metric) => ({
            metric: metric.name,
            value: metric.value,
            path,
            device,
            experiments,
          })),
        );
        return c.body(null, 204);
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/live",
        tags,
        security: signedIn,
        responses: {
          200: {
            description:
              "Who's on the site now (PRD 141): every visitor with a browser event in the last 5 minutes, the most recently seen 200 listed with the page they're on, pages this visit, where it came from, country, device, time on site and, signed in, their name, plan and workspace (initials for a read-only account); tabs the opt-in cookie banner hasn't had a yes from, counted and never listed; and today (the UTC day) as Admin → Analytics counts it: sign-ups, store orders and their takings less refunds, a community event on now and an open incident from /status. With support (part B): conversations waiting on the team (`openChats`), and on each row whether the chat bubble is on their page and a hello said to them from here, waiting or opened (`hello`). Admins, and read-only accounts masked; reads only.",
            content: json(adminLiveSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(
          await metrics.live({
            presence,
            privacy: privacyOf(c),
            chat: live.chat,
          }),
          200,
        ),
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/analytics/speed",
        tags,
        security: signedIn,
        request: { query: speedQuerySchema },
        responses: {
          200: {
            description:
              "Real-user speed over the last 7 or 28 UTC days: the 75th percentile of LCP, CLS, INP and TTFB for the site and each page (the 100 most sampled), and p75 LCP and CLS for each experiment variant, optionally for mobile or desktop only",
            content: json(speedSummarySchema),
          },
          400: errorResponse("The request is not valid"),
          ...adminErrors,
        },
      }),
      async (c) => {
        const query = c.req.valid("query");
        return c.json(
          await speed.summary({
            days: speedWindowSchema.parse(query.days),
            device: query.device,
          }),
          200,
        );
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/analytics/speed/experiments/{id}",
        tags,
        security: signedIn,
        request: { params: z.object({ id: z.string().min(1).max(100) }) },
        responses: {
          200: {
            description:
              "One test's p75 LCP and CLS per variant over all its stored samples, and whether each variant is meaningfully slower than the control",
            content: json(experimentSpeedSchema),
          },
          ...adminErrors,
          404: errorResponse("No such experiment"),
        },
      }),
      async (c) => {
        const found = await speed.experiment(c.req.valid("param").id);
        if (!found)
          throw new HTTPException(404, { message: "No such experiment" });
        return c.json(found, 200);
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/analytics/overview",
        tags,
        security: signedIn,
        request: {
          query: z.object({
            days: z.string().optional().openapi({ example: "30" }),
          }),
        },
        responses: {
          200: {
            description:
              "Visitors, sessions, page views and bounces over the last 7, 30 or 90 UTC days, by day, by page and by referrer, and every registered event with its count. The shared demo login gets a made-up sample report instead, marked `sample: true`",
            content: json(analyticsOverviewSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) => {
        const days = analyticsWindowSchema.parse(c.req.valid("query").days);
        // The shared demo login (DEMO_EMAIL's, while read-only) reads a busy
        // site's sample report; anyone else, a viewer too, the real one.
        const user = (c.get("session") ?? c.get("requestSession"))?.user;
        if (
          env.DEMO_EMAIL &&
          user?.email.toLowerCase() === env.DEMO_EMAIL.toLowerCase() &&
          isReadOnly(user.role)
        )
          return c.json(sampleOverview(days, new Date()), 200);
        return c.json(await metrics.overview(days), 200);
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/analytics/store",
        tags,
        security: signedIn,
        request: {
          query: z.object({
            days: z.string().optional().openapi({ example: "30" }),
          }),
        },
        responses: {
          200: {
            description:
              "The store's funnel over the last 7, 30 or 90 UTC days (PRD 93, part C): visitors who viewed a product, added to their cart, started checkout and bought; the orders paid and their takings less refunds, by currency; and the ten most viewed products with how often each was added and sold",
            content: json(storeFunnelSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) => {
        const days = analyticsWindowSchema.parse(c.req.valid("query").days);
        return c.json(await metrics.store(days), 200);
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/analytics/revenue",
        tags,
        security: signedIn,
        request: { query: revenueQuerySchema },
        responses: {
          200: {
            description:
              "Monthly recurring revenue over the last 6, 12 or 24 UTC months (PRD 127), from the subscriptions Stripe's webhook wrote: MRR (a yearly price a twelfth a month; active and past_due only), ARR, and new, reactivated, expansion, contraction and churned MRR by month and by plan, optionally for one plan and in one currency; plan invoices, store, course and gift takings less refunds and lost chargebacks beside it, with what the newsletter is credited with; cancellations by the reason given in Stripe's portal; and the latest movements, without the customer's name for a read-only account. Reads only.",
            content: json(revenueReportSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) => {
        const query = c.req.valid("query");
        const months = revenueWindowSchema.parse(query.months);
        const report = await metrics.revenue({
          months,
          plan: query.plan,
          currency: query.currency,
          privacy: privacyOf(c),
        });
        const user = c.get("session")?.user;
        const isDemoViewer =
          !!env.DEMO_EMAIL &&
          isReadOnly(user?.role) &&
          user?.email.toLowerCase() === env.DEMO_EMAIL.toLowerCase();
        if (isDemoViewer && !report.everPaid) {
          return c.json(sampleRevenueReport({ months, plan: query.plan }), 200);
        }
        return c.json(report, 200);
      },
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/analytics/conversion",
        tags,
        security: signedIn,
        request: {
          body: {
            required: true,
            content: json(analyticsConversionQuerySchema),
          },
        },
        responses: {
          200: {
            description:
              "Of the visitors who viewed the page in the window, how many then reached the goal: the measured baseline for an experiment. Reads only.",
            content: json(analyticsConversionSchema),
          },
          400: errorResponse("The request is not valid"),
          ...adminErrors,
        },
      }),
      async (c) => c.json(await metrics.conversion(c.req.valid("json")), 200),
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/analytics/content",
        tags,
        security: signedIn,
        request: { query: contentQuerySchema },
        responses: {
          200: {
            description:
              "The content report: per page, new visitors who first landed on it, sessions that viewed it, went on from it or left from it, and the sign-ups and paying organisations whose first page it was, with stale pages flagged; and the funnel from first visit through a tool or download to sign-up and payment, optionally for one landing page",
            content: json(analyticsContentSchema),
          },
          400: errorResponse("The request is not valid"),
          ...adminErrors,
        },
      }),
      async (c) => {
        const query = c.req.valid("query");
        const days = analyticsWindowSchema.parse(query.days);
        return c.json(await metrics.content({ days, page: query.page }), 200);
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/analytics/first-touch",
        tags,
        security: signedIn,
        request: { query: firstTouchQuerySchema },
        responses: {
          200: {
            description:
              "Where an account or organisation first came from: landing page, referring site and campaign tags. Null when it arrived before first touch was kept, or without a stored visit.",
            content: json(firstTouchResponseSchema),
          },
          400: errorResponse("The request is not valid"),
          ...adminErrors,
        },
      }),
      async (c) => {
        const { userId, organizationId } = c.req.valid("query");
        const firstTouch = userId
          ? await attribution.forUser(userId)
          : await attribution.forOrganization(organizationId ?? "");
        return c.json({ firstTouch }, 200);
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/analytics/ai-agents",
        tags,
        security: signedIn,
        request: {
          query: z.object({
            days: z.string().optional().openapi({ example: "30" }),
            intent: aiCrawlerIntentSchema.optional(),
            provider: aiCrawlerProviderSchema.optional(),
            bot: z.string().trim().min(1).max(60).optional(),
            path: z.string().trim().startsWith("/").max(300).optional(),
          }),
        },
        responses: {
          200: {
            description:
              "Server-side AI agent and crawler visit analytics (PRD 185): totals, daily trends by intent (live user fetch, AI search, training), bot breakdown with live robots.txt posture, top pages read, machine-readable files (/llms.txt, /llms-full.txt), AI-to-human referral loop, and recent visits.",
            content: json(aiAgentsReportSchema),
          },
          400: errorResponse("The request is not valid"),
          ...adminErrors,
        },
      }),
      async (c) => {
        const raw = c.req.valid("query");
        const query: AiAgentsQuery = {
          days: analyticsWindowSchema.parse(raw.days),
          intent: raw.intent,
          provider: raw.provider,
          bot: raw.bot,
          path: raw.path,
        };
        const robotsText = live.robotsText
          ? await live.robotsText().catch(() => "")
          : "";
        const user = c.get("session")?.user;
        const isDemoViewer =
          !!env.DEMO_EMAIL &&
          isReadOnly(user?.role) &&
          user?.email.toLowerCase() === env.DEMO_EMAIL.toLowerCase();
        if (isDemoViewer) {
          return c.json(sampleAiAgentsReport(query, { robotsText }), 200);
        }
        if (!live.aiCrawlers) {
          return c.json(
            {
              days: query.days,
              robotsPolicy: "welcome_all" as const,
              filters: {
                intent: query.intent ?? null,
                provider: query.provider ?? null,
                bot: query.bot ?? null,
                path: query.path ?? null,
              },
              totals: {
                hits: 0,
                userFetchHits: 0,
                searchHits: 0,
                trainingHits: 0,
                uniquePages: 0,
                uniqueBots: 0,
                llmsTxtHits: 0,
                errorHits: 0,
                errorRate: 0,
                humanReferrals: 0,
                humanSignups: 0,
              },
              daily: [],
              bots: [],
              providers: [],
              pages: [],
              machineFiles: [],
              recent: [],
            },
            200,
          );
        }
        return c.json(await live.aiCrawlers.report(query, { robotsText }), 200);
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/analytics/ai-agents/export",
        tags,
        security: signedIn,
        request: {
          query: z.object({
            days: z.string().optional().openapi({ example: "30" }),
            intent: aiCrawlerIntentSchema.optional(),
            provider: aiCrawlerProviderSchema.optional(),
            bot: z.string().trim().min(1).max(60).optional(),
            path: z.string().trim().startsWith("/").max(300).optional(),
          }),
        },
        responses: {
          200: {
            description:
              "CSV export of top pages read by AI crawlers and assistants in the selected window (PRD 185).",
            content: { "text/csv": { schema: z.string() } },
          },
          400: errorResponse("The request is not valid"),
          ...adminErrors,
        },
      }),
      async (c) => {
        const raw = c.req.valid("query");
        const query: AiAgentsQuery = {
          days: analyticsWindowSchema.parse(raw.days),
          intent: raw.intent,
          provider: raw.provider,
          bot: raw.bot,
          path: raw.path,
        };
        const robotsText = live.robotsText
          ? await live.robotsText().catch(() => "")
          : "";
        const user = c.get("session")?.user;
        const isDemoViewer =
          !!env.DEMO_EMAIL &&
          isReadOnly(user?.role) &&
          user?.email.toLowerCase() === env.DEMO_EMAIL.toLowerCase();
        const data = isDemoViewer
          ? sampleAiAgentsReport(query, { robotsText })
          : live.aiCrawlers
            ? await live.aiCrawlers.report(query, { robotsText })
            : sampleAiAgentsReport(query, { robotsText });
        const csv = live.aiCrawlers
          ? live.aiCrawlers.formatPagesCsv(data)
          : "Path,Resource,AI Visits\n";
        return c.body(csv, 200, {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="ai-agents-${query.days}d.csv"`,
          "Cache-Control": "private, no-store",
        });
      },
    );
}
