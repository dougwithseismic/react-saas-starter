// @vitest-environment node
/*
 * Use-case and integration pages rendered on the server (PRD 55): the
 * page's heading and demo steps in the HTML, the shared header's Solutions
 * menu, and structured data for the breadcrumb, questions, demo steps and
 * related pages, from the real render bundle with the API answered
 * in-process.
 */
import { siteTemplate, templateContent } from "@repo/contracts";
import { describe, expect, it } from "vitest";
import { render } from "../src/entry-server";

const now = "2026-11-29T10:00:00.000Z";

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

function api(slug: string) {
  return async (path: string) => {
    const url = new URL(path, "http://ssr.local");
    if (
      url.pathname === "/api/pages" &&
      url.searchParams.get("path") === `/${slug}`
    )
      return Response.json({
        page: stored(slug),
        header: stored("site-header"),
        footer: stored("site-footer"),
        experiments: [],
        personalised: false,
      });
    return Response.json({ error: "Not found" }, { status: 404 });
  };
}

function structuredTypes(meta: Record<string, unknown>[]) {
  return meta.flatMap((entry) =>
    "script:ld+json" in entry
      ? [(entry["script:ld+json"] as { "@type": string })["@type"]]
      : [],
  );
}

describe("use-case and integration pages on the server", () => {
  for (const slug of [
    "use-cases/pricing-page-tests",
    "integrations/stripe",
    "integrations/mcp-clients",
  ]) {
    it(`renders /${slug} with its demo steps and structured data`, async () => {
      const page = siteTemplate.find((entry) => entry.slug === slug);
      const result = await render({
        url: `/${slug}`,
        origin: "https://example.com",
        fetch: api(slug),
      });
      expect(result.status).toBe(200);
      expect(result.html).toMatch(/<h1[^>]*>/);
      expect(result.html).toContain('id="demo"');
      expect(result.html).toContain('href="#demo"');
      expect(result.html).toContain(">Open the demo");
      expect(result.html).toContain('href="/docs/');
      expect(result.html).toContain(">Solutions");
      expect(
        result.head.meta.some(
          (entry) =>
            "title" in entry && entry.title.includes(page?.title ?? "?"),
        ),
      ).toBe(true);
      expect(result.head.links).toEqual(
        expect.arrayContaining([
          { rel: "canonical", href: `https://example.com/${slug}` },
        ]),
      );
      expect(structuredTypes(result.head.meta)).toEqual(
        expect.arrayContaining([
          "BreadcrumbList",
          "FAQPage",
          "HowTo",
          "ItemList",
        ]),
      );
    });
  }

  it("renders the integrations index with cards for every page", async () => {
    const result = await render({
      url: "/integrations",
      origin: "https://example.com",
      fetch: api("integrations"),
    });
    expect(result.status).toBe(200);
    for (const href of [
      "/integrations/stripe",
      "/integrations/slack",
      "/integrations/mcp-clients",
      "/integrations/railway",
      "/use-cases/pricing-page-tests",
    ])
      expect(result.html).toContain(`href="${href}"`);
    expect(structuredTypes(result.head.meta)).toContain("ItemList");
  });
});
