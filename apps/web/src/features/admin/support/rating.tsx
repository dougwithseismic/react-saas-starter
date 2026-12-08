/*
 * A rated support conversation's answer to "How did we do?" (PRD 143), under
 * its header: Good, Okay or Bad, the customer's comment, and who had the
 * conversation when they rated it (when someone did and is still here).
 */
import {
  type SupportConversation,
  type SupportRatingScore,
  supportRatingLabels,
} from "@repo/contracts";
import { cn } from "@repo/ui";
import { shortTime } from "../../support/format";
import { ratingIcons } from "../../support/rating-icons";

const tones: Record<SupportRatingScore, string> = {
  good: "text-success",
  okay: "text-warning",
  bad: "text-destructive",
};

export function RatingStrip({
  rating,
  me,
}: {
  rating: NonNullable<SupportConversation["rating"]>;
  me: string | null;
}) {
  const Icon = ratingIcons[rating.score];
  // Nobody had it, or whoever did has since gone: left unsaid.
  const who = rating.assignee
    ? rating.assignee.id === me
      ? "you"
      : rating.assignee.name
    : null;
  return (
    <section
      aria-label="The customer's rating"
      className="grid shrink-0 grid-cols-[auto_minmax(0,1fr)] items-start gap-x-2 border-border border-b px-4 py-2 text-[12px]"
    >
      <Icon aria-hidden className={cn("mt-px size-4", tones[rating.score])} />
      <div className="grid min-w-0 gap-0.5">
        <p className="text-foreground">
          Rated{" "}
          <strong className="font-[550]">
            {supportRatingLabels[rating.score]}
          </strong>
          <span className="text-muted-foreground">
            {who ? ` · ${who} had it · ` : " · "}
            <time dateTime={rating.createdAt}>
              {shortTime(rating.createdAt)}
            </time>
          </span>
        </p>
        {rating.comment && (
          <p className="whitespace-pre-wrap break-words text-muted-foreground">
            “{rating.comment}”
          </p>
        )}
      </div>
    </section>
  );
}
