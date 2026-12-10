/*
 * The event editor's Page design card (PRD 155, part C): every source's
 * (../../designs/design-card), filled in with this event. A date in a
 * series asks whether the dates after it take the design too.
 */
import type { AdminCommunityEvent, EventChangeScope } from "@repo/contracts";
import { AlertDialogDescription } from "@repo/ui";
import { PageDesignCard as DesignCard } from "../../designs/design-card";
import { eventDesignKind } from "./designs";
import { ScopeChoice } from "./shared";

export function PageDesignCard({
  event,
}: {
  /** Null for an event not saved yet: it starts on the default. */
  event: AdminCommunityEvent | null;
}) {
  return (
    <DesignCard
      kind={eventDesignKind}
      item={event}
      extra={"this" as EventChangeScope}
      ask={
        event?.series
          ? (applyTo, change) => (
              <>
                <ScopeChoice
                  legend="Which dates"
                  value={applyTo}
                  onChange={change}
                />
                <AlertDialogDescription>
                  {applyTo === "following"
                    ? "Dates the series adds later get it too."
                    : "The other dates in the series keep theirs."}
                </AlertDialogDescription>
              </>
            )
          : undefined
      }
    />
  );
}
