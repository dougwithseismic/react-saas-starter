// @vitest-environment node
/*
 * PRD 97 part B in the server render: a Text block's formatting (inline
 * Markdown with `format: "markdown"`) is HTML in the page's first response,
 * plain text shows its asterisks as typed, and an Article's library video
 * is the docs' figure, as the canvas draws them. An unsafe link, which the
 * server refuses on saving, would render as its words.
 */
import {
  type MediaManifest,
  type PageComponentName,
  type PageContent,
  starterPageContent,
} from "@repo/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect, it } from "vitest";
import { render } from "../src/entry-server";
import { InlineMarkdown } from "../src/features/site/kit/inline-text";

const now = "2026-12-02T10:00:00.000Z";
const videoId = "a".repeat(32);
const posterId = "c".repeat(32);

const media: MediaManifest = {
  [videoId]: {
    width: null,
    height: null,
    alt: "A tour of the editor.",
    focus: null,
    placeholder: null,
    color: null,
    src: `/media/${videoId}/original.mp4`,
    srcset: "",
    video: {
      sources: [{ src: `/media/${videoId}/original.mp4`, type: "video/mp4" }],
      poster: `/media/${posterId}/original.jpg`,
      captions: null,
      uploadedAt: now,
    },
  },
  [posterId]: {
    width: 1600,
    height: 900,
    alt: "",
    focus: null,
    placeholder: null,
    color: null,
    src: `/media/${posterId}/1920.webp?v=0a1b2c3d`,
    srcset: `/media/${posterId}/960.webp?v=0a1b2c3d 960w`,
  },
};

function content(): PageContent {
  const page = starterPageContent("Write on the canvas");
  const add = (
    key: string,
    name: PageComponentName,
    props: Record<string, unknown>,
  ) => {
    page[key] = {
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
    page.hero?.nodes.push(key);
  };
  add("rich", "Text", {
    text: "**Say** who it's for, *gently*, with `code` and [pricing](/pricing).\nA second line.",
    format: "markdown",
    tag: "p",
  });
  // Without a tag or a style: the oldest shape, as an import might write it.
  add("older", "Text", { text: "An **older** shape", format: "markdown" });
  add("plain", "Text", { text: "Plain **as typed** [not](/a-link)", tag: "p" });
  add("article", "Article", {
    markdown: `## Why write in place\n\nWords where they show.\n\n::video{src="media:${videoId}" title="A short tour" clip}\n\nAfter the video.`,
    contents: false,
    readingTime: false,
  });
  return page;
}

function api(path: string) {
  const url = new URL(path, "https://example.com");
  if (url.pathname === "/api/pages")
    return Response.json({
      page: {
        slug: "write-on-the-canvas",
        title: "Write on the canvas",
        description: "",
        content: content(),
        publishedAt: now,
      },
      header: null,
      footer: null,
      experiments: [],
      personalised: false,
      media,
    });
  if (url.pathname.startsWith("/api/auth")) return Response.json(null);
  return Response.json({ error: { message: "Not found" } }, { status: 404 });
}

describe("formatted text and article videos, server-rendered", () => {
  let html = "";
  beforeAll(async () => {
    const page = await render({
      url: "/write-on-the-canvas",
      origin: "https://example.com",
      fetch: async (path) => api(path),
    });
    expect(page.status).toBe(200);
    html = page.html;
  });

  it("renders a formatted Text's marks and links as HTML", () => {
    expect(html).toContain("<strong>Say</strong>");
    expect(html).toContain("<em>gently</em>");
    expect(html).toContain("<code>code</code>");
    expect(html).toMatch(/<a[^>]*href="\/pricing"[^>]*>pricing<\/a>/);
    // A line break stays a line break, as the canvas shows it.
    expect(html).toContain("A second line.");
    expect(html).not.toContain("**Say**");
    expect(html).toContain("An <strong>older</strong> shape");
  });

  it("shows plain text as typed", () => {
    expect(html).toContain("Plain **as typed** [not](/a-link)");
  });

  it("plays an Article's library video in the docs' figure", () => {
    const figure =
      html.match(/<figure class="doc-video">[\s\S]*?<\/figure>/)?.[0] ?? "";
    expect(figure).toContain('data-provider="library"');
    expect(figure).toContain('data-clip="true"');
    expect(figure).toMatch(/<video[^>]*preload="none"/);
    expect(figure).toContain("<figcaption>A short tour</figcaption>");
    expect(figure).toContain("--embed-ratio:1600 / 900");
    expect(html).not.toContain("::video");
  });
});

describe("a formatted text's links", () => {
  const html = (text: string) =>
    renderToStaticMarkup(
      <InlineMarkdown
        text={text}
        link={({ href, children }) => <a href={href}>{children}</a>}
      />,
    );

  it("never links an address the site won't follow", () => {
    for (const text of [
      "Read [this](javascript:alert(1))",
      "Read [this](JavaScript:alert(1))",
      "Read [this](data:text/html,hi)",
    ]) {
      expect(html(text)).toBe("Read this");
    }
    expect(html("Read [this](/pricing)")).toBe(
      'Read <a href="/pricing">this</a>',
    );
  });
});
