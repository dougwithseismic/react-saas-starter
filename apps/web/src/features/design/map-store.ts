/*
 * Where an admin moved the page map's cards (PRD 107, part B), and the
 * whole-product Map's nodes and view (part C): a UI preference, kept in
 * this browser per admin and map, never sent anywhere. A map lays every
 * card out itself; a moved card keeps its place until Reset layout. The
 * fifty maps used last are kept.
 */
import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { View } from "./canvas";
import type { Point } from "./map-layout";
import type { MapScope } from "./search";

type Layout = { at: number; moved: Record<string, Point>; view?: View };
type MapState = {
  layouts: Record<string, Layout>;
  move: (key: string, id: string, at: Point) => void;
  /** Where the view was left (the Map opens there again). */
  look: (key: string, view: View) => void;
  /** Puts every card back; a kept view stays. */
  reset: (key: string) => void;
};

const kept = 50;
const none: Record<string, Point> = {};

/** One admin's map of one page: `${userId}|${page}`. */
export const mapKey = (userId: string | undefined, page: string) =>
  `${userId ?? "anyone"}|${page}`;

/** One admin's whole-product Map of one scope. */
export const graphKey = (userId: string | undefined, scope?: MapScope) =>
  mapKey(userId, `graph:${scope ?? "all"}`);

/** The layouts with `key`'s changed and used now, the oldest past fifty gone. */
function touch(
  layouts: Record<string, Layout>,
  key: string,
  change: Partial<Layout>,
) {
  const next = {
    ...layouts,
    [key]: { moved: none, ...layouts[key], ...change, at: Date.now() },
  };
  const keys = Object.keys(next);
  if (keys.length > kept)
    for (const old of keys
      .sort((a, b) => (next[a]?.at ?? 0) - (next[b]?.at ?? 0))
      .slice(0, keys.length - kept))
      delete next[old];
  return { layouts: next };
}

export const useMapStore = create<MapState>()(
  persist(
    (set) => ({
      layouts: {},
      move: (key, id, point) =>
        set((state) =>
          touch(state.layouts, key, {
            moved: {
              ...state.layouts[key]?.moved,
              [id]: { x: Math.round(point.x), y: Math.round(point.y) },
            },
          }),
        ),
      look: (key, view) =>
        set((state) =>
          touch(state.layouts, key, {
            view: {
              x: Math.round(view.x),
              y: Math.round(view.y),
              zoom: Math.round(view.zoom * 100) / 100,
            },
          }),
        ),
      reset: (key) =>
        set((state) => {
          const { [key]: layout, ...rest } = state.layouts;
          if (!layout?.view) return { layouts: rest };
          return { layouts: { ...rest, [key]: { ...layout, moved: none } } };
        }),
    }),
    { name: "design-map", version: 1 },
  ),
);

/** The cards moved on one map. */
export function useMoved(key: string) {
  return useMapStore((state) => state.layouts[key]?.moved ?? none);
}
