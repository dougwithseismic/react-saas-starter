/*
 * The workshop's entries (PRD 108, part A), as the component view and its
 * frame both read them. A UI kit export's states come from its workshop
 * file (`@repo/ui/workshops`); a site block's need no file: `default` is
 * what the editor's Insert tab drops in, `example` the block catalogue's
 * example where it has one, and `empty` the schema's defaults. A feature
 * component's (part C1) come from its own file, through `entryFor` in
 * entry.ts, so what draws none doesn't load them.
 */
import {
  type ImportBlockName,
  importBlocks,
  type PageComponentName,
  pageComponentNames,
  type SiteBlockName,
  type SiteStyles,
  siteBlockNames,
} from "@repo/contracts";
import { type Workshop, workshopWidths } from "@repo/ui/workshop";
import { uiWorkshopFor } from "@repo/ui/workshops";
import { defaultStringifySearch } from "@tanstack/react-router";
import { type WorkshopFrameSearch, workshopFramePath } from "./search";

export type WorkshopEntry = {
  id: string;
  kind: "ui" | "block" | "feature";
  /** The export or block name. */
  name: string;
  /** UI kit: the export whose workshop draws this one, when it's a part. */
  owner?: string;
  /** UI kit and feature components: the workshop itself. */
  workshop?: Workshop;
  states: readonly string[];
  widths: readonly number[];
  /** Draws outside the flow: each state gets its own frame, this tall at least. */
  minHeight?: number;
};

const blockNames: readonly string[] = pageComponentNames;
const sectionNames: readonly string[] = siteBlockNames;

export function isBlockName(name: string): name is PageComponentName {
  return blockNames.includes(name);
}

/** One of the site's section blocks, which the Insert tab drops in with content. */
export function isSectionBlock(name: string): name is SiteBlockName {
  return sectionNames.includes(name);
}

export function isCatalogueBlock(name: string): name is ImportBlockName {
  return Object.hasOwn(importBlocks, name);
}

/** A site block's states. A basic block starts with no props: its default is empty. */
export function blockStates(name: string): string[] {
  const catalogue = isCatalogueBlock(name);
  return [
    "default",
    ...(catalogue ? ["example"] : []),
    ...(catalogue || isSectionBlock(name) ? ["empty"] : []),
  ];
}

/**
 * What the workshop draws for a UI kit component's or site block's id, or
 * null when it has none. `entryFor` (entry.ts) takes feature components too.
 */
export function workshopEntry(id: string): WorkshopEntry | null {
  const [kind, name = ""] = id.split(/:(.*)/);
  if (kind === "ui") {
    const found = uiWorkshopFor(name);
    if (!found) return null;
    return {
      id,
      kind,
      name,
      owner: found.name === name ? undefined : found.name,
      workshop: found.workshop,
      states: found.workshop.stateNames,
      widths: found.workshop.widths,
      minHeight: found.workshop.minHeight,
    };
  }
  if (kind === "block" && isBlockName(name))
    return {
      id,
      kind,
      name,
      states: blockStates(name),
      widths: workshopWidths,
    };
  return null;
}

/** A frame's address: the workshop's, or `path` (the UI kit's public one). */
export function frameSrc(
  search: WorkshopFrameSearch,
  path: string = workshopFramePath,
) {
  return `${path}${defaultStringifySearch(search)}`;
}

/** A page's draft in a frame (PRD 107, part B), or one block of it. */
export function draftFrameSrc(page: string, node?: string) {
  return frameSrc({ id: "", page, node });
}

/**
 * What a frame tells the view around it: its height once it's drawn, a
 * state's name clicked, or (for a page's draft) why it couldn't be drawn.
 */
export type FrameMessage =
  | { source: "workshop"; type: "size"; height: number }
  | { source: "workshop"; type: "focus"; state: string }
  | { source: "workshop"; type: "error"; message: string }
  // Explore (PRD 109): the screenshot asked for, or null when it failed.
  | { source: "workshop"; type: "captured"; id: string; image: Blob | null };

/**
 * A snapshot to take (snapshots.ts): the state, as a frame `width` by
 * `height` draws it, captured at `scale` down to `crop` px.
 */
export type SnapshotJob = {
  id: string;
  state: string;
  theme: "light" | "dark";
  width: number;
  height: number;
  crop: number;
  scale: number;
};

/** What the snapshot renderer and the view say to each other. */
export type RendererMessage =
  | { source: "workshop"; type: "renderer-ready" }
  | { source: "workshop"; type: "render"; key: string; job: SnapshotJob }
  | {
      source: "workshop";
      type: "rendered";
      key: string;
      /** Null when it couldn't be drawn or captured. */
      image: Blob | null;
      /** The height drawn, as a frame would report it, and the height captured. */
      height: number;
      captured: number;
    };

/** Explore asks a frame for a screenshot of what it draws (PRD 109). */
export type CaptureMessage = {
  source: "workshop";
  type: "capture";
  id: string;
};

/** What the view tells its frames: the theme and a site block's page background. */
export type ViewMessage = {
  source: "workshop";
  type: "view";
  theme: "light" | "dark";
  bg?: string;
};

export function isWorkshopMessage<T extends { source: "workshop" }>(
  data: unknown,
): data is T {
  return (
    typeof data === "object" &&
    data !== null &&
    (data as { source?: unknown }).source === "workshop"
  );
}

/** A token the view changed (PRD 108, part B), and the theme it's for. */
export type LiveToken = {
  /** `all` for a token with one value; `light` or `dark` for one with two. */
  scope: "all" | "light" | "dark";
  name: string;
  value: string;
};

/**
 * What the view tells its frames as props and tokens are edited (PRD 108,
 * part B): the focused state's changed props, the app tokens changed, and
 * for a site block the site's styles with its token edits.
 */
export type LiveMessage = {
  source: "workshop";
  type: "live";
  /**
   * `fields`: the props a UI kit or feature component's panel edits beyond
   * the state's own (its declared simple props). A frame applies nothing
   * else.
   */
  props?: { state: string; patch: Record<string, unknown>; fields?: string[] };
  tokens: LiveToken[];
  site?: SiteStyles;
};
