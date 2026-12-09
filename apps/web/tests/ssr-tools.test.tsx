// @vitest-environment node
/*
 * The tools pages on the server: the first render after a restart (no
 * block's file loaded yet) holds the Book a call section the page borrows
 * from the contact page. Visitors' pages load each block's file when a page
 * holds one; the server loads them all before it draws (entry-server.tsx),
 * so a section no loader asked for still makes it into the HTML.
 */
import { siteTemplate, templateContent } from "@repo/contracts";
import { describe, expect, it } from "vitest";
import { render } from "../src/entry-server";
import { loaded } from "../src/features/site/block-files";

const now = "2026-12-09T10:00:00.000Z";

function stored(slug: string) {
  const page = siteTemplate.find((entry) => entry.slug === slug);
  if (!page) throw new Error(`No template page ${slug}`);
  return {
    slug: page.slug,
    title: page.title,
    description: page.description,
    content: templateContent(page),
    publishedAt: now,
  };
}

async function api(path: string) {
  const url = new URL(path, "http://ssr.local");
  if (
    url.pathname === "/api/pages" &&
    url.searchParams.get("path") === "/contact"
  )
    return Response.json({
      page: stored("contact"),
      header: stored("site-header"),
      footer: stored("site-footer"),
      experiments: [],
      personalised: false,
    });
  return Response.json({ error: "Not found" }, { status: 404 });
}

describe("the tools pages on the server", () => {
  it("draws Book a call in the first render, before any block's file is in", async () => {
    expect(loaded.has("BookCall")).toBe(false);
    const result = await render({
      url: "/tools",
      origin: "https://example.com",
      fetch: api,
    });
    expect(result.status).toBe(200);
    expect(result.html).toContain("mk-book-section");
    expect(result.html).toContain("Rather talk it through?");
    expect(result.html).toContain(">Pick a time");
  });
});
