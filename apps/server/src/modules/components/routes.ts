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
  type ComponentData,
  componentApplySchema,
  componentCreateSchema,
  componentDeletedSchema,
  componentListSchema,
  componentPublishSchema,
  componentUpdateSchema,
  componentVersionListSchema,
  componentVersionSchema,
  formIdsIn,
  pagePresenceSchema,
  presenceBeatSchema,
  presenceTabSchema,
  restoredComponentSchema,
  siteComponentSchema,
} from "@repo/contracts";
import type { Transaction } from "@repo/db";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import type { AppEnv } from "../../lib/context.js";
import { maskedJson } from "../../lib/demo-privacy.js";
import {
  emptyBodyAsJson,
  errorResponse,
  invalidRequest,
  json,
  signedIn,
} from "../../lib/openapi.js";
import { requireAdmin } from "../../middleware/admin.js";
import type { Auth } from "../auth/auth.js";
import type { Forms } from "../forms/service.js";
import type { Media } from "../media/service.js";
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
const variantParams = params.extend({
  variantId: z.string().min(1).max(100),
});

/** The soft lock's beats, which change nothing visitors see. */
export const componentPresencePaths =
  /^\/api\/admin\/components\/[^/]+\/presence(\/[^/]+)?$/;

export function componentRoutes(
  auth: Auth,
  components: Components,
  presence: ComponentPresence,
  {
    forms,
    media,
  }: {
    forms?: Pick<Forms, "publishWithin">;
    /** A restored version is taken through the files replaced since (PRD 131). */
    media?: Pick<Media, "restoredWith" | "unbin">;
  } = {},
) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  app.use("/admin/components", requireAdmin(auth));
  app.use("/admin/components/*", requireAdmin(auth));
  // A read-only account sees who edited, published or has one open by
  // their initials, as it does a page's (PRD 114).
  for (const path of ["/admin/components", "/admin/components/*"])
    app.use(
      path,
      maskedJson((body, privacy) => privacy.who(body)),
    );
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
              "The saved draft. Props and overrides whose layer is gone stay until a publish; live pages change with a publish.",
            ...component,
          },
          400: errorResponse(
            "The change leaves the component in a shape it can't have (two variants of a name)",
          ),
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
              "Live pages now render the draft (without its draft variants, except those named in `variants`, which go live too), with props and overrides whose layer is gone dropped. `forms` names draft forms its layers show, to publish in the same transaction. Kept as a version.",
            ...component,
          },
          400: errorResponse(
            "A form named in `forms` isn't in the component, or the draft can't be published as it is",
          ),
          404: errorResponse("No such component, or a form named is gone"),
          409: errorResponse("A form named isn't ready to publish"),
          ...adminErrors,
        },
      }),
      async (c) => {
        const id = c.req.valid("param").componentId;
        const body = c.req.valid("json");
        const variants = body?.variants ?? [];
        const wanted = body?.forms ?? [];
        const published: { id: string; name: string }[] = [];
        const alongside = wanted.length
          ? async (tx: Transaction, draft: ComponentData) => {
              const inIt = formIdsIn([draft.tree]);
              if (!forms || wanted.some((form) => !inIt.has(form)))
                throw new HTTPException(400, {
                  message:
                    "A form to publish with it isn't in it any more. Reload, then publish again.",
                });
              published.push(...(await forms.publishWithin(tx, wanted)));
            }
          : undefined;
        const saved = await components.publish(
          actor(c),
          id,
          variants,
          alongside,
        );
        if (variants.length) c.set("auditDetails", { variants });
        // Each form's own entry, as its Publish would have written.
        if (published.length)
          c.set(
            "auditAlso",
            published.map((form) => ({
              action: "form.published" as const,
              targetType: "form" as const,
              targetId: form.id,
              targetLabel: form.name,
              details: { withComponent: id },
            })),
          );
        return c.json(saved, 200);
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
              "Detach all and delete: every instance became plain layers that look the same, then the component was deleted (its row and versions are kept, hidden). Lists the pages it touched, and counts the split tests, audiences and templates.",
            content: json(componentDeletedSchema),
          },
          404: errorResponse("No such component"),
          ...adminErrors,
        },
      }),
      async (c) => {
        const deleted = await components.remove(
          actor(c),
          c.req.valid("param").componentId,
        );
        c.set("auditDetails", {
          instances: deleted.instances,
          pages: deleted.pages.map((page) => page.title),
          ...Object.fromEntries(
            Object.entries(deleted.elsewhere).filter(([, count]) => count > 0),
          ),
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
              "The component with the version in its draft (draft variants made since are kept, one named like a restored variant renamed). Live pages change once it's published. `media` says what became of the library files the version names: those replaced everywhere since (the draft has the file their uses went to), those brought back from the bin, and the addresses of any deleted since.",
            content: json(restoredComponentSchema),
          },
          400: errorResponse(
            "The draft variants kept would pass the variant limit",
          ),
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
          { media },
        );
        const files = restored.media;
        c.set("auditDetails", {
          version: restored.number,
          ...(files &&
          files.replaced.length + files.unbinned.length + files.missing.length
            ? {
                mediaReplaced: files.replaced.length,
                mediaUnbinned: files.unbinned
                  .map((file) => file.id)
                  .slice(0, 100),
                mediaMissing: files.missing.length,
              }
            : {}),
        });
        return c.json(
          { ...restored.component, ...(files ? { media: files } : {}) },
          200,
        );
      },
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/components/{componentId}/variants/{variantId}/apply",
        tags,
        security: signedIn,
        middleware: [emptyBodyAsJson] as const,
        request: {
          params: variantParams,
          body: { required: false, content: json(componentApplySchema) },
        },
        responses: {
          200: {
            description:
              "Explore's Apply (PRD 109): the variant's settings written into the main's draft, and a prop it changes defaulting to its value. A draft variant goes; a published one stays, as live pages may show it. Live pages change once it's published, and its versions keep the main it had.",
            ...component,
          },
          400: errorResponse("The main can't be saved with it"),
          404: errorResponse("No such component or variant"),
          409: errorResponse("The draft changed since `baseUpdatedAt`"),
          ...adminErrors,
        },
      }),
      async (c) => {
        const { componentId, variantId } = c.req.valid("param");
        const body = c.req.valid("json");
        const saved = await components.applyVariant(
          actor(c),
          componentId,
          variantId,
          body?.baseUpdatedAt,
        );
        c.set("auditDetails", { variant: variantId });
        return c.json(saved, 200);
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
