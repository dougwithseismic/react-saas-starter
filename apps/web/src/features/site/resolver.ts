/*
 * Every block a page can hold, by the name pages store: the layout primitives
 * (PRD 23), the site's section blocks (PRD 21) and the split-test blocks
 * (PRD 22). The public renderer and both editors resolve these.
 */
import type { Resolver } from "@craftjs/core";
import { SplitArm, SplitTest } from "../experiments/split-test";
import { primitives } from "./primitives";
import { siteResolver } from "./registry";

export const resolver = {
  ...primitives,
  ...siteResolver,
  SplitTest,
  SplitArm,
} as Resolver;
