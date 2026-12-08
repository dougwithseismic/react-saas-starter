/*
 * The answer a reply email's rating link picked (PRD 143): `?rate=good`
 * beside `?support=open`. The host takes it off the address and opens the
 * panel; the panel's "How did we do?" starts with it chosen and records
 * nothing until it's sent, because mail scanners open links.
 */
import type { SupportRatingScore } from "@repo/contracts";

let picked: SupportRatingScore | null = null;

export const pickRating = (score: SupportRatingScore) => {
  picked = score;
};

/** The picked answer, once: a later "How did we do?" starts empty. */
export function takePickedRating() {
  const score = picked;
  picked = null;
  return score;
}
