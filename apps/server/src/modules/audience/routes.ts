import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  audienceConfirmSchema,
  audienceLimits,
  audienceOverviewSchema,
  audienceTokenSchema,
  contactInputSchema,
  downloadDetailSchema,
  downloadInputSchema,
  downloadListSchema,
  downloadRequestInputSchema,
  downloadSchema,
  downloadUpdateSchema,
  enquiryListQuerySchema,
  enquiryListSchema,
  enquirySchema,
  enquiryUpdateSchema,
  okSchema,
  openedDownloadSchema,
  subscribeInputSchema,
  subscribeResultSchema,
  subscriberListQuerySchema,
  subscriberListSchema,
  subscriptionStateSchema,
  toolResultEmailInputSchema,
} from "@repo/contracts";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import { addressBlock } from "../../lib/client-ip.js";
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
import { visitorId } from "../experiments/visitor.js";
import type { Audience } from "./service.js";

const tags = ["Audience"];
const adminTags = ["Audience admin"];
const adminErrors = {
  401: errorResponse("Sign in to continue"),
  403: errorResponse("Only admins can open the admin panel"),
};
const formErrors = {
  400: errorResponse("The form isn't filled in correctly"),
  429: errorResponse("Too many forms sent from this address; try again soon"),
};
const linkErrors = {
  400: errorResponse("The request is not valid"),
  404: errorResponse("The link isn't valid. It may have been mistyped."),
};

export const publicFormLimit = {
  limit: audienceLimits.publicPosts,
  windowMs: audienceLimits.publicWindowMs,
};

function found<T>(value: T | null): T {
  if (!value)
    throw new HTTPException(404, {
      message: "The link isn't valid. It may have been mistyped.",
    });
  return value;
}
function csv(
  c: { header: (name: string, value: string) => void },
  name: string,
) {
  const day = new Date().toISOString().slice(0, 10);
  c.header("content-type", "text/csv; charset=utf-8");
  c.header("content-disposition", `attachment; filename="${name}-${day}.csv"`);
  c.header("cache-control", "no-store");
}

const tokenBody = {
  body: { required: true, content: json(audienceTokenSchema) },
} as const;
const exportOmit = { page: true, pageSize: true } as const;
const subscriberExportQuery = subscriberListQuerySchema.omit(exportOmit);
const enquiryExportQuery = enquiryListQuerySchema.omit(exportOmit);

/**
 * The public forms' one budget per address, an IPv6 /64 counted as one:
 * the audience's four forms and a paywall's "Free with your email" share
 * it, since each is a signup.
 */
export const publicForms = () =>
  rateLimit({ ...publicFormLimit, key: addressBlock });

/**
 * The audience's routes. `forms` is the public forms' budget, made once
 * (`publicForms`) and shared with the paywall's email form: required, so
 * a second mount can't quietly get a budget of its own.
 */
export function audienceRoutes(
  auth: Auth,
  audience: Audience,
  forms: ReturnType<typeof publicForms>,
) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  // The four forms share one budget per address; the links carry tokens
  // too long to guess, so they aren't limited.
  app.use("/audience/subscribe", forms);
  app.use("/audience/contact", forms);
  app.use("/audience/downloads/request", forms);
  app.use("/audience/tools/email", forms);
  app.use("/admin/audience/*", requireAdmin(auth));

  return (
    app
      .openapi(
        createRoute({
          method: "post",
          path: "/audience/subscribe",
          tags,
          request: {
            body: { required: true, content: json(subscribeInputSchema) },
          },
          responses: {
            200: {
              description:
                "Stores a pending subscriber and emails the confirmation link (`sent`), or changes nothing for a confirmed address (`already`). Bots (the honeypot, or a form sent too fast) get `sent` and nothing is stored. Public.",
              content: json(subscribeResultSchema),
            },
            ...formErrors,
          },
        }),
        async (c) => {
          const input = c.req.valid("json");
          const { result } = await audience.subscribe(input);
          // What this browser told the site goes with the address now.
          await audience.properties.linkEmail(
            visitorId(c.req.header("cookie")),
            input.email,
          );
          return c.json({ result }, 200);
        },
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/audience/confirm",
          tags,
          request: {
            body: { required: true, content: json(audienceConfirmSchema) },
          },
          responses: {
            200: {
              description:
                "Confirms the subscriber the link was emailed to. Idempotent; an unsubscribed address stays unsubscribed. With `open` (a link from a paywall's Free with your email), the browser the address was given in stays open for good: `opened` says whether it did. Public.",
              content: json(subscriptionStateSchema),
            },
            ...linkErrors,
          },
        }),
        async (c) =>
          c.json(
            found(
              await audience.confirm(c.req.valid("json").token, {
                open: c.req.valid("json").open,
              }),
            ),
            200,
          ),
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/audience/unsubscribe",
          tags,
          request: tokenBody,
          responses: {
            200: {
              description:
                "Unsubscribes the address the link was emailed to, without signing in. Idempotent. Public.",
              content: json(subscriptionStateSchema),
            },
            ...linkErrors,
          },
        }),
        async (c) =>
          c.json(
            found(await audience.unsubscribe(c.req.valid("json").token)),
            200,
          ),
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/audience/unsubscribe/one-click",
          tags,
          request: {
            query: z.object({ token: z.string().trim().min(16).max(200) }),
          },
          responses: {
            200: {
              description:
                "RFC 8058 one-click unsubscribe, for a `List-Unsubscribe-Post: List-Unsubscribe=One-Click` header pointing here with the token in the query. The body is ignored. Public.",
              content: json(okSchema),
            },
            ...linkErrors,
          },
        }),
        async (c) => {
          found(await audience.unsubscribe(c.req.valid("query").token));
          return c.json({ ok: true as const }, 200);
        },
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/audience/resubscribe",
          tags,
          request: tokenBody,
          responses: {
            200: {
              description:
                "Undoes an unsubscribe from the same link. The link proves the address, so it is confirmed at once. Public.",
              content: json(subscriptionStateSchema),
            },
            ...linkErrors,
          },
        }),
        async (c) =>
          c.json(
            found(await audience.resubscribe(c.req.valid("json").token)),
            200,
          ),
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/audience/contact",
          tags,
          request: {
            body: { required: true, content: json(contactInputSchema) },
          },
          responses: {
            200: {
              description:
                "Stores the enquiry and emails the owner (CONTACT_EMAIL, or every admin). Bots get the same answer and nothing is stored. Public.",
              content: json(okSchema),
            },
            ...formErrors,
          },
        }),
        async (c) => {
          await audience.contact(c.req.valid("json"));
          return c.json({ ok: true as const }, 200);
        },
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/audience/downloads/request",
          tags,
          request: {
            body: { required: true, content: json(downloadRequestInputSchema) },
          },
          responses: {
            200: {
              description:
                "Emails a link to the download. With `consent`, the address is also signed up, and opening the link confirms it. Public.",
              content: json(okSchema),
            },
            404: errorResponse("No download has that slug"),
            ...formErrors,
          },
        }),
        async (c) => {
          await audience.requestDownload(c.req.valid("json"));
          return c.json({ ok: true as const }, 200);
        },
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/audience/tools/email",
          tags,
          request: {
            body: {
              required: true,
              content: json(toolResultEmailInputSchema),
            },
          },
          responses: {
            200: {
              description:
                "Emails the link to a free tool's result. With `consent`, the address is also signed up, and the link confirms it before opening the result. Public.",
              content: json(okSchema),
            },
            ...formErrors,
          },
        }),
        async (c) => {
          await audience.emailToolResult(c.req.valid("json"));
          return c.json({ ok: true as const }, 200);
        },
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/audience/downloads/open",
          tags,
          request: tokenBody,
          responses: {
            200: {
              description:
                "The download an emailed link points at. Records the first open. Public.",
              content: json(openedDownloadSchema),
            },
            ...linkErrors,
          },
        }),
        async (c) =>
          c.json(
            found(await audience.openDownload(c.req.valid("json").token)),
            200,
          ),
      )
      // Admin → Audience.
      .openapi(
        createRoute({
          method: "get",
          path: "/admin/audience/overview",
          tags: adminTags,
          security: signedIn,
          responses: {
            200: {
              description:
                "Subscriber, enquiry and download totals, a 30-day series, every signup source, and which audience emails can be sent",
              content: json(audienceOverviewSchema),
            },
            ...adminErrors,
          },
        }),
        async (c) => c.json(await audience.overview(), 200),
      )
      .openapi(
        createRoute({
          method: "get",
          path: "/admin/audience/subscribers",
          tags: adminTags,
          security: signedIn,
          request: { query: subscriberListQuerySchema },
          responses: {
            200: {
              description:
                "Subscribers newest first, by status and source; `q` matches the address. Download-only addresses aren't listed.",
              content: json(subscriberListSchema),
            },
            ...adminErrors,
          },
        }),
        async (c) =>
          c.json(
            await audience.subscribers(c.req.valid("query"), privacyOf(c)),
            200,
          ),
      )
      .openapi(
        createRoute({
          method: "get",
          path: "/admin/audience/subscribers/export",
          tags: adminTags,
          security: signedIn,
          request: { query: subscriberExportQuery },
          responses: {
            200: {
              description: "The filtered subscribers as CSV",
              content: { "text/csv": { schema: z.string() } },
            },
            ...adminErrors,
          },
        }),
        async (c) => {
          csv(c, "subscribers");
          return c.body(
            await audience.subscribersCsv(c.req.valid("query")),
            200,
          );
        },
      )
      .openapi(
        createRoute({
          method: "delete",
          path: "/admin/audience/subscribers/{subscriberId}",
          tags: adminTags,
          security: signedIn,
          request: { params: z.object({ subscriberId: z.string().max(200) }) },
          responses: {
            204: {
              description:
                "Erases the subscriber and their download requests (for a deletion request)",
            },
            404: errorResponse("Subscriber not found"),
            ...adminErrors,
          },
        }),
        async (c) => {
          await audience.deleteSubscriber(c.req.valid("param").subscriberId);
          return c.body(null, 204);
        },
      )
      .openapi(
        createRoute({
          method: "get",
          path: "/admin/audience/enquiries",
          tags: adminTags,
          security: signedIn,
          request: { query: enquiryListQuerySchema },
          responses: {
            200: {
              description:
                "Enquiries newest first, by status; `q` matches name, email, company and message",
              content: json(enquiryListSchema),
            },
            ...adminErrors,
          },
        }),
        async (c) =>
          c.json(
            await audience.enquiries(c.req.valid("query"), privacyOf(c)),
            200,
          ),
      )
      .openapi(
        createRoute({
          method: "get",
          path: "/admin/audience/enquiries/export",
          tags: adminTags,
          security: signedIn,
          request: { query: enquiryExportQuery },
          responses: {
            200: {
              description: "The filtered enquiries as CSV",
              content: { "text/csv": { schema: z.string() } },
            },
            ...adminErrors,
          },
        }),
        async (c) => {
          csv(c, "enquiries");
          return c.body(await audience.enquiriesCsv(c.req.valid("query")), 200);
        },
      )
      .openapi(
        createRoute({
          method: "get",
          path: "/admin/audience/enquiries/{enquiryId}",
          tags: adminTags,
          security: signedIn,
          request: { params: z.object({ enquiryId: z.string().max(200) }) },
          responses: {
            200: { description: "One enquiry", content: json(enquirySchema) },
            404: errorResponse("Enquiry not found"),
            ...adminErrors,
          },
        }),
        async (c) =>
          c.json(
            await audience.enquiry(
              c.req.valid("param").enquiryId,
              privacyOf(c),
            ),
            200,
          ),
      )
      .openapi(
        createRoute({
          method: "patch",
          path: "/admin/audience/enquiries/{enquiryId}",
          tags: adminTags,
          security: signedIn,
          request: {
            params: z.object({ enquiryId: z.string().max(200) }),
            body: { required: true, content: json(enquiryUpdateSchema) },
          },
          responses: {
            200: {
              description: "Marks the enquiry handled, or new again",
              content: json(enquirySchema),
            },
            404: errorResponse("Enquiry not found"),
            ...adminErrors,
          },
        }),
        async (c) =>
          c.json(
            await audience.setEnquiryStatus(
              c.req.valid("param").enquiryId,
              c.req.valid("json").status,
              c.get("session").user.id,
            ),
            200,
          ),
      )
      .openapi(
        createRoute({
          method: "get",
          path: "/admin/audience/downloads",
          tags: adminTags,
          security: signedIn,
          responses: {
            200: {
              description:
                "Every download with how many people asked for it and opened it",
              content: json(downloadListSchema),
            },
            ...adminErrors,
          },
        }),
        async (c) => c.json(await audience.downloads(), 200),
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/admin/audience/downloads",
          tags: adminTags,
          security: signedIn,
          request: {
            body: { required: true, content: json(downloadInputSchema) },
          },
          responses: {
            201: {
              description: "Creates a download",
              content: json(downloadSchema),
            },
            400: errorResponse("The download isn't valid"),
            409: errorResponse("Another download uses that slug"),
            ...adminErrors,
          },
        }),
        async (c) =>
          c.json(await audience.createDownload(c.req.valid("json")), 201),
      )
      .openapi(
        createRoute({
          method: "get",
          path: "/admin/audience/downloads/{downloadId}",
          tags: adminTags,
          security: signedIn,
          request: { params: z.object({ downloadId: z.string().max(200) }) },
          responses: {
            200: {
              description: "A download and its 20 most recent requests",
              content: json(downloadDetailSchema),
            },
            404: errorResponse("Download not found"),
            ...adminErrors,
          },
        }),
        async (c) =>
          c.json(
            await audience.download(
              c.req.valid("param").downloadId,
              privacyOf(c),
            ),
            200,
          ),
      )
      .openapi(
        createRoute({
          method: "patch",
          path: "/admin/audience/downloads/{downloadId}",
          tags: adminTags,
          security: signedIn,
          request: {
            params: z.object({ downloadId: z.string().max(200) }),
            body: { required: true, content: json(downloadUpdateSchema) },
          },
          responses: {
            200: {
              description: "Edits a download",
              content: json(downloadDetailSchema),
            },
            400: errorResponse("The download isn't valid"),
            404: errorResponse("Download not found"),
            409: errorResponse("Another download uses that slug"),
            ...adminErrors,
          },
        }),
        async (c) =>
          c.json(
            await audience.updateDownload(
              c.req.valid("param").downloadId,
              c.req.valid("json"),
            ),
            200,
          ),
      )
      .openapi(
        createRoute({
          method: "delete",
          path: "/admin/audience/downloads/{downloadId}",
          tags: adminTags,
          security: signedIn,
          request: { params: z.object({ downloadId: z.string().max(200) }) },
          responses: {
            204: {
              description:
                "Deletes a download and its requests; links already emailed stop working",
            },
            404: errorResponse("Download not found"),
            ...adminErrors,
          },
        }),
        async (c) => {
          await audience.deleteDownload(c.req.valid("param").downloadId);
          return c.body(null, 204);
        },
      )
  );
}
