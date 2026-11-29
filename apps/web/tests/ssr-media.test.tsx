// @vitest-environment node
/*
 * Library images in the server render (PRD 75). Pages keep an asset's
 * canonical address; the page response's `media` turns it into srcset,
 * width and height, so the HTML crawlers and first visits get is already
 * responsive and reserves the image's box.
 */
import { type PageContent, starterPageContent } from "@repo/contracts";
import { describe, expect, it } from "vitest";
import { render } from "../src/entry-server";

const id = "e".repeat(32);
const now = "2026-11-29T10:00:00.000Z";

function content(): PageContent {
  const page = starterPageContent("Our team");
  page.photo = {
    type: { resolvedName: "Image" },
    isCanvas: false,
    props: { src: `/media/${id}/original.jpg`, alt: "" },
    displayName: "Image",
    custom: {},
    hidden: false,
    nodes: [],
    linkedNodes: {},
    parent: "hero",
  };
  page.hero?.nodes.push("photo");
  return page;
}

const entry = {
  width: 2400,
  height: 1600,
  alt: "The team on the office steps",
  focus: { x: 0.5, y: 0.2 },
  placeholder: "data:image/webp;base64,AAAA",
  color: "#6a7b8c",
  src: `/media/${id}/1920.webp?v=0a1b2c3d`,
  srcset: [320, 640, 960, 1280, 1920]
    .map((width) => `/media/${id}/${width}.webp?v=0a1b2c3d ${width}w`)
    .join(", "),
};

async function renderTeam(media: Record<string, typeof entry> | undefined) {
  return render({
    url: "/team",
    origin: "https://example.com",
    fetch: async (url: string) => {
      const parsed = new URL(url, "http://ssr.local");
      if (parsed.pathname === "/api/pages")
        return Response.json({
          page: {
            slug: "team",
            title: "Our team",
            description: "",
            content: content(),
            publishedAt: now,
          },
          header: null,
          footer: null,
          experiments: [],
          personalised: false,
          ...(media ? { media } : {}),
        });
      return Response.json({ error: "Not found" }, { status: 404 });
    },
  });
}

const imageTag = (html: string) =>
  html.match(/<img[^>]*\/media\/e{32}[^>]*>/)?.[0] ?? "";

describe("library images in the server render", () => {
  it("renders every size, the box and the library's alt text", async () => {
    const { html } = await renderTeam({ [id]: entry });
    const tag = imageTag(html);
    expect(tag).toMatch(/srcset="[^"]*320\.webp\?v=0a1b2c3d 320w/i);
    expect(tag).toContain('sizes="100vw"');
    expect(tag).toContain('width="2400"');
    expect(tag).toContain('height="1600"');
    expect(tag).toContain(`alt="${entry.alt}"`);
    expect(tag).toContain("object-position:50% 20%");
    expect(tag).toContain("data:image/webp;base64,AAAA");
  });

  it("renders the address as it is when the response has no entry", async () => {
    const { html } = await renderTeam(undefined);
    const tag = imageTag(html);
    expect(tag).toContain(`src="/media/${id}/original.jpg"`);
    expect(tag).not.toMatch(/srcset/i);
  });
});
