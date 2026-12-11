/*
 * A source's Designs tab (PRD 155, part C; PRD 156, part A2): list, New
 * design, Duplicate, Rename, Set as default and Delete, the same for
 * events (/admin/event-designs) as for products and categories
 * (/admin/store/product-designs, /admin/store/category-designs). The
 * caller mounts it behind admins only: the demo viewer reads the list,
 * with the items' titles as it reads them elsewhere, and changes nothing.
 * Choosing an item's design is the item's own route: this one's, for a
 * source whose items choose alone (a product), or the source's own (an
 * event's dates of a series take it together).
 */
import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  type DesignSourceId,
  designChoiceSchema,
  designChosenSchema,
  designCreateSchema,
  designMadeSchema,
  designRenameSchema,
  designSources,
} from "@repo/contracts";
import type { Context } from "hono";
import { z } from "zod";
import type { AppEnv } from "../../lib/context.js";
import { privacyOf } from "../../lib/demo-privacy.js";
import {
  errorResponse,
  invalidRequest,
  json,
  signedIn,
} from "../../lib/openapi.js";
import type { DesignPages, Designs, TitleOf } from "./designs.js";

const designParams = z.object({ designId: z.string().min(1).max(100) });

/**
 * An item's title as the caller reads it: a read-only account's hidden.
 * The `titleOf` of a source whose admin lists show titles as they are (a
 * product, a category, a course).
 */
export function maskedTitles(c: Context<AppEnv>) {
  const privacy = privacyOf(c);
  return (row: { id: string; title: string }) =>
    privacy.text(row.title, row.id);
}

export function designRoutes<
  Row extends { id: string; title: string; designId: string | null },
  User extends { id: string },
>({
  source,
  path,
  tags,
  designs,
  pages,
  listSchema,
  deletedSchema,
  titleOf,
  adders = "",
  choice,
}: {
  source: DesignSourceId;
  /** Where its routes are: `/admin/event-designs`. */
  path: string;
  tags: string[];
  designs: Pick<
    Designs<Row, User>,
    "create" | "duplicate" | "rename" | "setDefault" | "remove"
  > & {
    list: (options?: { titleOf?: TitleOf<Row> }) => Promise<unknown>;
  };
  pages: DesignPages;
  listSchema: z.ZodType;
  deletedSchema: z.ZodType;
  /** How the caller reads an item's title (a read-only account's hidden). */
  titleOf: (c: Context<AppEnv>) => TitleOf<Row>;
  /** What moves to the default with its items, in Delete's description. */
  adders?: string;
  /**
   * An item's own route for choosing its design (`/admin/store/products/
   * {productId}/design`), by the path's one parameter.
   */
  choice?: {
    path: string;
    param: string;
    choose: Designs<Row, User>["choose"];
  };
}) {
  const { page, one, many } = designSources[source];
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  const list = () => designs.list();
  app
    .openapi(
      createRoute({
        method: "get",
        path,
        tags,
        security: signedIn,
        responses: {
          200: {
            description: `Every ${one} design (a system page the ${many}' pages are drawn with), the default first, with the ${many} that chose each; how many follow the default; and the starting designs New design offers.`,
            content: json(listSchema),
          },
          401: errorResponse("Sign in to continue"),
          403: errorResponse("Admins only"),
        },
      }),
      async (c) =>
        // The titles as the admin shows them elsewhere: a read-only
        // account's hidden.
        c.json(await designs.list({ titleOf: titleOf(c) }), 200),
    )
    .openapi(
      createRoute({
        method: "post",
        path,
        tags,
        security: signedIn,
        request: {
          body: { content: json(designCreateSchema), required: true },
        },
        responses: {
          200: {
            description: `Adds a design, published: a copy of the default's draft, or a starting design. No ${one} uses it until one chooses it.`,
            content: json(designMadeSchema),
          },
          400: errorResponse("A starting design that isn't offered"),
          401: errorResponse("Sign in to continue"),
          403: errorResponse("Admins only"),
          409: errorResponse(`The site has no ${page} to start from`),
        },
      }),
      async (c) => {
        const input = c.req.valid("json");
        const made = await designs.create(
          pages,
          c.get("session").user.id,
          input,
        );
        c.set("auditDetails", {
          title: made.title,
          starter: input.starter ?? "default",
        });
        return c.json(made, 200);
      },
    )
    .openapi(
      createRoute({
        method: "post",
        path: `${path}/{designId}/duplicate`,
        tags,
        security: signedIn,
        request: { params: designParams },
        responses: {
          200: {
            description:
              'Adds a copy of a design\'s draft as a design of its own, published, under the name with "(copy)".',
            content: json(designMadeSchema),
          },
          401: errorResponse("Sign in to continue"),
          403: errorResponse("Admins only"),
          404: errorResponse("That design isn't here any more"),
        },
      }),
      async (c) => {
        const { designId } = c.req.valid("param");
        const made = await designs.duplicate(
          pages,
          c.get("session").user.id,
          designId,
        );
        c.set("auditDetails", { from: designId, title: made.title });
        return c.json(made, 200);
      },
    )
    .openapi(
      createRoute({
        method: "patch",
        path: `${path}/{designId}`,
        tags,
        security: signedIn,
        request: {
          params: designParams,
          body: { content: json(designRenameSchema), required: true },
        },
        responses: {
          200: {
            description:
              "Renames a design. Only admins see a design's name, so it changes at once.",
            content: json(listSchema),
          },
          400: errorResponse("No name"),
          401: errorResponse("Sign in to continue"),
          403: errorResponse("Admins only"),
          404: errorResponse("That design isn't here any more"),
        },
      }),
      async (c) => {
        const { designId } = c.req.valid("param");
        const renamed = await designs.rename(
          designId,
          c.req.valid("json"),
          c.get("session").user.id,
        );
        c.set("auditDetails", { from: renamed.before, to: renamed.title });
        return c.json(await list(), 200);
      },
    )
    .openapi(
      createRoute({
        method: "put",
        path: `${path}/{designId}/default`,
        tags,
        security: signedIn,
        request: { params: designParams },
        responses: {
          200: {
            description: `Makes a published design the default: every ${one} without a design of its own is drawn with it from now on.`,
            content: json(listSchema),
          },
          400: errorResponse("A draft can't be the default"),
          401: errorResponse("Sign in to continue"),
          403: errorResponse("Admins only"),
          404: errorResponse("That design isn't here any more"),
        },
      }),
      async (c) => {
        const { designId } = c.req.valid("param");
        const set = await designs.setDefault(designId);
        c.set("auditDetails", { title: set.title, before: set.before });
        return c.json(await list(), 200);
      },
    )
    .openapi(
      createRoute({
        method: "delete",
        path: `${path}/{designId}`,
        tags,
        security: signedIn,
        request: { params: designParams },
        responses: {
          200: {
            description: `Deletes a design that isn't the default or the ${page}. The ${many} that chose it${adders ? `, and ${adders},` : ""} move to the default; the ${many} with a page are listed.`,
            content: json(deletedSchema),
          },
          400: errorResponse(`The default and the ${page} can't be deleted`),
          401: errorResponse("Sign in to continue"),
          403: errorResponse("Admins only"),
          404: errorResponse("That design isn't here any more"),
          ...(adders
            ? {
                409: errorResponse(
                  "One chose it while it was being deleted: try again",
                ),
              }
            : {}),
        },
      }),
      async (c) => {
        const { designId } = c.req.valid("param");
        const { moved, title } = await designs.remove(pages, designId);
        c.set("auditDetails", {
          title,
          moved: moved.length,
          [many]: moved.slice(0, 50).map((each) => each.id),
        });
        return c.json({ moved }, 200);
      },
    );
  if (choice)
    app.openapi(
      createRoute({
        method: "put",
        path: choice.path,
        tags,
        security: signedIn,
        request: {
          params: z.object({ [choice.param]: z.string().min(1).max(200) }),
          body: { content: json(designChoiceSchema), required: true },
        },
        responses: {
          200: {
            description: `Chooses the design the ${one}'s page is drawn with, or null for the default.`,
            content: json(designChosenSchema),
          },
          400: errorResponse("A design that isn't there"),
          401: errorResponse("Sign in to continue"),
          403: errorResponse("Admins only"),
          404: errorResponse(`That ${one} isn't here any more`),
        },
      }),
      async (c) => {
        const id = (c.req.valid("param") as Record<string, string>)[
          choice.param
        ];
        const chosen = await choice.choose(id ?? "", c.req.valid("json"));
        c.set("auditDetails", {
          [one]: chosen.item,
          design: chosen.design ?? "Default",
        });
        return c.json({ designId: chosen.designId }, 200);
      },
    );
  return app;
}
