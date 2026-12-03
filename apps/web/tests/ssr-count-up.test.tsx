/*
 * A figure that counts up (the site kit's CountUp) in the server render: the
 * server's HTML holds the real figure, for crawlers, link previews and
 * readers without JavaScript. After hydration, one still off screen drops to
 * zero to count up once it's seen; one already on screen keeps its figure.
 */
import { act } from "@testing-library/react";
import { hydrateRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CountUp } from "../src/features/site/kit/motion";

let reduced = false;
window.matchMedia = (query: string) =>
  ({
    matches: reduced && query.includes("reduce"),
    media: query,
    addEventListener() {},
    removeEventListener() {},
  }) as unknown as MediaQueryList;
window.IntersectionObserver = class {
  observe() {}
  unobserve() {}
  disconnect() {}
  takeRecords() {
    return [];
  }
} as unknown as typeof IntersectionObserver;

let root: Root | null = null;
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = "";
  reduced = false;
  vi.restoreAllMocks();
});

/** Hydrates the server's HTML with the figure's box at `top` px. */
function hydrateAt(text: string, top: number) {
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue({
    top,
    bottom: top + 40,
    left: 0,
    right: 100,
    width: 100,
    height: 40,
    x: 0,
    y: top,
    toJSON() {},
  } as DOMRect);
  const html = renderToString(<CountUp text={text} />);
  const container = document.createElement("div");
  container.innerHTML = html;
  document.body.append(container);
  act(() => {
    root = hydrateRoot(container, <CountUp text={text} />);
  });
  return { html, container };
}

describe("CountUp in the server render", () => {
  it("holds the real figure in the server's HTML", () => {
    const html = renderToString(<CountUp text="20%" />);
    expect(html).toContain("20<!-- -->%");
    expect(html).toContain('aria-label="20%"');
    expect(renderToString(<CountUp text="1,250+" />)).toContain("1,250");
    expect(renderToString(<CountUp text="4.5" />)).toContain("4.5");
  });

  it("keeps a figure that's on screen at hydration", () => {
    const { container } = hydrateAt("20%", 100);
    expect(container.textContent).toBe("20%");
  });

  it("drops a figure below the window to zero, to count up when seen", () => {
    const { container } = hydrateAt("20%", 5000);
    expect(container.textContent).toBe("0%");
  });

  it("shows the figure whole under reduced motion, wherever it is", () => {
    reduced = true;
    const { container } = hydrateAt("14", 5000);
    expect(container.textContent).toBe("14");
  });

  it("shows text without a number as it is", () => {
    const { html, container } = hydrateAt("Always on", 5000);
    expect(html).toContain("Always on");
    expect(container.textContent).toBe("Always on");
  });
});
