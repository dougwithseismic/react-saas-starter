// @vitest-environment node
/*
 * Embeds and interactive primitives in the server render (PRD 79). Consent
 * is only known in the browser, so the server draws every embed as it is
 * before consent: a video is the site's poster or a plain card and a play
 * button, a map and an HTML embed are placeholders with their own button,
 * and nothing from another site is in the HTML. Tabs and an accordion
 * arrive with their roles and states, so nothing shifts or flips on
 * hydration.
 */
import {
  type PageComponentName,
  type PageContent,
  starterPageContent,
} from "@repo/contracts";
import { beforeAll, describe, expect, it } from "vitest";
import { render } from "../src/entry-server";

const now = "2026-11-30T10:00:00.000Z";
const marker = "lp-embed-marker";
const code = `<p id="${marker}">Hello</p><script>window.${marker.replaceAll("-", "_")}=1</script></script><img src=x onerror=alert(1)>`;

function content(): PageContent {
  const page = starterPageContent("Embeds");
  const add = (
    id: string,
    name: PageComponentName,
    props: Record<string, unknown>,
    parent: string,
    nodes: string[] = [],
  ) => {
    page[id] = {
      type: { resolvedName: name },
      isCanvas: nodes.length > 0 || name === "Item",
      props,
      displayName: name,
      custom: {},
      hidden: false,
      nodes,
      linkedNodes: {},
      parent,
    };
    page[parent]?.nodes.push(id);
  };
  add("video", "VideoEmbed", { url: "https://youtu.be/dQw4w9WgXcQ" }, "hero");
  add("map", "MapEmbed", { place: "Café & Bar, Paris" }, "hero");
  add("tabs", "Tabs", { label: "Plans" }, "hero");
  for (const [at, label] of ["Overview", "Pricing"].entries()) {
    add(`tab${at}`, "Item", { label }, "tabs");
    add(`tab${at}-text`, "Text", { text: `${label} body` }, `tab${at}`);
  }
  add("faq", "Accordion", {}, "hero");
  for (const [at, label] of ["What does it cost?", "Can I cancel?"].entries()) {
    add(`q${at}`, "Item", { label }, "faq");
    add(`q${at}-text`, "Text", { text: `Answer ${at}` }, `q${at}`);
  }
  add("html", "HtmlEmbed", { html: code, height: 240 }, "hero");
  add("photo", "Image", { src: "/site/desk.webp", lightbox: true }, "hero");
  // In a linked box the image is part of the link: no button inside it.
  add(
    "card",
    "Stack",
    { href: "/about", style: { desktop: { gap: 16 } } },
    "hero",
  );
  add(
    "card-photo",
    "Image",
    { src: "/site/lounge.webp", alt: "Lounge", lightbox: true },
    "card",
  );
  return page;
}

let html = "";
beforeAll(async () => {
  ({ html } = await render({
    url: "/embeds",
    origin: "https://example.com",
    fetch: async (url: string) => {
      const parsed = new URL(url, "http://ssr.local");
      if (parsed.pathname === "/api/pages")
        return Response.json({
          page: {
            slug: "embeds",
            title: "Embeds",
            description: "",
            content: content(),
            publishedAt: now,
          },
          header: null,
          footer: null,
          experiments: [],
          personalised: false,
        });
      return Response.json({ error: "Not found" }, { status: 404 });
    },
  }));
});

const tag = (pattern: RegExp) => html.match(pattern)?.[0] ?? "";

describe("embeds in the server render", () => {
  it("loads nothing from another site before consent", () => {
    expect(html).not.toMatch(/<iframe/);
    expect(html).not.toContain("i.ytimg.com");
    expect(html).not.toContain("youtube-nocookie.com");
    expect(html).not.toContain("google.com/maps?q=");
  });

  it("shows a video's play button and where it plays from, not its player", () => {
    expect(html).toMatch(/<button[^>]*aria-label="Play video: [^"]+"/);
    expect(html).toContain("Plays from YouTube");
    expect(html).toContain("--embed-ratio:16 / 9");
  });

  it("shows a map as its place, a button and the cookie settings", () => {
    const map = tag(/<div[^>]*class="[^"]*lp-map[^"]*"[\s\S]*?Cookie settings/);
    expect(map).toContain("data-waiting");
    expect(map).toContain("--embed-ratio:16 / 9");
    expect(map).toContain("Café &amp; Bar, Paris");
    expect(map).toMatch(/<button[^>]*>Show map<\/button>/);
    expect(map).toContain("Loads from Google Maps, which may set cookies");
    expect(map).toContain(
      'href="https://www.google.com/maps/search/?api=1&amp;query=Caf%C3%A9%20%26%20Bar%2C%20Paris"',
    );
    expect(map).toContain('href="#cookie-settings"');
  });

  it("shows an HTML embed as a placeholder, its code nowhere in the page", () => {
    expect(html).toMatch(/<button[^>]*>Load content<\/button>/);
    expect(html).toContain("Runs code from other sites");
    expect(html).toContain("--embed-height:240px");
    // The code is only ever escaped data, in the page's own data at most.
    expect(html).not.toContain(`<p id="${marker}"`);
    expect(html).not.toContain("<script>window.lp_embed_marker");
    expect(html).not.toContain("onerror=alert");
  });
});

describe("tabs and an accordion in the server render", () => {
  it("renders the tab list with the first tab selected", () => {
    expect(html).toMatch(/role="tablist" aria-label="Plans"/);
    const tabs = html.match(/<button[^>]*role="tab"[^>]*>/g) ?? [];
    expect(tabs).toHaveLength(2);
    expect(tabs[0]).toContain('aria-selected="true"');
    expect(tabs[0]).toContain('tabindex="0"');
    expect(tabs[1]).toContain('aria-selected="false"');
    expect(tabs[1]).toContain('tabindex="-1"');
    const panels = html.match(/<div[^>]*role="tabpanel"[^>]*>/g) ?? [];
    expect(panels).toHaveLength(2);
    expect(panels[0]).not.toContain("hidden");
    expect(panels[1]).toContain('hidden=""');
    // Every panel's content is in the HTML, for search and for no-JS.
    expect(html).toContain("Overview body");
    expect(html).toContain("Pricing body");
  });

  it("renders the accordion with its first answer open", () => {
    const buttons =
      html.match(/<button[^>]*aria-expanded="[^"]+"[^>]*>/g) ?? [];
    expect(buttons).toHaveLength(2);
    expect(buttons[0]).toContain('aria-expanded="true"');
    expect(buttons[1]).toContain('aria-expanded="false"');
    expect(html).toContain("What does it cost?");
  });

  it("makes a lightbox image a button that says what it does", () => {
    const buttons = html.match(/<button[^>]*aria-haspopup="dialog"[^>]*>/g);
    // The image in the linked box is part of the link instead.
    expect(buttons).toHaveLength(1);
    expect(buttons?.[0]).toContain('aria-label="Open image full screen"');
    const link = tag(/<a[^>]*href="\/about"[\s\S]*?<\/a>/);
    expect(link).toContain('alt="Lounge"');
    expect(link).not.toContain("<button");
  });
});
