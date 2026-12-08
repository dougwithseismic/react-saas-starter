/*
 * Snoozing a support conversation (PRD 143): from its status menu, until a
 * time picked from a short list or from a date and time. A snoozed
 * conversation leaves Open and Waiting for Snoozed and comes back as Open
 * at that time, or at once when the customer writes. The customer never
 * sees it.
 */
import { supportTeamLimits } from "@repo/contracts";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  DropdownMenuItem,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  Input,
  Label,
} from "@repo/ui";
import { AlarmClock } from "lucide-react";
import { useId, useState } from "react";
import { laterTime } from "../../support/format";

const hour = 60 * 60_000;
const day = 24 * hour;

/** `days` from today at 9:00 in the morning, local time. */
function morning(now: Date, days: number) {
  const at = new Date(now);
  at.setDate(at.getDate() + days);
  at.setHours(9, 0, 0, 0);
  return at;
}

/** The quick choices: an hour, tomorrow morning, three days, next Monday. */
function snoozeChoices(now = new Date()) {
  const monday = (8 - now.getDay()) % 7 || 7;
  return [
    { label: "For an hour", at: new Date(now.getTime() + hour) },
    { label: "Until tomorrow", at: morning(now, 1) },
    { label: "For 3 days", at: morning(now, 3) },
    { label: "Until next week", at: morning(now, monday) },
  ];
}

/** A `datetime-local` input's value for a time, in local time. */
const localValue = (at: Date) =>
  new Date(at.getTime() - at.getTimezoneOffset() * 60_000)
    .toISOString()
    .slice(0, 16);

/** The status menu's "Snooze" submenu. */
export function SnoozeMenu({
  onSnooze,
  onPick,
}: {
  onSnooze: (until: Date) => void;
  onPick: () => void;
}) {
  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger>
        <AlarmClock />
        Snooze
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent>
        {snoozeChoices().map((choice) => (
          <DropdownMenuItem
            key={choice.label}
            onSelect={() => onSnooze(choice.at)}
          >
            {choice.label}
            <span className="ml-auto pl-4 text-muted-foreground text-xs">
              {laterTime(choice.at.toISOString())}
            </span>
          </DropdownMenuItem>
        ))}
        <DropdownMenuItem onSelect={onPick}>Pick a time…</DropdownMenuItem>
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  );
}

/** "Pick a time…": a date and time up to 90 days from now. */
export function SnoozeDialog({
  open,
  onOpenChange,
  onSnooze,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSnooze: (until: Date) => void;
}) {
  const id = useId();
  const [value, setValue] = useState(() => localValue(morning(new Date(), 1)));
  // Each time it opens, it starts from tomorrow morning again.
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setValue(localValue(morning(new Date(), 1)));
  }
  const now = new Date();
  const until = value ? new Date(value) : null;
  const latest = new Date(now.getTime() + supportTeamLimits.snoozeDays * day);
  const problem = !until
    ? "Pick a date and time"
    : until <= now
      ? "Pick a time that's still to come"
      : until > latest
        ? `Pick a time in the next ${supportTeamLimits.snoozeDays} days`
        : null;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogTitle>Snooze until</DialogTitle>
        <DialogDescription>
          It comes back as Open then, or sooner if the customer writes.
        </DialogDescription>
        <form
          className="grid gap-1.5"
          onSubmit={(event) => {
            event.preventDefault();
            if (problem || !until) return;
            onSnooze(until);
            onOpenChange(false);
          }}
        >
          <Label htmlFor={id}>Date and time</Label>
          <Input
            id={id}
            type="datetime-local"
            value={value}
            min={localValue(now)}
            max={localValue(latest)}
            aria-invalid={!!problem}
            aria-describedby={`${id}-problem`}
            onChange={(event) => setValue(event.target.value)}
          />
          <p
            id={`${id}-problem`}
            className="min-h-4 text-[12px] text-muted-foreground"
          >
            {problem ?? ""}
          </p>
          <DialogFooter>
            <Button
              type="button"
              variant="secondary"
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={!!problem}>
              Snooze
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
