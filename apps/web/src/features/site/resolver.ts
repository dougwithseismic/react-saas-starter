/*
 * Every block a page can hold, by the name pages store: the layout primitives
 * (PRD 23), the site's section blocks (PRD 21), the split-test blocks
 * (PRD 22), the Locked block with a paywall's own blocks (PRD 94), and the
 * Countdown and an in-place overlay's spot (PRD 95), and a component's
 * instance (PRD 78). The public renderer and both editors resolve these.
 */
import type { Resolver } from "@craftjs/core";
import { SplitArm, SplitTest } from "../experiments/split-test";
import { Countdown } from "./blocks/countdown";
import { ComponentInstance } from "./component-instance";
import { InPlaceOverlay } from "./overlays/in-place";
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
  // Overlay starters (PRD 95): the Countdown, and where an in-place
  // overlay stands on a page.
  Countdown,
  InPlaceOverlay,
  // An instance of a reusable component (PRD 78): drawn in the editors;
  // the server expands it into plain layers for visitors.
  ComponentInstance,
} as Resolver;
