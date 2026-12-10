/*
 * Admin → Bookings → Hours → Your calendar (PRD 153, part B): the host's
 * private calendar address (an iCal feed), whose busy times come off the
 * open times. The server reads it every 15 minutes; a read that fails
 * keeps the busy times it had and says why here, and events it couldn't
 * read (left out, the rest kept) are counted here. The address is a secret:
 * once saved it's never sent back, only its host, so replacing it means
 * pasting it again.
 */
import {
  type BookingCalendar,
  bookingCalendarInputSchema,
  bookingLimits,
  bookingWhenWords,
} from "@repo/contracts";
import {
  Button,
  ConfirmAction,
  Field,
  Input,
  SettingsCard,
  toast,
} from "@repo/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarCheck, CalendarX, RefreshCw } from "lucide-react";
import { type FormEvent, useId, useState } from "react";
import { Loading, QueryError } from "../../../components/query-state";
import { relativeTime } from "../../account/shared";
import {
  adminCalendarKey,
  adminCalendarOptions,
  removeCalendar,
  saveCalendar,
  syncCalendar,
} from "../queries";

function AddressForm({
  replacing,
  onDone,
}: {
  replacing: boolean;
  onDone: () => void;
}) {
  const client = useQueryClient();
  const id = useId();
  const [url, setUrl] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: () => saveCalendar({ url: url.trim() }),
    onSuccess: (next) => {
      client.setQueryData(adminCalendarKey, next);
      setUrl("");
      toast.success(
        next.busy === 1
          ? "Connected. 1 busy time comes off your open times."
          : `Connected. ${next.busy} busy times come off your open times.`,
      );
      onDone();
    },
    onError: (failure) => setProblem(failure.message),
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const checked = bookingCalendarInputSchema.safeParse({ url });
    if (!checked.success)
      return setProblem(
        checked.error.issues[0]?.message ?? "Check the address",
      );
    setProblem(null);
    save.mutate();
  };
  return (
    <form
      onSubmit={submit}
      noValidate
      className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-2.5 max-sm:grid-cols-1"
    >
      <Field
        label="Private address"
        htmlFor={id}
        hint="Google Calendar: Settings, your calendar, Secret address in iCal format. Outlook: Settings, Calendar, Shared calendars, Publish a calendar, the ICS link. It's read once now to check it."
        error={problem}
      >
        <Input
          id={id}
          type="url"
          inputMode="url"
          autoComplete="off"
          spellCheck={false}
          value={url}
          maxLength={bookingLimits.calendarUrl}
          disabled={save.isPending}
          placeholder="https://calendar.google.com/calendar/ical/…/basic.ics"
          onChange={(event) => setUrl(event.target.value)}
        />
      </Field>
      <span className="flex gap-2">
        {replacing && (
          <Button type="button" variant="ghost" onClick={onDone}>
            Keep the old one
          </Button>
        )}
        <Button type="submit" loading={save.isPending}>
          {replacing ? "Replace" : "Connect"}
        </Button>
      </span>
    </form>
  );
}

function Connected({
  calendar,
  timeZone,
  readOnly,
}: {
  calendar: BookingCalendar;
  timeZone: string;
  readOnly: boolean;
}) {
  const client = useQueryClient();
  const [replacing, setReplacing] = useState(false);
  const settle = (next: BookingCalendar) =>
    client.setQueryData(adminCalendarKey, next);
  const sync = useMutation({
    mutationFn: syncCalendar,
    onSuccess: (next) => {
      settle(next);
      if (next.error) toast.error(`Not read: ${next.error}`);
      else toast.success("Read just now.");
    },
    onError: (failure) => toast.error(`Not read: ${failure.message}`),
  });
  const remove = useMutation({
    mutationFn: removeCalendar,
    onSuccess: (next) => {
      settle(next);
      toast.success("Removed. Its busy times no longer count.");
    },
    onError: (failure) => toast.error(`Not removed: ${failure.message}`),
  });
  const busy =
    calendar.busy === 1
      ? "1 busy time to come"
      : `${calendar.busy} busy times to come`;
  return (
    <div className="grid gap-3">
      <div className="grid gap-2 rounded-lg border border-(--fr-card-border) px-3 py-2.5">
        <div className="flex items-center gap-2.5">
          {calendar.error ? (
            <CalendarX
              aria-hidden
              className="size-4 shrink-0 text-destructive"
            />
          ) : (
            <CalendarCheck
              aria-hidden
              className="size-4 shrink-0 text-(--fr-text-muted)"
            />
          )}
          <span className="min-w-0 flex-1 truncate text-foreground">
            {calendar.address}
          </span>
          {!readOnly && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              loading={sync.isPending}
              onClick={() => sync.mutate()}
            >
              <RefreshCw aria-hidden />
              Read now
            </Button>
          )}
        </div>
        <p className="text-(--fr-text-muted) text-[12px]" aria-live="polite">
          {calendar.syncedAt
            ? `Read ${relativeTime(calendar.syncedAt)}: ${busy}. Read again every ${calendar.everyMinutes} minutes.`
            : "Not read yet."}
        </p>
        {calendar.skipped > 0 && (
          <p className="text-[12px] text-foreground">
            {calendar.skipped === 1
              ? "1 event in your calendar couldn't be read, so its times are still open to book."
              : `${calendar.skipped} events in your calendar couldn't be read, so their times are still open to book.`}{" "}
            A repeating event with an unusual rule can do this.
          </p>
        )}
        {calendar.error && (
          <p role="alert" className="text-[12px] text-destructive">
            {calendar.triedAt
              ? `The last read, ${relativeTime(calendar.triedAt)}, failed: `
              : "The last read failed: "}
            {calendar.error}
            {calendar.syncedAt
              ? " The busy times from the last good read still count."
              : ""}
          </p>
        )}
        {calendar.next.length > 0 && (
          <ul className="grid gap-0.5 text-[12px] text-(--fr-text-muted)">
            {calendar.next.slice(0, 3).map((block) => (
              <li key={block.startsAt}>
                Busy {bookingWhenWords(block, timeZone)}
              </li>
            ))}
          </ul>
        )}
      </div>
      {!readOnly &&
        (replacing ? (
          <AddressForm replacing onDone={() => setReplacing(false)} />
        ) : (
          <span className="flex gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setReplacing(true)}
            >
              Replace the address
            </Button>
            <ConfirmAction
              title="Remove your calendar?"
              description="Its busy times stop counting, so those times open for booking again. The address is deleted here; your calendar isn't touched."
              confirmLabel="Remove"
              size="sm"
              disabled={remove.isPending}
              onConfirm={() => remove.mutate()}
            >
              Remove
            </ConfirmAction>
          </span>
        ))}
    </div>
  );
}

export function BookingCalendarCard({
  timeZone,
  readOnly,
}: {
  /** The host's time zone, for the busy times shown. */
  timeZone: string;
  readOnly: boolean;
}) {
  const query = useQuery(adminCalendarOptions);
  return (
    <SettingsCard
      title="Your calendar"
      description="Your calendar's busy times come off your open times, so no one books you when you're already busy. Only times are read, never what the events say. The address stays secret on the server: once saved, only its site shows here."
      find="booking.calendar"
    >
      {query.data ? (
        query.data.connected ? (
          <Connected
            calendar={query.data}
            timeZone={timeZone}
            readOnly={readOnly}
          />
        ) : readOnly ? (
          <p className="text-(--fr-text-muted) text-[12px]">
            No calendar is connected.
          </p>
        ) : (
          <AddressForm replacing={false} onDone={() => undefined} />
        )
      ) : query.isError ? (
        <QueryError error={query.error} retry={() => query.refetch()} />
      ) : (
        <Loading />
      )}
    </SettingsCard>
  );
}
