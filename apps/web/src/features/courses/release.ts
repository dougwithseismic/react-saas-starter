/*
 * Timed lessons as learners read them (PRD 99, part B1). Progress is only
 * asked in the browser, so the date is in the reader's own time zone.
 */
import { releaseDateWords } from "@repo/contracts";

/** "Opens on 4 Dec 2026", in the reader's time zone. */
export function opensLabel(at: string | null) {
  // Every lesson that waits has a date now (a student in no cohort counts
  // from when they enrolled); an old answer's null still reads sensibly.
  if (!at) return "Opens soon";
  return `Opens on ${releaseDateWords(at)}`;
}
