/*
 * Host schedule: weekly hours, time off, slot calculation, and the host's
 * external calendar state & reads (PRD 153, parts A and B).
 */
import {
  type BookingAvailability,
  type BookingBusy,
  type BookingCalendar,
  bookingAvailabilityInputSchema,
  bookingCalendarAddress,
  bookingCalendarInputSchema,
  bookingLimits,
  bookingSlots,
  bookingTimeOffInputSchema,
} from "@repo/contracts";
import { and, asc, count, eq, gt, isNull, lte, ne, or } from "@repo/db";
import { CalendarError, calendarLimits, parseInWorker } from "./calendar.js";
import {
  type BookingSettingsValue,
  type BookingsRuntime,
  bookings,
  calendarTable,
  fail,
  hour,
  live,
  type Runner,
  readFailure,
  settingsId,
  settingsTable,
  timeOff,
} from "./shared.js";

export function createBookingSchedule(runtime: BookingsRuntime) {
  const { db, deps, now, logger, readSettings, lockSettings } = runtime;

  async function timeOffRows(runner: Runner = db) {
    return runner
      .select()
      .from(timeOff)
      .orderBy(asc(timeOff.startsOn), asc(timeOff.createdAt));
  }

  /** Live bookings still to come (less one being moved or paid). */
  async function busyOf(runner: Runner, except?: string) {
    const rows = await runner
      .select({
        startsAt: bookings.startsAt,
        endsAt: bookings.endsAt,
        bufferMinutes: bookings.bufferMinutes,
      })
      .from(bookings)
      .where(
        and(
          live,
          gt(bookings.endsAt, new Date(now().getTime() - 24 * hour)),
          except ? ne(bookings.id, except) : undefined,
        ),
      );
    return rows satisfies BookingBusy[];
  }

  async function slotsFor(
    runner: Runner,
    session: {
      minutes: number;
      bufferMinutes: number;
      noticeMinutes: number;
      horizonDays: number;
    },
    settings: BookingSettingsValue,
    except?: string,
  ) {
    const [off, busy, calendar] = await Promise.all([
      timeOffRows(runner),
      busyOf(runner, except),
      calendarBusy(
        runner,
        now().getTime() + (session.horizonDays + 1) * 24 * hour,
      ),
    ]);
    return bookingSlots({
      type: session,
      timeZone: settings.timeZone,
      weekly: settings.weekly,
      timeOff: off,
      busy: [...busy, ...calendar],
      now: now(),
    });
  }

  /* The host's calendar (part B) -------------------------------------------- */

  async function calendarRow(runner: Runner = db) {
    const [row] = await runner
      .select()
      .from(calendarTable)
      .where(eq(calendarTable.id, settingsId));
    return row ?? null;
  }

  /**
   * The busy times kept from the host's calendar, still to come and
   * starting before `until` (ms): a type's horizon. Each keeps a session's
   * own buffer clear of it, as a booking does. Only booking and moving
   * check them: a slot held while it's paid for isn't taken back because
   * the calendar filled it meanwhile.
   */
  async function calendarBusy(
    runner: Runner,
    until: number,
  ): Promise<BookingBusy[]> {
    const row = await calendarRow(runner);
    if (!row) return [];
    const after = now().getTime() - 24 * hour;
    const kept: BookingBusy[] = [];
    for (const block of row.busy) {
      const startsAt = Date.parse(block.startsAt);
      const endsAt = Date.parse(block.endsAt);
      if (endsAt > after && startsAt < until)
        kept.push({
          startsAt: new Date(startsAt),
          endsAt: new Date(endsAt),
          bufferMinutes: 0,
        });
    }
    return kept;
  }

  /** The calendar as the host sees it: never its address, only its host. */
  function calendarState(
    row: Awaited<ReturnType<typeof calendarRow>>,
  ): BookingCalendar {
    const at = now().getTime();
    const ahead = (row?.busy ?? []).filter(
      (block) => Date.parse(block.endsAt) > at,
    );
    return {
      connected: !!row,
      address: row ? bookingCalendarAddress(row.url) : null,
      syncedAt: row?.syncedAt?.toISOString() ?? null,
      triedAt: row?.triedAt?.toISOString() ?? null,
      error: row?.error ?? null,
      busy: ahead.length,
      skipped: row?.skipped ?? 0,
      next: ahead.slice(0, 5),
      everyMinutes: calendarLimits.everyMinutes,
    };
  }

  const parseCalendar = deps.parseCalendar ?? parseInWorker();

  /**
   * Reads a calendar's busy times in the host's zone, and how many of its
   * events couldn't be read; CalendarError if it can't be read at all.
   */
  async function readBusy(url: string) {
    if (!deps.readCalendar)
      throw new CalendarError("Calendars can't be read on this server.");
    const text = await deps.readCalendar(url);
    const settings = await readSettings();
    const at = now().getTime();
    return parseCalendar(text, {
      zone: settings.timeZone,
      from: at - 24 * hour,
      to: at + calendarLimits.aheadDays * 24 * hour,
    });
  }

  async function calendar() {
    return calendarState(await calendarRow());
  }

  /**
   * Saves the host's calendar address once it reads: an address that
   * can't be read is refused with why, and what was saved before stays.
   */
  async function saveCalendar(raw: unknown, actorId: string) {
    const parsed = bookingCalendarInputSchema.safeParse(raw);
    if (!parsed.success)
      throw fail(400, parsed.error.issues[0]?.message ?? "Check the address");
    const url = parsed.data.url;
    let read: Awaited<ReturnType<typeof readBusy>>;
    try {
      read = await readBusy(url);
    } catch (error) {
      logger?.warn(
        { reason: readFailure(error) },
        "A booking calendar's address wasn't saved: it didn't read",
      );
      if (error instanceof CalendarError) throw fail(400, error.message);
      throw fail(400, "We couldn't read that calendar. Check the address.");
    }
    const at = now();
    const values = {
      url,
      busy: read.busy,
      skipped: read.skipped,
      syncedAt: at,
      triedAt: at,
      error: null,
      updatedBy: actorId,
      updatedAt: at,
    };
    await db
      .insert(calendarTable)
      .values({ id: settingsId, ...values, createdAt: at })
      .onConflictDoUpdate({ target: calendarTable.id, set: values });
    return calendar();
  }

  async function removeCalendar() {
    await db.delete(calendarTable).where(eq(calendarTable.id, settingsId));
    return calendar();
  }

  /**
   * Reads the calendar again: when `due` (the ticker), only once it was
   * last tried 15 minutes ago, claimed so two servers don't both read it.
   * A read that fails keeps the busy times it had, and says why.
   */
  async function syncCalendar({ due }: { due: boolean }) {
    const at = now();
    const [row] = await db
      .update(calendarTable)
      .set({ triedAt: at })
      .where(
        and(
          eq(calendarTable.id, settingsId),
          due
            ? or(
                isNull(calendarTable.triedAt),
                lte(
                  calendarTable.triedAt,
                  new Date(
                    at.getTime() -
                      calendarLimits.everyMinutes * 60_000 +
                      30_000,
                  ),
                ),
              )
            : undefined,
        ),
      )
      .returning();
    if (!row) return false;
    // Saved only if the address wasn't replaced or removed meanwhile.
    const same = and(
      eq(calendarTable.id, settingsId),
      eq(calendarTable.url, row.url),
    );
    try {
      const read = await readBusy(row.url);
      await db
        .update(calendarTable)
        .set({
          busy: read.busy,
          skipped: read.skipped,
          syncedAt: now(),
          error: null,
        })
        .where(same);
    } catch (error) {
      logger?.warn(
        { reason: readFailure(error) },
        "The booking calendar didn't read; its last busy times stay",
      );
      await db
        .update(calendarTable)
        .set({
          error:
            error instanceof CalendarError
              ? error.message
              : "We couldn't read your calendar. We'll try again.",
        })
        .where(same);
    }
    return true;
  }

  async function syncCalendarNow() {
    if (!(await syncCalendar({ due: false })))
      throw fail(404, "No calendar is connected");
    return calendar();
  }

  /* Availability ------------------------------------------------------------ */

  async function availability(): Promise<BookingAvailability> {
    const [settings, off] = await Promise.all([readSettings(), timeOffRows()]);
    return {
      ...settings,
      timeOff: off.map((row) => ({
        id: row.id,
        startsOn: row.startsOn,
        endsOn: row.endsOn,
        note: row.note,
      })),
    };
  }

  async function saveAvailability(raw: unknown, actorId: string) {
    const input = bookingAvailabilityInputSchema.parse(raw);
    await db.transaction(async (tx) => {
      const before = await lockSettings(tx);
      // A new time zone moves all-day and zoneless calendar events: read
      // the calendar again on the next tick.
      if (before.timeZone !== input.timeZone)
        await tx
          .update(calendarTable)
          .set({ triedAt: null })
          .where(eq(calendarTable.id, settingsId));
      await tx
        .update(settingsTable)
        .set({
          timeZone: input.timeZone,
          weekly: input.weekly,
          notifyEmail: input.notifyEmail || null,
          updatedBy: actorId,
          updatedAt: now(),
        })
        .where(eq(settingsTable.id, settingsId));
    });
    return availability();
  }

  async function addTimeOff(raw: unknown) {
    const input = bookingTimeOffInputSchema.parse(raw);
    const [{ total } = { total: 0 }] = await db
      .select({ total: count() })
      .from(timeOff);
    if (Number(total) >= bookingLimits.timeOff)
      throw fail(409, "Remove some past time off first");
    await db.insert(timeOff).values({
      id: crypto.randomUUID(),
      startsOn: input.startsOn,
      endsOn: input.endsOn,
      note: input.note,
    });
    return availability();
  }

  async function removeTimeOff(id: string) {
    const gone = await db
      .delete(timeOff)
      .where(eq(timeOff.id, id))
      .returning({ id: timeOff.id });
    if (!gone.length) throw fail(404, "That time off doesn't exist");
    return availability();
  }

  return {
    busyOf,
    slotsFor,
    calendar,
    saveCalendar,
    removeCalendar,
    syncCalendar,
    syncCalendarNow,
    availability,
    saveAvailability,
    addTimeOff,
    removeTimeOff,
  };
}

export type BookingSchedule = ReturnType<typeof createBookingSchedule>;
