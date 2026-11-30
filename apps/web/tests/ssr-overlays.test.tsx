// @vitest-environment node
/*
 * Overlays in the server render (PRD 79, part C): none. The page renders
 * as published, with its buttons linking to the overlay they open, and the
 * overlay itself is drawn in the browser after hydration, so no overlay
 * markup sits over the page or hides its content from crawlers.
 *
 * But a top banner that makes room (PRD 88): its room is in the HTML, an
 * unseen copy above the header that nothing can reach, so the page doesn't
 * jump when the banner arrives. And an overlay made before the studio
 * draws as it did: its content's breakpoints follow its box, not the
 * screen.
 */
import { readFileSync } from "node:fs";
import {
  defaultOverlaySettings,
  overlayHref,
  type PageComponentName,
  type PageContent,
  type SiteOverlay,
  starterPageContent,
  withoutSitePartBlocks,
} from "@repo/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it } from "vitest";
import { render } from "../src/entry-server";
import { SiteContext } from "../src/features/site/kit/editable";
import { OverlayShell } from "../src/features/site/overlays/shell";
import { Content } from "../src/features/site/page";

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
    triggers: {
      ...defaultOverlaySettings("modal").triggers,
      exitIntent: true,
      delay: 1,
    },
  },
  content: overlayContent(),
  targeted: true,
};

/** A top banner set to make room, shown as every page opens. */
const banner: SiteOverlay = {
  id: "banner-1",
  name: "launch",
  title: "Launch",
  settings: {
    ...defaultOverlaySettings("banner"),
    position: "top",
    banner: { scroll: "stays", push: true },
    triggers: { ...defaultOverlaySettings("banner").triggers, load: true },
  },
  content: withNodes(starterPageContent("Launch"), [
    ["line", "Text", { text: "We launched the new plans" }],
  ]),
  targeted: true,
};

const renderOffers = (overlays: SiteOverlay[]) =>
  render({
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
          overlays,
        });
      return Response.json({ error: "Not found" }, { status: 404 });
    },
  });

/** The same banner, waiting a second before it opens. */
const later: SiteOverlay = {
  ...banner,
  settings: {
    ...banner.settings,
    triggers: { ...banner.settings.triggers, load: false, delay: 1 },
  },
};

let html = "";
let status = 0;
let roomed = "";
let delayed = "";
beforeAll(async () => {
  ({ html, status } = await renderOffers([overlay]));
  ({ html: roomed } = await renderOffers([banner, overlay]));
  ({ html: delayed } = await renderOffers([later, overlay]));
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

describe("a top banner that makes room", () => {
  it("keeps its room above the page: unseen, out of reach, at its size", () => {
    const room = roomed.match(/<div[^>]*data-overlay-room="banner-1"[^>]*>/);
    expect(room?.[0]).toMatch(/class="site-banner-room"/);
    expect(room?.[0]).toMatch(/inert=""/);
    expect(room?.[0]).toMatch(/aria-hidden="true"/);
    // Above the page, drawn as the banner is.
    expect(roomed.indexOf("We launched the new plans")).toBeLessThan(
      roomed.indexOf("Everything on the page"),
    );
    expect(roomed).toMatch(/data-layout="bar"/);
  });

  it("asks this browser before the first paint whether it's due", () => {
    const script = roomed.match(
      /data-overlay-room="banner-1"[\s\S]*?<script>([\s\S]*?)<\/script>/,
    );
    // Its key in this browser's storage, how often it shows, when it stops
    // for good, its closes and wait after a close (none here), the site's
    // quiet time, and the visit it reads "this visit" from.
    const args = script?.[1]?.match(/\)\((\{.*\})\)$/)?.[1];
    expect(JSON.parse(args ?? "{}")).toEqual({
      key: "site-overlay:banner-1",
      cap: "session",
      days: 0,
      stop: "sent",
      closes: 0,
      wait: 0,
      quiet: "off",
      minutes: 0,
      quietKey: "site-overlays:quiet",
      visitKey: "site-visit",
      timeout: 1_800_000,
    });
    expect(script?.[1]).toContain("--site-banner-offset");
  });

  it("keeps none for a banner that sits over the page", () => {
    expect(html).not.toContain("data-overlay-room");
    expect(html).not.toContain("site-banner-room");
  });

  it("keeps none for one that waits for anything but the page opening", () => {
    expect(delayed).toContain("Everything on the page");
    expect(delayed).not.toContain("data-overlay-room");
    expect(delayed).not.toContain("We launched the new plans");
  });
});

describe("an overlay made before the studio", () => {
  // As 79C made them: a modal whose Page block holds its content.
  const markup = renderToStaticMarkup(
    <OverlayShell
      settings={overlay.settings}
      title={overlay.title}
      phone={false}
      frame={{}}
    >
      <SiteContext.Provider value={{ nav: "light", part: true, overlay: true }}>
        <Content content={withoutSitePartBlocks(overlay.content)} />
      </SiteContext.Provider>
    </OverlayShell>,
  );
  const css = readFileSync(
    new URL("../src/features/site/overlays/overlays.css", import.meta.url),
    "utf8",
  );

  it("sets its content as on a page as wide as its box", () => {
    // The box's scroll area, which its Page block fills, is the `page` its
    // content's breakpoints follow, as the Page block itself was.
    expect(markup).toMatch(
      /class="site-overlay-scroll"><div[^>]*class="site w-full"/,
    );
    expect(markup).toContain("Join the overlay list");
    expect(markup).not.toContain("@container/page");
    expect(css).toMatch(
      /\.site-overlay-root:not\(\[data-layout="full"\]\) \.site-overlay-scroll \{\s*container: page \/ inline-size;/,
    );
  });

  it("sets full screen's content as on the screen", () => {
    expect(css).toMatch(
      /\.site-overlay-root \{[^}]*container: page \/ inline-size;/,
    );
  });
});
