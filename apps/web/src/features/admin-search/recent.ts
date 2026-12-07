/**
 * The command bar's recent places (PRD 139): the last eight this person
 * opened from it, shown first while the box is empty. Kept in this browser
 * for the person who opened them, and never a record that names someone.
 */
import {
  type AdminSearchHit,
  type AdminSearchKind,
  adminSearchPeopleKinds,
} from "@repo/contracts";
import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { PlaceKind } from "./registry";

export const recentLimit = 8;

/** A record's id among the recents, and its row's value in the bar. */
export const recordId = (hit: Pick<AdminSearchHit, "kind" | "id">) =>
  `record:${hit.kind}:${hit.id}`;

export type Recent = {
  id: string;
  kind: PlaceKind | AdminSearchKind;
  label: string;
  /** Where it is, as the bar showed it. */
  detail: string;
  href: string;
  /** The sidebar section it's under, to hide it from a role that can't open it. */
  section: string;
  /** It makes something: hidden from read-only accounts. */
  writes?: boolean;
};

type RecentState = {
  /** Whose recent places these are: another sign-in starts afresh. */
  owner: string | null;
  recents: Recent[];
  remember: (owner: string, recent: Recent) => void;
  forget: () => void;
};

/** Whether a place may be kept: records that name people never are. */
function keeps(kind: Recent["kind"]) {
  return !(adminSearchPeopleKinds as readonly string[]).includes(kind);
}

export const useRecentStore = create<RecentState>()(
  persist(
    (set) => ({
      owner: null,
      recents: [],
      remember: (owner, recent) =>
        set((state) => {
          if (!keeps(recent.kind)) return state;
          const earlier = state.owner === owner ? state.recents : [];
          return {
            owner,
            recents: [
              recent,
              ...earlier.filter((known) => known.id !== recent.id),
            ].slice(0, recentLimit),
          };
        }),
      forget: () => set({ owner: null, recents: [] }),
    }),
    { name: "admin-search-recent", version: 1 },
  ),
);

/** This person's recent places that their role still opens. */
export function recentsFor(
  state: Pick<RecentState, "owner" | "recents">,
  owner: string | null | undefined,
  opens: (recent: Recent) => boolean,
): Recent[] {
  if (!owner || state.owner !== owner) return [];
  return state.recents.filter((recent) => keeps(recent.kind) && opens(recent));
}
