/*
 * The Map's remembered layout (PRD 107, part C): where an admin dragged
 * nodes, and where they left the zoom and pan, for each scope (the Map
 * lays out everything, the site or the app differently). A UI preference,
 * kept in this browser per admin and never sent anywhere, like the page
 * map's moved cards (map-store.ts). The thirty Maps used last are kept.
 */
import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { View } from "./canvas";
import type { Point } from "./map-layout";
import type { MapScope } from "./search";

type Layout = { at: number; moved: Record<string, Point>; view?: View };
type GraphState = {
  people: Record<string, Layout>;
  move: (who: string, id: string, at: Point) => void;
  look: (who: string, view: View) => void;
  /** Puts every node back; the view stays where it is. */
  reset: (who: string) => void;
};

const kept = 30;
const none: Record<string, Point> = {};

/** One admin's Map of one scope. */
export const graphKey = (userId: string | undefined, scope?: MapScope) =>
  `${userId ?? "anyone"}|${scope ?? "all"}`;

function keep(people: Record<string, Layout>) {
  const keys = Object.keys(people);
  if (keys.length <= kept) return people;
  const next = { ...people };
  for (const old of keys
    .sort((a, b) => (next[a]?.at ?? 0) - (next[b]?.at ?? 0))
    .slice(0, keys.length - kept))
    delete next[old];
  return next;
}

export const useGraphStore = create<GraphState>()(
  persist(
    (set) => ({
      people: {},
      move: (who, id, point) =>
        set((state) => {
          const layout = state.people[who];
          return {
            people: keep({
              ...state.people,
              [who]: {
                ...layout,
                at: Date.now(),
                moved: {
                  ...layout?.moved,
                  [id]: { x: Math.round(point.x), y: Math.round(point.y) },
                },
              },
            }),
          };
        }),
      look: (who, view) =>
        set((state) => ({
          people: keep({
            ...state.people,
            [who]: {
              moved: state.people[who]?.moved ?? {},
              at: Date.now(),
              view: {
                x: Math.round(view.x),
                y: Math.round(view.y),
                zoom: Math.round(view.zoom * 100) / 100,
              },
            },
          }),
        })),
      reset: (who) =>
        set((state) => {
          const layout = state.people[who];
          if (!layout) return state;
          return {
            people: { ...state.people, [who]: { ...layout, moved: {} } },
          };
        }),
    }),
    { name: "design-graph", version: 1 },
  ),
);

/** The nodes one admin moved on the Map. */
export function useGraphMoved(who: string) {
  return useGraphStore((state) => state.people[who]?.moved ?? none);
}
