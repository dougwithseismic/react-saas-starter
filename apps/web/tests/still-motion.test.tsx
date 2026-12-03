/*
 * Still previews (StillMotion): a thumbnail or preview draws a block at
 * rest, in its final state. A figure that counts up shows its value even
 * off screen, a filling heading shows filled, the page's reveals don't
 * hide anything, layers don't play their entrance and tickers hold.
 * Outside one, the site's motion plays.
 */
import { Editor, Frame } from "@craftjs/core";
import type { PageContent } from "@repo/contracts";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  CountUp,
  FillText,
  StillMotion,
  Ticker,
} from "../src/features/site/kit/motion";
import { upgradeContent } from "../src/features/site/primitives";
import { resolver } from "../src/features/site/resolver";

window.matchMedia = ((query: string) =>
  ({
    matches: false,
    media: query,
    addEventListener() {},
    removeEventListener() {},
  }) as unknown as MediaQueryList) as typeof window.matchMedia;
window.IntersectionObserver = class {
  observe() {}
  unobserve() {}
  disconnect() {}
  takeRecords() {
    return [];
  }
} as unknown as typeof IntersectionObserver;
window.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;

afterEach(() => {
  vi.restoreAllMocks();
});

/** Puts every element's box far below the window, as a scrolled-off tile. */
function offScreen() {
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue({
    top: 5000,
    bottom: 5040,
    left: 0,
    right: 100,
    width: 100,
    height: 40,
    x: 0,
    y: 5000,
    toJSON() {},
  } as DOMRect);
}

/** A page holding a Stat card's figure, drawn read-only as previews draw it. */
function page(wrap: (tree: ReactNode) => ReactNode = (tree) => tree) {
  const node = (
    name: string,
    parent: string | null,
    props: Record<string, unknown>,
    nodes: string[] = [],
  ) => ({
    type: { resolvedName: name },
    isCanvas: nodes.length > 0,
    props,
    displayName: name,
    custom: {},
    hidden: false,
    nodes,
    linkedNodes: {},
    parent,
  });
  const content = {
    ROOT: node("Page", null, {}, ["card"]),
    // A card that appears on load, holding a figure that counts up.
    card: node(
      "Stack",
      "ROOT",
      { style: { desktop: {} }, motion: { type: "appear" } },
      ["value"],
    ),
    value: node("Text", "card", { text: "20%", tag: "p", effect: "count" }),
  } as PageContent;
  let view: ReturnType<typeof render> | null = null;
  act(() => {
    view = render(
      <QueryClientProvider client={new QueryClient()}>
        {wrap(
          <Editor resolver={resolver} enabled={false}>
            <Frame data={JSON.stringify(upgradeContent(content))} />
          </Editor>,
        )}
      </QueryClientProvider>,
    );
  });
  if (!view) throw new Error("not rendered");
  return (view as ReturnType<typeof render>).container;
}

describe("a still preview", () => {
  it("shows a figure off screen at its value, not counting from zero", () => {
    offScreen();
    const still = page((tree) => <StillMotion>{tree}</StillMotion>);
    expect(still.textContent).toContain("20%");
    expect(still.textContent).not.toContain("0%20");
  });

  it("counts a figure off screen up from zero on a live page", () => {
    offScreen();
    const live = page();
    expect(live.textContent).toContain("0%");
    expect(live.textContent).not.toContain("20%");
  });

  it("turns the page's reveals off, so nothing waits to be seen", () => {
    const still = page((tree) => <StillMotion>{tree}</StillMotion>);
    const root = still.querySelector('[data-block="page"]');
    expect(root).not.toBeNull();
    expect(root?.hasAttribute("data-motion")).toBe(false);
    const live = page();
    expect(
      live.querySelector('[data-block="page"]')?.getAttribute("data-motion"),
    ).toBe("on");
  });

  it("draws a layer that appears on load as it ends", () => {
    const still = page((tree) => <StillMotion>{tree}</StillMotion>);
    expect(still.querySelector(".site-appear")).toBeNull();
    expect(page().querySelector(".site-appear")).not.toBeNull();
  });

  it("stays still inside, even where a part says it needn't be", () => {
    offScreen();
    const { container } = render(
      <StillMotion>
        <StillMotion still={false}>
          <CountUp text="35+" />
        </StillMotion>
      </StillMotion>,
    );
    expect(container.textContent).toBe("35+");
  });

  it("draws a filling heading filled, and holds a ticker", () => {
    const { container } = render(
      <StillMotion>
        <FillText text="Built to last" to="rgb(1, 2, 3)" />
        <Ticker>
          <span>One</span>
        </Ticker>
      </StillMotion>,
    );
    const heading = container.querySelector("h2");
    expect(heading?.style.color).toBe("rgb(1, 2, 3)");
    expect(heading?.querySelectorAll("[data-l]")).toHaveLength(0);
    const track = container.querySelector<HTMLElement>(".site-ticker");
    expect(track?.style.animationPlayState).toBe("paused");
  });
});
