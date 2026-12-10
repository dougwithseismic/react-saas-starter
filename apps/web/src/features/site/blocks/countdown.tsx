/*
 * The Countdown block (PRD 95): days, hours, minutes and seconds to a time
 * in the site's time zone, as tiles or one line, for a webinar, an offer
 * or a launch. It takes the colour of what it's in, so it reads on light
 * and dark overlays alike.
 *
 * The server's HTML and the browser's first render show the same dashes,
 * in the same room, with the time it counts to for screen readers; it
 * starts ticking once the page has hydrated, so the two never disagree.
 * The digits don't announce themselves every second (a timer is quiet).
 * Once the time has passed it says so, or shows nothing: an overlay set
 * to stop with it isn't shown at all (the page and the runtime leave it
 * out). Its settings are the editor's (editor/countdown-block.tsx).
 */
import type { UserComponent } from "@craftjs/core";
import {
  type CountdownProps,
  countdownDefaults,
  countdownLeft,
  countdownTarget,
  siteTimeLabel,
} from "@repo/contracts";
import { type ReactNode, type Ref, useEffect, useMemo, useState } from "react";
import { useHydrated } from "../../../lib/ssr";
import { useBlockRoot, useEditing } from "../kit/editable";
import "./countdown.css";

const units = [
  ["days", "Days", "d"],
  ["hours", "Hours", "h"],
  ["minutes", "Minutes", "m"],
  ["seconds", "Seconds", "s"],
] as const;

/**
 * Ticks every second while `on`, from the browser's clock, and stops once
 * it reaches `until`: from the first render when nothing is hydrating (an
 * overlay, the editor), else from the render after hydration.
 */
export function useNow(on: boolean, until: number) {
  const [now, setNow] = useState<number | null>(() => (on ? Date.now() : null));
  useEffect(() => {
    if (!on) return;
    let timer: number | undefined;
    const tick = () => {
      const at = Date.now();
      setNow(at);
      if (at >= until) window.clearInterval(timer);
    };
    tick();
    if (Date.now() < until) timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [on, until]);
  return on ? now : null;
}

const pad = (value: number) => String(value).padStart(2, "0");

/** The block's box holding one line: what to set, or that it's over. */
function Note({
  root,
  align,
  children,
}: {
  root: Ref<HTMLDivElement>;
  align: CountdownProps["align"];
  children: ReactNode;
}) {
  return (
    <div ref={root} className="site-countdown" data-align={align}>
      {children}
    </div>
  );
}

export const Countdown: UserComponent<Partial<CountdownProps>> = (given) => {
  const props = { ...countdownDefaults, ...given };
  const connect = useBlockRoot<HTMLDivElement>();
  const editing = useEditing();
  const hydrated = useHydrated();
  const { at, zone } = props;
  // Worked out once per time, not on every tick.
  const target = useMemo(() => countdownTarget({ at, zone }), [at, zone]);
  const iso = target === null ? null : new Date(target).toISOString();
  const label = useMemo(
    () => (iso === null ? "" : siteTimeLabel(iso, zone)),
    [iso, zone],
  );
  const now = useNow(hydrated && target !== null, target ?? 0);
  if (iso === null || target === null) {
    if (!editing) return null;
    return (
      <Note root={connect} align={props.align}>
        <p className="site-countdown-empty t-sm">
          Pick the time it counts down to in its settings.
        </p>
      </Note>
    );
  }
  // Until the browser has its clock, the server's dashes.
  const left = now === null ? null : countdownLeft(target, now);
  if (left?.over) {
    if (props.ending === "text" && props.endedText.trim())
      return (
        <Note root={connect} align={props.align}>
          <p className="site-countdown-ended t-h6" role="status">
            {props.endedText}
          </p>
        </Note>
      );
    if (!editing) return null;
    return (
      <Note root={connect} align={props.align}>
        <p className="site-countdown-empty t-sm">
          {props.ending === "overlay"
            ? "The time has passed, so visitors don't see this overlay."
            : "The time has passed, so visitors don't see the countdown."}
        </p>
      </Note>
    );
  }
  return (
    <CountdownFace
      root={connect}
      left={left}
      iso={iso}
      label={label}
      look={props.style}
      align={props.align}
    />
  );
};

/**
 * The digits themselves, as tiles or one line: dashes until `left` is
 * known, with the time it counts to for screen readers. An event's
 * countdown (events/blocks) draws the same face.
 */
export function CountdownFace({
  root,
  left,
  iso,
  label,
  look,
  align,
}: {
  root?: Ref<HTMLDivElement>;
  left: ReturnType<typeof countdownLeft> | null;
  iso: string;
  label: string;
  look: CountdownProps["style"];
  align: CountdownProps["align"];
}) {
  const values = units.map(([key, name, short]) => ({
    key,
    name,
    short,
    text: left ? pad(left[key]) : "--",
  }));
  return (
    <div
      ref={root}
      className="site-countdown"
      data-style={look}
      data-align={align}
      role="timer"
      aria-live="off"
      aria-atomic="true"
    >
      <span className="sr-only">
        Counts down to <time dateTime={iso}>{label}</time>
      </span>
      {look === "line" ? (
        <p className="site-countdown-line t-h6" aria-hidden="true">
          {values.map((value) => (
            <span key={value.key} className="site-countdown-part">
              <span className="site-countdown-value">{value.text}</span>
              <span className="site-countdown-short">{value.short}</span>
            </span>
          ))}
        </p>
      ) : (
        <div className="site-countdown-tiles" aria-hidden="true">
          {values.map((value) => (
            <span key={value.key} className="site-countdown-tile">
              <span className="site-countdown-value t-h4">{value.text}</span>
              <span className="site-countdown-unit t-sm">{value.name}</span>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

Countdown.craft = {
  displayName: "Countdown",
  props: { ...countdownDefaults },
};
