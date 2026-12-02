import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  pageEditAcceptSchema,
  pageEditDecisionSchema,
  pageEditDeclineSchema,
  pageEditListQuerySchema,
  pageEditListSchema,
} from "@repo/contracts";
import { z } from "zod";
import type { AppEnv } from "../../lib/context.js";
import { maskedJson } from "../../lib/demo-privacy.js";
import {
  errorResponse,
  invalidRequest,
  json,
  signedIn,
} from "../../lib/openapi.js";
import { requireAdmin } from "../../middleware/admin.js";
import type { Auth } from "../auth/auth.js";
import type { PageEdits } from "./edits.js";

const editParams = z.object({
  pageId: z.string().min(1).max(200),
  editId: z.string().min(1).max(200),
});
const adminErrors = {
  401: errorResponse("Sign in to continue"),
  403: errorResponse("Only admins can open the admin panel"),
};
const tags = ["Pages"];

/** Agents' proposed page edits (PRD 58): list, accept and decline. */
export function pageEditRoutes(auth: Auth, edits: PageEdits) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  app.use("/admin/page-edits", requireAdmin(auth));
  // Who asked and who decided, masked for a read-only account (PRD 114).
  app.use(
    "/admin/page-edits",
    maskedJson((body, privacy) => privacy.who(body)),
  );
  app.use("/admin/pages/*", requireAdmin(auth));
  const actor = (c: { get(key: "session"): AppEnv["Variables"]["session"] }) =>
    c.get("session").user.id;
  return app
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/page-edits",
        tags,
        security: signedIn,
        request: { query: pageEditListQuerySchema },
        responses: {
          200: {
            description:
              "Edits agents proposed, newest first, for one page or all, with how many wait",
            content: json(pageEditListSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) => c.json(await edits.list(c.req.valid("query")), 200),
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/pages/{pageId}/edits/{editId}/accept",
        tags,
        security: signedIn,
        request: {
          params: editParams,
          body: { required: false, content: json(pageEditAcceptSchema) },
        },
        responses: {
          200: {
            description:
              "Writes the accepted fields (all waiting ones when no keys are sent) into the page's draft",
            content: json(pageEditDecisionSchema),
          },
          400: errorResponse("A key isn't waiting in this edit"),
          404: errorResponse("No such edit on this page"),
          409: errorResponse(
            "Already decided, or the page changed since the agent read it (CONFLICT); force accepts fields whose text is unchanged",
          ),
          ...adminErrors,
        },
      }),
      async (c) => {
        const { pageId, editId } = c.req.valid("param");
        return c.json(
          await edits.accept(
            actor(c),
            pageId,
            editId,
            c.req.valid("json") ?? {},
          ),
          200,
        );
      },
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/pages/{pageId}/edits/{editId}/decline",
        tags,
        security: signedIn,
        request: {
          params: editParams,
          body: { required: false, content: json(pageEditDeclineSchema) },
        },
        responses: {
          200: {
            description:
              "Declines fields (all waiting ones when no keys are sent); the page doesn't change",
            content: json(pageEditDecisionSchema),
          },
          400: errorResponse("A key isn't waiting in this edit"),
          404: errorResponse("No such edit on this page"),
          409: errorResponse("Already decided"),
          ...adminErrors,
        },
      }),
      async (c) => {
        const { pageId, editId } = c.req.valid("param");
        return c.json(
          await edits.decline(
            actor(c),
            pageId,
            editId,
            c.req.valid("json") ?? {},
          ),
          200,
        );
      },
    );
}
