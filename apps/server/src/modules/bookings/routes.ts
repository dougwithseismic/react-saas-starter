import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  accountBookingCreditListSchema,
  adminBookingListQuerySchema,
  adminBookingListSchema,
  adminBookingPackageBuyersSchema,
  adminBookingPackageListSchema,
  adminBookingPackageSchema,
  adminBookingTypeListSchema,
  adminBookingTypeSchema,
  type BookingCalendar,
  bookingAddress,
  bookingAvailabilityInputSchema,
  bookingAvailabilitySchema,
  bookingCalendarInputSchema,
  bookingCalendarSchema,
  bookingCancelInputSchema,
  bookingCreatedSchema,
  bookingCreateInputSchema,
  bookingCreditAdjustInputSchema,
  bookingMoveInputSchema,
  bookingMoveSlotsSchema,
  bookingPackageCheckoutSchema,
  bookingPackageInputSchema,
  bookingPagePreviewSchema,
  bookingPageSchema,
  bookingPageSlugs,
  bookingTimeOffInputSchema,
  bookingTypeInputSchema,
  bookingTypeListSchema,
  bookTypePath,
  publicBookingSchema,
  type SiteBooking,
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
import { authenticated } from "../../middleware/authenticated.js";
import { rateLimit } from "../../middleware/rate-limit.js";
import type { Auth } from "../auth/auth.js";
import type { Pages } from "../pages/service.js";
import { bookingShown, creditShown } from "./privacy.js";
import type { Bookings } from "./service.js";

const tags = ["Bookings"];
const noStore = "private, no-store";
const slugParams = z.object({ slug: z.string().min(1).max(100) });
const tokenParams = z.object({ token: z.string().min(1).max(300) });
const typeParams = z.object({ typeId: z.string().min(1).max(100) });
const bookingParams = z.object({ bookingId: z.string().min(1).max(100) });
const timeOffParams = z.object({ timeOffId: z.string().min(1).max(100) });
const packageParams = z.object({ packageId: z.string().min(1).max(100) });
const creditParams = z.object({ creditId: z.string().min(1).max(100) });
const okSchema = z.object({ ok: z.literal(true) });
const notFound = errorResponse("That booking type or booking doesn't exist");
const adminErrors = {
  401: errorResponse("Sign in to continue"),
  403: errorResponse(
    "Only admins can open the admin panel; viewers can't change bookings",
  ),
  404: notFound,
};

async function viewerOf(c: Context<AppEnv>, auth: Auth) {
  const session = c.req.header("cookie") ? await requestSession(c, auth) : null;
  return session ? { id: session.user.id } : null;
}

/**
 * The pages API's hook (PRD 156, part D): what /book/<slug> shows when the
 * site draws it from its Booking type page, or null for any other address.
 * Throws 404 until that page is published (before any work on the type),
 * and for a type visitors can't book; an admin sees a hidden one, marked
 * as a preview and kept by no one.
 */
export function bookingPages(
  bookings: Pick<Bookings, "siteType">,
  pages: Pick<Pages, "isPublished">,
  auth: Auth,
) {
  return async (
    path: string,
    c: Context<AppEnv>,
  ): Promise<{
    slug: string;
    path: string;
    private: boolean;
    booking: SiteBooking;
  } | null> => {
    const at = bookingAddress(path);
    if (!at) return null;
    const missing = () =>
      new HTTPException(404, { message: "That page doesn't exist" });
    if (!(await pages.isPublished(bookingPageSlugs.type))) throw missing();
    const booking = await bookings.siteType(at.slug, {
      // A visitor without a cookie can't be an admin: no lookup.
      seesHidden: async () =>
        !!c.req.header("cookie") &&
        (await requestSession(c, auth))?.user.role === "admin",
    });
    if (!booking) throw missing();
    return {
      slug: bookingPageSlugs.type,
      path: bookTypePath(at.slug),
      private: !!booking.preview,
      booking,
    };
  };
}

/**
 * The server renderer's `drawn` (PRD 156, part D): whether /book/<slug> is
 * the site's Booking type page, published, for an open type. Else it's the
 * app's own page, sent as the shell.
 */
export function bookingDrawn(
  bookings: Pick<Bookings, "isOpen">,
  pages: Pick<Pages, "isPublished">,
) {
  return async (path: string) => {
    const at = bookingAddress(path);
    if (!at) return false;
    const [published, open] = await Promise.all([
      pages.isPublished(bookingPageSlugs.type),
      bookings.isOpen(at.slug),
    ]);
    return published && open;
  };
}

/**
 * Bookings (PRD 153, part A): the booking pages (open to anyone, no
 * account needed), a booking's own signed link to see, move or cancel it,
 * and Admin → Bookings: booking types, the host's hours and time off, and
 * the bookings themselves. A paid booking's payment state is only ever
 * written by Stripe's webhook, through the store's order writer. Part B2:
 * packages of sessions, bought signed in through the same checkout, kept
 * on the buyer's account and booked from with no checkout.
 */
export function bookingRoutes(auth: Auth, bookings: Bookings) {
  const app = new OpenAPIHono<AppEnv>({
    defaultHook: invalidRequest<AppEnv>(),
  });
  // Bookings per address in ten minutes: a few, not a script filling the
  // diary or sending emails to made-up addresses.
  const booking = rateLimit({ limit: 10, windowMs: 10 * 60 * 1000 });
  // A booking page works out every open time, against the host's calendar
  // too: plenty for someone choosing a time, not a script asking all day.
  const bookingPage = rateLimit({ limit: 120, windowMs: 10 * 60 * 1000 });
  app.use("/book/:slug", async (c, next) =>
    c.req.method === "POST" ? booking(c, next) : bookingPage(c, next),
  );
  app.use("/bookings/*", rateLimit({ limit: 120, windowMs: 10 * 60 * 1000 }));
  // Buying a package (part B2): signed in, a few checkouts at a time. Only
  // its own path: `/book/packages/*` would match `/book/packages` too, a
  // session type whose address is `packages`.
  app.use("/book/packages/:packageId", authenticated(auth), booking);
  app.use("/account/booking-packages", authenticated(auth));
  app.use("/admin/bookings", requireAdmin(auth));
  app.use("/admin/bookings/*", requireAdmin(auth));

  return (
    app
      // --- The booking pages ------------------------------------------
      .openapi(
        createRoute({
          method: "get",
          path: "/book",
          tags,
          responses: {
            200: {
              description:
                "Every booking type open to book, in the admin's order, and the packages of their sessions on sale. A paid type, and every package, is left out while Stripe isn't set up.",
              content: json(bookingTypeListSchema),
            },
          },
        }),
        async (c) => {
          c.header("Cache-Control", "no-store");
          return c.json(await bookings.list(), 200);
        },
      )
      .openapi(
        createRoute({
          method: "get",
          path: "/book/{slug}",
          tags,
          request: { params: slugParams },
          responses: {
            200: {
              description:
                "A booking type and its open slots as instants (ISO), earliest first: the host's weekly hours in their own time zone, less time off, the notice, live bookings and their buffers. Show them in the booker's time zone. A signed-in booker also gets their packages of this type with sessions left (`credits`), to book with no checkout.",
              content: json(bookingPageSchema),
            },
            404: notFound,
            429: errorResponse("Too many requests from here"),
          },
        }),
        async (c) => {
          c.header("Cache-Control", noStore);
          return c.json(
            await bookings.page(
              c.req.valid("param").slug,
              await viewerOf(c, auth),
            ),
            200,
          );
        },
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/book/{slug}",
          tags,
          request: {
            params: slugParams,
            body: { required: true, content: json(bookingCreateInputSchema) },
          },
          responses: {
            200: {
              description:
                "Books a slot. Free: confirmed and emailed now (`booked`, with the booking's page). Paid: the slot is held for 15 minutes in a store order paid through Stripe's embedded checkout (`pay`); Stripe's webhook confirms it and sends the email. With `creditId`, one of the signed-in booker's packages of this type: a session is taken from it and it's confirmed now (`booked`), with no checkout; two bookings never spend its last one. Two people never get one slot: the second is told it's gone. No account needed otherwise; a signed-in booker finds a paid one's order in Account → Orders.",
              content: json(bookingCreatedSchema),
            },
            400: errorResponse("A field is missing or not valid"),
            403: errorResponse("Sign in to book from a package"),
            404: notFound,
            409: errorResponse(
              "That time has gone, isn't one of the open slots, or the package has no sessions left",
            ),
            429: errorResponse("Too many bookings from here"),
            503: errorResponse("Paid sessions can't be booked yet"),
          },
        }),
        async (c) => {
          const result = await bookings.book(
            c.req.valid("param").slug,
            c.req.valid("json"),
            await viewerOf(c, auth),
          );
          c.header("Cache-Control", noStore);
          return c.json(result, 200);
        },
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/book/packages/{packageId}",
          tags,
          security: signedIn,
          request: { params: packageParams },
          responses: {
            200: {
              description:
                "Buys a package of sessions: a store order paid through Stripe's embedded checkout. Stripe's webhook adds its sessions to the buyer's account (Account → Orders) and emails them; each is then booked from its type's page with no checkout, until none is left or the package runs out.",
              content: json(bookingPackageCheckoutSchema),
            },
            401: errorResponse("Sign in to buy a package"),
            404: errorResponse("That package isn't on sale"),
            429: errorResponse("Too many checkouts from here"),
            503: errorResponse("Packages can't be bought yet"),
          },
        }),
        async (c) => {
          const { user } = c.get("session");
          const result = await bookings.buyPackage(
            c.req.valid("param").packageId,
            { id: user.id, email: user.email, name: user.name },
          );
          c.header("Cache-Control", noStore);
          return c.json(result, 200);
        },
      )
      .openapi(
        createRoute({
          method: "get",
          path: "/account/booking-packages",
          tags,
          security: signedIn,
          responses: {
            200: {
              description:
                "The signed-in buyer's packages of sessions, newest first: sessions used and left, until when, and where to book one. One still being paid for shows as `paying`.",
              content: json(accountBookingCreditListSchema),
            },
            401: errorResponse("Sign in to continue"),
          },
        }),
        async (c) => {
          c.header("Cache-Control", noStore);
          return c.json(
            await bookings.accountCredits(c.get("session").user.id),
            200,
          );
        },
      )
      // --- A booking by its link --------------------------------------
      .openapi(
        createRoute({
          method: "get",
          path: "/bookings/{token}",
          tags,
          request: { params: tokenParams },
          responses: {
            200: {
              description:
                "A booking by its signed link: when it is, its status, the meeting link and calendar file once it's confirmed, and until when it can be moved or cancelled here.",
              content: json(publicBookingSchema),
            },
            404: notFound,
          },
        }),
        async (c) => {
          c.header("Cache-Control", noStore);
          c.header("Referrer-Policy", "no-referrer");
          c.header("X-Robots-Tag", "noindex");
          return c.json(await bookings.view(c.req.valid("param").token), 200);
        },
      )
      .openapi(
        createRoute({
          method: "get",
          path: "/bookings/{token}/slots",
          tags,
          request: { params: tokenParams },
          responses: {
            200: {
              description:
                "The times a booking can move to: its type's open slots, less its own. None once it's past its cut-off.",
              content: json(bookingMoveSlotsSchema),
            },
            404: notFound,
          },
        }),
        async (c) => {
          c.header("Cache-Control", noStore);
          return c.json(
            await bookings.moveSlots(c.req.valid("param").token),
            200,
          );
        },
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/bookings/{token}/move",
          tags,
          request: {
            params: tokenParams,
            body: { required: true, content: json(bookingMoveInputSchema) },
          },
          responses: {
            200: {
              description:
                "The booking moved to another open slot, by the same rules as booking one; the booker (and the host) are emailed the new time and a calendar file that replaces the old.",
              content: json(publicBookingSchema),
            },
            404: notFound,
            409: errorResponse(
              "That time has gone, or it's past the booking's cut-off",
            ),
          },
        }),
        async (c) => {
          const { token } = c.req.valid("param");
          c.header("Cache-Control", noStore);
          return c.json(await bookings.move(token, c.req.valid("json")), 200);
        },
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/bookings/{token}/cancel",
          tags,
          request: {
            params: tokenParams,
            body: { required: true, content: json(bookingCancelInputSchema) },
          },
          responses: {
            200: {
              description:
                "The booking cancelled before its cut-off. A paid one is refunded in full through Stripe; one booked from a package gives its session back.",
              content: json(publicBookingSchema),
            },
            404: notFound,
            409: errorResponse("It's past the cut-off, or isn't confirmed"),
          },
        }),
        async (c) => {
          const { token } = c.req.valid("param");
          c.header("Cache-Control", noStore);
          return c.json(await bookings.cancel(token, c.req.valid("json")), 200);
        },
      )
      .openapi(
        createRoute({
          method: "get",
          path: "/bookings/{token}/ics",
          tags,
          request: { params: tokenParams },
          responses: {
            200: {
              description:
                "The booking as a calendar file, with its meeting link. A moved booking's replaces the old one; a cancelled one's says so.",
              content: {
                "text/calendar": { schema: { type: "string" as const } },
              },
            },
            404: notFound,
          },
        }),
        async (c) => {
          const { file } = await bookings.ics(c.req.valid("param").token);
          return c.body(file, 200, {
            "Content-Type": "text/calendar; charset=utf-8",
            "Content-Disposition": 'attachment; filename="booking.ics"',
            "Cache-Control": noStore,
            "X-Robots-Tag": "noindex",
          });
        },
      )
      // --- Admin → Bookings -------------------------------------------
      .openapi(
        createRoute({
          method: "get",
          path: "/admin/bookings",
          tags,
          security: signedIn,
          request: { query: adminBookingListQuerySchema },
          responses: {
            200: {
              description:
                "Bookings still to come (live ones, soonest first) or past and cancelled ones (latest first), 200 at most. A read-only account sees bookers' names as initials and their emails masked.",
              content: json(adminBookingListSchema),
            },
            ...adminErrors,
          },
        }),
        async (c) => {
          const privacy = privacyOf(c);
          const list = await bookings.admin.list(c.req.valid("query").when);
          c.header("Cache-Control", noStore);
          return c.json(
            {
              ...list,
              bookings: list.bookings.map((row) => bookingShown(row, privacy)),
            },
            200,
          );
        },
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/admin/bookings/{bookingId}/cancel",
          tags,
          security: signedIn,
          request: { params: bookingParams },
          responses: {
            200: {
              description:
                "The host cancels a confirmed booking, whenever it is. A paid one is refunded in full through Stripe; one booked from a package gives its session back, unless the package's order was refunded; the booker is emailed.",
              content: json(okSchema),
            },
            ...adminErrors,
            409: errorResponse("It isn't confirmed"),
          },
        }),
        async (c) =>
          c.json(
            await bookings.admin.cancel(
              c.req.valid("param").bookingId,
              c.get("session").user.id,
            ),
            200,
          ),
      )
      .openapi(
        createRoute({
          method: "get",
          path: "/admin/bookings/types",
          tags,
          security: signedIn,
          responses: {
            200: {
              description:
                "Every booking type, with its live bookings still to come, the store's currency, and whether paid types can be booked (Stripe is set up)",
              content: json(adminBookingTypeListSchema),
            },
            ...adminErrors,
          },
        }),
        async (c) => c.json(await bookings.admin.types(), 200),
      )
      .openapi(
        createRoute({
          method: "get",
          path: "/admin/bookings/page-preview",
          tags,
          security: signedIn,
          request: {
            query: z.object({
              type: z.string().max(100).optional().openapi({
                description:
                  "The type's address (its slug); left out, the first open type.",
              }),
            }),
          },
          responses: {
            200: {
              description:
                "What the page editor previews the Booking type page with (PRD 156, part D): the open types (hidden ones too for an admin), and the one shown as its page shows it (null: none, so the sample). Read-only.",
              content: json(bookingPagePreviewSchema),
            },
            ...adminErrors,
          },
        }),
        async (c) => {
          // Hidden types only for an admin: a content editor designs with
          // the open ones, as visitors can book them.
          const preview = await bookings.pagePreview(
            c.req.valid("query").type,
            {
              hidden: c.get("session").user.role === "admin",
            },
          );
          const privacy = privacyOf(c);
          if (!privacy.masks) return c.json(preview, 200);
          // A read-only account designs with the sample: a real type's
          // words and address stay hidden, as A1's products do. Its picks
          // go by id, which finds nothing to show.
          const shownId = preview.items.find(
            (item) => item.slug === preview.shown?.type.slug,
          )?.id;
          return c.json(
            {
              items: preview.items.map((item) =>
                privacy.shows(item.id)
                  ? item
                  : {
                      ...item,
                      slug: item.id,
                      title: privacy.text(item.title, item.id),
                    },
              ),
              shown: shownId && privacy.shows(shownId) ? preview.shown : null,
            },
            200,
          );
        },
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/admin/bookings/types",
          tags,
          security: signedIn,
          request: {
            body: { required: true, content: json(bookingTypeInputSchema) },
          },
          responses: {
            200: {
              description:
                "A booking type added. A paid one gets its own unlisted store product (kind `booking`), sold from its booking page alone.",
              content: json(adminBookingTypeSchema),
            },
            ...adminErrors,
            409: errorResponse("The address is taken, or there are 30 types"),
          },
        }),
        async (c) =>
          c.json(
            await bookings.admin.createType(
              c.req.valid("json"),
              c.get("session").user.id,
            ),
            200,
          ),
      )
      .openapi(
        createRoute({
          method: "patch",
          path: "/admin/bookings/types/{typeId}",
          tags,
          security: signedIn,
          request: {
            params: typeParams,
            body: { required: true, content: json(bookingTypeInputSchema) },
          },
          responses: {
            200: {
              description:
                "A booking type saved. Bookings already made keep the title, length and meeting link they were booked with.",
              content: json(adminBookingTypeSchema),
            },
            ...adminErrors,
            409: errorResponse("The address is taken"),
          },
        }),
        async (c) =>
          c.json(
            await bookings.admin.saveType(
              c.req.valid("param").typeId,
              c.req.valid("json"),
              c.get("session").user.id,
            ),
            200,
          ),
      )
      .openapi(
        createRoute({
          method: "delete",
          path: "/admin/bookings/types/{typeId}",
          tags,
          security: signedIn,
          request: { params: typeParams },
          responses: {
            200: {
              description: "A booking type removed",
              content: json(okSchema),
            },
            ...adminErrors,
            409: errorResponse(
              "It has bookings still to come, or a package is of it: hide it instead",
            ),
          },
        }),
        async (c) =>
          c.json(
            await bookings.admin.deleteType(
              c.req.valid("param").typeId,
              c.get("session").user.id,
            ),
            200,
          ),
      )
      .openapi(
        createRoute({
          method: "get",
          path: "/admin/bookings/availability",
          tags,
          security: signedIn,
          responses: {
            200: {
              description:
                "The host's time zone, weekly hours (ISO weekdays, Monday `1`), who hears of each booking, and time off",
              content: json(bookingAvailabilitySchema),
            },
            ...adminErrors,
          },
        }),
        async (c) => {
          const saved = await bookings.admin.availability();
          const privacy = privacyOf(c);
          return c.json(
            { ...saved, notifyEmail: privacy.email(saved.notifyEmail) },
            200,
          );
        },
      )
      .openapi(
        createRoute({
          method: "put",
          path: "/admin/bookings/availability",
          tags,
          security: signedIn,
          request: {
            body: {
              required: true,
              content: json(bookingAvailabilityInputSchema),
            },
          },
          responses: {
            200: {
              description:
                "The hours saved. They change the slots offered from now on; bookings already made stay.",
              content: json(bookingAvailabilitySchema),
            },
            ...adminErrors,
          },
        }),
        async (c) =>
          c.json(
            await bookings.admin.saveAvailability(
              c.req.valid("json"),
              c.get("session").user.id,
            ),
            200,
          ),
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/admin/bookings/time-off",
          tags,
          security: signedIn,
          request: {
            body: { required: true, content: json(bookingTimeOffInputSchema) },
          },
          responses: {
            200: {
              description:
                "Whole days off added, in the host's time zone, both ends included. Bookings already made on them stay.",
              content: json(bookingAvailabilitySchema),
            },
            ...adminErrors,
          },
        }),
        async (c) =>
          c.json(await bookings.admin.addTimeOff(c.req.valid("json")), 200),
      )
      .openapi(
        createRoute({
          method: "delete",
          path: "/admin/bookings/time-off/{timeOffId}",
          tags,
          security: signedIn,
          request: { params: timeOffParams },
          responses: {
            200: {
              description: "Time off removed",
              content: json(bookingAvailabilitySchema),
            },
            ...adminErrors,
          },
        }),
        async (c) =>
          c.json(
            await bookings.admin.removeTimeOff(c.req.valid("param").timeOffId),
            200,
          ),
      )
      // --- Packages of sessions (part B2) -------------------------------
      .openapi(
        createRoute({
          method: "get",
          path: "/admin/bookings/packages",
          tags,
          security: signedIn,
          responses: {
            200: {
              description:
                "Every package of sessions, with its booking type, how many bought it and the sessions they've left, the store's currency, and whether packages can be bought (Stripe is set up)",
              content: json(adminBookingPackageListSchema),
            },
            ...adminErrors,
          },
        }),
        async (c) => {
          c.header("Cache-Control", noStore);
          return c.json(await bookings.admin.packages(), 200);
        },
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/admin/bookings/packages",
          tags,
          security: signedIn,
          request: {
            body: { required: true, content: json(bookingPackageInputSchema) },
          },
          responses: {
            200: {
              description:
                "A package added: N sessions of one booking type at one price, its sessions lasting a number of days from the purchase or for good. It gets its own unlisted store product (kind `booking`), sold from /book alone.",
              content: json(adminBookingPackageSchema),
            },
            ...adminErrors,
            400: errorResponse("A field is missing, or the type isn't yours"),
            409: errorResponse("There are 30 packages"),
          },
        }),
        async (c) =>
          c.json(
            await bookings.admin.createPackage(
              c.req.valid("json"),
              c.get("session").user.id,
            ),
            200,
          ),
      )
      .openapi(
        createRoute({
          method: "get",
          path: "/admin/bookings/packages/{packageId}",
          tags,
          security: signedIn,
          request: { params: packageParams },
          responses: {
            200: {
              description:
                "A package and who bought it, newest first (500 at most): sessions used, added, cancelled by a refund and left, and until when. A read-only account sees buyers' names as initials and their emails masked.",
              content: json(adminBookingPackageBuyersSchema),
            },
            ...adminErrors,
          },
        }),
        async (c) => {
          const privacy = privacyOf(c);
          const found = await bookings.admin.packageBuyers(
            c.req.valid("param").packageId,
          );
          c.header("Cache-Control", noStore);
          return c.json(
            {
              ...found,
              buyers: found.buyers.map((row) => creditShown(row, privacy)),
            },
            200,
          );
        },
      )
      .openapi(
        createRoute({
          method: "patch",
          path: "/admin/bookings/packages/{packageId}",
          tags,
          security: signedIn,
          request: {
            params: packageParams,
            body: { required: true, content: json(bookingPackageInputSchema) },
          },
          responses: {
            200: {
              description:
                "A package saved. It changes what's sold from now on: buyers keep the sessions, and the time to use them, they bought. Once bought, its booking type stays.",
              content: json(adminBookingPackageSchema),
            },
            ...adminErrors,
            409: errorResponse("It's been bought, so its type stays"),
          },
        }),
        async (c) =>
          c.json(
            await bookings.admin.savePackage(
              c.req.valid("param").packageId,
              c.req.valid("json"),
              c.get("session").user.id,
            ),
            200,
          ),
      )
      .openapi(
        createRoute({
          method: "delete",
          path: "/admin/bookings/packages/{packageId}",
          tags,
          security: signedIn,
          request: { params: packageParams },
          responses: {
            200: {
              description:
                "A package nobody bought, or started to buy, removed (a checkout that closed unpaid counts: a late payment still turns it on)",
              content: json(okSchema),
            },
            ...adminErrors,
            409: errorResponse(
              "Someone has bought it, or started to: switch it off instead",
            ),
          },
        }),
        async (c) =>
          c.json(
            await bookings.admin.deletePackage(
              c.req.valid("param").packageId,
              c.get("session").user.id,
            ),
            200,
          ),
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/admin/bookings/credits/{creditId}/adjust",
          tags,
          security: signedIn,
          request: {
            params: creditParams,
            body: {
              required: true,
              content: json(bookingCreditAdjustInputSchema),
            },
          },
          responses: {
            200: {
              description:
                "A session added to one buyer's package (`change: 1`), or taken off (`-1`), and audited with what was left. Sessions already booked stay.",
              content: json(adminBookingPackageBuyersSchema),
            },
            ...adminErrors,
            409: errorResponse(
              "Its order was refunded, or it has no sessions left to take off",
            ),
          },
        }),
        async (c) => {
          const done = await bookings.admin.adjustCredit(
            c.req.valid("param").creditId,
            c.req.valid("json"),
          );
          c.set("auditDetails", {
            change: done.change,
            before: done.before,
            left: done.left,
          });
          const privacy = privacyOf(c);
          const found = await bookings.admin.packageBuyers(
            done.credit.packageId ?? "",
          );
          c.header("Cache-Control", noStore);
          return c.json(
            {
              ...found,
              buyers: found.buyers.map((row) => creditShown(row, privacy)),
            },
            200,
          );
        },
      )
      // --- The host's calendar (part B) ---------------------------------
      // Its address is a secret: no response carries it (only its host,
      // and not even that for a viewer), and its audit entries record
      // only what the route sets (`auditDetails`), never the body.
      .openapi(
        createRoute({
          method: "get",
          path: "/admin/bookings/calendar",
          tags,
          security: signedIn,
          responses: {
            200: {
              description:
                "The host's calendar: whether one is connected, its host (never its address), when it was last read and why it last failed, and its busy times still to come",
              content: json(bookingCalendarSchema),
            },
            ...adminErrors,
          },
        }),
        async (c) => {
          c.header("Cache-Control", noStore);
          return c.json(calendarShown(c, await bookings.admin.calendar()), 200);
        },
      )
      .openapi(
        createRoute({
          method: "put",
          path: "/admin/bookings/calendar",
          tags,
          security: signedIn,
          request: {
            body: { required: true, content: json(bookingCalendarInputSchema) },
          },
          responses: {
            200: {
              description:
                "The calendar's private address saved, once it was read: its busy times come off the open times, and it's read again every 15 minutes",
              content: json(bookingCalendarSchema),
            },
            ...adminErrors,
            400: errorResponse(
              "That address can't be read: not https, not public, not a calendar, or it didn't answer",
            ),
          },
        }),
        async (c) => {
          const saved = await bookings.admin.saveCalendar(
            c.req.valid("json"),
            c.get("session").user.id,
          );
          c.set("auditDetails", { host: saved.address, busy: saved.busy });
          return c.json(calendarShown(c, saved), 200);
        },
      )
      .openapi(
        createRoute({
          method: "post",
          path: "/admin/bookings/calendar/sync",
          tags,
          security: signedIn,
          responses: {
            200: {
              description:
                "The calendar read again now. A read that fails keeps the busy times it had, and says why in `error`.",
              content: json(bookingCalendarSchema),
            },
            ...adminErrors,
          },
        }),
        async (c) => {
          const state = await bookings.admin.syncCalendar();
          c.set("auditDetails", {
            busy: state.busy,
            failed: state.error !== null,
          });
          return c.json(calendarShown(c, state), 200);
        },
      )
      .openapi(
        createRoute({
          method: "delete",
          path: "/admin/bookings/calendar",
          tags,
          security: signedIn,
          responses: {
            200: {
              description:
                "The calendar removed: its address and busy times are deleted",
              content: json(bookingCalendarSchema),
            },
            ...adminErrors,
          },
        }),
        async (c) => {
          c.set("auditDetails", {});
          return c.json(
            calendarShown(c, await bookings.admin.removeCalendar()),
            200,
          );
        },
      )
  );
}

/** The calendar as this caller sees it: a viewer doesn't see even its host. */
function calendarShown(c: Context<AppEnv>, state: BookingCalendar) {
  return { ...state, address: privacyOf(c).text(state.address) };
}
