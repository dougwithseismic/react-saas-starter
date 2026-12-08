/*
 * The answer a reply email's rating link picked (PRD 143): `?rate=good`
 * and `?rateFor=<conversation id>` beside `?support=open`. The host takes
 * them off the address and opens the panel; the panel's "How did we do?"
 * starts with it chosen when it's for that conversation, and records
 * nothing until it's sent, because mail scanners open links.
 */
import type { SupportRatingScore } from "@repo/contracts";

let picked: {
  score: SupportRatingScore;
  conversationId: string | null;
} | null = null;

export const pickRating = (
  score: SupportRatingScore,
  conversationId: string | null,
) => {
  picked = { score, conversationId };
};

/**
 * The picked answer, once, if it's for this conversation: a later "How did
 * we do?", or one for another conversation, starts empty.
 */
export function takePickedRating(conversationId?: string) {
  const pick = picked;
  picked = null;
  if (!pick || !conversationId) return null;
  return !pick.conversationId || pick.conversationId === conversationId
    ? pick.score
    : null;
}
