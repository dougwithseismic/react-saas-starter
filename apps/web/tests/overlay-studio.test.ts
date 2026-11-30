/*
 * The overlay studio's own rules (PRD 88, part A): the gallery's filters as
 * they read from the URL, the page an overlay is drawn over, the name a new
 * form takes, and which of a Form block's screens the canvas shows.
 */
import { defaultOverlaySettings, type PageSummary } from "@repo/contracts";
import { act, renderHook } from "@testing-library/react";
import { createElement, type ReactNode } from "react";
import { describe, expect, it } from "vitest";
import { overlayGallerySearch } from "../src/features/admin/search";
import { newFormName } from "../src/features/editor/form-place";
import { behindDefault } from "../src/features/editor/overlay-stage";
import {
  FormScreenScope,
  forgetFormScreens,
  useFormScreen,
} from "../src/features/site/kit/form-screen";

const page = (slug: string): PageSummary => ({
  id: `page-${slug}`,
  slug,
  title: slug,
  status: "published",
  hasUnpublishedChanges: false,
  publishedAt: "2026-11-01T00:00:00.000Z",
  updatedAt: "2026-11-01T00:00:00.000Z",
  updatedBy: null,
  draftedByAgent: false,
  passwordProtected: false,
  passwordFolder: null,
  importedFrom: null,
});

describe("the gallery's filters", () => {
  it("read a goal and a kind from the URL, and drop what they don't know", () => {
    expect(
      overlayGallerySearch.parse({ goal: "list", kind: "corner" }),
    ).toEqual({ goal: "list", kind: "corner" });
    expect(overlayGallerySearch.parse({ goal: "blank" }).goal).toBe("blank");
    expect(overlayGallerySearch.parse({ goal: "spam", kind: 3 })).toEqual({
      goal: undefined,
      kind: undefined,
    });
    expect(overlayGallerySearch.parse({})).toEqual({});
  });
});

describe("the page behind an overlay", () => {
  const pages = [
    page("pricing"),
    page("site-header"),
    page("overlays/other"),
    page("home"),
    page("blog/first"),
  ];

  it("is home unless the overlay shows only elsewhere", () => {
    const settings = defaultOverlaySettings("modal");
    expect(behindDefault(settings, pages)?.slug).toBe("home");
    expect(
      behindDefault(
        {
          ...settings,
          pages: { show: "only", include: ["/blog/*"], exclude: [] },
        },
        pages,
      )?.slug,
    ).toBe("blog/first");
  });

  it("is never a part or another overlay, and none when there are no pages", () => {
    const settings = defaultOverlaySettings("modal");
    expect(
      behindDefault(settings, [page("site-header"), page("overlays/other")]),
    ).toBeNull();
    expect(behindDefault(null, [page("pricing")])?.slug).toBe("pricing");
  });
});

describe("a new form's name", () => {
  it("is the overlay's own, or the page's with “form”", () => {
    expect(
      newFormName({ title: "Spring sale", slug: "overlays/spring-sale" }),
    ).toBe("Spring sale");
    expect(newFormName({ title: "Pricing", slug: "pricing" })).toBe(
      "Pricing form",
    );
    expect(newFormName({ title: "  ", slug: "pricing" })).toBe("New form");
    expect(newFormName(undefined)).toBe("New form");
    expect(newFormName({ title: "x".repeat(200), slug: "about" }).length).toBe(
      120,
    );
  });
});

describe("the screen a Form block shows on the canvas", () => {
  const on =
    (pageId: string | null) =>
    ({ children }: { children: ReactNode }) =>
      createElement(FormScreenScope.Provider, { value: pageId }, children);
  const shown = (pageId: string | null, nodeId: string) =>
    renderHook(() => useFormScreen(nodeId), { wrapper: on(pageId) });

  it("starts on the form and changes for that block alone", () => {
    const one = shown("page-a", "block-one");
    const two = shown("page-a", "block-two");
    expect(one.result.current[0]).toBe("form");
    act(() => one.result.current[1]("success"));
    expect(one.result.current[0]).toBe("success");
    expect(two.result.current[0]).toBe("form");
    act(() => one.result.current[1]("form"));
    expect(one.result.current[0]).toBe("form");
  });

  it("keeps each page's own, and forgets them as its editor closes", () => {
    // Starters share layer ids: another overlay's form-1, or the page
    // behind it, stays on its form.
    const here = shown("overlay-a", "form-1");
    const other = shown("overlay-b", "form-1");
    const behind = shown(null, "form-1");
    act(() => here.result.current[1]("closed"));
    expect(here.result.current[0]).toBe("closed");
    expect(other.result.current[0]).toBe("form");
    expect(behind.result.current[0]).toBe("form");
    act(() => behind.result.current[1]("success"));
    expect(behind.result.current[0]).toBe("form");
    act(() => forgetFormScreens("overlay-a"));
    expect(here.result.current[0]).toBe("form");
  });
});
