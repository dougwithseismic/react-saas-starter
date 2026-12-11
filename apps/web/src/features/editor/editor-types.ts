import type { Resolver } from "@craftjs/core";
import type { PageContent, SiteLanguageCode } from "@repo/contracts";
import {
  type ComponentType,
  createContext,
  type ReactNode,
  useContext,
} from "react";
import type { Persist } from "./autosave";
import type { ComponentCanvas } from "./components/page-components";
import { layerRow } from "./layer-actions";

/**
 * Editing something other than the page's draft on its canvas: an
 * experiment's variant, or a reusable component's main (PRD 78), which
 * brings its own bar, actions and panels.
 */
export type VariantMode = {
  title: string;
  backLabel: string;
  back: () => Promise<void> | void;
  persist: Persist;
  /** After the title, instead of the page's address. */
  badge?: ReactNode;
  /** Under the top bar (a component's variants). */
  bar?: ReactNode;
  /** In the top bar, before Done (a component's History and Publish). */
  actions?: ReactNode;
  /** The right panel's: its title and panel with no layer selected, and what follows a layer's settings. */
  panels?: { title: string; page: ReactNode; layer?: ReactNode };
  /** Blocks Insert leaves out. */
  hide?: ReadonlySet<string>;
  /** Shown in Insert instead of its blocks (a variant adds no layers). */
  insert?: ReactNode;
  /** The draft as it is on the server, to put on the canvas. */
  reload?: () => Promise<{ content: PageContent; updatedAt: string }>;
  /** Presence and the soft lock, beating at `path`, over a `noun`. */
  presence?: { path: string; noun: string };
  /** What the save status says when it changed elsewhere. */
  conflict?: string;
  /** Said in place of "Saved", for what saves apart (an email's Styles). */
  saved?: ReactNode;
  /** Drawn as tall as it is, as the header and footer are. */
  fit?: boolean;
  /** A component's main that isn't a section: drawn at its own width. */
  main?: { width?: number };
  /** What Layers and the breadcrumb call the root, for "Page". */
  rootLabel?: string;
  /**
   * False: no components are made, placed or drawn here. A component's
   * canvas names it (and the variant shown, by name): what would hold it,
   * or nest too deep, can't go here (part B2).
   */
  components?: false | ComponentCanvas;
  /** Why layers can't be renamed or locked here, said when it's tried. */
  fixedLayers?: string;
  /** Rendered inside the editor, for what watches the canvas. */
  inside?: ReactNode;
  /**
   * A component's canvas: its states may be the whole component's (PRD 78,
   * part B), which the bar and the Style panel then share.
   */
  componentStates?: true;
  /**
   * The blocks this canvas is built from, in place of the site's: an
   * email's (PRD 146). Their Style panels come with them.
   */
  resolver?: Resolver;
  /**
   * The canvas's own frame (an email's): its width and the toolbar's
   * sizes and views, in place of the breakpoints and "viewing as".
   */
  canvas?: {
    viewport: CanvasFrame;
    toolbar: ReactNode;
    /** The frame's label, for the page's title. */
    title?: string;
    note?: ReactNode;
    /** Over the canvas (an event's email's Previewing bar, PRD 155). */
    banner?: ReactNode;
  };
  /** The top bar's middle, in place of the title. */
  center?: ReactNode;
  /** Styles' panel, in place of the site's styles. */
  styles?: ReactNode;
  /** More tabs after Styles (an email's Checks). */
  tabs?: { value: string; label: ReactNode; content: ReactNode }[];
  /** The tab it opens on: Layers unless told. */
  tab?: string;
  /** No Done: its own actions finish it (an email's Send or Save). */
  done?: false;
  /** Blocks that sit on the root, for the site's sections. */
  pageLevel?: ReadonlySet<string>;
  /** Why layers can't be grouped here, said when it's tried. */
  noGroup?: string;
  /** Why a layer stays as it is (an email's footer), or null. */
  kept?: (id: string) => string | null;
  /**
   * Pinned comments on this canvas, kept under this key (an email's,
   * PRD 146 part C), as a page's draft has them.
   */
  comments?: string;
  /**
   * Nothing on the canvas changes (a sent email, or a viewer): it's shut,
   * and the panels stay to read.
   */
  readOnly?: boolean;
};

/** The frame the canvas draws: its width and the icon by its label. */
export type CanvasFrame = {
  width: number;
  icon: ComponentType<{ className?: string }>;
};

/** What a variant's own controls reach of the editor around them. */
export type VariantChrome = {
  /** Saves what's on the canvas now. */
  save: () => Promise<void>;
  /** Puts the draft as it is on the server on the canvas. */
  reload: () => Promise<void>;
  /** Nothing on the canvas is waiting to be saved. */
  saved: boolean;
  /** The left panel's tab, and a way to show another. */
  tab: string;
  setTab: (tab: string) => void;
  /**
   * On a screen too narrow for it, shows a panel as a sheet over the
   * canvas (`left` below 810px, `right` below 1024px), or closes it.
   */
  sheet: (side: PanelSheet) => void;
};

/** A panel shown as a sheet on a narrow screen. */
export type PanelSheet = "left" | "right" | null;

/** The keys a read-only canvas still takes: none of them changes it. */
export const shutKeys = new Set<string>([
  "selectPrevious",
  "selectNext",
  "selectChild",
  "selectParent",
  "copyStyle",
]);
/** Where each panel is hidden for want of room. */
export const sheetQuery = {
  left: "(max-width: 809px)",
  right: "(max-width: 1023px)",
} as const;
export const narrow = (side: Exclude<PanelSheet, null>) =>
  typeof window !== "undefined" &&
  !!window.matchMedia?.(sheetQuery[side]).matches;

export const VariantChromeContext = createContext<VariantChrome | null>(null);
export const useVariantChrome = () =>
  useContext(VariantChromeContext) as VariantChrome;

/** Editing a page's translation into another language (PRD 54). */
export type TranslationMode = {
  language: SiteLanguageCode;
  persist: Persist;
  /**
   * An overlay's own settings (PRD 88, part C): its translation is drawn
   * with them, as the site shows it, whatever its copy kept.
   */
  overlay?: unknown;
  // Set when a newer draft was saved elsewhere: loads it onto the canvas.
  reload?: () => void;
  /**
   * The draft as it is on the server, for the save status's Reload after a
   * save was refused because it changed elsewhere.
   */
  latest: () => Promise<{ content: PageContent; updatedAt: string }>;
};

/** The page editor's handle on its canvas's zoom (PRD 77, part A). */
export type CanvasView = {
  /** The zoom it draws at, or is about to, in percent. */
  percent: () => number;
  /** Zooms around a point on screen (the canvas's middle by default). */
  zoom: (next: number | "fit", at?: { x: number; y: number }) => void;
};

/** Focus follows the selection in Layers, once its row is drawn. */
export function focusLayerRow(id: string | undefined) {
  if (!id) return;
  requestAnimationFrame(() =>
    requestAnimationFrame(() => layerRow(id)?.focus()),
  );
}

/**
 * The page's history (PRD 81, part A), over the editor. The canvas is saved
 * before it opens and before a restore, and a restored draft replaces it.
 */
