/*
 * Running support well's routes (PRD 143): saved replies, who gets new
 * conversations and Reports (part B1) under /api/admin/support (admins
 * write, the read-only demo reads, content editors are refused by
 * requireAdmin), and the customer's rating under /api/support. See team.ts
 * and reports.ts for the rules. Part B2 adds the import of past
 * conversations from a CSV (import.ts), admins only.
 */
import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  supportImportInputSchema,
  supportImportLimits,
  supportImportResultSchema,
  supportImportTooLarge,
  supportRatingInputSchema,
  supportRatingSchema,
  supportReportCsvName,
  supportReportDaysSchema,
  supportReportQuerySchema,
  supportReportSchema,
  supportSavedRepliesSchema,
  supportSavedReplyInputSchema,
  supportSavedReplyPatchSchema,
  supportSavedReplySchema,
  supportTeamInputSchema,
  supportTeamLimits,
  supportTeamSchema,
  supportTranscriptInputSchema,
  supportTranscriptLimitMessage,
  supportTranscriptSchema,
} from "@repo/contracts";
import type { Database } from "@repo/db";
import type { Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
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
import type { Auth } from "../auth/auth.js";
import { createSupportImport } from "./import.js";
import { supportReportCsv } from "./reports.js";
import {
  adminOf,
  type CookieOptions,
  ipOf,
  keyOf,
  spendFrom,
  whoOf,
} from "./routes.js";
import type { Support } from "./service.js";

const tags = ["Support"];
const adminTags = ["Admin: Support"];
const replyParams = z.object({ replyId: z.uuid() });

/**
 * The import (part B2) carries a whole CSV, so it's spared the app's 1 MB
 * limit (app.ts) and takes its own: the file's, with room for the JSON
 * around it and its escaped quotes.
 */
const importPath = "/admin/support/import";
export const isSupportImportUpload = (method: string, path: string) =>
  method === "POST" && path === `/api${importPath}`;
const importBodies = bodyLimit({
  maxSize: supportImportLimits.bytes * 2,
  onError: (c) =>
    c.json(
      {
        error: {
          code: "PAYLOAD_TOO_LARGE",
          message: supportImportTooLarge,
          requestId: c.get("requestId"),
        },
      },
      413,
    ),
});

export function supportTeamRoutes(
  auth: Auth,
  support: Support,
  cookies: CookieOptions,
  db: Database,
) {
  const imports = createSupportImport(db);
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  // Only its own paths: supportRoutes guards the rest of /admin/support.
  const adminPaths = [
    "/admin/support/replies",
    "/admin/support/replies/*",
    "/admin/support/team",
    "/admin/support/reports",
    "/admin/support/reports.csv",
    importPath,
  ];
  for (const path of ["/support/rating", "/support/transcript", ...adminPaths])
    app.use(path, async (c, next) => {
      await next();
      c.header("Cache-Control", "private, no-store");
      c.header("X-Robots-Tag", "noindex");
    });
  for (const path of adminPaths) app.use(path, requireAdmin(auth));
  app.on("POST", importPath, importBodies);

  // A rating is one per conversation; this stops a script trying many.
  const ratings = fixedWindow({ limit: 10, windowMs: 60_000 });
  // "Email me this chat" sends mail: a few an hour for each person and
  // each address it goes to, and a few more for each IP address.
  const hour = 60 * 60_000;
  const transcripts = fixedWindow({
    limit: supportTeamLimits.transcriptsPerHour,
    windowMs: hour,
  });
  const transcriptsTo = fixedWindow({
    limit: supportTeamLimits.transcriptsPerHour,
    windowMs: hour,
  });
  const transcriptsFrom = fixedWindow({
    limit: supportTeamLimits.transcriptsPerIpPerHour,
    windowMs: hour,
  });
  // Reports read a range's every message: the page and its CSV share a few
  // a minute for each person on each IP address (the demo's account is
  // everyone's, so not for the account alone).
  const reports = fixedWindow({
    limit: supportTeamLimits.reportsPerMinute,
    windowMs: 60_000,
  });
  const reportOf = async (c: Context<AppEnv>, days: string | undefined) => {
    spendFrom(c, reports, `${adminOf(c)}:${ipOf(c)}`);
    return support.report(supportReportDaysSchema.parse(days), privacyOf(c));
  };

  return (
    app
      // ---- The customer ----
      .openapi(
        createRoute({
          method: "post",
          path: "/support/rating",
          tags,
          request: {
            body: { required: true, content: json(supportRatingInputSchema) },
          },
          responses: {
            200: {
              description:
                "Their rating of a resolved conversation of theirs, kept once",
              content: json(supportRatingSchema),
            },
            404: errorResponse("No such conversation"),
            409: errorResponse("Not resolved yet, or rated already"),
            429: errorResponse("Too many at once"),
          },
        }),
        async (c) => {
          const who = await whoOf(c, auth, cookies);
          spendFrom(c, ratings, keyOf(c, who));
          return c.json(await support.rate(who, c.req.valid("json")), 200);
        },
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/support/transcript",
          tags,
          request: {
            body: {
              required: true,
              content: json(supportTranscriptInputSchema),
            },
          },
          responses: {
            200: {
              description:
                "A conversation of theirs emailed to their account's confirmed address: their messages and the team's replies (the newest 500), no notes",
              content: json(supportTranscriptSchema),
            },
            404: errorResponse("No such conversation"),
            409: errorResponse(
              "A visitor, or an account whose address isn't confirmed yet",
            ),
            429: errorResponse("Three already in the last hour"),
            503: errorResponse("Email isn't set up"),
          },
        }),
        async (c) => {
          const who = await whoOf(c, auth, cookies);
          return c.json(
            await support.emailTranscript(who, c.req.valid("json"), (email) => {
              spendFrom(c, transcriptsFrom, ipOf(c));
              spendFrom(
                c,
                transcripts,
                keyOf(c, who),
                supportTranscriptLimitMessage,
              );
              spendFrom(c, transcriptsTo, email, supportTranscriptLimitMessage);
            }),
            200,
          );
        },
      )

      // ---- Saved replies ----
      .openapi(
        createRoute({
          method: "get",
          path: "/admin/support/replies",
          tags: adminTags,
          security: signedIn,
          responses: {
            200: {
              description: "The team's saved replies, by title",
              content: json(supportSavedRepliesSchema),
            },
          },
        }),
        async (c) =>
          c.json({ replies: await support.savedReplies(privacyOf(c)) }, 200),
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/admin/support/replies",
          tags: adminTags,
          security: signedIn,
          request: {
            body: {
              required: true,
              content: json(supportSavedReplyInputSchema),
            },
          },
          responses: {
            201: {
              description: "Saved for the whole team",
              content: json(supportSavedReplySchema),
            },
            409: errorResponse("The team has as many as it may keep"),
          },
        }),
        async (c) =>
          c.json(
            await support.createSavedReply(
              c.req.valid("json"),
              adminOf(c),
              privacyOf(c),
            ),
            201,
          ),
      )
      .openapi(
        createRoute({
          method: "patch",
          path: "/admin/support/replies/{replyId}",
          tags: adminTags,
          security: signedIn,
          request: {
            params: replyParams,
            body: {
              required: true,
              content: json(supportSavedReplyPatchSchema),
            },
          },
          responses: {
            200: {
              description: "Its title or words, changed",
              content: json(supportSavedReplySchema),
            },
            404: errorResponse("No such saved reply"),
          },
        }),
        async (c) =>
          c.json(
            await support.updateSavedReply(
              c.req.valid("param").replyId,
              c.req.valid("json"),
              adminOf(c),
              privacyOf(c),
            ),
            200,
          ),
      )
      .openapi(
        createRoute({
          method: "delete",
          path: "/admin/support/replies/{replyId}",
          tags: adminTags,
          security: signedIn,
          request: { params: replyParams },
          responses: {
            204: { description: "Deleted for everyone" },
            404: errorResponse("No such saved reply"),
          },
        }),
        async (c) => {
          await support.deleteSavedReply(c.req.valid("param").replyId);
          return c.body(null, 204);
        },
      )

      // ---- Who gets new conversations ----
      .openapi(
        createRoute({
          method: "get",
          path: "/admin/support/team",
          tags: adminTags,
          security: signedIn,
          responses: {
            200: {
              description:
                "How new conversations are shared out, and who's available",
              content: json(supportTeamSchema),
            },
          },
        }),
        async (c) => c.json(await support.team(privacyOf(c)), 200),
      )
      .openapi(
        createRoute({
          method: "put",
          path: "/admin/support/team",
          tags: adminTags,
          security: signedIn,
          request: {
            body: { required: true, content: json(supportTeamInputSchema) },
          },
          responses: {
            200: {
              description: "Saved: only what was sent changes",
              content: json(supportTeamSchema),
            },
            400: errorResponse("Only admins take support conversations"),
          },
        }),
        async (c) =>
          c.json(
            await support.saveTeam(
              c.req.valid("json"),
              adminOf(c),
              privacyOf(c),
            ),
            200,
          ),
      )

      // ---- Reports (part B1) ----
      .openapi(
        createRoute({
          method: "get",
          path: "/admin/support/reports",
          tags: adminTags,
          security: signedIn,
          request: { query: supportReportQuerySchema },
          responses: {
            200: {
              description:
                "The last 7, 30 or 90 days: conversations, first response and resolve times in office hours, ratings, and per person",
              content: json(supportReportSchema),
            },
            429: errorResponse("Too many in the last minute"),
          },
        }),
        async (c) => c.json(await reportOf(c, c.req.valid("query").days), 200),
      )
      .openapi(
        createRoute({
          method: "get",
          path: "/admin/support/reports.csv",
          tags: adminTags,
          security: signedIn,
          request: { query: supportReportQuerySchema },
          responses: {
            200: {
              description:
                "The same figures as CSV: the totals, a row per day, then a row per person",
              content: { "text/csv": { schema: z.string() } },
            },
            429: errorResponse("Too many in the last minute"),
          },
        }),
        async (c) => {
          const report = await reportOf(c, c.req.valid("query").days);
          c.header("content-type", "text/csv; charset=utf-8");
          c.header(
            "content-disposition",
            `attachment; filename="${supportReportCsvName(report)}"`,
          );
          return c.body(supportReportCsv(report), 200);
        },
      )

      // ---- Import (part B2) ----
      .openapi(
        createRoute({
          method: "post",
          path: importPath,
          tags: adminTags,
          security: signedIn,
          request: {
            body: { required: true, content: json(supportImportInputSchema) },
          },
          responses: {
            200: {
              description:
                "Past conversations from a CSV, one row per message. With `dryRun` it's the check: what importing would add and each bad row's reason, with nothing written. Without, they're added; the same file again adds nothing twice.",
              content: json(supportImportResultSchema),
            },
            400: errorResponse("The file isn't in the import's shape"),
            401: errorResponse("Sign in to continue"),
            403: errorResponse("Only admins import conversations"),
            413: errorResponse(
              `Over ${supportImportLimits.bytes / 1024 / 1024} MB or ${supportImportLimits.rows.toLocaleString("en-GB")} rows: split it in two`,
            ),
          },
        }),
        async (c) => {
          const input = c.req.valid("json");
          const done = await imports.run(input, adminOf(c));
          // The check writes nothing, so it isn't a change.
          if (input.dryRun) c.set("auditSkip", true);
          // Counts only: never a row's words, names or emails.
          else
            c.set("auditDetails", {
              rows: done.rows,
              conversations: done.conversations,
              messages: done.messages,
              contactsCreated: done.contacts.created,
              contactsMatched: done.contacts.matched,
              alreadyImported: done.alreadyImported,
              resolvedOneOpen: done.resolvedOneOpen,
              leftOut: done.leftOut,
              badRows: done.badRows,
            });
          return c.json(done, 200);
        },
      )
  );
}
