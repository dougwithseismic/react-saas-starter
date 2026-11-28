// Section presets (PRD 23): each turns a site block's props into a tree of
// layout primitives. buildContent and the editor's Insert tab expand a block
// through its preset; blocks without one stay whole (the interactive ones).
import type { Preset } from "../build.js";
import { homePresets } from "./group-home.js";
import { pagesPresets } from "./group-pages.js";
import { pageHero } from "./page-hero.js";

export const presets: Partial<Record<string, Preset>> = {
  PageHero: pageHero,
  ...homePresets,
  ...pagesPresets,
};
