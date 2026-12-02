/*
 * Where an admin moved the page map's cards (PRD 107, part B): a UI
 * preference, kept in this browser per admin and page, never sent anywhere.
 * The map lays every card out itself; a moved card keeps its place until
 * Reset layout. The fifty pages moved on last are kept.
 */
import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { Point } from "./map-layout";

type Layout = { at: number; moved: Record<string, Point> };
type MapState = {
  layouts: Record<string, Layout>;
  move: (key: string, id: string, at: Point) => void;
  reset: (key: string) => void;
};

const kept = 50;
const none: Record<string, Point> = {};

/** One admin's map of one page: `${userId}|${page}`. */
export const mapKey = (userId: string | undefined, page: string) =>
  `${userId ?? "anyone"}|${page}`;

export const useMapStore = create<MapState>()(
  persist(
    (set) => ({
      layouts: {},
      move: (key, id, point) =>
        set((state) => {
          const layout = state.layouts[key];
          const next = {
            ...state.layouts,
            [key]: {
              at: Date.now(),
              moved: {
                ...layout?.moved,
                [id]: { x: Math.round(point.x), y: Math.round(point.y) },
              },
            },
          };
          const keys = Object.keys(next);
          if (keys.length > kept)
            for (const old of keys
              .sort((a, b) => (next[a]?.at ?? 0) - (next[b]?.at ?? 0))
              .slice(0, keys.length - kept))
              delete next[old];
          return { layouts: next };
        }),
      reset: (key) =>
        set((state) => {
          const { [key]: _, ...rest } = state.layouts;
          return { layouts: rest };
        }),
    }),
    { name: "design-map", version: 1 },
  ),
);

/** The cards moved on one map. */
export function useMoved(key: string) {
  return useMapStore((state) => state.layouts[key]?.moved ?? none);
}
