// @vitest-environment node
/*
 * Library videos in the server render (PRD 89): a Video block and a doc's
 * ::video line arrive as the poster and a play button, with a
 * <video preload="none"> that has no sources yet, so nothing but the poster
 * loads before it's near the screen. Search engines get a VideoObject.
 */
import {
  type DocPage,
  type MediaManifest,
  type PageContent,
  starterPageContent,
} from "@repo/contracts";
import { beforeAll, describe, expect, it } from "vitest";
import { render } from "../src/entry-server";

const now = "2026-11-30T10:00:00.000Z";
const videoId = "a".repeat(32);
const webmId = "b".repeat(32);
const posterId = "c".repeat(32);
const captionsId = "d".repeat(32);
const missingId = "e".repeat(32);

const media: MediaManifest = {
  [videoId]: {
    width: null,
    height: null,
    alt: "A partner copies their referral link.",
    focus: null,
    placeholder: null,
    color: null,
    src: `/media/${videoId}/original.mp4`,
    srcset: "",
    video: {
      sources: [
        { src: `/media/${webmId}/original.webm`, type: "video/webm" },
        { src: `/media/${videoId}/original.mp4`, type: "video/mp4" },
      ],
      poster: `/media/${posterId}/original.jpg`,
      captions: `/media/${captionsId}/original.vtt`,
      uploadedAt: now,
    },
  },
  [posterId]: {
    width: 1728,
    height: 1080,
    alt: "",
    focus: null,
    placeholder: null,
    color: null,
    src: `/media/${posterId}/1920.webp?v=0a1b2c3d`,
    srcset: `/media/${posterId}/960.webp?v=0a1b2c3d 960w, /media/${posterId}/1920.webp?v=0a1b2c3d 1920w`,
  },
};

function content(): PageContent {
  const page = starterPageContent("Product tour");
  const add = (key: string, props: Record<string, unknown>) => {
    page[key] = {
      type: { resolvedName: "VideoEmbed" },
      isCanvas: false,
      props,
      displayName: "Video",
      custom: {},
      hidden: false,
      nodes: [],
      linkedNodes: {},
      parent: "hero",
    };
    page.hero?.nodes.push(key);
  };
  add("demo", {
    url: "",
    src: `/media/${videoId}/original.mp4`,
    title: "Refer and earn",
    ratio: "auto",
  });
  add("loop", {
    url: "",
    src: `/media/${videoId}/original.mp4`,
    title: "The loop",
    clip: true,
  });
  add("gone", { url: "", src: `/media/${missingId}/original.mp4` });
  return page;
}

const docPage: DocPage = {
  doc: {
    slug: "the-affiliate-program",
    title: "The affiliate program",
    summary: "Refer and earn.",
    section: "Grow",
    order: 1,
    updatedAt: now,
    source: "docs/public/30-the-affiliate-program.md",
    markdown: `Partners share a link.\n\n::video{src="media:${videoId}" title="A partner's page" clip}\n\nThey're paid monthly.\n\n\`\`\`md\n::video{demo="affiliates"}\n\`\`\``,
    headings: [],
  },
  sections: [],
  previous: null,
  next: null,
  media,
};

function api(path: string) {
  const url = new URL(path, "https://example.com");
  if (url.pathname === "/api/pages")
    return Response.json({
      page: {
        slug: "product-tour",
        title: "Product tour",
        description: "Refer and earn.",
        content: content(),
        publishedAt: now,
      },
      header: null,
      footer: null,
      experiments: [],
      personalised: false,
      media,
    });
  if (url.pathname === "/api/docs") return Response.json({ sections: [] });
  if (url.pathname === "/api/docs/the-affiliate-program")
    return Response.json(docPage);
  if (url.pathname.startsWith("/api/auth")) return Response.json(null);
  return Response.json({ error: { message: "Not found" } }, { status: 404 });
}
const serve = (url: string) =>
  render({ url, origin: "https://example.com", fetch: async (p) => api(p) });

const players = (html: string) =>
  html.match(
    /<div class="lp-libvideo"[\s\S]*?<\/button>(?:<button[\s\S]*?<\/button>)?<\/div>/g,
  ) ?? [];

describe("a Video block playing a library video, server-rendered", () => {
  let page: Awaited<ReturnType<typeof serve>>;
  beforeAll(async () => {
    page = await serve("/product-tour");
  });

  it("is its poster and a play button, loading no video", () => {
    expect(page.status).toBe(200);
    const [demo] = players(page.html);
    expect(demo).toMatch(/<video[^>]*preload="none"/);
    expect(demo).toMatch(/<video[^>]*playsInline|<video[^>]*playsinline/i);
    expect(demo).not.toContain("<source");
    expect(demo).not.toContain("<track");
    expect(demo).not.toMatch(/<video[^>]*controls/);
    expect(demo).toMatch(
      new RegExp(`<img[^>]*srcSet="[^"]*${posterId}/960\\.webp`, "i"),
    );
    expect(demo).toMatch(/<img[^>]*loading="lazy"/);
    expect(demo).toContain('aria-label="Play video: Refer and earn"');
  });

  it("takes its own shape from the poster when asked", () => {
    expect(page.html).toContain("--embed-ratio:1728 / 1080");
  });

  it("plays a clip muted and looping, with a pause control", () => {
    const loop = players(page.html)[1] ?? "";
    expect(loop).toContain('data-clip="true"');
    expect(loop).toMatch(/<video[^>]*muted/);
    expect(loop).toMatch(/<video[^>]*loop/);
    expect(loop).toContain('aria-label="Play video: The loop"');
    expect(loop).toContain('class="lp-libvideo-toggle"');
  });

  it("leaves out a video that isn't in the library", () => {
    expect(players(page.html)).toHaveLength(2);
    expect(page.html).not.toContain(missingId);
  });

  it("describes the video to search engines", () => {
    const head = JSON.stringify(page.head);
    expect(head).toContain('"@type":"VideoObject"');
    expect(head).toContain("Refer and earn");
    expect(head).toContain(`https://example.com/media/${posterId}/1920.webp`);
    expect(head).toContain(`https://example.com/media/${videoId}/original.mp4`);
  });
});

describe("a doc's ::video line, server-rendered", () => {
  let doc: Awaited<ReturnType<typeof serve>>;
  beforeAll(async () => {
    doc = await serve("/docs/the-affiliate-program");
  });

  it("plays the video in a figure with its title", () => {
    expect(doc.status).toBe(200);
    const figure =
      doc.html.match(/<figure class="doc-video">[\s\S]*?<\/figure>/)?.[0] ?? "";
    expect(figure).toContain('data-provider="library"');
    expect(figure).toContain('data-clip="true"');
    expect(figure).toMatch(/<video[^>]*preload="none"/);
    expect(figure).not.toContain("<source");
    expect(figure).toContain("<figcaption>A partner&#x27;s page</figcaption>");
    expect(figure).toContain("--embed-ratio:1728 / 1080");
  });

  it("shows a directive in a code block as text", () => {
    expect(doc.html).toContain("::video{demo=&quot;affiliates&quot;}");
    expect(doc.html.match(/<figure class="doc-video">/g)).toHaveLength(1);
  });

  it("describes the video to search engines", () => {
    const head = JSON.stringify(doc.head);
    expect(head).toContain("TechArticle");
    expect(head).toContain('"@type":"VideoObject"');
    expect(head).toContain("A partner's page");
  });
});
