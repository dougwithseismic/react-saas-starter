/*
 * Every gallery starter, drawn as its card draws it (PRD 95): with the
 * site's blocks, a sample in place of each word in braces, and its sample
 * form. Each renders without an error, says something, names every link,
 * button and field, and shows no braces (but Plans' label, which says each
 * plan's own name on the page).
 */
import { Editor, Frame } from "@craftjs/core";
import {
  type OverlaySettings,
  overlayStarterContent,
  overlayStarterForm,
  overlayStarterList,
  withOverlaySamples,
} from "@repo/contracts";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { SiteContext } from "../src/features/site/kit/editable";
import {
  type OverlayFrameProps,
  OverlayShell,
} from "../src/features/site/overlays/shell";
import { upgradeContent } from "../src/features/site/primitives";
import { resolver } from "../src/features/site/resolver";

window.IntersectionObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
  takeRecords() {
    return [];
  }
} as unknown as typeof IntersectionObserver;
window.matchMedia ??= ((query: string) =>
  ({
    matches: false,
    media: query,
    addEventListener() {},
    removeEventListener() {},
  }) as unknown as MediaQueryList) as typeof window.matchMedia;

function card(id: (typeof overlayStarterList)[number]["id"]) {
  const content = withOverlaySamples(overlayStarterContent(id));
  const root = (content.ROOT?.props ?? {}) as Record<string, unknown>;
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <OverlayShell
        stage
        settings={root.overlay as OverlaySettings}
        title=""
        phone={false}
        frame={root as OverlayFrameProps}
      >
        <SiteContext.Provider
          value={{
            nav: "light",
            part: true,
            overlay: true,
            formSample: overlayStarterForm(id) ?? undefined,
            samples: true,
          }}
        >
          <Editor resolver={resolver} enabled={false}>
            <Frame data={JSON.stringify(upgradeContent(content))} />
          </Editor>
        </SiteContext.Provider>
      </OverlayShell>
    </QueryClientProvider>,
  );
}

const named = (element: Element) =>
  (
    element.getAttribute("aria-label") ||
    element.getAttribute("title") ||
    element.textContent ||
    ""
  ).trim();

describe("the gallery's starters", () => {
  it.each(overlayStarterList.map((starter) => [starter.id, starter]))(
    "%s draws, with every control named",
    (id, starter) => {
      const { container, unmount } = card(id);
      const box = container.querySelector(".site-overlay-box");
      expect(box, id).not.toBeNull();
      const words = box?.textContent ?? "";
      expect(words.trim().length, id).toBeGreaterThan(10);
      // Braces only in Plans' label, which says each plan's name.
      const left = (words.match(/\{[a-z][a-z ]*\}/g) ?? []).filter(
        (word) => word !== "{plan}" || starter.kind !== "paywall",
      );
      expect(left, id).toEqual([]);
      for (const link of box?.querySelectorAll("a, button") ?? [])
        expect(named(link), `${id}: ${link.outerHTML}`).not.toBe("");
      for (const image of box?.querySelectorAll("img") ?? [])
        expect(image.hasAttribute("alt"), id).toBe(true);
      for (const field of box?.querySelectorAll(
        "input:not([type=hidden]), textarea, select",
      ) ?? []) {
        const labelled =
          field.getAttribute("aria-label") ||
          field.getAttribute("aria-labelledby") ||
          (field.id &&
            box?.querySelector(`label[for="${CSS.escape(field.id)}"]`)) ||
          field.closest("label");
        expect(labelled, `${id}: ${field.outerHTML}`).toBeTruthy();
      }
      unmount();
    },
  );
});
