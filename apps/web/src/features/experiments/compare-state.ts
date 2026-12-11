/*
 * Pure state, URL resolution, and synchronized scroll controller for
 * Experiment variant comparison (PRD 161).
 */
import {
  type Experiment,
  type ExperimentVariant,
  homeSlug,
  type PageSummary,
  pageHasAddress,
  pagePath,
  productPath,
} from "@repo/contracts";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { compareWidths } from "../design/compare/search";
import { scrollLink } from "../design/compare/state";

const [phoneWidth, , desktopWidth] = compareWidths;

/** Older links name a device rather than a pixel width. */
export function deviceWidth(device: "mobile" | undefined): number | undefined {
  return device === "mobile" ? phoneWidth : undefined;
}

/** Resolves the active comparison viewport width from URL search params. */
export function resolveCompareWidth(search: {
  width?: number;
  device?: "mobile";
}): number {
  return search.width ?? deviceWidth(search.device) ?? desktopWidth;
}

/** A variant preview URL on its rendered page path. */
export function variantPreviewSrc(
  path: string,
  experimentId: string,
  variantKey: string,
): string {
  return `${path}?experiment=${encodeURIComponent(experimentId)}&variant=${encodeURIComponent(variantKey)}`;
}

/** Resolves the left and right variants shown, ensuring two distinct arms. */
export function resolveVariantPair(
  variants: ExperimentVariant[],
  search: { left?: string; right?: string },
): {
  first: ExperimentVariant | undefined;
  second: ExperimentVariant | undefined;
} {
  const first =
    variants.find((variant) => variant.key === search.left) ?? variants[0];
  const second =
    variants.find(
      (variant) => variant.key === search.right && variant.key !== first?.key,
    ) ?? variants.find((variant) => variant.key !== first?.key);
  return { first, second };
}

/** Picking the variant already shown on the other side swaps both sides. */
export function pickVariantPatch(
  side: "left" | "right",
  key: string,
  firstKey: string | undefined,
  secondKey: string | undefined,
): { left?: string; right?: string } {
  if (side === "left") {
    return key === secondKey ? { left: key, right: firstKey } : { left: key };
  }
  return key === firstKey ? { right: key, left: secondKey } : { right: key };
}

/** Swaps left and right variant keys. */
export function swapVariantsPatch(
  firstKey: string | undefined,
  secondKey: string | undefined,
): { left?: string; right?: string } {
  if (!firstKey || !secondKey) return {};
  return { left: secondKey, right: firstKey };
}

/** Published host pages eligible for previewing site-wide header/footer tests. */
export function resolveHostPages(pages: PageSummary[]): PageSummary[] {
  return pages
    .filter((each) => each.status === "published" && pageHasAddress(each.slug))
    .sort(
      (a, b) =>
        Number(b.slug === homeSlug) - Number(a.slug === homeSlug) ||
        a.title.localeCompare(b.title),
    );
}

/** Resolves the real preview URL path and page ID for any experiment kind. */
export function resolvePreviewTarget({
  experiment,
  everywhere,
  productSlug,
  activeHost,
  fallbackPath,
}: {
  experiment: Pick<Experiment, "pageId" | "productId">;
  everywhere: boolean;
  productSlug: string | undefined;
  activeHost: Pick<PageSummary, "id" | "slug"> | null;
  fallbackPath: string;
}): { previewPath: string; comparePageId: string } {
  const previewPath =
    experiment.productId && productSlug
      ? productPath(productSlug)
      : everywhere && activeHost
        ? pagePath(activeHost.slug)
        : fallbackPath;
  const comparePageId =
    everywhere && activeHost ? activeHost.id : experiment.pageId;
  return { previewPath, comparePageId };
}

/**
 * Synchronizes vertical scroll between two preview iframes with deterministic
 * cleanup whenever either iframe reloads or unmounts.
 */
export function useSyncedFrames(synced: boolean) {
  const syncedRef = useRef(synced);
  syncedRef.current = synced;

  const frames = useRef<[HTMLIFrameElement | null, HTMLIFrameElement | null]>([
    null,
    null,
  ]);
  const cleanups = useRef<[(() => void) | null, (() => void) | null]>([
    null,
    null,
  ]);
  const [link] = useState(scrollLink);

  const detach = useCallback((index: 0 | 1) => {
    cleanups.current[index]?.();
    cleanups.current[index] = null;
  }, []);

  const bindScroll = useCallback(
    (index: 0 | 1, frame: HTMLIFrameElement) => {
      detach(index);
      let view: Window | null = null;
      try {
        view = frame.contentWindow;
      } catch {
        return;
      }
      if (!view) return;
      const onScroll = () => {
        if (!view) return;
        const y = link.moved(index, view.scrollY);
        if (y === null || !syncedRef.current) return;
        const other = index === 0 ? 1 : 0;
        const target = frames.current[other]?.contentWindow;
        if (target) link.place(other, target, y);
      };
      view.addEventListener("scroll", onScroll, { passive: true });
      cleanups.current[index] = () => {
        try {
          view?.removeEventListener("scroll", onScroll);
        } catch {
          // Frame window already navigated away or closed.
        }
      };
    },
    [detach, link],
  );

  const setFrame = useCallback(
    (index: 0 | 1) => (frame: HTMLIFrameElement | null) => {
      frames.current[index] = frame;
      if (!frame) detach(index);
    },
    [detach],
  );

  const onFrameLoad = useCallback(
    (index: 0 | 1) => (frame: HTMLIFrameElement) => {
      frames.current[index] = frame;
      bindScroll(index, frame);
    },
    [bindScroll],
  );

  useEffect(
    () => () => {
      detach(0);
      detach(1);
    },
    [detach],
  );

  const leftRef = useMemo(() => setFrame(0), [setFrame]);
  const rightRef = useMemo(() => setFrame(1), [setFrame]);
  const onLeftLoad = useMemo(() => onFrameLoad(0), [onFrameLoad]);
  const onRightLoad = useMemo(() => onFrameLoad(1), [onFrameLoad]);

  return {
    leftRef,
    rightRef,
    onLeftLoad,
    onRightLoad,
  };
}
