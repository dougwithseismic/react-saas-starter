/*
 * The notes a lock shows (PRD 94, part B), on pages and answers alike:
 * above a sealed lock, where the visitor stands with free reads and when
 * early access ends; on something opened with a free read, a note saying
 * so where its paywall would be. Real numbers, nothing to hurry anyone.
 */
import {
  type AccessRule,
  meterCappedWords,
  meterResetWords,
  meterWords,
  opensAtWords,
  type PageMeter,
} from "@repo/contracts";
import { type ReactNode, useEffect, useRef } from "react";

/** How far ahead an open tab waits for early access to end by itself. */
const reopenWithinMs = 24 * 60 * 60 * 1000;

/**
 * Asks for the page again when its early access ends, so a tab left open
 * opens with it: a moment after the date (for clocks a little apart), and
 * once more if it's still shut. Only when that's within a day.
 */
export function useReopenAt(
  opensAt: string | null | undefined,
  reopen: (() => Promise<unknown>) | undefined,
) {
  const latest = useRef(reopen);
  latest.current = reopen;
  useEffect(() => {
    if (!opensAt) return;
    const wait = Date.parse(opensAt) - Date.now();
    if (Number.isNaN(wait) || wait > reopenWithinMs) return;
    const ask = () => void latest.current?.()?.catch(() => undefined);
    const timers = [2_000, 30_000].map((after) =>
      setTimeout(ask, Math.max(0, wait) + after),
    );
    return () => {
      for (const timer of timers) clearTimeout(timer);
    };
  }, [opensAt]);
}

/**
 * Above a sealed lock: free reads (only when the lock allows them and the
 * server counted) and when it opens to everyone. A new reader whose
 * network has had today's free reads is told so, and what opens it: the
 * lock's `rule` says whether an email does.
 */
export function LockNotes({
  meter,
  rule,
  opensAt,
  zone,
  reopen,
}: {
  meter?: PageMeter | null;
  rule?: AccessRule | null;
  opensAt?: string | null;
  zone?: string;
  /** Asks for it again when early access ends. */
  reopen?: () => Promise<unknown>;
}) {
  useReopenAt(opensAt, reopen);
  if (!meter && !opensAt) return null;
  return (
    <div className="site-lock-notes">
      {meter?.capped && (
        <p data-meter="" data-capped="">
          {meterCappedWords(rule)}
        </p>
      )}
      {meter && !meter.capped && (
        <p data-meter="">
          {meterWords(meter)}{" "}
          {meter.left <= 0 && (
            <span className="site-lock-notes-reset">
              Free reads start again on {meterResetWords(meter.resets, zone)}.
            </span>
          )}
        </p>
      )}
      {opensAt && (
        <p data-opens="">Members first. {opensAtWords(opensAt, zone)}</p>
      )}
    </div>
  );
}

/**
 * Opened with a free read: says so, with the month's real count, and
 * offers what opens it for good when there's an offer to show.
 */
export function MeterNote({
  meter,
  block = false,
  children,
}: {
  meter?: PageMeter | null;
  /** A page's Locked node, for the site's block styles and tests. */
  block?: boolean;
  children?: ReactNode;
}) {
  return (
    <aside
      className="site-meter-note"
      data-metered=""
      data-spot="paywalls"
      {...(block ? { "data-block": "locked" } : {})}
    >
      <p>
        <strong>You're reading this with a free read.</strong>{" "}
        {meter && meterWords(meter)}
      </p>
      {children}
    </aside>
  );
}
