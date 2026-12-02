/*
 * Timed lessons as learners read them (PRD 99, part B1). Progress is only
 * asked in the browser, so the date is in the reader's own time zone.
 */
import { releaseDateWords } from "@repo/contracts";

/** "Opens on 4 Dec 2026", or, without a cohort, when theirs starts. */
export function opensLabel(at: string | null) {
  if (!at) return "Opens when your cohort starts";
  let zone = "UTC";
  try {
    zone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    // An old browser: the date in UTC.
  }
  return `Opens on ${releaseDateWords(at, zone)}`;
}
