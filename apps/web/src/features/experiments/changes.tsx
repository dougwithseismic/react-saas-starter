import type { ExperimentVariant, VariantChange } from "@repo/contracts";
import { cn } from "@repo/ui";
import { useState } from "react";

const quote = (text: string) => `“${text}”`;

/** One change in a sentence: "Heading › Text: “Ship” → “Launch”". */
export function changeCopy(change: VariantChange) {
  switch (change.kind) {
    case "added":
      return `Added ${change.block}`;
    case "removed":
      return `Removed ${change.block}`;
    case "moved":
      return `Moved ${change.block}`;
    case "hidden":
      return `Hid ${change.block}`;
    case "shown":
      return `Showed ${change.block}`;
    default: {
      const where = `${change.block} › ${change.field ?? "Settings"}`;
      if (change.from !== undefined && change.to !== undefined)
        return `${where}: ${quote(change.from)} → ${quote(change.to)}`;
      if (change.to !== undefined) return `${where} set to ${quote(change.to)}`;
      if (change.from !== undefined) return `${where} cleared`;
      return `${where} changed`;
    }
  }
}

const total = (variant: ExperimentVariant) =>
  variant.changeCount ?? variant.changes?.length ?? 0;

export const changeCountCopy = (variant: ExperimentVariant) => {
  const n = total(variant);
  return n === 1 ? "1 change" : `${n} changes`;
};

/** A one-line summary for tight spots, with every change in the tooltip. */
export function ChangeSummary({
  variant,
  className,
}: {
  variant: ExperimentVariant;
  className?: string;
}) {
  const changes = variant.changes ?? [];
  const first = changes[0];
  if (!first) return null;
  const more = total(variant) - 1;
  return (
    <span
      className={cn("block truncate text-(--fr-text-muted)", className)}
      title={changes.map(changeCopy).join("\n")}
    >
      {changeCopy(first)}
      {more > 0 && ` and ${more} more`}
    </span>
  );
}

const preview = 3;

/** A page variant's edits, the first few with a toggle for the rest. */
export function VariantChanges({ variant }: { variant: ExperimentVariant }) {
  const [open, setOpen] = useState(false);
  const changes = variant.changes ?? [];
  if (changes.length === 0) return null;
  const listed = open ? changes : changes.slice(0, preview);
  const unlisted = total(variant) - changes.length;
  return (
    <div className="grid gap-1">
      <ul
        aria-label={`${variant.name}'s changes`}
        className="grid gap-0.5 text-(--fr-text-muted)"
      >
        {listed.map((change, index) => (
          <li
            // Changes have no id; their order is fixed per response.
            // biome-ignore lint/suspicious/noArrayIndexKey: see above
            key={index}
            className="flex min-w-0 gap-1.5 before:shrink-0 before:content-['–']"
          >
            <span className="min-w-0 break-words">{changeCopy(change)}</span>
          </li>
        ))}
        {open && unlisted > 0 && <li className="pl-3">and {unlisted} more</li>}
      </ul>
      {changes.length > preview && (
        <button
          type="button"
          onClick={() => setOpen((value) => !value)}
          className="justify-self-start rounded-sm text-tint outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
        >
          {open ? "Show fewer" : `Show all ${total(variant)} changes`}
        </button>
      )}
    </div>
  );
}
