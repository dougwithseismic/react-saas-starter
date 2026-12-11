/**
 * Bookings service coordinator and public facade (PRD 153, parts A, B, B2;
 * PRD 156, part D).
 *
 * Composes the domain sub-modules (`shared`, `schedule`, `types`, `packages`,
 * `emails`, `reminders`, `orders`, `booking`, `admin`) and re-exports every
 * public type and factory so external callers depend only on
 * `modules/bookings/service.js`.
 */
import type { Database } from "@repo/db";
import { createBookingAdmin } from "./admin.js";
import { createBookingActions } from "./booking.js";
import { createBookingEmails } from "./emails.js";
import { createBookingOrders } from "./orders.js";
import { createBookingPackages } from "./packages.js";
import { createBookingReminders } from "./reminders.js";
import { createBookingSchedule } from "./schedule.js";
import {
  type BookingsDeps,
  createBookingsRuntime,
  readFailure,
} from "./shared.js";
import { createBookingTypes } from "./types.js";

export type {
  BookingOrders,
  BookingsDeps,
  BookingsLogger,
} from "./shared.js";

export function createBookings(db: Database, deps: BookingsDeps) {
  const runtime = createBookingsRuntime(db, deps);
  const schedule = createBookingSchedule(runtime);
  const bookingTypes = createBookingTypes(runtime);
  const packages = createBookingPackages(runtime);
  const emails = createBookingEmails(runtime);
  const reminders = createBookingReminders(runtime, emails);
  const orders = createBookingOrders(runtime, schedule, emails);
  const booking = createBookingActions(
    runtime,
    schedule,
    bookingTypes,
    packages,
    emails,
    orders,
  );
  const admin = createBookingAdmin(runtime, booking);

  /**
   * Every minute on the server: open checkouts past their 15 minutes are
   * ended at Stripe (the webhook closes their orders), held bookings
   * whose checkout lapsed or closed give their slots back (and packages
   * whose checkout closed unpaid lapse), refunds Stripe refused are asked
   * for again, and emails that failed are tried again.
   * Then the reminders that are due go, and the host's calendar is read
   * again once 15 minutes have passed since it last was.
   */
  async function tick() {
    await orders.expireCheckouts();
    const refunds = await orders.retryRefunds();
    const expired = await runtime.expireLapsed(db);
    await orders.lapseCredits();
    const bookingMail = await emails.mailDue();
    const creditMail = await emails.mailCredits();
    const mail = {
      sent: bookingMail.sent + creditMail.sent,
      failed: bookingMail.failed + creditMail.failed,
    };
    const reminded = await reminders.remindDue();
    const calendarRead = await schedule
      .syncCalendar({ due: true })
      .catch((error: unknown) => {
        runtime.logger?.warn(
          { reason: readFailure(error) },
          "Reading the booking calendar failed",
        );
        return false;
      });
    return {
      expired: expired.length,
      refunds,
      ...mail,
      reminded,
      calendarRead,
    };
  }

  return {
    list: booking.list,
    page: booking.page,
    siteType: bookingTypes.siteType,
    isOpen: bookingTypes.isOpen,
    pagePreview: bookingTypes.pagePreview,
    book: booking.book,
    view: booking.view,
    moveSlots: booking.moveSlots,
    move: booking.move,
    cancel: booking.cancel,
    ics: booking.ics,
    tick,
    mailDue: emails.mailDue,
    mailCredits: emails.mailCredits,
    orderSide: orders.orderSide,
    buyPackage: packages.buyPackage,
    accountCredits: packages.accountCredits,
    admin: {
      packages: packages.listPackages,
      onePackage: (id: string) => packages.onePackage(id),
      createPackage: packages.createPackage,
      savePackage: packages.savePackage,
      deletePackage: packages.deletePackage,
      packageBuyers: packages.packageBuyers,
      adjustCredit: packages.adjustCredit,
      types: bookingTypes.listTypes,
      createType: bookingTypes.createType,
      saveType: bookingTypes.saveType,
      deleteType: bookingTypes.deleteType,
      availability: schedule.availability,
      saveAvailability: schedule.saveAvailability,
      addTimeOff: schedule.addTimeOff,
      removeTimeOff: schedule.removeTimeOff,
      list: admin.adminList,
      get: admin.adminGet,
      cancel: admin.hostCancel,
      calendar: schedule.calendar,
      saveCalendar: schedule.saveCalendar,
      removeCalendar: schedule.removeCalendar,
      syncCalendar: schedule.syncCalendarNow,
    },
  };
}

export type Bookings = ReturnType<typeof createBookings>;
