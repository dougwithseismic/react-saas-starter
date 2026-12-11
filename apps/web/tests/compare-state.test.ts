/*
 * Unit tests for ScaledPreviewFrame math and Experiment compare pure state
 * helpers (PRD 161).
 */
import type { ExperimentVariant, PageSummary } from "@repo/contracts";
import { describe, expect, it } from "vitest";
import {
  deviceWidth,
  pickVariantPatch,
  resolveCompareWidth,
  resolveHostPages,
  resolvePreviewTarget,
  resolveVariantPair,
  swapVariantsPatch,
  variantPreviewSrc,
} from "../src/features/experiments/compare-state";
import { computeFrameScale } from "../src/features/preview/scaled-frame";

const variant = (key: string, name: string): ExperimentVariant => ({
  id: `var_${key}`,
  key,
  name,
  weight: 50,
  content: null,
  changed: key !== "a",
  changeCount: key === "a" ? 0 : 1,
  changes: [],
  stale: false,
});

describe("computeFrameScale", () => {
  it("scales down wide viewports to fit narrow containers", () => {
    const layout = computeFrameScale(720, 600, 1440);
    expect(layout.scale).toBe(0.5);
    expect(layout.left).toBe(0);
    expect(layout.height).toBe(1200);
  });

  it("centers narrow viewports at 1x scale without upscaling", () => {
    const layout = computeFrameScale(790, 600, 390);
    expect(layout.scale).toBe(1);
    expect(layout.left).toBe(200);
    expect(layout.height).toBe(600);
  });

  it("guards zero dimensions safely", () => {
    expect(computeFrameScale(0, 500, 1440)).toEqual({
      scale: 1,
      left: 0,
      height: 500,
    });
  });
});

describe("experiment compare state helpers", () => {
  const variants = [
    variant("a", "Control"),
    variant("b", "Variant B"),
    variant("c", "Variant C"),
  ];

  it("resolves width from explicit px, legacy device param, or desktop default", () => {
    expect(deviceWidth("mobile")).toBe(390);
    expect(deviceWidth(undefined)).toBeUndefined();
    expect(resolveCompareWidth({ width: 768, device: "mobile" })).toBe(768);
    expect(resolveCompareWidth({ device: "mobile" })).toBe(390);
    expect(resolveCompareWidth({})).toBe(1280);
  });

  it("resolves distinct left and right variants", () => {
    expect(resolveVariantPair(variants, {})).toEqual({
      first: variants[0],
      second: variants[1],
    });
    expect(resolveVariantPair(variants, { left: "b", right: "b" })).toEqual({
      first: variants[1],
      second: variants[0],
    });
    expect(resolveVariantPair(variants, { left: "c", right: "a" })).toEqual({
      first: variants[2],
      second: variants[0],
    });
  });

  it("swaps sides cleanly when picking the opposite arm or clicking swap", () => {
    expect(pickVariantPatch("left", "b", "a", "b")).toEqual({
      left: "b",
      right: "a",
    });
    expect(pickVariantPatch("right", "a", "a", "b")).toEqual({
      right: "a",
      left: "b",
    });
    expect(pickVariantPatch("left", "c", "a", "b")).toEqual({ left: "c" });
    expect(swapVariantsPatch("a", "b")).toEqual({ left: "b", right: "a" });
  });

  it("builds encoded variant preview URLs", () => {
    expect(variantPreviewSrc("/pricing", "exp 1", "b")).toBe(
      "/pricing?experiment=exp%201&variant=b",
    );
  });

  it("orders published host pages with Home first", () => {
    const pages = [
      { id: "1", slug: "site-header", title: "Header", status: "published" },
      { id: "2", slug: "pricing", title: "Pricing", status: "published" },
      { id: "3", slug: "about", title: "About", status: "draft" },
      { id: "4", slug: "home", title: "Home", status: "published" },
    ] as PageSummary[];
    expect(resolveHostPages(pages).map((p) => p.slug)).toEqual([
      "home",
      "pricing",
    ]);
  });

  it("resolves preview paths for product, site-wide, and normal page tests", () => {
    expect(
      resolvePreviewTarget({
        experiment: { pageId: "p1", productId: "prod_1" },
        everywhere: false,
        productSlug: "starter-kit",
        activeHost: null,
        fallbackPath: "/store/product",
      }),
    ).toEqual({ previewPath: "/products/starter-kit", comparePageId: "p1" });

    expect(
      resolvePreviewTarget({
        experiment: { pageId: "p_header", productId: null },
        everywhere: true,
        productSlug: undefined,
        activeHost: { id: "p_home", slug: "home" },
        fallbackPath: "/site-header",
      }),
    ).toEqual({ previewPath: "/", comparePageId: "p_home" });
  });
});
