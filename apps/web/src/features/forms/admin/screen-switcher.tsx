/*
 * The Build tab's Screens switcher (PRD 87, part A): the form itself, or
 * one of the screens a visitor sees instead of it. It sits at the start of
 * the canvas toolbar in both the field builder and the screen editor. Each
 * item is as wide as its label, so "Thank you" never runs into its edges.
 */
import {
  type FormScreenKind,
  formScreenKinds,
  formScreenLabels,
} from "@repo/contracts";
import { Segmented, SegmentedItem } from "@repo/ui";

export type BuildScreen = "form" | FormScreenKind;

export function ScreenSwitcher({
  value,
  onChange,
}: {
  value: BuildScreen;
  onChange: (screen: BuildScreen) => void;
}) {
  return (
    <Segmented
      type="single"
      aria-label="Screens"
      value={value}
      className="w-auto shrink-0"
      onValueChange={(next) => next && onChange(next as BuildScreen)}
    >
      <SegmentedItem
        value="form"
        className="flex-none whitespace-nowrap px-2.5"
      >
        Form
      </SegmentedItem>
      {formScreenKinds.map((kind) => (
        <SegmentedItem
          key={kind}
          value={kind}
          className="flex-none whitespace-nowrap px-2.5"
        >
          {formScreenLabels[kind]}
        </SegmentedItem>
      ))}
    </Segmented>
  );
}
