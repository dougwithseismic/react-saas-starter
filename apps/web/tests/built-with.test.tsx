/*
 * "Built with" (PRD 106): between a page's sections it's a band tucked
 * under the section above; inside a section or a layout it's only the
 * line, in the flow, so it never rides up over what sits above it.
 */
import { Editor, Frame } from "@craftjs/core";
import type { PageContent } from "@repo/contracts";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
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

/** A page with one mark between sections and one inside a section. */
function page() {
  const content = {
    ROOT: node("Page", null, {}, ["between", "card"]),
    between: node("BuiltWith", "ROOT", { feature: "store" }),
    card: node("Stack", "ROOT", { style: { desktop: {} } }, [
      "button",
      "inside",
    ]),
    button: node("Text", "card", { text: "Get the whole guide", tag: "p" }),
    inside: node("BuiltWith", "card", { feature: "paywalls" }),
  } as PageContent;
  let view: ReturnType<typeof render> | null = null;
  act(() => {
    view = render(
      <QueryClientProvider client={new QueryClient()}>
        <Editor resolver={resolver} enabled={false}>
          <Frame data={JSON.stringify(upgradeContent(content))} />
        </Editor>
      </QueryClientProvider>,
    );
  });
  if (!view) throw new Error("not rendered");
  return (view as ReturnType<typeof render>).container;
}

describe("Built with", () => {
  it("draws a band between sections", () => {
    const store = page().querySelector('[data-built-with="store"]');
    expect(store).not.toBeNull();
    expect(store?.closest(".site-built-with-band")).not.toBeNull();
  });

  it("draws only the line inside a section, with no band", () => {
    const paywalls = page().querySelector('[data-built-with="paywalls"]');
    expect(paywalls).not.toBeNull();
    expect(paywalls?.closest(".site-built-with-band")).toBeNull();
    expect(paywalls?.closest(".site-built-with")).not.toBeNull();
  });
});
