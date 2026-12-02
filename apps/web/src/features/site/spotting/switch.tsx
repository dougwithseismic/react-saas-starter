/*
 * "What's built in?" (PRD 106): a switch in the footer and the Features
 * menu that turns Feature spotting on, and the host that loads the
 * spotting layer only once it's on. The layer is its own chunk, so a
 * page's first load carries none of it.
 */
import { lazy, Suspense } from "react";
import { useHydrated } from "../../../lib/ssr";
import { useEditing } from "../kit/editable";
import { useSpotting } from "./state";
import "./switch.css";

const Layer = lazy(() => import("./layer"));

export function SpotSwitch({
  className,
  label = "What's built in?",
}: {
  className?: string;
  label?: string;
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
      onClick={editing ? undefined : () => set(!on)}
    >
      <span className="spot-switch-track" aria-hidden="true">
        <span className="spot-switch-thumb" />
      </span>
      {label}
    </button>
  );
}

/** The spotting layer, while `?spot=1` is on a page of the site. */
export function SpotHost() {
  const [on, set] = useSpotting();
  const hydrated = useHydrated();
  const editing = useEditing();
  if (!on || !hydrated || editing) return null;
  return (
    <Suspense fallback={null}>
      <Layer onClose={() => set(false)} />
    </Suspense>
  );
}
