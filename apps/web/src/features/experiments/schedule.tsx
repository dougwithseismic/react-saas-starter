/*
 * When a test starts and stops by itself (PRD 43). Each end is "by hand" or
 * "at a time"; picking a time fills a sensible one (the next whole hour, or
 * two weeks after the start) so a schedule is one click, then a tweak.
 */
import { Input, Segmented, SegmentedItem } from "@repo/ui";
import { scheduleTime } from "./queries";

const hour = 36e5;
const day = 24 * hour;

/** A datetime-local value ("2030-03-04T09:00") in the browser's zone. */
export function toLocalInput(iso: string) {
  const date = new Date(iso);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000)
    .toISOString()
    .slice(0, 16);
}

export function fromLocalInput(value: string) {
  const time = new Date(value).getTime();
  return Number.isNaN(time) ? null : new Date(time).toISOString();
}

const nextHour = () => new Date(Math.ceil((Date.now() + 1) / hour) * hour);

export function defaultStart() {
  return nextHour().toISOString();
}

export function defaultStop(startsAt: string | null, days = 14) {
  const from = startsAt ? Date.parse(startsAt) : nextHour().getTime();
  return new Date(from + days * day).toISOString();
}

const lengths = [7, 14, 28];
/** Longer than this, a suggested length isn't worth offering. */
const longestSuggestion = 180;

function spanCopy(startsAt: string | null, endsAt: string | null) {
  if (!startsAt || !endsAt) return null;
  const days = Math.round((Date.parse(endsAt) - Date.parse(startsAt)) / day);
  return days >= 1 ? `${days} day${days === 1 ? "" : "s"}` : "under a day";
}

export type Schedule = { startsAt: string | null; endsAt: string | null };

function End({
  label,
  value,
  locked,
  lockedCopy,
  onChange,
  fill,
  children,
}: {
  label: string;
  value: string | null;
  locked?: boolean;
  lockedCopy?: string;
  onChange: (value: string | null) => void;
  fill: () => string;
  children?: React.ReactNode;
}) {
  if (locked)
    return (
      <div className="grid gap-1">
        <span className="font-[550] text-foreground">{label}</span>
        <span className="text-muted-foreground">{lockedCopy}</span>
      </div>
    );
  return (
    <div className="grid gap-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className="font-[550] text-foreground">{label}</span>
        <Segmented
          type="single"
          aria-label={`When it ${label.toLowerCase()}s`}
          value={value ? "time" : "hand"}
          onValueChange={(next) => {
            if (next === "hand" && value) onChange(null);
            if (next === "time" && !value) onChange(fill());
          }}
        >
          <SegmentedItem value="hand">By hand</SegmentedItem>
          <SegmentedItem value="time">At a time</SegmentedItem>
        </Segmented>
      </div>
      {value && (
        <Input
          type="datetime-local"
          aria-label={`${label} time`}
          // Remounts when the value changes elsewhere (a length chip).
          key={value}
          defaultValue={toLocalInput(value)}
          onBlur={(event) => {
            const next = fromLocalInput(event.target.value);
            if (next && next !== value) onChange(next);
          }}
        />
      )}
      {children}
    </div>
  );
}

export function ScheduleFields({
  value,
  onChange,
  started,
  startedAt,
  completed,
  sampleDays,
}: {
  value: Schedule;
  /** How long the sample-size estimate says the test needs. */
  sampleDays?: number | null;
  onChange: (change: Partial<Schedule>) => void;
  /** The start has happened, so only the stop can change. */
  started?: boolean;
  startedAt?: string | null;
  completed?: boolean;
}) {
  const from = started ? (startedAt ?? null) : value.startsAt;
  const span = spanCopy(from, value.endsAt);
  const suggested =
    sampleDays && sampleDays <= longestSuggestion ? sampleDays : null;
  const chips = [
    ...(suggested
      ? [{ days: suggested, label: `${suggested} days, the sample` }]
      : []),
    ...lengths
      .filter((days) => days !== suggested)
      .map((days) => ({ days, label: `${days} days` })),
  ];
  return (
    <div className="grid gap-3">
      <End
        label="Start"
        value={value.startsAt}
        locked={started}
        lockedCopy={startedAt ? `Started ${scheduleTime(startedAt)}` : ""}
        onChange={(startsAt) => onChange({ startsAt })}
        fill={defaultStart}
      />
      <End
        label="Stop"
        value={value.endsAt}
        locked={completed}
        lockedCopy="Completed"
        onChange={(endsAt) => onChange({ endsAt })}
        fill={() => defaultStop(from, suggested ?? 14)}
      >
        {value.endsAt && from && (
          <div className="flex flex-wrap items-center gap-1.5">
            {chips.map(({ days, label }) => {
              const at = new Date(Date.parse(from) + days * day);
              const iso = at.toISOString();
              const past = at.getTime() <= Date.now();
              return (
                <button
                  key={days}
                  type="button"
                  disabled={past}
                  aria-pressed={iso === value.endsAt}
                  onClick={() => onChange({ endsAt: iso })}
                  className="rounded-full border border-border px-2 py-0.5 text-muted-foreground tabular-nums hover:text-foreground disabled:opacity-40 aria-pressed:border-(--fr-input-border-active) aria-pressed:text-foreground"
                >
                  {label}
                </button>
              );
            })}
          </div>
        )}
      </End>
      <p className="text-(--fr-text-muted) leading-[1.6]">
        {!value.startsAt && !value.endsAt && !started
          ? "Start and stop it yourself, or pick times and it runs on its own."
          : value.endsAt
            ? `Pauses ${scheduleTime(value.endsAt)}${span ? `, after ${span}` : ""}, and asks you to pick a winner.`
            : started
              ? "Runs until you stop it."
              : "Runs until you stop it. If the page isn't ready at the start time, it starts as soon as it is."}
      </p>
    </div>
  );
}
