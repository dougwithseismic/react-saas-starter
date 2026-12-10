/*
 * Admin → Bookings → Hours (PRD 153, part A): the weekly hours every
 * booking type's times come from, on the clocks of the host's time zone
 * (bookers see them in their own), who hears of each booking, and days
 * off. The hours save together; a day off is added or removed on its own.
 * Part B: the host's calendar, whose busy times come off the open times.
 */
import {
  type BookingAvailability,
  type BookingAvailabilityInput,
  type BookingRange,
  type BookingWeekday,
  type BookingWeekly,
  bookingAvailabilityInputSchema,
  bookingDayWords,
  bookingLimits,
  bookingTimeOffInputSchema,
  bookingWeekdayNames,
  bookingWeekdays,
  clockMinutes,
} from "@repo/contracts";
import { Button, Checkbox, Field, Input, SettingsCard, toast } from "@repo/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Trash2, X } from "lucide-react";
import { type FormEvent, useId, useState } from "react";
import { Loading, QueryError } from "../../../components/query-state";
import { TimeZonePicker } from "../../admin/time-zone-picker";
import {
  addTimeOff,
  adminAvailabilityKey,
  adminAvailabilityOptions,
  removeTimeOff,
  saveAvailability,
} from "../queries";
import { BookingCalendarCard } from "./calendar";

type Draft = {
  timeZone: string;
  weekly: BookingWeekly;
  notifyEmail: string;
};

const draftOf = (saved: BookingAvailability): Draft => ({
  timeZone: saved.timeZone,
  weekly: saved.weekly,
  notifyEmail: saved.notifyEmail,
});

const sorted = (ranges: readonly BookingRange[]) =>
  [...ranges].sort((a, b) => clockMinutes(a.start) - clockMinutes(b.start));
const valuesOf = (draft: Draft): BookingAvailabilityInput => ({
  timeZone: draft.timeZone,
  notifyEmail: draft.notifyEmail.trim(),
  weekly: Object.fromEntries(
    bookingWeekdays.map((day) => [day, sorted(draft.weekly[day])]),
  ) as BookingWeekly,
});
const same = (a: BookingAvailabilityInput, b: BookingAvailabilityInput) =>
  JSON.stringify(a) === JSON.stringify(b);

/** The next hours after a day's last range: an hour after it, for two. */
function laterRange(last: BookingRange | undefined): BookingRange | null {
  const from = last ? clockMinutes(last.end) + 60 : 9 * 60;
  const to = Math.min(from + 120, 24 * 60);
  if (to - from < 30) return null;
  const clock = (minutes: number) =>
    minutes === 24 * 60
      ? "24:00"
      : `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
  return { start: clock(from), end: clock(to) };
}

function DayHours({
  day,
  ranges,
  problem,
  disabled,
  onChange,
}: {
  day: BookingWeekday;
  ranges: readonly BookingRange[];
  problem: string | null;
  disabled: boolean;
  onChange: (ranges: BookingRange[]) => void;
}) {
  const id = useId();
  const name = bookingWeekdayNames[day];
  const open = ranges.length > 0;
  const set = (index: number, change: Partial<BookingRange>) =>
    onChange(
      ranges.map((range, at) =>
        at === index ? { ...range, ...change } : range,
      ),
    );
  const later = laterRange(ranges[ranges.length - 1]);
  return (
    <li className="grid grid-cols-[7.5rem_minmax(0,1fr)] items-start gap-x-3 gap-y-1 py-1.5 max-sm:grid-cols-1">
      <span className="flex h-7.5 items-center gap-2">
        <Checkbox
          id={id}
          checked={open}
          disabled={disabled}
          onCheckedChange={(on) =>
            onChange(on ? [{ start: "09:00", end: "17:00" }] : [])
          }
        />
        <label htmlFor={id} className="cursor-pointer text-foreground">
          {name}
        </label>
      </span>
      {open ? (
        <span className="grid gap-1.5">
          {ranges.map((range, index) => (
            <span
              // A day's ranges only grow or shrink at the end.
              // biome-ignore lint/suspicious/noArrayIndexKey: see above
              key={index}
              className="flex flex-wrap items-center gap-1.5"
            >
              <Input
                type="time"
                step={60}
                required
                aria-label={`${name}${index ? `, hours ${index + 1},` : ""} from`}
                aria-invalid={!!problem || undefined}
                value={range.start}
                disabled={disabled}
                className="w-[6.5rem] tabular-nums"
                onChange={(event) => set(index, { start: event.target.value })}
              />
              <span className="text-muted-foreground">to</span>
              <Input
                type="time"
                step={60}
                required
                aria-label={`${name}${index ? `, hours ${index + 1},` : ""} until`}
                aria-invalid={!!problem || undefined}
                value={range.end === "24:00" ? "23:59" : range.end}
                disabled={disabled}
                className="w-[6.5rem] tabular-nums"
                onChange={(event) => set(index, { end: event.target.value })}
              />
              {index === ranges.length - 1 &&
                ranges.length < bookingLimits.ranges && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    disabled={disabled || !later}
                    aria-label={`Add more hours on ${name}`}
                    title={
                      later
                        ? "Add more hours, after a break"
                        : "No time left in the day for more hours"
                    }
                    onClick={() => later && onChange([...ranges, later])}
                  >
                    <Plus />
                  </Button>
                )}
              {index > 0 && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  disabled={disabled}
                  aria-label={`Remove ${name}'s hours ${index + 1}`}
                  onClick={() =>
                    onChange(ranges.filter((_, at) => at !== index))
                  }
                >
                  <X />
                </Button>
              )}
            </span>
          ))}
          {problem && (
            <span role="alert" className="text-[11px] text-destructive">
              {problem}
            </span>
          )}
        </span>
      ) : (
        <span className="flex h-7.5 items-center text-muted-foreground max-sm:hidden">
          Not booking
        </span>
      )}
    </li>
  );
}

function HoursForm({
  saved,
  readOnly,
}: {
  saved: BookingAvailability;
  readOnly: boolean;
}) {
  const client = useQueryClient();
  const [draft, setDraft] = useState(() => draftOf(saved));
  const ids = { zone: useId(), notify: useId() };
  const values = valuesOf(draft);
  const parsed = bookingAvailabilityInputSchema.safeParse(values);
  const issue = (...path: (string | number)[]) =>
    parsed.success
      ? null
      : (parsed.error.issues.find((each) =>
          path.every((part, at) => each.path[at] === part),
        )?.message ?? null);
  const changed = !same(values, valuesOf(draftOf(saved)));
  const save = useMutation({
    mutationFn: (input: BookingAvailabilityInput) => saveAvailability(input),
    onSuccess: (next) => {
      client.setQueryData(adminAvailabilityKey, next);
      setDraft(draftOf(next));
      toast.success("Hours saved. The booking pages show them now.");
    },
    onError: (failure) => toast.error(`Not saved: ${failure.message}`),
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!changed || !parsed.success || readOnly) return;
    save.mutate(values);
  };
  const off = readOnly || save.isPending;
  const open = bookingWeekdays.filter((day) => draft.weekly[day].length > 0);
  return (
    <form onSubmit={submit} className="grid gap-5" noValidate>
      <SettingsCard
        title="Weekly hours"
        description="When sessions can be booked. Each type's times start inside these hours and end by their close."
      >
        <Field
          label="Time zone"
          htmlFor={ids.zone}
          hint="The hours below are on this zone's clocks; bookers see the times in their own."
          error={issue("timeZone")}
        >
          <TimeZonePicker
            id={ids.zone}
            value={draft.timeZone}
            disabled={off}
            invalid={!!issue("timeZone")}
            onChange={(timeZone) =>
              setDraft((current) => ({ ...current, timeZone }))
            }
          />
        </Field>
        <fieldset className="grid gap-1">
          <legend className="mb-1 text-foreground">Days</legend>
          <ul className="grid divide-y divide-border">
            {bookingWeekdays.map((day) => (
              <DayHours
                key={day}
                day={day}
                ranges={draft.weekly[day]}
                problem={issue("weekly", day)}
                disabled={off}
                onChange={(ranges) =>
                  setDraft((current) => ({
                    ...current,
                    weekly: { ...current.weekly, [day]: ranges },
                  }))
                }
              />
            ))}
          </ul>
          {open.length === 0 && (
            <p className="text-[11px] text-muted-foreground">
              With no days ticked, nothing can be booked.
            </p>
          )}
        </fieldset>
      </SettingsCard>
      <SettingsCard
        title="Tell me of bookings"
        description="An email to you for each new booking, a new time and a cancellation, with the booker's details."
      >
        <Field
          label="Email to"
          htmlFor={ids.notify}
          optional
          hint="Empty: no emails to you. Bookings still show here."
          error={issue("notifyEmail")}
        >
          <Input
            id={ids.notify}
            type="email"
            inputMode="email"
            value={draft.notifyEmail}
            disabled={off}
            placeholder="you@example.com"
            onChange={(event) =>
              setDraft((current) => ({
                ...current,
                notifyEmail: event.target.value,
              }))
            }
          />
        </Field>
      </SettingsCard>
      <div className="sticky bottom-4 z-10 flex items-center justify-between gap-3 rounded-xl border border-(--fr-card-border) bg-card px-3.25 py-2.5 shadow-card">
        <span className="min-w-0 text-muted-foreground">
          {changed ? "You have unsaved changes." : "All saved."}
        </span>
        <span className="flex shrink-0 gap-2">
          {changed && !readOnly && (
            <Button
              type="button"
              variant="ghost"
              disabled={save.isPending}
              onClick={() => setDraft(draftOf(saved))}
            >
              Discard
            </Button>
          )}
          <Button
            type="submit"
            loading={save.isPending}
            disabled={readOnly || !changed || !parsed.success}
          >
            Save
          </Button>
        </span>
      </div>
    </form>
  );
}

function TimeOff({
  saved,
  readOnly,
}: {
  saved: BookingAvailability;
  readOnly: boolean;
}) {
  const client = useQueryClient();
  const ids = { from: useId(), to: useId(), note: useId() };
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [note, setNote] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const settle = (next: BookingAvailability) =>
    client.setQueryData(adminAvailabilityKey, next);
  const add = useMutation({
    mutationFn: () => addTimeOff({ startsOn: from, endsOn: to || from, note }),
    onSuccess: (next) => {
      settle(next);
      setFrom("");
      setTo("");
      setNote("");
      toast.success("Time off added. Those days have no times now.");
    },
    onError: (failure) => toast.error(`Not added: ${failure.message}`),
  });
  const remove = useMutation({
    mutationFn: (id: string) => removeTimeOff(id),
    onSuccess: settle,
    onError: (failure) => toast.error(`Not removed: ${failure.message}`),
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const checked = bookingTimeOffInputSchema.safeParse({
      startsOn: from,
      endsOn: to || from,
      note,
    });
    if (!checked.success)
      return setProblem(checked.error.issues[0]?.message ?? "Check the dates");
    setProblem(null);
    add.mutate();
  };
  const day = (value: string) =>
    bookingDayWords(`${value}T12:00:00Z`, "UTC", true);
  const off = readOnly || add.isPending;
  return (
    <SettingsCard
      title="Time off"
      description="Whole days with no times, in your time zone: holidays, conferences, a day out. Bookings already made on them stay."
    >
      {saved.timeOff.length > 0 && (
        <ul className="grid divide-y divide-border rounded-lg border border-(--fr-card-border)">
          {saved.timeOff.map((row) => (
            <li key={row.id} className="flex items-center gap-3 px-3 py-2">
              <span className="grid min-w-0 flex-1 gap-0.5">
                <span className="truncate text-foreground">
                  {row.startsOn === row.endsOn
                    ? day(row.startsOn)
                    : `${day(row.startsOn)} to ${day(row.endsOn)}`}
                </span>
                {row.note && (
                  <span className="truncate text-(--fr-text-muted) text-[11px]">
                    {row.note}
                  </span>
                )}
              </span>
              {!readOnly && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  disabled={remove.isPending}
                  aria-label={`Remove the time off from ${row.startsOn}`}
                  onClick={() => remove.mutate(row.id)}
                >
                  <Trash2 />
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {!readOnly && (
        <form
          onSubmit={submit}
          noValidate
          className="grid grid-cols-[auto_auto_minmax(0,1fr)_auto] items-end gap-2.5 max-sm:grid-cols-2"
        >
          <Field label="From" htmlFor={ids.from}>
            <Input
              id={ids.from}
              type="date"
              value={from}
              disabled={off}
              onChange={(event) => setFrom(event.target.value)}
            />
          </Field>
          <Field label="Until" htmlFor={ids.to} optional>
            <Input
              id={ids.to}
              type="date"
              value={to}
              min={from || undefined}
              disabled={off}
              onChange={(event) => setTo(event.target.value)}
            />
          </Field>
          <Field label="Note" htmlFor={ids.note} optional>
            <Input
              id={ids.note}
              value={note}
              maxLength={200}
              disabled={off}
              placeholder="Holiday"
              onChange={(event) => setNote(event.target.value)}
            />
          </Field>
          <Button
            type="submit"
            variant="outline"
            loading={add.isPending}
            disabled={off}
          >
            Add
          </Button>
          {problem && (
            <p
              role="alert"
              className="col-span-full text-[11px] text-destructive"
            >
              {problem}
            </p>
          )}
        </form>
      )}
      {readOnly && saved.timeOff.length === 0 && (
        <p className="text-muted-foreground">No time off.</p>
      )}
    </SettingsCard>
  );
}

export function BookingHours({ readOnly }: { readOnly: boolean }) {
  const query = useQuery(adminAvailabilityOptions);
  return (
    <div className="mx-auto grid w-full max-w-180 gap-5 px-5 pt-6 pb-20 max-sm:px-3">
      {/* A failed refetch in the background keeps the form, and what's
          been typed in it. */}
      {query.data ? (
        <>
          <HoursForm saved={query.data} readOnly={readOnly} />
          <BookingCalendarCard
            timeZone={query.data.timeZone}
            readOnly={readOnly}
          />
          <TimeOff saved={query.data} readOnly={readOnly} />
        </>
      ) : query.isError ? (
        <QueryError error={query.error} retry={() => query.refetch()} />
      ) : (
        <Loading />
      )}
    </div>
  );
}
