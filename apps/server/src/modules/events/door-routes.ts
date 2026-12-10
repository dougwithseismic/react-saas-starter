/*
 * The door's routes (PRD 147, part C1). `/api/door/{id}` is the door page's:
 * `id` is an event's id for an admin (their session's role is checked
 * here, on the server), or a door staff link (its signature and version
 * are checked against the event's). The read-only demo login opens an
 * admin's door page masked, and can't admit anyone or sell. Admin →
 * Events makes and turns off the staff link
 * (`/api/admin/events/{eventId}/door-link`); the link is a key to the door,
 * so the demo login never gets it.
 */
import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  type DoorAccess,
  type DoorState,
  doorLinkSchema,
  doorSaleInputSchema,
  doorSaleSchema,
  doorScansInputSchema,
  doorScansSchema,
  doorStateQuerySchema,
  doorStateSchema,
  isDoorLink,
  opensAdmin,
  readOnlyMessage,
} from "@repo/contracts";
import type { Context } from "hono";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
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
import { rateLimit } from "../../middleware/rate-limit.js";
import type { Auth } from "../auth/auth.js";
import type { DoorStaff } from "./door.js";
import type { Events } from "./service.js";

const tags = ["Events"];
const doorParams = z.object({ id: z.string().min(1).max(300) });
const eventParams = z.object({ eventId: z.string().min(1).max(100) });
const doorErrors = {
  401: errorResponse("Sign in to open an event's door"),
  403: errorResponse("Only admins and the event's door staff open its door"),
  404: errorResponse("That door link isn't open any more, or the event's gone"),
};
const adminErrors = {
  401: errorResponse("Sign in to continue"),
  403: errorResponse("Admins only"),
  404: errorResponse("That event isn't here any more"),
};

/** The door page as a read-only account sees it: people masked. */
function masked(c: Context<AppEnv>, state: DoorState): DoorState {
  const privacy = privacyOf(c);
  if (!privacy.masks) return state;
  return {
    ...state,
    tickets: state.tickets.map((ticket) =>
      privacy.shows(ticket.id)
        ? ticket
        : {
            ...ticket,
            name: privacy.name(ticket.name),
            code: "····-····",
            qr: "",
            checkedInBy: ticket.checkedInBy && privacy.name(ticket.checkedInBy),
            checkInKey: null,
          },
    ),
  };
}

export function doorRoutes(auth: Auth, events: Pick<Events, "door">) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  app.use("/admin/events/:eventId/door-link", requireAdmin(auth));
  // A page that polls every few seconds and sends its scans: plenty for a
  // busy door's phones behind one venue's address.
  app.use("/door/*", rateLimit({ limit: 3000, windowMs: 10 * 60 * 1000 }));

  /**
   * Who has the door open, decided here: a staff link that's still the
   * event's, or an admin (or the read-only demo, which only reads).
   */
  async function doorOf(
    c: Context<AppEnv>,
    id: string,
  ): Promise<{ eventId: string; access: DoorAccess; staff: DoorStaff }> {
    if (isDoorLink(id)) {
      const eventId = await events.door.staffEvent(id);
      if (!eventId)
        throw new HTTPException(404, {
          message:
            "That door link isn't open any more. Ask the organiser for the new one.",
        });
      return { eventId, access: "staff", staff: { userId: null, name: null } };
    }
    const session = c.req.header("cookie")
      ? await requestSession(c, auth)
      : null;
    if (!session)
      throw new HTTPException(401, {
        message: "Sign in to open an event's door",
      });
    if (!opensAdmin(session.user.role))
      throw new HTTPException(403, {
        message: "Only admins and the event's door staff open its door",
      });
    return {
      eventId: id,
      access: session.user.role === "admin" ? "admin" : "viewer",
      staff: {
        userId: session.user.id,
        name: session.user.name || session.user.email,
      },
    };
  }

  /** The door open to someone who may let people in. */
  async function writerOf(c: Context<AppEnv>, id: string) {
    const door = await doorOf(c, id);
    if (door.access === "viewer")
      throw new HTTPException(403, { message: readOnlyMessage });
    return door;
  }

  return app
    .openapi(
      createRoute({
        method: "get",
        path: "/door/{id}",
        tags,
        request: { params: doorParams, query: doorStateQuerySchema },
        responses: {
          200: {
            description:
              "The door page's event, tiers on sale, counts and tickets: every valid one, or those changed since `since`. Tickets carry a hash of their link's token for matching QR codes, never the token.",
            content: json(doorStateSchema),
          },
          ...doorErrors,
        },
      }),
      async (c) => {
        const door = await doorOf(c, c.req.valid("param").id);
        const state = await events.door.state(
          door.eventId,
          door.access,
          c.req.valid("query").since,
        );
        c.header("Cache-Control", "no-store");
        c.header("X-Robots-Tag", "noindex");
        return c.json(masked(c, state), 200);
      },
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/door/{id}/scans",
        tags,
        request: {
          params: doorParams,
          body: { content: json(doorScansInputSchema), required: true },
        },
        responses: {
          200: {
            description:
              "Admits each scanned ticket once, or takes a check-in back, in the order scanned. A scan sent again with its key is the same scan.",
            content: json(doorScansSchema),
          },
          400: errorResponse("Scans the rules don't allow"),
          ...doorErrors,
        },
      }),
      async (c) => {
        const door = await writerOf(c, c.req.valid("param").id);
        return c.json(
          await events.door.scans(
            door.eventId,
            c.req.valid("json"),
            door.staff,
          ),
          200,
        );
      },
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/door/{id}/sales",
        tags,
        request: {
          params: doorParams,
          body: { content: json(doorSaleInputSchema), required: true },
        },
        responses: {
          200: {
            description:
              "Sells tickets at the door, paid in cash or on the venue's card reader: a paid order in the store and valid tickets, admitted at once unless asked not to. The same sale sent again (its id) is the same order.",
            content: json(doorSaleSchema),
          },
          400: errorResponse("A sale the rules don't allow"),
          ...doorErrors,
          409: errorResponse(
            "Sold out, the event's over or cancelled, or it doesn't sell tickets",
          ),
        },
      }),
      async (c) => {
        const door = await writerOf(c, c.req.valid("param").id);
        return c.json(
          await events.door.sell(door.eventId, c.req.valid("json"), door.staff),
          200,
        );
      },
    )
    .openapi(
      createRoute({
        method: "get",
        path: "/admin/events/{eventId}/door-link",
        tags,
        security: signedIn,
        request: { params: eventParams },
        responses: {
          200: {
            description:
              "The event's door staff link, if it has one, and the admins' own door page.",
            content: json(doorLinkSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) => {
        // The staff link opens the door: a read-only account never sees it.
        if (privacyOf(c).masks)
          throw new HTTPException(403, { message: readOnlyMessage });
        return c.json(
          await events.door.link(c.req.valid("param").eventId),
          200,
        );
      },
    )
    .openapi(
      createRoute({
        method: "post",
        path: "/admin/events/{eventId}/door-link",
        tags,
        security: signedIn,
        request: { params: eventParams },
        responses: {
          200: {
            description:
              "A new door staff link: whoever has it can admit people and sell at the door, no account needed. The old one stops working.",
            content: json(doorLinkSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(await events.door.newLink(c.req.valid("param").eventId), 200),
    )
    .openapi(
      createRoute({
        method: "delete",
        path: "/admin/events/{eventId}/door-link",
        tags,
        security: signedIn,
        request: { params: eventParams },
        responses: {
          200: {
            description: "Turns the door staff link off.",
            content: json(doorLinkSchema),
          },
          ...adminErrors,
        },
      }),
      async (c) =>
        c.json(await events.door.closeLink(c.req.valid("param").eventId), 200),
    );
}
