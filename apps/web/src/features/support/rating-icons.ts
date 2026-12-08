/** "How did we do?"'s faces (PRD 143), in the panel and in Admin → Support. */
import type { SupportRatingScore } from "@repo/contracts";
import { Frown, Meh, Smile } from "lucide-react";

export const ratingIcons: Record<SupportRatingScore, typeof Smile> = {
  good: Smile,
  okay: Meh,
  bad: Frown,
};
