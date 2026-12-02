import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  analyticsWindowSchema,
  formCreateSchema,
  formDetailSchema,
  formFileSchema,
  formLimits,
  formListSchema,
  formResultsSchema,
  formScoresSchema,
  formSubmitInputSchema,
  formSubmitResultSchema,
  formUpdateSchema,
  okSchema,
  publicFormSchema,
  quizStandingSchema,
  submissionBulkSchema,
  submissionListQuerySchema,
  submissionListSchema,
  submissionSchema,
  submissionWriteSchema,
} from "@repo/contracts";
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
import { requestSession } from "../../lib/request-session.js";
import { requireAdmin } from "../../middleware/admin.js";
import { fixedWindow, rateLimit } from "../../middleware/rate-limit.js";
import { publicFormLimit } from "../audience/routes.js";
import type { Auth } from "../auth/auth.js";
import { type CountryHeader, visitorCountry } from "../experiments/country.js";
import { visitorId } from "../experiments/visitor.js";
import { scoresShown } from "./privacy.js";
import type { Forms } from "./service.js";

const tags = ["Forms"];
const adminTags = ["Forms admin"];
const adminErrors = {
  401: errorResponse("Sign in to continue"),
  403: errorResponse("Only admins can open the admin panel"),
};
const notFound = { 404: errorResponse("Form not found") };
const formParam = z.object({
  formId: z.string().min(1).max(200),
});
const submissionParam = formParam.extend({
  submissionId: z.string().min(1).max(200),
});
const publicParam = z.object({
  form: z
    .string()
    .min(1)
    .max(200)
    .openapi({ description: "The form's id or slug" }),
});
const fileParam = formParam.extend({
  fileId: z.string().regex(/^[0-9a-f]{32}$/),
});
const binary = {
  "application/octet-stream": {
    schema: { type: "string" as const, format: "binary" },
  },
};
// Each address may upload this many files to forms per ten minutes.
export const formFileLimit = { limit: 30, windowMs: 10 * 60 * 1000 };
// Each signed-in person may send this many quiz tries per ten minutes
// (PRD 99, part B1), wherever they are: a class behind one address isn't
// held back by the per-address limit.
export const quizTryLimit = { limit: 30, windowMs: 10 * 60 * 1000 };
const exportQuery = submissionListQuerySchema.omit({
  page: true,
  pageSize: true,
});

export function formRoutes(
  auth: Auth,
  forms: Forms,
  {
    limits = publicFormLimit,
    fileLimits = formFileLimit,
    quizLimits = quizTryLimit,
    countryHeader,
  }: {
    limits?: typeof publicFormLimit;
    fileLimits?: typeof formFileLimit;
    quizLimits?: typeof quizTryLimit;
    countryHeader?: CountryHeader;
  } = {},
) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  // Sends are counted once the service knows what they are: a signed-in
  // quiz try per person, anything else per address.
  const sends = fixedWindow(limits);
  const quizTries = fixedWindow(quizLimits);
  app.use("/forms/:form/files", rateLimit(fileLimits));
  app.use("/admin/forms", requireAdmin(auth));
  app.use("/admin/forms/*", requireAdmin(auth));

  const adminRoute = <P extends string>(
    method: "get" | "post" | "patch" | "delete",
    path: P,
  ) => ({ method, path, tags: adminTags, security: signedIn }) as const;

  return (
    app
      // Public: what Form blocks read and post to.
      .openapi(
        createRoute({
          method: "get",
          path: "/forms/{form}",
          tags,
          request: { params: publicParam },
          responses: {
            200: {
              description:
                "A form as visitors see it: the published definition (null while it is a draft) and its status. Public. A quiz (PRD 99, part B1) never carries its answers, and one that completes course lessons is answered only to someone one of those lessons is open to (`private, no-store`).",
              content: json(publicFormSchema),
            },
            403: errorResponse(
              "A quiz for course lessons none of which is open to this person",
            ),
            ...notFound,
          },
        }),
        async (c) => {
          const form = await forms.publicForm(
            c.req.valid("param").form,
            async () => (await requestSession(c, auth))?.user.id ?? null,
          );
          if (form.quiz) c.header("Cache-Control", "private, no-store");
          return c.json(form, 200);
        },
      )
      .openapi(
        createRoute({
          method: "get",
          path: "/forms/{form}/quiz",
          tags,
          request: { params: publicParam },
          responses: {
            200: {
              description:
                "Where the signed-in person stands with a live quiz (PRD 99, part B1): their tries, tries left, best score and whether they've passed. Never the answers. Answered to them alone (`private, no-store`).",
              content: json(quizStandingSchema),
            },
            404: errorResponse("Form not found, or not a live quiz"),
          },
        }),
        async (c) => {
          const session = await requestSession(c, auth);
          const standing = await forms.quizStanding(
            c.req.valid("param").form,
            session?.user.id ?? null,
          );
          c.header("Cache-Control", "private, no-store");
          return c.json(standing, 200);
        },
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/forms/{form}/submissions",
          tags,
          request: {
            params: publicParam,
            body: { required: true, content: json(formSubmitInputSchema) },
          },
          responses: {
            200: {
              description:
                "Checks the answers against the published form. `ok: false` carries a message per field key. Suspected spam (the honeypot, a form sent too fast, a failed Turnstile check or the daily limit) is answered like a success and stored as spam. A quiz (PRD 99, part B1) is scored here, on the server, against every question with an answer set (one a rule hid counts as wrong), and `quiz` carries the mark: each question's explanation, and its right answer only once the person has passed or has no tries left. A quiz needs a signed-in account; its tries skip the daily cap and the fill timer, are limited per person rather than per address, and a failed bot check is refused with an error, never answered like a success. Public.",
              content: json(formSubmitResultSchema),
            },
            400: errorResponse("The request is not valid"),
            401: errorResponse("Sign in to take this quiz"),
            403: errorResponse(
              "A quiz for course lessons none of which is open to this person, or a quiz try that failed the Turnstile check",
            ),
            409: errorResponse(
              "The form isn't taking answers right now, or every try at the quiz is used",
            ),
            429: errorResponse(
              "Too many forms sent from this address, or quiz tries from this account",
            ),
            ...notFound,
          },
        }),
        async (c) => {
          const headers = c.req.raw.headers;
          const session = await requestSession(c, auth);
          const ip = headers.get(CLIENT_IP_HEADER);
          const result = await forms.submit(
            c.req.valid("param").form,
            c.req.valid("json"),
            {
              visitorId: visitorId(headers.get("cookie")),
              userId: session?.user.id ?? null,
              userEmail: session?.user.email ?? null,
              userAgent: headers.get("user-agent"),
              country: await visitorCountry(headers, countryHeader),
              ip,
              limit: (quizTry) => {
                const taken =
                  quizTry && session
                    ? quizTries.take(session.user.id)
                    : sends.take(ip ?? "unknown");
                if (taken.ok) return;
                c.header("Retry-After", String(taken.retryAfter));
                throw new HTTPException(429, {
                  message: quizTry
                    ? "Too many tries in a row. Wait a few minutes, then try again."
                    : "Too many requests; try again shortly",
                });
              },
            },
          );
          return c.json(result, 200);
        },
      )

      .openapi(
        createRoute({
          method: "post",
          path: "/forms/{form}/files",
          tags,
          request: {
            params: publicParam,
            query: z.object({
              field: z.string().min(1).max(40),
              name: z.string().max(300).default("file"),
            }),
            body: {
              required: true,
              content: {
                "application/octet-stream": {
                  schema: { type: "string" as const, format: "binary" },
                },
              },
            },
          },
          responses: {
            200: {
              description: `Stores a file for a live form's file upload field: the raw bytes as the body, the field's key and the file's name in the query. Its type is read from its bytes and must be one the field takes (images, PDFs, Word, Excel or PowerPoint files), up to the field's size limit (at most ${formLimits.fileMb} MB). Answer the field with the returned id; a file not sent with the form within ${formLimits.unclaimedHours} hours is deleted. Public.`,
              content: json(formFileSchema),
            },
            400: errorResponse(
              "The file is empty or a type the field doesn't take",
            ),
            409: errorResponse("The form isn't taking answers right now"),
            413: errorResponse("The file is larger than the field allows"),
            429: errorResponse("Too many files sent from this address"),
            503: errorResponse("File storage isn't set up"),
            ...notFound,
          },
        }),
        async (c) => {
          const { field, name } = c.req.valid("query");
          const file = await forms.upload(
            c.req.valid("param").form,
            field,
            name,
            c.req.raw,
          );
          return c.json(file, 200);
        },
      )
      .openapi(
        createRoute({
          method: "get",
          path: "/forms/files/{fileId}",
          tags,
          request: {
            params: fileParam.pick({ fileId: true }),
            query: z.object({
              exp: z.string().max(16).optional(),
              sig: z.string().max(64).optional(),
            }),
          },
          responses: {
            200: {
              description: `A file sent with a form, as a download, through the signed link in a \`form.submitted\` webhook. Links work for ${formLimits.fileLinkDays} days.`,
              content: binary,
            },
            403: errorResponse("The link has expired or isn't valid"),
            404: errorResponse("No such file"),
          },
        }),
        async (c) => {
          const { exp, sig } = c.req.valid("query");
          const file = await forms.linkedFile(
            c.req.valid("param").fileId,
            exp,
            sig,
          );
          if (c.req.method === "HEAD") return c.body(null, 200, file.headers);
          const body = await file.read();
          if (!body)
            throw new HTTPException(404, {
              message: "The stored file is missing",
            });
          return c.body(body, 200, file.headers);
        },
      )

      // Admin: build, publish and work the inbox.
      .openapi(
        createRoute({
          ...adminRoute("get", "/admin/forms"),
          responses: {
            200: {
              description:
                "Every form, most recently edited first, with submission counts",
              content: json(formListSchema),
            },
            ...adminErrors,
          },
        }),
        async (c) => c.json({ forms: await forms.list() }, 200),
      )
      .openapi(
        createRoute({
          ...adminRoute("post", "/admin/forms"),
          request: {
            body: { required: true, content: json(formCreateSchema) },
          },
          responses: {
            201: {
              description: "Creates a draft form from a template",
              content: json(formDetailSchema),
            },
            ...adminErrors,
          },
        }),
        async (c) =>
          c.json(
            await forms.create(c.req.valid("json"), c.get("session").user.id),
            201,
          ),
      )
      .openapi(
        createRoute({
          ...adminRoute("get", "/admin/forms/{formId}"),
          request: { params: formParam },
          responses: {
            200: {
              description:
                "A form's draft and published definitions and the pages showing it",
              content: json(formDetailSchema),
            },
            ...notFound,
            ...adminErrors,
          },
        }),
        async (c) => c.json(await forms.get(c.req.valid("param").formId), 200),
      )
      .openapi(
        createRoute({
          ...adminRoute("patch", "/admin/forms/{formId}"),
          request: {
            params: formParam,
            body: { required: true, content: json(formUpdateSchema) },
          },
          responses: {
            200: {
              description:
                "Saves the name, slug, draft, screens or layout. Visitors keep the published version until Publish.",
              content: json(formDetailSchema),
            },
            409: errorResponse(
              "Someone else saved first, or the slug is taken",
            ),
            ...notFound,
            ...adminErrors,
          },
        }),
        async (c) =>
          c.json(
            await forms.update(
              c.req.valid("param").formId,
              c.req.valid("json"),
            ),
            200,
          ),
      )
      .openapi(
        createRoute({
          ...adminRoute("delete", "/admin/forms/{formId}"),
          request: { params: formParam },
          responses: {
            200: {
              description: "Deletes the form and every submission it has",
              content: json(okSchema),
            },
            ...notFound,
            ...adminErrors,
          },
        }),
        async (c) => {
          await forms.remove(c.req.valid("param").formId);
          return c.json({ ok: true as const }, 200);
        },
      )
      .openapi(
        createRoute({
          ...adminRoute("post", "/admin/forms/{formId}/publish"),
          request: { params: formParam },
          responses: {
            200: {
              description: "Copies the draft live",
              content: json(formDetailSchema),
            },
            409: errorResponse(
              "The draft's layout can't be read, so publishing would lose it",
            ),
            ...notFound,
            ...adminErrors,
          },
        }),
        async (c) =>
          c.json(await forms.publish(c.req.valid("param").formId), 200),
      )
      .openapi(
        createRoute({
          ...adminRoute("post", "/admin/forms/{formId}/close"),
          request: { params: formParam },
          responses: {
            200: {
              description:
                "Stops taking answers; the block shows the Closed screen",
              content: json(formDetailSchema),
            },
            409: errorResponse("The form was never published"),
            ...notFound,
            ...adminErrors,
          },
        }),
        async (c) =>
          c.json(await forms.close(c.req.valid("param").formId), 200),
      )
      .openapi(
        createRoute({
          ...adminRoute("post", "/admin/forms/{formId}/reopen"),
          request: { params: formParam },
          responses: {
            200: {
              description: "Takes answers again",
              content: json(formDetailSchema),
            },
            ...notFound,
            ...adminErrors,
          },
        }),
        async (c) =>
          c.json(await forms.reopen(c.req.valid("param").formId), 200),
      )
      .openapi(
        createRoute({
          ...adminRoute("post", "/admin/forms/{formId}/duplicate"),
          request: { params: formParam },
          responses: {
            201: {
              description: "Copies the form's draft into a new draft form",
              content: json(formDetailSchema),
            },
            ...notFound,
            ...adminErrors,
          },
        }),
        async (c) =>
          c.json(
            await forms.duplicate(
              c.req.valid("param").formId,
              c.get("session").user.id,
            ),
            201,
          ),
      )
      .openapi(
        createRoute({
          ...adminRoute("get", "/admin/forms/{formId}/submissions"),
          request: { params: formParam, query: submissionListQuerySchema },
          responses: {
            200: {
              description:
                "Submissions newest first. `status` inbox is new and read; `q` searches every answer.",
              content: json(submissionListSchema),
            },
            ...notFound,
            ...adminErrors,
          },
        }),
        async (c) =>
          c.json(
            await forms.submissions(
              c.req.valid("param").formId,
              c.req.valid("query"),
              privacyOf(c),
            ),
            200,
          ),
      )
      .openapi(
        createRoute({
          ...adminRoute("get", "/admin/forms/{formId}/submissions/export"),
          request: { params: formParam, query: exportQuery },
          responses: {
            200: {
              description:
                "The filtered submissions as CSV: one column per field, then where each came from",
              content: { "text/csv": { schema: z.string() } },
            },
            ...notFound,
            ...adminErrors,
          },
        }),
        async (c) => {
          const { formId } = c.req.valid("param");
          const body = await forms.csv(formId, c.req.valid("query"));
          const day = new Date().toISOString().slice(0, 10);
          c.header("content-type", "text/csv; charset=utf-8");
          c.header(
            "content-disposition",
            `attachment; filename="form-submissions-${day}.csv"`,
          );
          c.header("cache-control", "no-store");
          return c.body(body, 200);
        },
      )
      .openapi(
        createRoute({
          ...adminRoute("post", "/admin/forms/{formId}/submissions"),
          request: {
            params: formParam,
            body: { required: true, content: json(submissionWriteSchema) },
          },
          responses: {
            201: {
              description:
                "Adds a submission an admin typed in, from a call or an email. No answer is required, but each one given must be valid. It fires no event and isn't sent on.",
              content: json(submissionSchema),
            },
            400: errorResponse("An answer isn't valid, or none was given"),
            ...notFound,
            ...adminErrors,
          },
        }),
        async (c) => {
          const { user } = c.get("session");
          return c.json(
            await forms.addSubmission(
              c.req.valid("param").formId,
              c.req.valid("json"),
              { id: user.id, name: user.name },
            ),
            201,
          );
        },
      )
      .openapi(
        createRoute({
          ...adminRoute(
            "patch",
            "/admin/forms/{formId}/submissions/{submissionId}",
          ),
          request: {
            params: submissionParam,
            body: { required: true, content: json(submissionWriteSchema) },
          },
          responses: {
            200: {
              description:
                "Replaces a submission's answers, checked like an admin's new one, and notes who changed them.",
              content: json(submissionSchema),
            },
            400: errorResponse("An answer isn't valid, or none was given"),
            ...notFound,
            ...adminErrors,
          },
        }),
        async (c) => {
          const { formId, submissionId } = c.req.valid("param");
          const { user } = c.get("session");
          return c.json(
            await forms.editSubmission(
              formId,
              submissionId,
              c.req.valid("json"),
              { id: user.id, name: user.name },
            ),
            200,
          );
        },
      )
      .openapi(
        createRoute({
          ...adminRoute(
            "get",
            "/admin/forms/{formId}/submissions/{submissionId}",
          ),
          request: { params: submissionParam },
          responses: {
            200: {
              description: "One submission. Opening a new one marks it read.",
              content: json(submissionSchema),
            },
            ...notFound,
            ...adminErrors,
          },
        }),
        async (c) => {
          const { formId, submissionId } = c.req.valid("param");
          return c.json(
            await forms.submission(formId, submissionId, privacyOf(c)),
            200,
          );
        },
      )
      .openapi(
        createRoute({
          ...adminRoute("post", "/admin/forms/{formId}/submissions/bulk"),
          request: {
            params: formParam,
            body: { required: true, content: json(submissionBulkSchema) },
          },
          responses: {
            200: {
              description:
                "Marks, stars, archives, flags or deletes several submissions",
              content: json(z.object({ updated: z.number().int() })),
            },
            ...notFound,
            ...adminErrors,
          },
        }),
        async (c) =>
          c.json(
            await forms.bulk(c.req.valid("param").formId, c.req.valid("json")),
            200,
          ),
      )
      .openapi(
        createRoute({
          ...adminRoute("get", "/admin/forms/{formId}/results"),
          request: {
            params: formParam,
            query: z.object({
              days: z.string().optional().openapi({ example: "30" }),
            }),
          },
          responses: {
            200: {
              description:
                "Views, starts, each step's completions, submissions per day and top sources over 7, 30 or 90 days",
              content: json(formResultsSchema),
            },
            ...notFound,
            ...adminErrors,
          },
        }),
        async (c) =>
          c.json(
            await forms.results(
              c.req.valid("param").formId,
              analyticsWindowSchema.parse(c.req.valid("query").days),
            ),
            200,
          ),
      )
      .openapi(
        createRoute({
          ...adminRoute("get", "/admin/forms/{formId}/scores"),
          request: {
            params: formParam,
            query: z.object({
              days: z.string().optional().openapi({ example: "30" }),
              overlay: z.string().min(1).max(100).optional().openapi({
                description: "Only the answers sent from this overlay",
              }),
            }),
          },
          responses: {
            200: {
              description:
                "Each scored question's score over 7, 30 or 90 days: NPS, CSAT, product–market fit, thumbs up and each choice's share, with the follow-up answers",
              content: json(formScoresSchema),
            },
            ...notFound,
            ...adminErrors,
          },
        }),
        async (c) => {
          const query = c.req.valid("query");
          const { formId } = c.req.valid("param");
          return c.json(
            scoresShown(
              await forms.scores(
                formId,
                analyticsWindowSchema.parse(query.days),
                query.overlay,
              ),
              formId,
              privacyOf(c),
            ),
            200,
          );
        },
      )
      .openapi(
        createRoute({
          ...adminRoute("get", "/admin/forms/{formId}/files/{fileId}"),
          request: {
            params: fileParam,
            query: z.object({
              inline: z.enum(["1"]).optional().openapi({
                description: "Open a JPEG, PNG, WebP or GIF in the browser",
              }),
            }),
          },
          responses: {
            200: {
              description:
                "A file a visitor sent with this form, as a download. Admins only: viewers get 403, since files can hold anything a visitor sends",
              content: binary,
            },
            404: errorResponse("No such file on this form"),
            ...adminErrors,
          },
        }),
        async (c) => {
          if (c.get("session").user.role !== "admin")
            throw new HTTPException(403, {
              message: "Only admins can open files visitors send",
            });
          const { formId, fileId } = c.req.valid("param");
          const file = await forms.file(
            formId,
            fileId,
            c.req.valid("query").inline === "1",
          );
          if (c.req.method === "HEAD") return c.body(null, 200, file.headers);
          const body = await file.read();
          if (!body)
            throw new HTTPException(404, {
              message: "The stored file is missing",
            });
          return c.body(body, 200, file.headers);
        },
      )
  );
}
