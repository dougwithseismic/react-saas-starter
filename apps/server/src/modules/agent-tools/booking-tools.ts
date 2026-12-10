/*
 * Bookings for agents (PRD 153, part B): list and read bookings, list the
 * booking types, and read the host's availability (hours, time off, the
 * calendar's state and a type's open times), all as Admin → Bookings shows
 * them; and cancel a booking. Cancelling always waits for an admin's
 * approval and runs as that admin: the booker is emailed and a paid
 * booking is refunded in full through Stripe, as when the host cancels it
 * in the admin. Nothing here makes or moves a booking, or changes hours,
 * types or the calendar. A read-only account reads bookers masked (their
 * initials, email masked, note hidden), and never the calendar's address.
 *
 * Part B2: a booking says whether a package's session paid for it, and
 * list_booking_packages reads the packages and, for one, its buyers with
 * their sessions used and left (masked for a read-only account). Nothing
 * here sells a package or changes a buyer's sessions.
 */
import { bookingPackageStatuses, bookingTypeStatuses } from "@repo/contracts";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import { privacyFor } from "../../lib/demo-privacy.js";
import { bookingShown, creditShown } from "../bookings/privacy.js";
import type { Bookings } from "../bookings/service.js";
import {
  type AgentTool,
  AgentToolFailure,
  defineTool,
  noInput,
} from "./registry.js";

const readOnly = { readOnlyHint: true, destructiveHint: false } as const;
/** The most open times a read returns, soonest first. */
const slotsShown = 60;

const listInputSchema = z
  .object({
    when: z
      .enum(["upcoming", "past"])
      .default("upcoming")
      .describe(
        "upcoming: live bookings still to come, soonest first; past: ones that are over or cancelled, latest first",
      ),
  })
  .strict();

const bookingIdSchema = z
  .string()
  .min(1)
  .max(100)
  .describe("A booking's id, from list_bookings");

const getInputSchema = z.object({ bookingId: bookingIdSchema }).strict();

const availabilityInputSchema = z
  .object({
    type: z
      .string()
      .min(1)
      .max(100)
      .optional()
      .describe(
        "A booking type's id or address (its slug), from list_booking_types: its open times are included, as its booking page offers them",
      ),
  })
  .strict();

const cancelInputSchema = z.object({ bookingId: bookingIdSchema }).strict();

const packagesInputSchema = z
  .object({
    packageId: z
      .string()
      .min(1)
      .max(100)
      .optional()
      .describe(
        "A package's id, from this tool without one: its buyers are included, with their sessions used and left",
      ),
  })
  .strict();

/** Turns the service's refusals into the tool's. */
async function asTool<T>(run: () => Promise<T>) {
  try {
    return await run();
  } catch (error) {
    if (error instanceof HTTPException)
      throw new AgentToolFailure(
        error.status === 404 ? "NOT_FOUND" : "INVALID_INPUT",
        error.message,
        error.status === 404 ? 404 : 400,
      );
    throw error;
  }
}

export function bookingTools({
  bookings,
}: {
  bookings?: Bookings;
}): AgentTool[] {
  const service = () => {
    if (!bookings)
      throw new AgentToolFailure(
        "TOOL_ERROR",
        "Bookings aren't available here",
        503,
      );
    return bookings;
  };
  return [
    defineTool({
      name: "list_bookings",
      title: "List bookings",
      description:
        "Lists booked sessions as Admin → Bookings does: upcoming (confirmed, or held while being paid for) or past (over or cancelled), up to 200, with each booker's name, email, time zone and note, the price and its store order. One booked from a package of sessions has creditId and packageTitle set (its price is 0: the package paid), and creditBack says whether cancelling it gave the session back. Times are instants (ISO); hostTimeZone is the host's.",
      audience: "admin",
      input: listInputSchema,
      annotations: readOnly,
      async handler(input, { session }) {
        const privacy = privacyFor(session.user);
        const list = await service().admin.list(input.when);
        return {
          ...list,
          bookings: list.bookings.map((row) => bookingShown(row, privacy)),
          admin: "/admin/bookings",
        };
      },
    }),
    defineTool({
      name: "get_booking",
      title: "Read a booking",
      description:
        "Reads one booking by its id: its session, time, status (and why it was cancelled), the booker, their note, its price and store order, or the package of sessions that paid for it (creditId, packageTitle, and creditBack once cancelled).",
      audience: "admin",
      input: getInputSchema,
      annotations: readOnly,
      async handler(input, { session }) {
        const found = await asTool(() => service().admin.get(input.bookingId));
        return {
          ...found,
          booking: bookingShown(found.booking, privacyFor(session.user)),
        };
      },
    }),
    defineTool({
      name: "list_booking_types",
      title: "List booking types",
      description: `Lists the booking types (the sessions people book, in the order /book lists them): title, address (/book/<slug>), length, price in the smallest unit, buffer, notice, how far ahead it opens, the cut-off for changes, the reminders before each session (minutes before), its status (${bookingTypeStatuses.join(" or ")}) and its live bookings to come.`,
      audience: "admin",
      input: noInput,
      annotations: readOnly,
      async handler() {
        const list = await service().admin.types();
        return { ...list, admin: "/admin/bookings?tab=types" };
      },
    }),
    defineTool({
      name: "list_booking_packages",
      title: "List booking packages",
      description: `Lists the packages of sessions as Admin → Bookings → Packages does: name, booking type and length, sessions, price in the smallest unit, how many days its sessions last from the purchase (null: for good), its status (${bookingPackageStatuses.join(" or ")}), how many bought it and the sessions they've left. Give a package's id to also get its buyers, newest first: sessions bought, used, added by an admin, cancelled by a refund and left, until when, and the store order.`,
      audience: "admin",
      input: packagesInputSchema,
      annotations: readOnly,
      async handler(input, { session }) {
        const bookings = service();
        if (!input.packageId) {
          const list = await bookings.admin.packages();
          return { ...list, admin: "/admin/bookings?tab=packages" };
        }
        const privacy = privacyFor(session.user);
        const packageId = input.packageId;
        const found = await asTool(() =>
          bookings.admin.packageBuyers(packageId),
        );
        return {
          ...found,
          buyers: found.buyers.map((row) => creditShown(row, privacy)),
          admin: `/admin/bookings?tab=packages&package=${encodeURIComponent(packageId)}`,
        };
      },
    }),
    defineTool({
      name: "get_booking_availability",
      title: "Read booking availability",
      description:
        "Reads when sessions can be booked: the host's time zone and weekly hours (ISO weekdays, Monday 1, times in the host's zone), their days off, and their calendar (connected or not, when it was last read, why it last failed, and its busy times to come, which come off the open times). Give a type to also get its open times, as its booking page offers them.",
      audience: "admin",
      input: availabilityInputSchema,
      annotations: readOnly,
      async handler(input, { session }) {
        const privacy = privacyFor(session.user);
        const bookings = service();
        const [hours, calendar] = await Promise.all([
          bookings.admin.availability(),
          bookings.admin.calendar(),
        ]);
        let open: {
          type: string;
          slug: string;
          payable: boolean;
          slots: string[];
          more: number;
        } | null = null;
        if (input.type) {
          const { types } = await bookings.admin.types();
          const type = types.find(
            (each) => each.id === input.type || each.slug === input.type,
          );
          if (!type)
            throw new AgentToolFailure(
              "NOT_FOUND",
              "That booking type doesn't exist",
              404,
            );
          if (type.status !== "active")
            throw new AgentToolFailure(
              "INVALID_INPUT",
              "That booking type is hidden: it has no open times",
              400,
            );
          const page = await asTool(() => bookings.page(type.slug));
          open = {
            type: type.title,
            slug: type.slug,
            payable: page.payable,
            slots: page.slots.slice(0, slotsShown),
            more: Math.max(0, page.slots.length - slotsShown),
          };
        }
        return {
          timeZone: hours.timeZone,
          weekly: hours.weekly,
          timeOff: hours.timeOff.map((off) => ({
            ...off,
            note: privacy.text(off.note),
          })),
          calendar: { ...calendar, address: privacy.text(calendar.address) },
          open,
          admin: "/admin/bookings?tab=hours",
        };
      },
    }),
    defineTool({
      name: "cancel_booking",
      title: "Cancel a booking",
      description:
        "Cancels a confirmed booking as the host. Always waits for an admin's approval, and runs as that admin: the booker is emailed that the host cancelled it, and a paid booking is refunded in full through Stripe. Its slot opens again. Find the id with list_bookings.",
      audience: "admin",
      input: cancelInputSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: false,
      },
      needsApproval: true,
      async handler(input, { session, auditAlso }) {
        const bookings = service();
        const { booking } = await asTool(() =>
          bookings.admin.get(input.bookingId),
        );
        await asTool(() =>
          bookings.admin.cancel(input.bookingId, session.user.id),
        );
        auditAlso({
          action: "booking.cancelled",
          targetType: "booking",
          targetId: booking.id,
          targetLabel: booking.title,
          details: { startsAt: booking.startsAt, paid: booking.price > 0 },
        });
        return {
          ok: true,
          bookingId: booking.id,
          title: booking.title,
          startsAt: booking.startsAt,
          // Paid: its refund is asked of Stripe, as in the admin.
          paid: booking.orderId !== null,
          admin: "/admin/bookings",
        };
      },
    }),
  ];
}
