/*
 * The blocks visitors' pages draw with. The layout primitives, the nav and
 * footer, and the blocks that hold others (split tests, paywalls, in-place
 * overlays, components' instances, blocks from code) load with the page.
 * Every other block's file loads once a page holds one of its blocks, so a
 * marketing page doesn't download the store's, the courses' or the
 * community's code. A page's loader calls preloadBlocks with what it fetched
 * before anything renders, so the server render, hydration and navigations
 * draw at once, as before; a block nothing preloaded waits for its file.
 * One whose file fails to load draws nothing, and asks for it again when
 * it's next drawn, rather than taking the page down.
 *
 * The editors keep resolver.ts: their blocks carry the Style panels' schemas.
 * tests/visitor-resolver.test.tsx holds the two to the same blocks.
 */
import type { Resolver } from "@craftjs/core";
import { createElement, Suspense, use } from "react";
import { Optional } from "../../components/optional";
import { AppBlock } from "../app-blocks/block";
import { SplitArm, SplitTest } from "../experiments/split-test";
import {
  type Block,
  BlockFileError,
  blockFiles,
  loaded,
  loaders,
} from "./block-files";
import { Countdown } from "./blocks/countdown";
import { SiteFooter, SiteNav } from "./blocks/global";
import { ComponentInstance } from "./component-instance";
import { InPlaceOverlay } from "./overlays/in-place";
import { PaywallPlans, PaywallSignIn, PaywallWhy } from "./paywall/blocks";
import { Locked } from "./paywall/locked";
import { primitives } from "./primitives";
// The site's tokens and faces (Geist, Geist Mono and Tanker).
import "./kit/site.css";

const isBlockFileError = (error: unknown) => error instanceof BlockFileError;

/** Draws a block, waiting for its file if nothing preloaded it. */
function Loaded({ name, props }: { name: string; props: object }) {
  let block = loaded.get(name);
  if (!block) {
    use(loaders.get(name)?.() ?? Promise.resolve());
    block = loaded.get(name) as Block;
  }
  return createElement(block, props as never);
}

/**
 * Stands in for a block. Craft reads a block's settings (`craft`) as it
 * reads the page, which preloading has already loaded. A block that has to
 * wait (in a form or overlay fetched later) waits alone, drawing nothing,
 * rather than the whole page. A file that fails draws nothing too; an error
 * in the block itself goes on to the page's boundary, as it did before.
 */
function lazyBlock(name: string): Block {
  function LazyBlock(props: object) {
    return (
      <Optional catches={isBlockFileError}>
        <Suspense fallback={null}>
          <Loaded name={name} props={props} />
        </Suspense>
      </Optional>
    );
  }
  LazyBlock.displayName = name;
  Object.defineProperty(LazyBlock, "craft", {
    get: () => loaded.get(name)?.craft ?? { displayName: name, props: {} },
  });
  return LazyBlock as Block;
}

export const visitorResolver = {
  ...primitives,
  SiteNav,
  SiteFooter,
  ...Object.fromEntries(
    blockFiles.flatMap(([names]) =>
      names.map((name) => [name, lazyBlock(name)]),
    ),
  ),
  SplitTest,
  SplitArm,
  Locked,
  PaywallPlans,
  PaywallSignIn,
  PaywallWhy,
  Countdown,
  InPlaceOverlay,
  ComponentInstance,
  AppBlock,
} as Resolver;
