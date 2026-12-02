import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  pageScheduleActions,
  pageScheduleInputSchema,
  pageScheduleSchema,
  pageSchedulesSchema,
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
import type { PageSchedulesService } from "./schedules.js";

const pageParams = z.object({ pageId: z.string().min(1).max(200) });
const adminErrors = {
  401: errorResponse("Sign in to continue"),
  403: errorResponse("Only admins can open the admin panel"),
};
const tags = ["Pages"];

/** A page's scheduled publish and unpublish (PRD 81, part B). */
export function scheduleRoutes(auth: Auth, schedules: PageSchedulesService) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  app.use("/admin/pages/*", requireAdmin(auth));
  app.use(
    "/admin/pages/:pageId/schedule",
    maskedJson((body, privacy) => privacy.who(body)),
  );
  const actor = (c: { get(key: "session"): AppEnv["Variables"]["session"] }) =>
    c.get("session").user.id;
  return app
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/pages/{pageId}/schedule",
        tags,
        security: signedIn,
        request: { params: pageParams },
        responses: {
          200: {
            description:
              "The page's scheduled publish and unpublish, each with who scheduled it and, when a due one was refused, why",
            content: json(pageSchedulesSchema),
          },
          404: errorResponse("No such page"),
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(await schedules.get(c.req.valid("param").pageId), 200),
    )
    .openapi(
      createRoute({
        method: "put",
        path: "/admin/pages/{pageId}/schedule",
        tags,
        security: signedIn,
        request: {
          params: pageParams,
          body: { required: true, content: json(pageScheduleInputSchema) },
        },
        responses: {
          200: {
            description:
              "Scheduled: at that time the page's draft, as it is then, is published (or the page unpublished) as you, and the schedule clears. A publish's `components` publish with it then (those still on the page). Scheduling the same action again moves it; publishing (or unpublishing) by hand before then cancels it.",
            content: json(pageScheduleSchema),
          },
          400: errorResponse(
            "The time is under a minute away, over a year away, or out of order with the page's other schedule, or a component named isn't on the page",
          ),
          404: errorResponse("No such page"),
          ...adminErrors,
        },
      }),
      async (c) => {
        const input = c.req.valid("json");
        const saved = await schedules.set(
          actor(c),
          c.req.valid("param").pageId,
          input,
        );
        if (saved.components.length)
          c.set("auditDetails", { components: saved.components });
        return c.json(saved, 200);
      },
    )
    .openapi(
      createRoute({
        method: "delete",
        path: "/admin/pages/{pageId}/schedule/{action}",
        tags,
        security: signedIn,
        request: {
          params: pageParams.extend({ action: z.enum(pageScheduleActions) }),
        },
        responses: {
          204: {
            description:
              "Cancelled, or a failed one dismissed; nothing changes",
          },
          404: errorResponse(
            "No such page, or nothing of that kind scheduled (it may have just run)",
          ),
          ...adminErrors,
        },
      }),
      async (c) => {
        const { pageId, action } = c.req.valid("param");
        await schedules.cancel(pageId, action);
        return c.body(null, 204);
      },
    );
}
