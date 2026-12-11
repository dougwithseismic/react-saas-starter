/*
 * Designs (PRD 155, part C; PRD 156, part A2): the pages a source's items
 * are drawn with, read and changed the same way for each source. A
 * source's Designs tab and its items' Page design card take a `DesignKind`:
 * where its designs are, what its items are, and what they're drawn with.
 */
import {
  type DesignChosen,
  type DesignCreate,
  type DesignMade,
  type DesignSourceId,
  designMadeSchema,
  type SiteCourse,
  type SiteEvents,
  type SiteStore,
} from "@repo/contracts";
import type { QueryKey } from "@tanstack/react-query";
import type { z } from "zod";
import { api, post, remove } from "../../lib/api";
import { queryClient } from "../../lib/query-client";
import type { PageEditorSearch } from "../editor/search";

/** A design as each source's list has it. */
export type Design = {
  id: string;
  slug: string;
  title: string;
  published: boolean;
  isDefault: boolean;
  /** How many items chose it; `usersOf` names the first of them. */
  uses: number;
};
/** An item that chose a design: an event, a product, a category, a course. */
export type DesignUser = { id: string; title: string };
export type DesignList<D extends Design = Design> = {
  designs: D[];
  following: number;
  starters: { id: string; name: string; description: string }[];
};

/** A source's designs, the default first, and what changes them. */
export type DesignsApi<D extends Design, U extends DesignUser> = {
  options: {
    queryKey: QueryKey;
    queryFn: (context: { signal: AbortSignal }) => Promise<DesignList<D>>;
  };
  create: (input: DesignCreate) => Promise<DesignMade>;
  duplicate: (id: string) => Promise<DesignMade>;
  rename: (id: string, title: string) => Promise<DesignList<D>>;
  setDefault: (id: string) => Promise<DesignList<D>>;
  remove: (id: string) => Promise<{ moved: U[] }>;
};

export function designsApi<D extends Design, U extends DesignUser>(
  path: string,
  queryKey: QueryKey,
  schemas: {
    list: z.ZodType<DesignList<D>>;
    deleted: z.ZodType<{ moved: U[] }>;
  },
): DesignsApi<D, U> {
  const one = (id: string) => `${path}/${encodeURIComponent(id)}`;
  return {
    options: {
      queryKey,
      queryFn: ({ signal }) => api(path, schemas.list, signal),
    },
    create: (input) => post(path, designMadeSchema, input),
    duplicate: (id) => post(`${one(id)}/duplicate`, designMadeSchema),
    rename: (id, title) => post(one(id), schemas.list, { title }, "PATCH"),
    setDefault: (id) => post(`${one(id)}/default`, schemas.list, {}, "PUT"),
    remove: (id) => remove(one(id), schemas.deleted),
  };
}

/** What a design is drawn with: the item its fields are filled in with. */
export type DesignFill = {
  events?: SiteEvents;
  store?: SiteStore;
  course?: SiteCourse;
};

/**
 * A source's designs as its Designs tab and Page design card use them.
 * `useFill` and `useRefreshItems` are hooks: a tab or card keeps one kind
 * while it's mounted.
 */
export type DesignKind<
  D extends Design = Design,
  U extends DesignUser = DesignUser,
  Extra = undefined,
> = {
  source: DesignSourceId;
  api: DesignsApi<D, U>;
  /** An item's design, or null for the default. */
  choose: (
    itemId: string,
    designId: string | null,
    extra: Extra,
  ) => Promise<DesignChosen>;
  /** The items that chose a design, in the source's order. */
  usersOf: (design: D) => U[];
  /** What the delete dialog says beside an item: an event's day. */
  detailOf?: (user: U) => string;
  /** This item, or the next one, to draw the designs with. */
  useFill: (slug?: string) => DesignFill;
  /** Reads the source's items again after their designs change. */
  useRefreshItems: () => () => unknown;
  /** The page editor previewing an item: `?event=`, `?product=`, `?course=`. */
  previewing: (slug: string) => PageEditorSearch;
  /** An item's page, for Preview. */
  pathOf: (slug: string) => string;
  /** Names a new design might have: "Workshop, Conference". */
  examples: string;
  /** What the Designs tab adds: what else shows the default. */
  also?: string;
  /** What a saved choice says, when not "This product uses Grid now". */
  chosenText?: (chosen: DesignChosen, name: string) => string;
};

/** After a change: the designs, and the items whose design moved. */
export function useRefreshDesigns<D extends Design>(
  kind: Pick<DesignKind<D, DesignUser, never>, "api" | "useRefreshItems">,
) {
  const refreshItems = kind.useRefreshItems();
  return (list?: DesignList<D>) => {
    const { queryKey } = kind.api.options;
    if (list) queryClient.setQueryData(queryKey, list);
    else void queryClient.invalidateQueries({ queryKey });
    void refreshItems();
  };
}
