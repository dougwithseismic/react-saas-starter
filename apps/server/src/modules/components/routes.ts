/*
 * Reusable components (PRD 78): the page editor lists, creates, edits and
 * publishes them, restores their versions and deletes one only by detaching
 * every instance first. Owners and admins change them (requireAdmin checks
 * the role, and refuses the read-only demo's writes); every write is
 * audited, and a publish clears the rendered pages like any admin write.
 * The presence beat (the soft lock) changes nothing visitors see.
 */
import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  componentCreateSchema,
  componentDeletedSchema,
  componentListSchema,
  componentPublishSchema,
  componentUpdateSchema,
  componentVersionListSchema,
  componentVersionSchema,
  pagePresenceSchema,
  presenceBeatSchema,
  presenceTabSchema,
  siteComponentSchema,
} from "@repo/contracts";
import { z } from "zod";
import type { AppEnv } from "../../lib/context.js";
import {
  emptyBodyAsJson,
  errorResponse,
  invalidRequest,
  json,
  signedIn,
} from "../../lib/openapi.js";
import { requireAdmin } from "../../middleware/admin.js";
import type { Auth } from "../auth/auth.js";
import type { ComponentPresence } from "./presence.js";
import type { Components } from "./service.js";

const adminErrors = {
  401: errorResponse("Sign in to continue"),
  403: errorResponse("Only admins can open the admin panel"),
};
const tags = ["Components"];
const params = z.object({ componentId: z.string().min(1).max(200) });
const versionParams = params.extend({
  versionId: z.string().min(1).max(200),
});

/** The soft lock's beats, which change nothing visitors see. */
export const componentPresencePaths =
  /^\/api\/admin\/components\/[^/]+\/presence(\/[^/]+)?$/;

export function componentRoutes(
  auth: Auth,
  components: Components,
  presence: ComponentPresence,
) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  app.use("/admin/components", requireAdmin(auth));
  app.use("/admin/components/*", requireAdmin(auth));
  const actor = (c: { get(key: "session"): AppEnv["Variables"]["session"] }) =>
    c.get("session").user.id;
  const component = {
    content: json(siteComponentSchema),
  };
  return app
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/components",
        tags,
        security: signedIn,
        responses: {
          200: {
            description:
              "Every component's draft, with the pages its instances are on",
            content: json(componentListSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) => c.json(await components.list(), 200),
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/components",
        tags,
        security: signedIn,
        request: {
          body: { required: true, content: json(componentCreateSchema) },
        },
        responses: {
          201: { description: "The new component, a draft", ...component },
          400: errorResponse(
            "The tree isn't one layer a component can hold, or the site has as many components as it can",
          ),
          409: errorResponse("There's a component with that name already"),
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(await components.create(actor(c), c.req.valid("json")), 201),
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/components/{componentId}",
        tags,
        security: signedIn,
        request: { params },
        responses: {
          200: { description: "The component's draft", ...component },
          404: errorResponse("No such component"),
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(await components.get(c.req.valid("param").componentId), 200),
    )
    .openapi(
      createRoute({
        method: "patch",
        path: "/admin/components/{componentId}",
        tags,
        security: signedIn,
        request: {
          params,
          body: { required: true, content: json(componentUpdateSchema) },
        },
        responses: {
          200: {
            description:
              "The saved draft. Props and overrides whose layer is gone are dropped; live pages change with a publish.",
            ...component,
          },
          404: errorResponse("No such component"),
          409: errorResponse(
            "The draft changed since baseUpdatedAt (CONFLICT), or the name is taken",
          ),
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(
          await components.update(
            actor(c),
            c.req.valid("param").componentId,
            c.req.valid("json"),
          ),
          200,
        ),
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/components/{componentId}/publish",
        tags,
        security: signedIn,
        middleware: [emptyBodyAsJson] as const,
        request: {
          params,
          body: { required: false, content: json(componentPublishSchema) },
        },
        responses: {
          200: {
            description:
              "Live pages now render the draft (without its draft variants, except those named in `variants`, which go live too). Kept as a version.",
            ...component,
          },
          404: errorResponse("No such component"),
          ...adminErrors,
        },
      }),
      async (c) => {
        const variants = c.req.valid("json")?.variants ?? [];
        if (variants.length) c.set("auditDetails", { variants });
        return c.json(
          await components.publish(
            actor(c),
            c.req.valid("param").componentId,
            variants,
          ),
          200,
        );
      },
    )
    .openapi(
      createRoute({
        method: "delete",
        path: "/admin/components/{componentId}",
        tags,
        security: signedIn,
        request: { params },
        responses: {
          200: {
            description:
              "Detach all and delete: every instance became plain layers that look the same, then the component was deleted. Lists the pages it touched.",
            content: json(componentDeletedSchema),
          },
          404: errorResponse("No such component"),
          ...adminErrors,
        },
      }),
      async (c) => {
        const deleted = await components.remove(
          c.req.valid("param").componentId,
        );
        c.set("auditDetails", {
          instances: deleted.instances,
          pages: deleted.pages.map((page) => page.title),
        });
        return c.json(deleted, 200);
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/components/{componentId}/versions",
        tags,
        security: signedIn,
        request: { params },
        responses: {
          200: {
            description: "Every publish of the component kept, newest first",
            content: json(componentVersionListSchema),
          },
          404: errorResponse("No such component"),
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(
          await components.versions(c.req.valid("param").componentId),
          200,
        ),
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/components/{componentId}/versions/{versionId}",
        tags,
        security: signedIn,
        request: { params: versionParams },
        responses: {
          200: {
            description: "One version: the component as it was published",
            content: json(componentVersionSchema),
          },
          404: errorResponse("No such component or version"),
          ...adminErrors,
        },
      }),
      async (c) => {
        const { componentId, versionId } = c.req.valid("param");
        return c.json(await components.version(componentId, versionId), 200);
      },
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/components/{componentId}/versions/{versionId}/restore",
        tags,
        security: signedIn,
        request: { params: versionParams },
        responses: {
          200: {
            description:
              "The component with the version in its draft (draft variants made since are kept). Live pages change once it's published.",
            ...component,
          },
          404: errorResponse("No such component or version"),
          ...adminErrors,
        },
      }),
      async (c) => {
        const { componentId, versionId } = c.req.valid("param");
        const restored = await components.restore(
          actor(c),
          componentId,
          versionId,
        );
        c.set("auditDetails", { version: restored.number });
        return c.json(restored.component, 200);
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/components/{componentId}/presence",
        tags,
        security: signedIn,
        request: { params },
        responses: {
          200: {
            description:
              "Who else has the component open in the editor, and its draft's updatedAt",
            content: json(pagePresenceSchema),
          },
          404: errorResponse("No such component"),
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(
          await presence.get(c.req.valid("param").componentId, actor(c)),
          200,
        ),
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/components/{componentId}/presence",
        tags,
        security: signedIn,
        request: {
          params,
          body: { required: true, content: json(presenceBeatSchema) },
        },
        responses: {
          200: {
            description:
              "The tab's heartbeat, every 20 seconds while it's visible. Answers who else has the component open.",
            content: json(pagePresenceSchema),
          },
          404: errorResponse("No such component"),
          ...adminErrors,
        },
      }),
      async (c) => {
        const { tab, editing } = c.req.valid("json");
        return c.json(
          await presence.beat(
            actor(c),
            c.req.valid("param").componentId,
            tab,
            editing,
          ),
          200,
        );
      },
    )
    .openapi(
      createRoute({
        method: "delete",
        path: "/admin/components/{componentId}/presence/{tab}",
        tags,
        security: signedIn,
        request: { params: params.extend({ tab: presenceTabSchema }) },
        responses: {
          204: { description: "The tab left the component" },
          ...adminErrors,
        },
      }),
      async (c) => {
        const { componentId, tab } = c.req.valid("param");
        await presence.leave(actor(c), componentId, tab);
        return c.body(null, 204);
      },
    );
}
