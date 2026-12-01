// @vitest-environment node
import { siteTemplate, templateContent } from "@repo/contracts";
import { describe, expect, it } from "vitest";
import { render } from "../src/entry-server";

// The Article block (PRD 39) on the server: the published page's first
// response already holds the formatted article and its contents list.
const page = (slug: string) => {
  const found = siteTemplate.find((item) => item.slug === slug);
  if (!found) throw new Error(`No template page ${slug}`);
  return {
    slug,
    title: found.title,
    description: found.description,
    content: templateContent(found),
    publishedAt: "2026-11-29T10:00:00.000Z",
  };
};

describe("article server render", () => {
  it("serves the article as HTML, with no raw HTML from the Markdown", async () => {
    const article = page("guides/write-an-article");
    for (const node of Object.values(article.content))
      if (node.type.resolvedName === "Article")
        node.props.markdown = `<script>alert(1)</script>\n\n${String(node.props.markdown)}`;
    const result = await render({
      url: "/guides/write-an-article",
      origin: "https://example.com",
      fetch: async (path) => {
        const url = new URL(path, "https://example.com");
        if (url.pathname === "/api/pages")
          return Response.json({
            page: article,
            header: page("site-header"),
            footer: page("site-footer"),
            experiments: [],
          });
        if (url.pathname.startsWith("/api/auth")) return Response.json(null);
        return new Response("Not found", { status: 404 });
      },
    });
    expect(result.status).toBe(200);
    expect(result.html).toMatch(
      /<h1[^>]*>Write a long post in the page editor<\/h1>/,
    );
    expect(result.html).toContain(
      '<h2 id="write-it-as-it-will-look">Write it as it will look</h2>',
    );
    expect(result.html).toContain('aria-label="On this page"');
    expect(result.html).toContain('href="#publish"');
    expect(result.html).toContain("<table>");
    expect(result.html).not.toContain("<script>alert(1)</script>");
  });
});
