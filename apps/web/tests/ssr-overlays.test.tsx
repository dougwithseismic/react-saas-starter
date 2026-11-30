// @vitest-environment node
/*
 * Overlays in the server render (PRD 79, part C): none. The page renders
 * as published, with its buttons linking to the overlay they open, and the
 * overlay itself is drawn in the browser after hydration, so no overlay
 * markup sits over the page or hides its content from crawlers.
 */
import {
  defaultOverlaySettings,
  overlayHref,
  type PageComponentName,
  type PageContent,
  type SiteOverlay,
  starterPageContent,
} from "@repo/contracts";
import { beforeAll, describe, expect, it } from "vitest";
import { render } from "../src/entry-server";

const now = "2026-11-30T10:00:00.000Z";

function withNodes(
  page: PageContent,
  nodes: [string, PageComponentName, Record<string, unknown>][],
) {
  for (const [id, name, props] of nodes) {
    page[id] = {
      type: { resolvedName: name },
      isCanvas: false,
      props,
      displayName: name,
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

const overlayContent = (): PageContent => {
  const page = withNodes(starterPageContent("Newsletter"), [
    ["pitch", "Text", { text: "Join the overlay list" }],
  ]);
  const root = page.ROOT;
  if (root)
    root.props = {
      ...root.props,
      overlay: {
        ...defaultOverlaySettings("modal"),
        triggers: {
          exitIntent: true,
          delay: 1,
          scroll: null,
          countries: [],
        },
      },
    };
  return page;
};

const overlay: SiteOverlay = {
  id: "overlay-1",
  name: "newsletter",
  title: "Newsletter",
  settings: {
    ...defaultOverlaySettings("modal"),
    triggers: { exitIntent: true, delay: 1, scroll: null, countries: [] },
  },
  content: overlayContent(),
  targeted: true,
};

let html = "";
let status = 0;
beforeAll(async () => {
  ({ html, status } = await render({
    url: "/offers",
    origin: "https://example.com",
    fetch: async (url: string) => {
      const parsed = new URL(url, "http://ssr.local");
      if (parsed.pathname === "/api/pages")
        return Response.json({
          page: {
            slug: "offers",
            title: "Offers",
            description: "",
            content: withNodes(starterPageContent("Offers"), [
              ["lede", "Text", { text: "Everything on the page" }],
              [
                "open",
                "Button",
                {
                  label: "Get the newsletter",
                  href: overlayHref("newsletter"),
                  variant: "accent",
                },
              ],
            ]),
            publishedAt: now,
          },
          header: null,
          footer: null,
          experiments: [],
          personalised: false,
          overlays: [overlay],
        });
      return Response.json({ error: "Not found" }, { status: 404 });
    },
  }));
  // A cold run transforms the whole app first.
}, 30_000);

describe("overlays in the server render", () => {
  it("renders the page as published, with nothing over it", () => {
    expect(status).toBe(200);
    expect(html).toContain("Everything on the page");
    expect(html).not.toContain("Join the overlay list");
    expect(html).not.toContain("site-overlay");
    expect(html).not.toMatch(/role="dialog"/);
    expect(html).not.toMatch(/aria-modal/);
  });

  it("links the button to the overlay it opens, as a dialog", () => {
    expect(html).toMatch(
      /<a[^>]*href="#overlay-newsletter"[^>]*aria-haspopup="dialog"|<a[^>]*aria-haspopup="dialog"[^>]*href="#overlay-newsletter"/,
    );
  });
});
