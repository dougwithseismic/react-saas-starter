/*
 * Every block a page can hold, by the name pages store: the layout primitives
 * (PRD 23), the site's section blocks (PRD 21), the split-test blocks
 * (PRD 22) and the Locked block with a paywall's own blocks (PRD 94). The
 * public renderer and both editors resolve these.
 */
import type { Resolver } from "@craftjs/core";
import { SplitArm, SplitTest } from "../experiments/split-test";
import { PaywallPlans, PaywallSignIn, PaywallWhy } from "./paywall/blocks";
import { Locked } from "./paywall/locked";
import { primitives } from "./primitives";
import { siteResolver } from "./registry";

export const resolver = {
  ...primitives,
  ...siteResolver,
  SplitTest,
  SplitArm,
  Locked,
  PaywallPlans,
  PaywallSignIn,
  PaywallWhy,
} as Resolver;
