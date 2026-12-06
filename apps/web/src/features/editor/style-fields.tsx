/*
 * What every Style panel control shares: where it is editing (the
 * breakpoint the canvas shows, or a state at every size), the selected
 * layer's value there, and the dot that resets an override.
 */
import {
  type Breakpoint,
  effectiveStyle,
  type StyleKey,
  type StyleMap,
  type StyleValue,
} from "@repo/contracts";
import { Tooltip } from "@repo/ui";
import { createContext, useContext } from "react";
import { useLayerStyles } from "./effects-panel";
import { type EditState, useStyleState } from "./style-state";

/** The breakpoint the canvas shows, which the Style panel edits. */
export const BreakpointContext = createContext<Breakpoint>("desktop");
export const breakpointLabel: Record<Breakpoint, string> = {
  desktop: "Desktop",
  tablet: "Tablet",
  phone: "Phone",
};

export const stateLabel: Record<EditState, string> = {
  default: "Default",
  hover: "Hover",
  pressed: "Pressed",
};

/**
 * The selected layer's styles where the panel is editing (the shown
 * breakpoint, or a state at every size), and setters. In a state, a value
 * not set there is inherited: Pressed from Hover, then both from Default.
 */
export function useStyles() {
  const breakpoint = useContext(BreakpointContext);
  const { state } = useStyleState();
  const { styles, update } = useLayerStyles();
  const bucket = state === "default" ? breakpoint : state;
  return {
    breakpoint,
    styles,
    read(key: StyleKey) {
      const base = effectiveStyle(styles, breakpoint, key);
      if (state === "default") {
        const own = styles?.[breakpoint]?.[key];
        return {
          value: base,
          inherited: undefined,
          overridden: breakpoint !== "desktop" && own !== undefined,
        };
      }
      const own = styles?.[state]?.[key];
      return {
        value: own,
        inherited: state === "pressed" ? (styles?.hover?.[key] ?? base) : base,
        overridden: own !== undefined,
      };
    },
    /** Set where the panel is editing (this breakpoint, or this state). */
    own(key: StyleKey) {
      return styles?.[bucket]?.[key] !== undefined;
    },
    set(key: StyleKey, value: StyleValue | undefined) {
      update((next) => {
        const map = { ...next[bucket] };
        if (value === undefined || value === "") delete map[key];
        else map[key] = value;
        next[bucket] = map;
      });
    },
    /** Several keys of the bucket in one undo step. */
    edit(change: (map: StyleMap) => void) {
      update((next) => {
        const map = { ...next[bucket] };
        change(map);
        next[bucket] = map;
      });
    },
  };
}

export function parseValue(text: string): StyleValue | undefined {
  const trimmed = text.trim();
  if (trimmed === "") return undefined;
  return /^-?\d+(\.\d+)?$/.test(trimmed) ? Number(trimmed) : trimmed;
}

/**
 * A dot that resets a value: one overriding the larger breakpoint, or one a
 * state sets (it then goes back to what the state inherits).
 */
export function Override({
  on,
  label,
  onReset,
}: {
  on: boolean;
  label: string;
  onReset: () => void;
}) {
  const { state } = useStyleState();
  if (!on) return null;
  const tip =
    state === "default"
      ? "Overrides the larger breakpoint. Click to reset."
      : `Set for ${stateLabel[state]}. Click to reset.`;
  return (
    <Tooltip content={tip}>
      <button
        type="button"
        aria-label={
          state === "default"
            ? `Reset ${label} to the larger breakpoint`
            : `Reset ${label} for ${stateLabel[state]}`
        }
        onClick={onReset}
        className="size-1.5 shrink-0 rounded-full bg-tint"
      />
    </Tooltip>
  );
}
