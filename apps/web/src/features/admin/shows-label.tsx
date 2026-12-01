/*
 * What an overlay's or a paywall's shows count (PRD 95): they're analytics
 * events, so the cookie banner gates them, and a visitor who said no (or
 * hasn't said yes where it asks first) isn't in them. Every place the
 * number appears says so, with why in a tooltip.
 */
import { Tooltip, TooltipProvider } from "@repo/ui";
import { Info } from "lucide-react";

export const showsLabel = "Shows (visitors who allowed analytics)";

const why =
  "Counted from analytics, as Admin → Analytics counts: a visitor who said no to analytics in the cookie banner, or hasn't said yes where it asks first, isn't counted. Clicks, conversions and closes are counted the same way; form answers are all there.";

/** Why the shows are fewer than the visits, behind a small info button. */
export function ShowsWhy() {
  return (
    <TooltipProvider delayDuration={200}>
      <Tooltip content={<span className="block max-w-72">{why}</span>}>
        <button
          type="button"
          aria-label="Why: shows count visitors who allowed analytics"
          className="inline-grid size-4 shrink-0 place-items-center rounded-full text-(--fr-text-muted) outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Info aria-hidden="true" className="size-3" />
        </button>
      </Tooltip>
    </TooltipProvider>
  );
}

/**
 * "Shows (visitors who allowed analytics)" and why. `short`, for a table's
 * heading under tiles that say it in full: "Shows" and why.
 */
export function ShowsLabel({ short = false }: { short?: boolean }) {
  return (
    <span className="inline-flex items-center gap-1">
      {short ? (
        <>
          Shows
          <span className="sr-only"> (visitors who allowed analytics)</span>
        </>
      ) : (
        showsLabel
      )}
      <ShowsWhy />
    </span>
  );
}
