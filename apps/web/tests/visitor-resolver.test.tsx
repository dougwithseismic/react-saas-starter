/*
 * Visitors' pages load a block's file only when the page holds one of its
 * blocks (features/site/visitor-resolver.tsx). The editors' resolver and
 * the visitors' must still know the same blocks, as the same components,
 * with the same settings once loaded, and a page's loader must find every
 * block it holds, wherever it sits.
 */
import { Editor, Frame, type Resolver } from "@craftjs/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { blockFiles, preloadBlocks } from "../src/features/site/block-files";
import { resolver } from "../src/features/site/resolver";
import { visitorResolver } from "../src/features/site/visitor-resolver";

type Craft = { craft?: unknown };
const editors = resolver as Record<string, Craft>;
const visitors = visitorResolver as Record<string, Craft>;
const lazyNames = blockFiles.flatMap(([names]) => names);

// jsdom has no media queries; the blocks ask whether motion is reduced.
window.matchMedia = ((query: string) =>
  ({
    matches: false,
    media: query,
    addEventListener() {},
    removeEventListener() {},
  }) as unknown as MediaQueryList) as typeof window.matchMedia;

describe("the visitors' resolver", () => {
  it("knows every block the editors' resolver knows", () => {
    expect(Object.keys(visitors).sort()).toEqual(Object.keys(editors).sort());
  });

  it("lists each block once", () => {
    expect(new Set(lazyNames).size).toBe(lazyNames.length);
  });

  it("loads each block as the editors' own component", async () => {
    for (const [names, load] of blockFiles) {
      const loaded = await load();
      for (const name of names) expect(loaded[name], name).toBe(editors[name]);
    }
  });

  it("gives Craft each block's own settings once it's loaded", async () => {
    await preloadBlocks(
      Object.fromEntries(
        lazyNames.map((name) => [name, { type: { resolvedName: name } }]),
      ),
    );
    for (const name of lazyNames)
      expect(visitors[name]?.craft, name).toEqual(editors[name]?.craft);
  });

  it("draws a preloaded block in the server's render", async () => {
    const content = {
      ROOT: {
        type: { resolvedName: "Page" },
        isCanvas: true,
        props: {},
        displayName: "Page",
        custom: {},
        hidden: false,
        nodes: ["built"],
        linkedNodes: {},
      },
      built: {
        type: { resolvedName: "BuiltWith" },
        isCanvas: false,
        props: {},
        displayName: "Built with",
        custom: {},
        parent: "ROOT",
        hidden: false,
        nodes: [],
        linkedNodes: {},
      },
    };
    await preloadBlocks({ page: { content } });
    const draw = (blocks: Resolver) =>
      renderToString(
        <QueryClientProvider client={new QueryClient()}>
          <Editor resolver={blocks} enabled={false}>
            <Frame data={JSON.stringify(content)} />
          </Editor>
        </QueryClientProvider>,
      );
    const html = draw(visitorResolver);
    const plain = draw(resolver);
    expect(plain).toContain("site-");
    // The same markup, inside the stand-in's Suspense markers.
    expect(html.replace(/<!--\/?\$-->/g, "")).toBe(plain);
  });
});
