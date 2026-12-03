/*
 * "What's built in?" (PRD 106): a switch in the footer and the Features
 * menu that turns Feature spotting on, and the host that loads the
 * spotting layer only once it's on. The layer is its own chunk, so a
 * page's first load carries none of it. The page says whether the site
 * has spotting at all (state.ts): the Features menu's switch and the host
 * follow it, the footer's follows its own setting, which is that one.
 */
import { lazy, Suspense } from "react";
import { useHydrated } from "../../../lib/ssr";
import { useEditing } from "../kit/editable";
import {
  focusOpener,
  rememberOpener,
  useSpotting,
  useSpottingAvailable,
} from "./state";
import "./switch.css";

const Layer = lazy(() => import("./layer"));

export function SpotSwitch({
  className,
  onToggle,
}: {
  className?: string;
  /** After it's turned on or off: the drawer closes over the outlines. */
  onToggle?: () => void;
}) {
  const [on, set] = useSpotting();
  const editing = useEditing();
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      className={className ? `spot-switch ${className}` : "spot-switch"}
      // In the editor it shows, but turns nothing on.
      onClick={
        editing
          ? undefined
          : (event) => {
              if (!on) rememberOpener(event.currentTarget);
              set(!on);
              onToggle?.();
            }
      }
    >
      <span className="spot-switch-track" aria-hidden="true">
        <span className="spot-switch-thumb" />
      </span>
      What's built in?
    </button>
  );
}

/** The Features menu's switch: only on a site with spotting on. */
export function MenuSpotSwitch(props: Parameters<typeof SpotSwitch>[0]) {
  return useSpottingAvailable() ? <SpotSwitch {...props} /> : null;
}

/**
 * The spotting layer, while `?spot=1` is on a page of a site that has it,
 * and the page isn't being edited. It's beside the page's parts, outside
 * their editors.
 */
export function SpotHost({ editing }: { editing: boolean }) {
  const [on, set] = useSpotting();
  const available = useSpottingAvailable();
  const hydrated = useHydrated();
  if (!available || !on || !hydrated || editing) return null;
  return (
    <Suspense fallback={null}>
      <Layer
        onClose={() => {
          set(false);
          focusOpener();
        }}
      />
    </Suspense>
  );
}
