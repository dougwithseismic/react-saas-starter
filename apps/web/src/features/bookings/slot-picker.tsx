/*
 * Choosing a time (PRD 153, part A), on a booking type's page and when a
 * booking moves: the time zone the times read in (the browser's to begin
 * with), the days that have a time open, and that day's times. The slots
 * are instants from the server; only how they read changes with the zone.
 */
import {
  bookingClock,
  bookingSlotDays,
  bookingZoneWords,
  timeZoneOptions,
} from "@repo/contracts";
import { useId, useMemo, useState } from "react";

/** The browser's time zone, or UTC where it can't say. */
export function browserZone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

/** The time zones to choose from, with the one in use there even if the list lacks it. */
function useZones(current: string) {
  return useMemo(() => {
    const zones = timeZoneOptions();
    return zones.includes(current) ? zones : [current, ...zones];
  }, [current]);
}

export function ZoneSelect({
  zone,
  onZone,
}: {
  zone: string;
  onZone: (zone: string) => void;
}) {
  const id = useId();
  const zones = useZones(zone);
  return (
    <div className="bk-zone">
      <label htmlFor={id}>Times in</label>
      <select
        id={id}
        className="bk-select"
        value={zone}
        onChange={(change) => onZone(change.target.value)}
      >
        {zones.map((each) => (
          <option key={each} value={each}>
            {each.replace(/_/g, " ")}
          </option>
        ))}
      </select>
    </div>
  );
}

/**
 * The days with an open time, then the chosen day's times. A slot that's
 * chosen stays chosen while the zone changes; the day follows it.
 */
export function SlotPicker({
  slots,
  zone,
  chosen,
  onChoose,
  label = "Choose a time",
}: {
  slots: readonly string[];
  zone: string;
  chosen: string | null;
  onChoose: (slot: string) => void;
  label?: string;
}) {
  const days = useMemo(() => bookingSlotDays(slots, zone), [slots, zone]);
  const [picked, setPicked] = useState<string | null>(null);
  const chosenDay = chosen
    ? days.find((day) => day.slots.includes(chosen))?.day
    : undefined;
  const dayKey =
    (picked && days.some((day) => day.day === picked) ? picked : null) ??
    chosenDay ??
    days[0]?.day;
  const day = days.find((each) => each.day === dayKey);
  const headingId = useId();
  if (!days.length) return null;
  return (
    <div className="bk-picker">
      <h2 id={headingId} className="bk-step-title">
        {label}
      </h2>
      <fieldset className="bk-days">
        <legend className="bk-sr">Days</legend>
        {days.map((each) => {
          const [weekday, date, month] = each.label.split(" ");
          return (
            <button
              key={each.day}
              type="button"
              className="bk-day"
              aria-pressed={each.day === dayKey}
              aria-label={`${each.label}, ${each.slots.length} time${each.slots.length === 1 ? "" : "s"}`}
              onClick={() => setPicked(each.day)}
            >
              <span className="bk-day-week">{weekday?.slice(0, 3)}</span>
              <span className="bk-day-date">{date}</span>
              <span className="bk-day-month">{month?.slice(0, 3)}</span>
            </button>
          );
        })}
      </fieldset>
      {day && (
        <fieldset className="bk-times" aria-labelledby={headingId}>
          <legend className="bk-sr">{day.label}</legend>
          <p className="bk-times-day">
            {day.label}{" "}
            <span className="bk-muted">({bookingZoneWords(zone)} time)</span>
          </p>
          <div className="bk-times-grid">
            {day.slots.map((slot) => (
              <button
                key={slot}
                type="button"
                className="bk-time"
                aria-pressed={slot === chosen}
                onClick={() => onChoose(slot)}
              >
                {bookingClock(slot, zone)}
              </button>
            ))}
          </div>
        </fieldset>
      )}
    </div>
  );
}
