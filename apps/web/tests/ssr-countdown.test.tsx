/*
 * The Countdown block in the server render (PRD 95): the server's HTML
 * holds dashes in the room the digits take and the time it counts to, for
 * screen readers; the browser hydrates that HTML without a mismatch, then
 * ticks. One that has run out says so after hydration, or goes, and still
 * hydrates cleanly.
 */
import {
  type CountdownProps,
  countdownDefaults,
  countdownStart,
  countdownTarget,
  type PageContent,
  siteTimeLabel,
  starterPageContent,
} from "@repo/contracts";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, waitFor } from "@testing-library/react";
import type { ReactElement } from "react";
import { hydrateRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SiteContext } from "../src/features/site/kit/editable";
import { Content } from "../src/features/site/page";

const zone = "Europe/London";

// What jsdom leaves out: nothing moves, and everything is on screen.
window.matchMedia = (query: string) =>
  ({
    matches: false,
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

function pageWith(countdowns: [string, Partial<CountdownProps>][]) {
  const page: PageContent = starterPageContent("Webinar");
  for (const [id, props] of countdowns) {
    page[id] = {
      type: { resolvedName: "Countdown" },
      isCanvas: false,
      props: { ...countdownDefaults, zone, ...props },
      displayName: "Countdown",
      custom: {},
      hidden: false,
      nodes: [],
      linkedNodes: {},
      parent: "hero",
    };
    page.hero?.nodes.push(id);
  }
  return page;
}

// The page's blocks read the glossary's terms through TanStack Query.
const client = new QueryClient();

const tree = (page: PageContent): ReactElement => (
  <QueryClientProvider client={client}>
    <SiteContext.Provider value={{ nav: "light", part: false }}>
      <Content content={page} />
    </SiteContext.Provider>
  </QueryClientProvider>
);

let root: Root | null = null;
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = "";
});

/** Server-renders the page, then hydrates that HTML as the browser would. */
async function serveAndHydrate(page: PageContent) {
  const html = renderToString(tree(page));
  const container = document.createElement("div");
  container.innerHTML = html;
  document.body.append(container);
  const errors = vi.spyOn(console, "error").mockImplementation(() => {});
  const recoverable = vi.fn();
  await act(async () => {
    root = hydrateRoot(container, tree(page), {
      onRecoverableError: recoverable,
    });
  });
  return { html, container, errors, recoverable };
}

const soon = countdownStart(Date.now(), zone);

describe("a countdown in the server render", () => {
  const html = renderToString(
    tree(
      pageWith([
        ["tiles", { at: soon, style: "tiles" }],
        ["line", { at: soon, style: "line" }],
      ]),
    ),
  );
  const iso = new Date(countdownTarget({ at: soon, zone }) ?? 0).toISOString();

  it("holds dashes where the digits go, in both styles", () => {
    const values = html.match(/class="site-countdown-value[^"]*">([^<]*)</g);
    expect(values).toHaveLength(8);
    for (const value of values ?? []) expect(value).toMatch(/>--<$/);
    expect(html).toContain('data-style="tiles"');
    expect(html).toContain('data-style="line"');
  });

  it("says what it counts down to, without announcing every second", () => {
    expect(html).toContain(`<time dateTime="${iso}">`);
    expect(html).toContain(siteTimeLabel(iso, zone));
    expect(html).toMatch(/role="timer"[^>]*aria-live="off"/);
    // The ticking digits are for the eye only.
    expect(html).toMatch(/class="site-countdown-tiles" aria-hidden="true"/);
  });
});

describe("hydrating a countdown", () => {
  it("matches the server's HTML, then ticks", async () => {
    const page = pageWith([
      ["tiles", { at: soon, style: "tiles" }],
      ["line", { at: soon, style: "line" }],
    ]);
    const { container, errors, recoverable } = await serveAndHydrate(page);
    await waitFor(() => {
      const values = [
        ...container.querySelectorAll(".site-countdown-value"),
      ].map((each) => each.textContent);
      expect(values).toHaveLength(8);
      for (const value of values) expect(value).toMatch(/^\d{2,}$/);
    });
    // Six or seven days to go: it counts to a week ahead at 17:00.
    const days = Number(
      container.querySelector(".site-countdown-value")?.textContent,
    );
    expect([6, 7]).toContain(days);
    expect(recoverable).not.toHaveBeenCalled();
    expect(errors).not.toHaveBeenCalled();
  });

  it("says it's over once the time has passed, or goes, still without a mismatch", async () => {
    const page = pageWith([
      [
        "said",
        { at: "2026-01-05T09:00", ending: "text", endedText: "Doors closed" },
      ],
      ["hidden", { at: "2026-01-05T09:00", ending: "hide" }],
    ]);
    const { html, container, errors, recoverable } =
      await serveAndHydrate(page);
    // The server never decides it's over: the browser's clock does.
    expect(html).not.toContain("Doors closed");
    await waitFor(() =>
      expect(container.textContent).toContain("Doors closed"),
    );
    expect(container.querySelectorAll(".site-countdown")).toHaveLength(1);
    expect(container.querySelector('[role="status"]')?.textContent).toBe(
      "Doors closed",
    );
    expect(recoverable).not.toHaveBeenCalled();
    expect(errors).not.toHaveBeenCalled();
  });

  it("shows nothing on the site without a time", async () => {
    const { html, container } = await serveAndHydrate(
      pageWith([["unset", { at: "" }]]),
    );
    expect(html).not.toContain("site-countdown");
    expect(container.querySelector(".site-countdown")).toBeNull();
  });
});
