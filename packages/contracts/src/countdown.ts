/*
 * The Countdown block (PRD 95): days, hours, minutes and seconds to a time
 * in the site's time zone, for a webinar, an offer or a launch. Its time is
 * stored as the picker shows it ("2026-12-08T17:00") with the zone it's in,
 * so it reads the same in the editor and on the page. When it ends it says
 * so, hides, or stops the overlay it's in from showing.
 */
import { zonedPickerMoment, zonedPickerValue } from "./site-status.js";

export const countdownBlockName = "Countdown";

/** Tiles: a number over each unit's name. Line: "2d 4h 13m 05s", in a row. */
export const countdownStyles = ["tiles", "line"] as const;
export type CountdownStyle = (typeof countdownStyles)[number];
export const countdownStyleLabels: Record<CountdownStyle, string> = {
  tiles: "Tiles",
  line: "One line",
};

/** What it does once the time has passed. */
export const countdownEndings = ["text", "hide", "overlay"] as const;
export type CountdownEnding = (typeof countdownEndings)[number];
export const countdownEndingLabels: Record<CountdownEnding, string> = {
  text: "Say it's over",
  hide: "Hide the countdown",
  overlay: "Stop showing the overlay",
};

export type CountdownProps = {
  /** The time it counts to, as the picker shows it in `zone`. */
  at: string;
  /** The IANA time zone `at` is in: the site's when it was set. */
  zone: string;
  style: CountdownStyle;
  ending: CountdownEnding;
  /** What it says once it's over, for the "text" ending. */
  endedText: string;
  align: "left" | "center";
};

export const countdownDefaults: CountdownProps = {
  at: "",
  zone: "UTC",
  style: "tiles",
  ending: "text",
  endedText: "This has ended.",
  align: "center",
};

/**
 * A week from now at 17:00 in `zone`: where a new countdown starts, so it
 * never shows a time that's already gone.
 */
export function countdownStart(now: Date | number = Date.now(), zone = "UTC") {
  const week = new Date(Number(now) + 7 * 86_400_000);
  return `${zonedPickerValue(week, zone).slice(0, 10)}T17:00`;
}

/** The moment it counts to, in milliseconds, or null when unset or wrong. */
export function countdownTarget(props: Pick<CountdownProps, "at" | "zone">) {
  if (!props.at) return null;
  const iso = zonedPickerMoment(props.at, props.zone || "UTC");
  return iso ? Date.parse(iso) : null;
}

/** What's left until `target` at `now`, in whole units, and whether it's over. */
export function countdownLeft(target: number, now: number) {
  const left = Math.max(0, target - now);
  const seconds = Math.floor(left / 1000);
  return {
    over: left <= 0,
    days: Math.floor(seconds / 86_400),
    hours: Math.floor((seconds % 86_400) / 3600),
    minutes: Math.floor((seconds % 3600) / 60),
    seconds: seconds % 60,
  };
}

/** Whether a countdown in these props has passed at `now`. */
export function countdownOver(
  props: Pick<CountdownProps, "at" | "zone">,
  now: number,
) {
  const target = countdownTarget(props);
  return target !== null && target <= now;
}

/**
 * When an overlay stops showing because of a countdown in it set to stop
 * it (the soonest, if it holds several), in milliseconds; null when none.
 */
export function overlayCountdownEnd(content: unknown): number | null {
  if (!content || typeof content !== "object") return null;
  let soonest: number | null = null;
  for (const node of Object.values(content as Record<string, unknown>)) {
    const value = node as {
      type?: { resolvedName?: string };
      props?: Partial<CountdownProps>;
    } | null;
    if (value?.type?.resolvedName !== countdownBlockName) continue;
    const props = value.props ?? {};
    if (props.ending !== "overlay") continue;
    const target = countdownTarget({
      at: typeof props.at === "string" ? props.at : "",
      zone: typeof props.zone === "string" ? props.zone : "UTC",
    });
    if (target !== null && (soonest === null || target < soonest))
      soonest = target;
  }
  return soonest;
}

/**
 * Whether an overlay's content holds a countdown set to stop showing it,
 * and that time has passed: the page then leaves the overlay out.
 */
export function overlayCountdownEnded(content: unknown, now: number) {
  const end = overlayCountdownEnd(content);
  return end !== null && end <= now;
}
