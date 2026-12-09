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
 * we do?" starts empty. One for another conversation stays for that one:
 * the bubble's latest chat asks before the panel opens the older chat the
 * link is about, and mustn't use up its answer.
 */
export function takePickedRating(conversationId: string) {
  if (!picked) return null;
  if (picked.conversationId && picked.conversationId !== conversationId)
    return null;
  const { score } = picked;
  picked = null;
  return score;
}

/** Drops the picked answer: there's nothing on show for it to answer. */
export const dropPickedRating = () => {
  picked = null;
};
